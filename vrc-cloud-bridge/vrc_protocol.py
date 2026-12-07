"""Shared privacy and request rules for the live bridge and VRCX importer."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
import time
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit


def instance_privacy(location: str, instance_type: str = "") -> str:
    location = location.strip().lower()
    if not location or location == "offline":
        return "offline"
    if location in ("private", "traveling"):
        return "private"

    _, _, instance = location.partition(":")
    if "~private(" in instance:
        return "invite_plus" if "~canrequestinvite" in instance else "invite"
    if "~friends(" in instance:
        return "friends"
    if "~hidden(" in instance:
        return "friends_plus"

    kind = instance_type.strip().lower()
    restricted = {
        "invite": "invite",
        "invite+": "invite_plus",
        "invite_plus": "invite_plus",
        "friends": "friends",
        "friends+": "friends_plus",
        "friendsplus": "friends_plus",
        "friends_plus": "friends_plus",
        "hidden": "friends_plus",
        "private": "private",
    }
    if kind in restricted:
        return restricted[kind]

    # A world ID alone or unfamiliar modifiers do not establish public access.
    if not re.fullmatch(r"wrld_[a-z0-9_-]+:[0-9]+(?:~[a-z]+\([^()]*\))*", location):
        return "private"
    modifiers = re.findall(r"~([a-z]+)\(([^()]*)\)", instance)
    names = {name for name, _ in modifiers}
    if len(names) != len(modifiers):
        return "private"
    if "group" in names:
        public_group = (
            kind in ("", "group", "group_public", "grouppublic", "public")
            and names <= {"group", "groupaccesstype", "region", "nonce"}
            and dict(modifiers).get("groupaccesstype") == "public"
        )
        return "group_public" if public_group else "private"
    return "public" if kind in ("", "public") and names <= {"region", "nonce"} else "private"


def signed_request(endpoint: str, secret: str, payload: dict, action: str) -> tuple[str, bytes, dict[str, str]]:
    parts = urlsplit(endpoint.strip())
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password or parts.fragment:
        raise ValueError("LH_ENDPOINT 必须是没有账号密码或片段的 HTTPS 地址。")
    # Use an already URL-encoded path so both web runtimes see the signed path.
    path = parts.path or "/"
    if not re.fullmatch(r"/[A-Za-z0-9_./~-]*", path) or any(seg in (".", "..") for seg in path.split("/")):
        raise ValueError("LH_ENDPOINT 路径必须由字母、数字和常规路径分隔符组成。")
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k != "action"]
    query.append(("action", action))
    url = urlunsplit((parts.scheme, parts.netloc, path, urlencode(query), ""))

    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    timestamp = str(int(time.time()))
    nonce = secrets.token_hex(16)
    prefix = f"LH-VRC-2\nPOST\n{path}\n{action}\n{timestamp}\n{nonce}\n".encode("utf-8")
    signature = hmac.new(secret.encode("utf-8"), prefix + body, hashlib.sha256).hexdigest()
    return url, body, {
        "Content-Type": "application/json",
        "X-VRC-Timestamp": timestamp,
        "X-VRC-Nonce": nonce,
        "X-VRC-Signature": signature,
    }
