# MDEditor 0.3.0

Windows x64 功能与扩展更新，已于 2026-12-22 [正式发布](https://github.com/filexchen93/MDEditor/releases/tag/v0.3.0)。前序正式版本为 [0.2.0](RELEASE_NOTES_0.2.0.md)。

## 支持平台

- **主要分发平台**：Windows 10 1809+ x64（需常青版 WebView2 Runtime）。
- **源码与 CI 兼容**：macOS 10.15+、Ubuntu 22.04 LTS x64（WebKitGTK 4.1）。

## 主要变化

### 隔离插件宿主与权限管理

- **独立插件运行时与完整性校验**：新增基于 Module Worker 的隔离插件宿主，禁用静态/动态 `import` 并隔离 `window`、`document`、`fetch`、`XMLHttpRequest`、`indexedDB` 等宿主全局对象；在桌面 CSP 中显式收敛至 `worker-src 'self' blob:`；插件包导入与每次执行前均执行 SHA-256 完整性校验，篡改即阻断。
- **最小权限与独立持久化授权**：新增“插件管理”对话框（设置菜单或命令面板 `插件：管理插件与权限`），支持导入 v1 插件包、按需显式授予/撤销 `document:read` 与 `document:edit` 权限、命令面板直接运行与二次确认卸载；新安装插件默认零权限，升级导致完整性摘要变化时自动撤销旧授权。
- **可撤销局部事务边界**：插件通过受限 RPC 读取文档快照并提交经过修订号、区间顺序与上限校验的编辑，以单一可撤销局部事务落入编辑器，只读文档始终拒绝修改。

### 编辑边界收敛与兼容性增强

- **27 种共享代码语法高亮**：编辑器源码/混合模式、双栏预览与带样式 HTML/打印输出共享的代码高亮语言由 12 种扩展至 27 种（新增 XML/SVG、PowerShell、TOML、INI/Properties、Go、C、C++、Java、C#、Kotlin、Swift、Ruby、Lua、Dockerfile、Diff 等，语言选择器含空选项共 29 项），并将代码高亮作用域严格限定于嵌入式代码语法树，避免污染外层 Markdown 语法标记。
- **UTF-16 BOM 与 GB18030 遗留编码支持**：支持 UTF-16 LE / UTF-16 BE BOM 文件直接可编辑打开并按原编码与换行符字节无损保存；GB18030 文件支持只读可读打开并拒绝静默覆盖，可在状态栏或命令面板一键“创建 UTF-8 可编辑副本”另存，原磁盘文件保持字节不变。
- **HTML 合并单元格表格粘贴**：剪贴板富文本粘贴支持将含 `rowspan` / `colspan` 合并单元格的 HTML 表格展开为列数对齐的规范 GFM 表格，同时保留 `Ctrl/⌘+Shift+V` 纯文本粘贴路径。
- **双栏同步滚动子块级细化**：双栏预览在顶层块映射基础上引入表格行（`tr`）与列表项（`li`）子块级单调锚点，减少长表格与嵌套列表内的双向同步滚动漂移。
- **编辑稳定性与菜单刷新**：为混合表格预览单元格选区缓存绑定当前文档快照并增加断开节点守卫，消除撤销/删行后旧输入节点触发越界选区异常的风险；打开“文件”菜单时自动刷新最近文件列表。

## 自动化验证记录

- **三平台 CI 全量通过（12/12）**：基于功能完整提交 [`4608ee4`](https://github.com/filexchen93/MDEditor/commit/4608ee4) 的 [GitHub Actions run 50770153269](https://github.com/filexchen93/MDEditor/actions/runs/50770153269)（Ubuntu、Windows、macOS 三平台的 `Web quality`、`Rust`、`Native Tauri flow`、`Browser smoke test` 全部通过；发版提交 `72f6c03` 仅在 `4608ee4` 基础上执行纯版本号 `0.2.0 -> 0.3.0` 变更）。
  - `Browser smoke test`（3/3）：基于生产构建运行全量 Playwright Chromium 端到端套件（2,727 项场景，含插件宿主、遗留编码、表格粘贴/选区、双栏行级滚动与 27 种代码语言高亮）在三平台全部通过。
  - `Native Tauri flow`（3/3）：三平台原生 WebView 端到端套件（新增真实桌面 CSP 下 Worker 插件执行、UTF-16 LE BOM 磁盘无损保存与 GB18030 只读副本测试，连同 `test:native:restart`、`test:native:session` 及 Windows `test:native:manual:prepare`）均通过。
- **构建提交 `72f6c036f07ee6df0624b258bacb876bc6b4b1cd` 本地全量门禁**：
  - `pnpm install --frozen-lockfile` 与 `pnpm run check`：通过（Prettier 格式检查、8 个工作区包与桌面端生产构建、ESLint `--max-warnings 0`、174 个测试文件共 4,874 项 Vitest 单元测试）。
  - Rust 门禁（`apps/desktop/src-tauri`）：`cargo fmt --check`、`cargo clippy --all-targets --all-features -- -D warnings`、`cargo test --all-targets --all-features`（108 passed, 0 failed）与 `cargo check --no-default-features` 均通过。
  - 本地生产性能基线（`pnpm benchmark:release`，`worktreeDirty: false`）：全部预算达标（`breaches: []`），1 MiB / 10 MiB 混合文档输入到绘制 P95 为 `50.7 ms` / `216.8 ms`，1,000 图语料可见控件 `9` 个，最长长任务 `215 ms`，预览零错误。

## 已知限制

- Windows 安装包未签名，下载和安装时可能触发 Windows SmartScreen 或未知发布者警告。
- 自动化测试中的合成组合输入事件与 WebDriver 操作不能替代真实物理键盘、系统 IME、原生“另存为”系统对话框及不同系统缩放/高对比度显示的实机检查。
- 第三方插件当前支持本地 `.json` v1 插件包导入与文本快照/局部编辑权限，暂不提供插件市场、网络访问或本地文件系统权限。
- GB18030 等遗留编码以只读方式打开，修改需通过“创建 UTF-8 副本”另存；会话恢复上限为 64 个文件（单文件 32 MiB、总计 64 MiB）。
- 个人拼写词典仅支持离线美式/英式英语。

## 构建来源

- 源码提交：[72f6c036f07ee6df0624b258bacb876bc6b4b1cd](https://github.com/filexchen93/MDEditor/commit/72f6c036f07ee6df0624b258bacb876bc6b4b1cd)（在三平台 CI 12/12 全绿提交 `4608ee4` 基础上仅同步 `0.3.0` 版本号）。
- [前序代码提交 CI 结果（12/12 通过）](https://github.com/filexchen93/MDEditor/actions/runs/50770153269)。
- 基于干净提交 `72f6c036f07ee6df0624b258bacb876bc6b4b1cd` 执行 `pnpm desktop build` 生成 Windows x64 NSIS 安装包。
- 文件：`MDEditor_0.3.0_x64-setup.exe`，5,170,652 字节。
- SHA-256：`4f9e0b6c98922b9d37b30dbc157c0f3154fb6b2db18cc0f5c16972b758acead1`。
- 主程序和安装包的 ProductVersion 均为 `0.3.0`。

发布后的安装包已重新下载，公开文件与本地正式构建的 SHA-256 一致。
