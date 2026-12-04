# 项目现状与交接记录

更新时间：2026-12-04

## 项目目标

MDEditor 是一款 Windows 桌面 Markdown 编辑器。持续对照 Typora，改进源码保真、混合预览编辑、工具栏和命令搜索、文档与图片管理、导出体验。目标是让常用操作容易发现、操作后可继续写作，并保持输入、格式和撤销历史可预测。

Typora 对标持续根据实际差距和用户反馈推进。

## 当前产品结构

- packages/editor-core 管理 CodeMirror 编辑器、Markdown 结构分析、格式状态、键盘输入、选区、表格和混合预览交互。
- packages/markdown 管理 Markdown Profile、安全解析、HTML 输出和多种文档导出用的共享结构。
- packages/renderers 管理 KaTeX 数学和 Mermaid 图表渲染。
- packages/document-session 管理标签页文档会话、工作区状态、保存点和恢复数据。
- packages/ui 提供 React 桌面界面、工具栏、命令面板、工作区和导出交互。
- apps/desktop/src-tauri 提供 Windows Tauri 主进程、文件操作、对话框、剪贴板、恢复和输出能力。
- tests/e2e、tests/native、tests/performance 分别放置浏览器、原生桌面和性能测试。
- docs/adr 保存架构决策。docs/TYPORA_EXPERIENCE_IMPLEMENTATION.md 和 docs/POST_RELEASE_PLAN.md 记录已交付体验改进和仍在推进的事项。

## 已形成的主要能力

- 源码、混合预览和双栏布局，预览内的表格、公式、Mermaid、图片、链接、脚注和扩展语法可以回到相应编辑操作。
- 常用格式工具栏、窄屏更多格式菜单、可搜索命令面板和可定制的编辑快捷键。覆盖文字格式、标题、链接、列表、任务、表格、代码、数学和图表。
- 列表缩进、表格行列编辑与对齐、单元格选择和剪贴板操作。多类动作保留 Markdown 原文、活动焦点和可独立撤销的事务。
- 图片导入、受限工作区文件操作、文档重命名/移动关联更新、标签切换、冲突检查、恢复和可选自动保存。
- 安全 HTML、PDF、PNG 和可选 Pandoc DOCX 输出，支持主题、文档信息、脚注、公式、Mermaid、分页和导出预设。
- 可取消的字数/统计与长文档处理优化，以及相关的性能审查记录。

这些是当前代码库与既有文档中的能力概况，不代表 Typora 的每项行为、所有系统输入和跨应用输出都已逐项达到一致。

## 最近完成并有记录的体验工作

2026-11-18 的项目审查记录了段落/块删除与工具栏入口、表格点击定位源码、全局快速打开、关闭标签和重新打开关闭文件等改进。详情分别见：

- [段落编辑与关闭确认审查](PARAGRAPH_AND_CLOSING_REVIEW_2026-11-18.md)
- [表格点击编辑审查](TABLE_POINTER_CARET_REVIEW_2026-11-17.md)
- [快速打开审查](QUICK_OPEN_REVIEW_2026-11-18.md)
- [文档标签操作审查](DOCUMENT_TAB_ACTIONS_REVIEW_2026-11-18.md)
- [重新打开关闭文件审查](REOPEN_CLOSED_FILE_REVIEW_2026-11-18.md)

