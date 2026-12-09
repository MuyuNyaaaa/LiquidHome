## 变更摘要

<!-- 简要说明本次 PR 解决的问题或新增的功能，若关联 Issue 请填写 Closes #xxx -->

## 涉及运行端

- [ ] Cloudflare Workers (`worker/src/`)
- [ ] PHP 后端 (`app/` / `public/admin/`)
- [ ] 前端界面 / 公共脚本 / 多语言 (`public/` / `public/js/i18n.js`)
- [ ] 文档 / 工作流 / 演示构建 (`docs/` / `scripts/` / `.github/`)

## 验证清单

- [ ] 已运行 `npm run cf:typecheck`（TypeScript 类型检查与静态资产构建）
- [ ] 已运行 `npm run cf:e2e`（Cloudflare Workers D1/R2 端到端测试）
- [ ] 已运行 `node scripts/ci-e2e.mjs`（PHP SQLite/File 与安全端到端测试，若改动 PHP/公共前台）
- [ ] 已运行 `node scripts/build-demo.mjs dist-demo` 确认演示站构建正常（若改动前台/后台界面）

## 安全与规范自检

- [ ] 未硬编码任何 API Key、密码、Cookie、私人邮箱或真实实例绑定 ID
- [ ] 若新增或修改数据字段，已确保 Cloudflare Workers 与 PHP 双端语义及脱敏逻辑一致
- [ ] 若修改对外文案，已同步检查 [public/js/i18n.js](../../public/js/i18n.js) 翻译键
