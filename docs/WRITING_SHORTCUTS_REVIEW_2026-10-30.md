# 写作格式快捷键验收（2026-10-30）

行内代码、代码块和引用已有直接快捷操作，工具栏与命令面板显示相同提示；完整快捷键查询按实际组合精确匹配。本轮验收通过，整体 Typora 对标继续。

## 键位与行为

| 功能     | Windows / Linux                  | macOS                    |
| -------- | -------------------------------- | ------------------------ |
| 行内代码 | Ctrl Shift Backquote（反引号键） | ⌘ Shift Backquote        |
| 代码块   | Ctrl Shift K                     | ⌘ Shift K                |
| 引用     | Ctrl Shift Q                     | ⌘ Option Q（界面为 Alt） |

Windows/Linux 键位参考 [Typora 官方资料](https://support.typora.io/Shortcut-Keys/)。macOS 引用采用 Command Option Q；[Apple 官方资料](https://support.apple.com/en-us/102650)将 Command Shift Q 定义为注销，因此本项目不将它提示或处理为引用。macOS 代码块保留本项目的 Command Shift K；Typora 的 Command Option C 会与本项目可配置的复制 Markdown 快捷键冲突。既有模式切换和应用快捷键保持。

新键位在编辑区域及工具栏中调用原格式按钮，沿用选区、禁用状态、格式化和历史事务。弹窗及其他输入框保持原行为；重复按键不重复格式化，组合输入及 229 边界不执行新操作。先匹配按键，再查询编辑区与弹窗资格；普通字符和方向键新增的弹窗查询为零。

完整命令查询（如 Ctrl B、Ctrl Shift K、Cmd Alt Q）比较修饰键和按键集合，避免 codeBlock 的字母 B 被 Ctrl B 的通用子串搜索误匹配。支持 Ctrl/Control、Cmd/Command/Meta/⌘、Alt/Option、空格和加号。普通中文、英文和部分查询保持原有顺序及子串搜索。

## 变更和负对照

仅修改三个既有 UI 文件，新增快捷键模块及测试。独立移除新增路由、提示和查询分支后，三个文件可逐字节重建原接受基线；351 项其他原有受检输入不变，包括全部既有测试。固定 358 项源码／配置／测试与 162 个前端产物；编辑核心、格式事务、历史、文件 I/O、Rust 和依赖均未修改。

最终同一组 63 项新增单元用例在旧实现为 21 失败、42 通过；26 项新增浏览器用例在旧构建为 20 失败、6 通过。负对照重建的全部 162 个前端产物与接受基线完全一致，并在完成后恢复候选源码。

原始失败均保留：首版三项连续输入预期漏掉既有空注释样式边界，独立用旧工具栏在三布局核对完整源码、显示和两步撤销后，仅修正新测试两处字面预期；普通按键专项发现一次额外弹窗查询，主动停止当时的完整回归并修正判断顺序；后续静态检查移除新测试的多余类型断言。另有一次验收脚本路径错误发生于门禁启动前。

Windows 原型曾通过完整验证，平台复核随后发现 Command Shift Q 的系统冲突，故保留该原型记录并重新验收修正版。原型在两项 macOS 平台模拟测试均失败；修正版在 1280px 与 420px 均通过提示、精确查询、旧组合不被处理、Option Q 的 œ 字符／KeyQ 路由及撤销检查。这是平台模拟证据，未声称实际 macOS 系统或物理键盘已验收。

## 最终验证

项目检查通过 114 个单元文件、3412 项测试，92 项相关浏览器与 1445 项完整浏览器均通过，无跳过、重试、flaky 或意外失败；默认特性 Release 构建通过。失败、停止和准备阶段没有折算为通过。

实际 Windows Release 在源码、混合和双栏各执行三种格式，共九项，核对选区、完整源码、撤销／重做、格式后真实保存及恢复原文保存。表格全部与反向局部单元格选区另两项通过，保留相邻内容和列对齐；420px 下 Ctrl B 与 Ctrl Shift K 查询结果唯一。两份语料均为 UTF-8 BOM／CRLF，每次保存直接核对完整磁盘字节；应用入口、程序与冻结输入均核对哈希。

四张画面已逐一查看：[源码代码块](assets/writing-shortcuts/images/source-code.png)、[混合行内代码](assets/writing-shortcuts/images/hybrid-inline.png)、[双栏预览](assets/writing-shortcuts/images/split-code.png)、[窄屏查询](assets/writing-shortcuts/images/narrow-key-query.png)。本轮进程及保留端口退出审计通过。最终程序 SHA-256：762e31f2bc3dfeb06b91065a0503ea9bac5cfed14de4f7566eb1916c74b1067e。

原始记录和独立历史／当前校验见[证据包](assets/writing-shortcuts/README.md)，决策见 [ADR 0107](adr/0107-writing-format-shortcuts.md)。

本轮公开 WebView 按键事件和平台模拟不等于物理键盘、系统 IME、屏幕阅读器或系统剪贴板互通。未重跑完整原生套件；既有两项系统剪贴板失败、首次大公式渲染、输入长尾、输出后续视觉及其他日常写作差距继续保留，整体目标未完成。
