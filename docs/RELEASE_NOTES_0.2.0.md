# MDEditor 0.2.0

Windows x64 功能与体验更新，已于 2026-12-20 [正式发布](https://github.com/filexchen93/MDEditor/releases/tag/v0.2.0)。前序正式版本为 [0.1.1](RELEASE_NOTES_0.1.1.md)。

## 支持平台

- **主要分发平台**：Windows 10 1809+ x64（需常青版 WebView2 Runtime）。
- **源码与 CI 兼容**：macOS 10.15+、Ubuntu 22.04 LTS x64（WebKitGTK 4.1）。

## 主要变化

### 编辑与预览体验

- **工具栏与命令流**：窄屏下自动将溢出的常用格式按钮集中至“更多格式”首组并保持焦点连续性；支持自定义工具栏布局与快捷键；命令面板支持中英文与快捷键精确搜索，并对不可用命令说明原因。
- **高效编辑命令**：新增段落/块删除、当前单词删除（`Ctrl/⌘+Shift+D`）、选择逻辑行（`Ctrl/⌘+L`）与样式范围（`Ctrl/⌘+E`）、相对标题升降级（`Ctrl/⌘+=` / `Ctrl/⌘+-`）、清除文字样式、语义下划线、显式硬换行，以及全套写作与插入快捷键。
- **表格与列表编辑**：混合预览支持直接点击表格文字定位源码编辑、`Tab` / `Shift+Tab` 导航与末格增行、矩形选区、一次性调整行列尺寸（缩小前预览移除内容）、单列对齐切换与排序；列表支持整项层级缩进（`Tab` / `Shift+Tab`）且保留子内容与表格导航。
- **代码、数学与图表**：
  - 源码、混合预览、双栏阅读及带样式 HTML/打印共享 12 种常用代码高亮语言（含带注释 JSON），支持围栏语言快捷选择与预览代码块一键复制。
  - 支持单行/多行 KaTeX 数学公式原地编辑，右键/更多格式/命令面板可复制 LaTeX 源码或独立 MathML。
  - 支持 Mermaid 模板实时预览插入，以及混合预览右键/菜单单图复制 PNG 与另存为 PNG。
- **剪贴板与输入法**：支持默认复制为 Markdown 纯文本偏好、显式“复制为 Markdown / HTML 代码”、段内换行与连续空格渲染偏好；为编辑器、查找替换、命令面板及各写作弹窗统一补充组合输入（IME）边界保护。
- **导航与性能**：大纲采用独立块级解析并支持过滤/折叠/章节移动；字数统计支持不可变子树复用与可取消分片归一化；长文档恢复改用 16 KiB 分片合作式 UTF-8 编码与紧凑字节传输；优化普通文本、单行段落与选区删除性能。

### 文件、工作区与会话

- **文档与标签操作**：新增全局快速打开（`Ctrl/⌘+P`）、关闭/切换标签、重新打开已关闭文件（`Ctrl/⌘+Shift+T`）；支持直接重命名已打开的 Markdown 文档（右键标签或 `F2`）而不丢失未保存编辑与撤销历史。
- **冲突处理与会话恢复**：外部修改冲突弹窗支持纯文本差异对比、逐段采用磁盘内容并保存合并结果、重读磁盘或另存受保护副本；支持按当前磁盘内容恢复已保存会话（标签、授权文件夹、布局、光标与阅读位置），并支持可选自动保存。
- **引用感知同步**：工作区文档/目录重命名与移动、图片导入/移动/复制切换引用/批量归拢时自动扫描并原子更新受影响 Markdown 引用，同步已保存的打开标签。

### 导出与打印

- **Windows 原生 PDF 导出**：无需 Pandoc 直接导出带层级中文标题书签、内外链接与文档属性的 PDF，支持封面与文档信息、显式/自动分页、页眉页脚模板、超页大图缩放、长流程图矢量分页续图与最多 12 个导出预设。
- **DOCX（可选 Pandoc 适配器）**：支持持久化本地 Word 参考模板、原生 Word 脚注及脚注图片关系修复、可移植 Mermaid SVG 配色与字号、仅保留作者显式标题。
- **HTML 与 PNG 导出**：带样式/无样式 HTML 与 1x/2x 离线沙箱 PNG 导出共享统一消毒正文，保持严格 CSP 与本地相对图片内嵌。

## 自动化验证记录

- **三平台 CI 全量通过（12/12）**：[GitHub Actions run 50518802639](https://github.com/filexchen93/MDEditor/actions/runs/50518802639)（Ubuntu、Windows、macOS 三平台的 `Web quality`、`Rust`、`Native Tauri flow`、`Browser smoke test` 全部通过）。
  - `Web quality`（3/3）：Prettier 格式检查、8 个工作区包构建、ESLint（`--max-warnings 0`）与 172 个测试文件共 4,819 项 Vitest 单元测试通过。
  - `Rust`（3/3）：`cargo fmt --check`、`cargo clippy --all-targets --all-features -- -D warnings`、`cargo test --all-targets --all-features` 与 `cargo check --no-default-features` 生产配置检查通过。
  - `Browser smoke test`（3/3）：基于生产构建（`PLAYWRIGHT_BUILT_SERVER=1`）运行全量 Playwright Chromium 端到端套件（2,721 项场景）在 Ubuntu、Windows、macOS 均通过。
  - `Native Tauri flow`（3/3）：三平台原生 WebView 端到端套件（含 Windows WebView2 系统剪贴板、重启恢复 `test:native:restart`、跨进程会话恢复 `test:native:session` 及 Windows 人工验收准备脚本 `test:native:manual:prepare`）均通过。
- **本地生产性能基线（`pnpm benchmark:release`）**：全部预算达标（`breaches: []`），1 MiB / 10 MiB 混合文档输入到绘制 P95 为 50.8 ms / 250.5 ms，1,000 图语料可见控件 9 个，最长长任务 234 ms，预览零错误。

## 已知限制

- Windows 安装包未签名，下载和安装时可能触发 Windows SmartScreen 或未知发布者警告。
- 自动化测试中的合成组合输入事件与 WebDriver 操作不能替代真实物理键盘、系统 IME、原生“另存为”系统对话框及不同系统缩放/高对比度显示的实机检查。
- 同步滚动在长段落、列表、表格和原始 HTML 块内采用近似插值，可按需关闭同步。
- 会话恢复上限为 64 个文件（单文件 32 MiB、总计 64 MiB）；10 MiB 超大文档输入的 P99 长尾与内存峰值将在后续版本继续优化。
- 个人拼写词典仅支持离线美式/英式英语；HTML 合并单元格粘贴回退为可读文本。

## 构建来源

- 源码提交：[73b3c8cd3af55f6e16120758910b9158867b7240](https://github.com/filexchen93/MDEditor/commit/73b3c8cd3af55f6e16120758910b9158867b7240)。
- [CI 结果（12/12 通过）](https://github.com/filexchen93/MDEditor/actions/runs/50518802639)。
- 基于该干净提交执行 `pnpm desktop build` 生成 Windows x64 NSIS 安装包。
- 文件：`MDEditor_0.2.0_x64-setup.exe`，5,142,087 字节。
- SHA-256：`4c23c911070348a4a39926d469651f511fda69cb11d232e47dc5e4afa0d8fe46`。
- 主程序和安装包的 ProductVersion 均为 `0.2.0`。

发布后的安装包已重新下载，公开文件与本地正式构建的 SHA-256 一致。