2026-12-03 的工作继续补齐数学公式的跨应用复制。右键公式、更多格式中的剪贴板区和命令面板提供 LaTeX 源码与独立 MathML。数学导出复用安全校验。此前记录的验收包括 4,818 项单元测试、241 项 Chromium 回归、Chromium 剪贴板读回和 Windows WebView2 复制入口验证。Typora 的功能依据见[官方数学更新记录](https://support.typora.io/What's-New-1.1/)。

## 当前工作区中的 Mermaid 单图操作

本轮开始实现 Typora 的 Mermaid 右键单图复制/另存能力。实现方向是从已渲染 Mermaid 内容取得受限的 SVG，栅格化为 PNG，支持混合预览右键、更多格式和命令面板。另存复用桌面 PNG 保存对话框，浏览器版触发 PNG 下载。编辑器菜单和命令捕获原图源码，异步渲染期间会检查文档、选区和编辑器是否仍有效。Typora 的能力依据见[官方图表文档](https://support.typora.io/Draw-Diagrams-With-Markdown/#save-as--copy-on-diagrams)。

本轮可见实现主要位于以下文件：

- packages/renderers/src/mermaid.ts
- packages/ui/src/image-export.ts
- packages/editor-core/src/diagram-editing.ts
- packages/editor-core/src/formatting-context.ts
- packages/editor-core/src/progressive-rendering.ts
- packages/editor-core/src/source-editor.ts
- packages/ui/src/clipboard-commands.ts
- packages/ui/src/editor-selection-menu.tsx
- packages/ui/src/editor-toolbar.tsx
- packages/ui/src/index.tsx
- tests/e2e/diagram-image.spec.ts

本轮测试记录如下。

- 功能首轮浏览器专项 21 项通过。
- 扩展回归 178 项通过，覆盖 Mermaid 编辑、分页与渲染、图表/公式复制、选择菜单、工具栏、无障碍和相关预览操作。
- 6 项相关单元测试文件共 99 项通过。
- Chromium 通过实际剪贴板 API 复制并读回六种内置 Mermaid 图表的 image/png，并检查图像尺寸和像素。
- 项目全量 Vitest 记录为 4,819 项通过。
- eslint、Prettier 和 git diff --check 在 2026-12-04 检查时通过。
- Windows Tauri 测试程序成功构建。原生 WebView2 已验证 Mermaid 右键菜单和实际提交给剪贴板 API 的 PNG 内容，源 Markdown 文件保持原样。

**待补验收：** 原生“另存图表为 PNG”触发了 Windows“另存为”系统对话框，Playwright 不能控制该对话框，自动脚本未观察到保存文件。浏览器下载及图片生成已验证，桌面保存对话框中的路径选择、保存结果、实际 PNG 文件内容及取消行为仍须人工或专用原生对话框测试验证。该项不能描述为已通过。

## 当前 Git 状态与提交注意事项

开始整理时，当前分支为 feat/post-release-experience，本地另有 main 分支，远程为 origin。当前分支没有配置 upstream。工作区报告 761 项待处理变更，既包含大量长期产品实现、测试、审查文档和 ADR，也包含临时文件与测试输出。不能把整个状态数直接等同于一个最新功能的改动范围。

预期纳入项目提交的内容是可维护的源码、测试、文档、ADR、构建配置及所需依赖锁文件。临时构建目录 test-results/、诊断日志 debug.log、output/ 和 tmp/ 应检查是否为临时产物，排除运行结果，不要把整套预览构建、测试报告或用户数据加入 Git。

docs/assets 当前含约 2.87 万项、约 1.34 GB 的历史审查证据文件，包括压缩追踪、原始文本、图像和导出样本。本次提交保留审查正文与 ADR，暂不打包这份大型本地产物库。若后续需要让远程审查报告的图片/输出链接可直接打开，应先按报告依赖挑选小型最终证据，并用 Git LFS 或外部归档管理大文件，避免提交重复输出。

直接合入主分支前，核实 main 是否已经包含当前分支基础提交、有无额外提交或冲突。需要保留当前工作树全部有意产品变更。提交后逐项核对 commit tree，合并到 main，再将主分支推送 origin。不要强推或覆盖远程新增历史。

## 后续工作顺序

1. 完成 Mermaid Windows 保存对话框的实际保存、PNG 字节和取消流程验收，并把证据补入 docs/。
2. 检查工作区文件清单，识别并排除 test-results/、debug.log、output/、tmp/ 等临时产物，审阅实际进入提交的产品源码、配置、测试及文档。
3. 查看 git status、当前分支与 main 的共同祖先、两侧新增提交和冲突状态。整理完整变更说明和提交内容。
4. 提交完整的预期项目变更，合并到 main，推送 origin/main，随后核对远程提交哈希。
5. 对照发布后计划、Typora 能力对标计划、最新审查及性能记录继续推进。原生窄窗、物理 IME、系统/跨应用剪贴板、Word/PDF 的跨查看器视觉，以及长文输入长尾和内存仍按各审查记录逐项核验。
