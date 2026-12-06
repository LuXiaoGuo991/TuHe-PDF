# cloudflare/（未启用，仅历史与自部署参考）

本目录是上游 BentoPDF 遗留的 Cloudflare Worker 参考实现，**并未被 TuHe PDF 的
任何构建、部署或运行时链路引用**（`src/` 全目录对 `VITE_CORS_PROXY_*` 与
`cors-proxy-worker` 零引用，`.env.example` 也已移除对应变量）。

请特别注意与产品决策的关系：

- TuHe PDF 的签名校验（`validate-signature-pdf`）与签名生成（`digital-sign-pdf`）
  全程在浏览器本地完成，不通过任何代理向第三方请求证书链、AIA 或 OCSP。
- 站点**不提供 PDF 时间戳**（见 `CONTEXT.md`「时间戳功能」）。`cors-proxy-worker.js`
  里的 `ALLOWED_TSA_HOSTS` 是上游遗留的白名单，仅说明该 worker 一旦被部署后
  允许转发哪些 TSA 域名，**不代表本站提供或计划提供时间戳服务**。
- 不要在任何生产部署中启用本目录的 worker；如确需在自建环境试验，请自行评估
  出口网络、跨域、日志与个人信息处理义务。

保留本目录的唯一理由是历史留档与自部署参考。
