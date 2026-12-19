# 手动构建与分发指南

本项目采用 `GPL-3.0-only` 协议。桌面安装包由维护者在本地从干净提交构建并手动上传至 GitHub Releases，用户通过发布页下载和安装更新。

## 分发范围与要求

- **主要交付物**：未签名的 Windows x64 NSIS 安装包（`apps/desktop/src-tauri/target/release/bundle/nsis/MDEditor_<version>_x64-setup.exe`）。
- **macOS 与 Linux**：保持源码与 CI 兼容；仅在有明确需求且可在对应真机完成冒烟验证时构建安装包。
- **上传位置**：发布到仓库的 GitHub Releases 页面，不将二进制安装包提交至 Git 源码历史。
- **未签名提示**：未签名安装包可能触发 Windows SmartScreen 或未知发布者警告，每次发布说明必须明确标注该提示、源码提交哈希与 SHA-256 校验值。

## 发版检查清单

1. 在干净、已提交且版本号一致（根 `package.json`、各子包、`Cargo.toml`、`tauri.conf.json`）的提交上开始构建，并记录完整 commit hash。
2. 使用锁定依赖安装：`pnpm install --frozen-lockfile`。
3. 运行前端与单测门禁：`pnpm run check` 与 `pnpm test:e2e`。
4. 在 `apps/desktop/src-tauri` 运行 Rust 门禁：`cargo fmt --check`、`cargo clippy --all-targets --all-features -- -D warnings`、`cargo test --all-targets --all-features` 及 `cargo check --no-default-features`。
5. 如涉及原生桌面能力，运行 `pnpm build:native-test`、`pnpm test:native`、`pnpm test:native:restart`、`pnpm test:native:session` 及必要的性能基线检查（`pnpm benchmark:release`）。
6. 构建正式安装包：`pnpm desktop build`。
7. 生成安装包 SHA-256 校验值，例如在 Windows PowerShell 中执行 `Get-FileHash -Algorithm SHA256 <installer>`。
8. 编写简洁的发布说明，包含版本号、源码提交哈希、支持平台、主要变更、已知限制与未签名提示，且只记录该提交实际通过的验证结果。
9. 手动上传安装包、`.sha256` 校验文件与发布说明至 GitHub Releases。
10. 从公开下载链接重新下载安装包并核对 SHA-256 一致后再对外分享。
