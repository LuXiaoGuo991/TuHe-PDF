<p align="center"><img src="public/images/favicon-no-bg.svg" width="80"></p>
<h1 align="center">TuHe PDF · 图合</h1>
<p align="center"><strong>纯浏览器端 PDF 工作台 — 文件不出本机，免注册，无限制</strong></p>

---

## 简介

**TuHe PDF（图合）** 是一个以隐私为先的客户端 PDF 工具箱，可在浏览器中直接完成合并、拆分、压缩、格式转换、页面整理、签名与水印等操作。所有处理完全在本地浏览器中进行，无需服务器端处理，确保文件安全私密。

基于 [BentoPDF](https://github.com/alam00000/bentopdf) 二次开发，遵循 GNU AGPL-3.0 许可证开源。

## 特性

- 🔒 **纯浏览器端处理** — 文件全程不离开你的设备
- 🆓 **完全免费** — 无试用期、无付费墙、无隐藏限制
- 📦 **无需注册** — 即开即用，无需账户或邮箱
- 📱 **全平台支持** — 任何现代浏览器均可使用，包括手机
- 🚀 **极速处理** — 基于 WebAssembly，性能媲美桌面软件
- 🌐 **离线可用** — 加载后可离线使用

## 快速开始

```bash
# 开发环境
npm ci
npm run setup:wasm
npm run dev

# 生产构建
npm run build
npm run preview
```

`setup:wasm` 从锁定版本的 npm 包准备 PyMuPDF、Ghostscript、CoherentPDF、Tesseract 和 LibreOffice 本地资源，并校验 SHA-256。生成目录不提交到 Git；首次检出或更新这些依赖后重新执行即可。

OCR 内置简体中文、繁体中文、英语、日语、韩语，字体与语言包一同准备。`VITE_TESSERACT_AVAILABLE_LANGUAGES` 可设为这五种语言的子集，留空启用全部；未打包的语言会明确报错。

### Docker 部署

```bash
docker compose up --build -d
```

容器构建自动准备本地资源。部署到子目录时可使用 `docker build --build-arg BASE_URL=/pdf/ -t tuhe-pdf .`，WASM、OCR 与字体会从同源 `/pdf/` 路径加载。

## 技术栈

HTML · CSS · TypeScript · Vite · Tailwind CSS · PDF.js · PDF-lib · WebAssembly

## 上游致谢

TuHe PDF 基于 [BentoPDF](https://github.com/alam00000/bentopdf)（AGPL-3.0）二次开发。感谢上游作者 [Alam](https://github.com/alam00000) 及所有贡献者的工作。

## 许可

TuHe PDF 依据 [GNU AGPL-3.0](LICENSE) 许可证发布。详见 [许可页面](licensing.html)。
