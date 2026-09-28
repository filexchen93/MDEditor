# MDEditor 0.1.1

Windows x64 反馈入口更新，已于 2026-09-28 [正式发布](https://github.com/filexchen93/MDEditor/releases/tag/v0.1.1)。

## 变化

- 设置 → 关于：报告问题、提出建议、查看已知问题。
- 问题表单预填应用版本和精简环境信息；不自动附带文档、路径、日志或截图。
- 版本信息默认折叠，可复制；打开浏览器或复制失败时保留手动处理入口。
- GitHub 问题与建议表单改用中文。

## 验证与限制

本地格式、构建、lint、145 项单元测试及 75 项 Chromium 场景通过，Rust 格式、Clippy、36 项测试和生产配置检查通过。最终提交跨平台 CI 的 12 项任务通过：Windows 原生任务首次出现既有的保存 `Access is denied`，第二次运行通过；复跑不代表找到或修复该问题根因。

反馈提交需要网络与 GitHub 账号。环境信息来自 User-Agent，不能代表精确系统或 WebView2 版本。Windows 安装包未签名，可能出现 SmartScreen 或未知发布者提示。其他限制沿用 [0.1.0](https://github.com/filexchen93/MDEditor/releases/tag/v0.1.0)。

首版阶段人工验收已关闭，不作为本版发布待办。

## 构建来源

- 源码提交：[213524ecddf368113f2ad3782e297954e5900e6e](https://github.com/filexchen93/MDEditor/commit/213524ecddf368113f2ad3782e297954e5900e6e)。
- [CI 结果（第二次运行）](https://github.com/filexchen93/MDEditor/actions/runs/36393279973)。
- 从该提交的独立干净工作树离线安装锁定依赖，生成 Windows x64 NSIS 安装包。
- 文件：`MDEditor_0.1.1_x64-setup.exe`，4,254,171 字节。
- SHA-256：`f27fb3778a9c0589e574ef6d12eb540a17f536d678750918a68c5a480a41ae25`。
- 主程序和安装包的 ProductVersion 均为 0.1.1。

发布后的安装包已重新下载，公开文件与本地正式构建的 SHA-256 一致。
