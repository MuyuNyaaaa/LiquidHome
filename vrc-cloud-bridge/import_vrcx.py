#!/usr/bin/env python3
"""
从本地 VRCX SQLite 数据库 (VRCX.sqlite3) 只读提取近 60 天在线时长与常去公开世界统计，
通过 HMAC-SHA256 签名一次性补充导入到 LiquidHome 网站热力图。

特性：
- 仅使用 Python 标准库（无需额外安装任何依赖）
- 以只读模式读取 VRCX.sqlite3（若被占用锁库则自动复制到临时目录读取后销毁）
- 仅上传按天/按世界聚合后的时长统计，不读取好友日志、不上传私密/邀请房名称（可选开启）
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import hmac
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator


def default_vrcx_db() -> Path:
    if os.name == "nt":
        appdata = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
        return Path(appdata) / "VRCX" / "VRCX.sqlite3"
    return Path.home() / ".config" / "VRCX" / "VRCX.sqlite3"


def is_private_location(loc: str) -> bool:
    s = (loc or "").strip()
    low = s.lower()
    if not s or low in ("offline", "private", "traveling"):
        return True
    if "~private(" in s or "~friends(" in s:
        return True
    if "~group(" in s and "~groupAccessType(public)" not in s:
        return True
    return False


@contextmanager
def open_readonly_db(db_path: Path) -> Iterator[sqlite3.Connection]:
    if not db_path.is_file():
        raise FileNotFoundError(f"未找到 VRCX 数据库: {db_path}")

    uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
    try:
        con = sqlite3.connect(uri, uri=True, timeout=5)
        con.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone()
        try:
            yield con
        finally:
            con.close()
        return
    except sqlite3.OperationalError:
        pass

    tmp_dir = tempfile.mkdtemp(prefix="lh_vrcx_")
    try:
        copied = Path(tmp_dir) / db_path.name
        shutil.copy2(db_path, copied)
        for suffix in ("-wal", "-shm"):
            side = Path(str(db_path) + suffix)
            if side.is_file():
                shutil.copy2(side, Path(tmp_dir) / side.name)
        tmp_uri = f"file:{copied.as_posix()}?mode=ro"
        con = sqlite3.connect(tmp_uri, uri=True, timeout=5)
        try:
            yield con
        finally:
            con.close()
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def parse_vrcx_timestamp(raw: str) -> datetime.datetime | None:
    text = (raw or "").strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=datetime.timezone.utc)
    return dt


def add_duration_split_by_day(
    daily: dict[str, int],
    start_local: datetime.datetime,
    seconds: int,
    min_date: datetime.date,
    max_date: datetime.date,
) -> None:
    if seconds <= 0:
        return
    cur = start_local
    remaining = min(seconds, 86400)
    while remaining > 0:
        cur_date = cur.date()
        next_midnight = datetime.datetime.combine(
            cur_date + datetime.timedelta(days=1),
            datetime.time(0, 0, 0),
            tzinfo=cur.tzinfo,
        )
        until_midnight = max(1, int((next_midnight - cur).total_seconds()))
        chunk = min(remaining, until_midnight)
        if min_date <= cur_date <= max_date:
            key = cur_date.strftime("%Y-%m-%d")
            daily[key] = min(86400, daily.get(key, 0) + chunk)
        remaining -= chunk
        cur = next_midnight


def extract_vrcx_history(
    db_path: Path,
    days: int = 60,
    tz: datetime.tzinfo | None = None,
    include_private_worlds: bool = False,
    now_dt: datetime.datetime | None = None,
) -> dict[str, Any]:
    days = max(1, min(60, int(days)))
    local_tz = tz or datetime.datetime.now().astimezone().tzinfo or datetime.timezone.utc
    now_local = (now_dt or datetime.datetime.now(local_tz)).astimezone(local_tz)
    today_local = now_local.date()
    min_date = today_local - datetime.timedelta(days=days - 1)
    # 提前多查 1 天以覆盖跨午夜开始的长会话
    query_start_utc = (
        datetime.datetime.combine(min_date - datetime.timedelta(days=1), datetime.time(0, 0, 0), tzinfo=local_tz)
        .astimezone(datetime.timezone.utc)
        .strftime("%Y-%m-%dT%H:%M:%S")
    )

    daily: dict[str, int] = {}
    worlds: dict[str, dict[str, int]] = {}
    rows_scanned = 0
    private_skipped = 0

    with open_readonly_db(db_path) as con:
        has_table = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='gamelog_location'"
        ).fetchone()
        if not has_table:
            raise RuntimeError("VRCX 数据库中缺少 gamelog_location 表，请确认使用的是新版 VRCX.sqlite3。")

        cur = con.execute(
            "SELECT created_at, location, world_name, time FROM gamelog_location WHERE created_at >= ? ORDER BY created_at ASC",
            (query_start_utc,),
        )
        for created_at, location, world_name, duration_ms in cur:
            rows_scanned += 1
            dt_utc = parse_vrcx_timestamp(str(created_at or ""))
            if dt_utc is None:
                continue
            dt_local = dt_utc.astimezone(local_tz)
            if dt_local.date() > today_local:
                continue

            sec = max(0, min(86400, int((duration_ms or 0) // 1000)))
            if sec > 0:
                add_duration_split_by_day(daily, dt_local, sec, min_date, today_local)

            wname = str(world_name or "").strip()
            loc_str = str(location or "").strip()
            if dt_local.date() < min_date or not wname:
                continue
            if not include_private_worlds and is_private_location(loc_str):
                private_skipped += 1
                continue

            w_key = wname[:120]
            stat = worlds.get(w_key)
            if stat is None:
                worlds[w_key] = {"visits": 1, "seconds": sec}
            else:
                stat["visits"] += 1
                stat["seconds"] += sec

    sorted_days = {k: v for k, v in sorted(daily.items()) if v > 0}
    sorted_worlds = dict(
        sorted(worlds.items(), key=lambda kv: (kv[1]["seconds"], kv[1]["visits"]), reverse=True)[:30]
    )

    last7_dates = {(today_local - datetime.timedelta(days=i)).strftime("%Y-%m-%d") for i in range(7)}
    last30_dates = {(today_local - datetime.timedelta(days=i)).strftime("%Y-%m-%d") for i in range(30)}
    sec_7d = sum(sorted_days.get(d, 0) for d in last7_dates)
    sec_30d = sum(sorted_days.get(d, 0) for d in last30_dates)
    sec_total = sum(sorted_days.values())

    return {
        "daily_history": sorted_days,
        "world_stats": sorted_worlds,
        "summary": {
            "days_requested": days,
            "rows_scanned": rows_scanned,
            "active_days": len(sorted_days),
            "total_seconds": sec_total,
            "last_30d_seconds": sec_30d,
            "last_7d_seconds": sec_7d,
            "public_worlds_count": len(sorted_worlds),
            "private_visits_skipped": private_skipped,
            "top_worlds_preview": [
                {"name": name, "visits": row["visits"], "seconds": row["seconds"]}
                for name, row in list(sorted_worlds.items())[:5]
            ],
        },
    }


def load_env_file(env_path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not env_path.is_file():
        return out
    for raw_line in env_path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        key = k.strip()
        val = v.strip()
        if len(val) >= 2 and ((val[0] == val[-1] == '"') or (val[0] == val[-1] == "'")):
            val = val[1:-1]
        if key:
            out[key] = val
    return out


def sign_and_post(endpoint: str, secret: str, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    parts = urllib.parse.urlparse(endpoint.strip())
    query = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
    query = [(k, v) for (k, v) in query if k != "action"] + [("action", "import_history")]
    url = urllib.parse.urlunparse(
        (parts.scheme, parts.netloc, parts.path, parts.params, urllib.parse.urlencode(query), parts.fragment)
    )

    body_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ts = str(int(time.time()))
    sig = hmac.new(secret.encode("utf-8"), (ts + ".").encode("utf-8") + body_bytes, hashlib.sha256).hexdigest()

    req = urllib.request.Request(
        url,
        data=body_bytes,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-VRC-Timestamp": ts,
            "X-VRC-Signature": sig,
            "User-Agent": "LiquidHomeVRCXImporter/1.0 (+https://github.com/XiGuaOhh/LiquidHome)",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            try:
                parsed = json.loads(raw)
            except Exception:
                parsed = {"raw": raw[:200]}
            return resp.status, parsed if isinstance(parsed, dict) else {}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {"raw": raw[:200]}
        return err.code, parsed if isinstance(parsed, dict) else {}


def fmt_hours(seconds: int) -> str:
    hrs = seconds / 3600.0
    return f"{hrs:.1f} 小时"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="从本地 VRCX 数据库补充导入近 60 天热力图与公开世界统计到 LiquidHome")
    parser.add_argument("--db", type=Path, default=default_vrcx_db(), help="VRCX.sqlite3 路径（默认自动定位 %%APPDATA%%\\VRCX\\VRCX.sqlite3）")
    parser.add_argument("--env", type=Path, default=Path(__file__).resolve().with_name(".env"), help="可选读取 LH_ENDPOINT / LH_SECRET 的 .env 文件")
    parser.add_argument("--endpoint", default="", help="网站接收地址，如 https://example.com/admin/vrc-ingest.php")
    parser.add_argument("--secret", default="", help="后台配置的 64 位共享密钥（不填则读取环境变量或 .env）")
    parser.add_argument("--days", type=int, default=60, help="导入最近多少天（1~60，默认 60）")
    parser.add_argument("--mode", choices=("merge", "replace"), default="merge", help="merge=与云端统计取最大值合并（默认）；replace=覆盖旧历史")
    parser.add_argument("--include-private-worlds", action="store_true", help="将私密/邀请房也纳入世界统计（默认关闭以保护隐私）")
    parser.add_argument("--tz-offset", type=int, default=None, help="可选手动指定 UTC 时区偏移小时数（如 8 表示东八区；默认自动取系统时区）")
    parser.add_argument("--dry-run", action="store_true", help="仅在本地只读扫描并打印统计预览，不向网站发送任何数据")
    args = parser.parse_args(argv)

    tz = datetime.timezone(datetime.timedelta(hours=args.tz_offset)) if args.tz_offset is not None else None
    result = extract_vrcx_history(
        db_path=args.db,
        days=args.days,
        tz=tz,
        include_private_worlds=args.include_private_worlds,
    )
    summary = result["summary"]

    print("=== VRCX 历史足迹解析预览 ===")
    print(f"数据库路径: {args.db}")
    print(f"扫描进房记录: {summary['rows_scanned']} 条（已跳过私密/邀请房 {summary['private_visits_skipped']} 条）")
    print(
        f"有效天数: {summary['active_days']}/{summary['days_requested']} 天 | "
        f"近 7 天累计 {fmt_hours(summary['last_7d_seconds'])} | "
        f"近 30 天累计 {fmt_hours(summary['last_30d_seconds'])} | "
        f"全部合计 {fmt_hours(summary['total_seconds'])}"
    )
    if summary["top_worlds_preview"]:
        print("公开世界 Top 5 预览:")
        for idx, item in enumerate(summary["top_worlds_preview"], 1):
            print(f"  #{idx} {item['name']} — {item['visits']} 次 · {fmt_hours(item['seconds'])}")
    else:
        print("公开世界 Top 5 预览: 暂无记录")

    if args.dry_run:
        print("\n[dry-run] 已跳过上传，未向网站发送请求。")
        return 0

    env_map = load_env_file(args.env)
    endpoint = (args.endpoint or os.environ.get("LH_ENDPOINT") or env_map.get("LH_ENDPOINT") or "").strip()
    secret = (args.secret or os.environ.get("LH_SECRET") or env_map.get("LH_SECRET") or "").strip()
    if not endpoint or len(secret) < 32:
        print("\n错误：缺少 LH_ENDPOINT 或至少 32 位的 LH_SECRET（可通过 --endpoint / --secret 或 --env 提供）。", file=sys.stderr)
        return 2

    payload = {
        "mode": args.mode,
        "daily_history": result["daily_history"],
        "world_stats": result["world_stats"],
    }
    code, resp = sign_and_post(endpoint, secret, payload)
    if code == 200 and resp.get("success"):
        print(
            f"\n导入成功 (HTTP {code})：导入 {resp.get('days_imported')} 天时长、{resp.get('worlds_imported')} 个世界"
            f"（站点当前共 {resp.get('days_total')} 天 / {resp.get('worlds_total')} 个世界）。"
        )
        return 0

    print(f"\n导入失败 (HTTP {code}): {resp}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
