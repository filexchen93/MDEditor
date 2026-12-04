# 删除线快捷键与 macOS 修饰键验收（2026-10-30）

删除线支持直接键位，工具栏与命令面板显示一致提示。macOS 完整快捷键查询区分 Control 和 Command，分别找到删除线与行内代码。本轮验收通过，整体 Typora 对标继续。

## 行为和对标

| 功能             | Windows / Linux      | macOS                               |
| ---------------- | -------------------- | ----------------------------------- |
| 删除线           | Alt Shift 5          | Control Shift Backquote（反引号键） |
| 行内代码（保持） | Ctrl Shift Backquote | Command Shift Backquote             |

删除线组合参考 [Typora 官方快捷键资料](https://support.typora.io/Shortcut-Keys/)。在 macOS 上 Control 与 Command 是不同修饰键：Ctrl Shift Backquote 查询只返回删除线，Cmd／Command／Meta／⌘ Shift Backquote 只返回行内代码。界面的 Ctrl/⌘ 仍表示当前平台的主修饰键，非 Apple 平台保留原有 Ctrl／Command 查询别名约定；普通文字、部分查询、顺序、禁用状态和回调保持。

新键位沿用阶段 115 的编辑区／工具栏路由，通过已有删除线按钮执行原格式事务，支持选区、三布局、表格全部与局部单元格选区、撤销重做；重复、组合输入、229 边界和弹窗隔离继续受保护。物理 Digit5／Backquote 定位同时处理移位字符和 Dead 键值。未添加新的正文解析、序列化或文件 I/O 路径。

## 证据和变更边界

三个既有 UI 文件分别增加平台键位、同步提示和 macOS 修饰键区分；独立移除这些明确新增分支后，可逐字节重建接受基线。355 项其他原有受检输入和全部既有测试不变。固定 360 项源码／配置／测试、162 个前端产物和默认 Release 程序。

新增 19 项单元用例在旧实现为 13 失败、6 通过；15 项新增浏览器场景在原接受构建为 12 失败、3 通过。旧构建 162 项前端哈希与接受基线全部一致，两个最终新增测试文件字节与负对照一致；没有修改旧断言或放宽阈值。候选 41 项浏览器专项（含阶段 115 的全部 26 项）通过。

最终项目检查通过 115 个单元文件、3431 项测试，107 项相关浏览器与 1460 项完整浏览器全部通过，无跳过、重试、flaky 或意外失败。默认特性 Release 构建通过。

实际 Windows Release 在源码、混合、双栏分别执行行内代码、代码块、引用及删除线，共十二项；每项核对完整源码、选区、格式后磁盘字节、撤销／重做与恢复原文保存。表格全部／反向局部选区删除线另两项通过，邻列和对齐保持。两份语料为 UTF-8 BOM／CRLF，每次保存直接核对完整磁盘字节。420px 命令查询唯一，入口、程序与冻结源文件哈希一致，本轮测试进程与端口退出审计通过。

四张原生画面已逐张查看：[源码删除线](assets/strike-shortcuts/images/source-strike.png)、[混合编辑](assets/strike-shortcuts/images/hybrid-strike.png)、[双栏预览](assets/strike-shortcuts/images/split-strike.png)、[窄屏精确查询](assets/strike-shortcuts/images/narrow-key-query.png)。程序 SHA-256：6c7c296badc27d07a0be2ffe4913ed44028729460eed26c3048339153fe68e71。

原始日志、源码重建和独立历史／当前校验见[证据包](assets/strike-shortcuts/README.md)及 [ADR 0108](adr/0108-platform-strike-shortcuts.md)。

macOS 操作和宽窄界面为平台模拟；实际 Windows WebView 按键事件不等于物理键盘、系统 IME、屏幕阅读器或跨应用剪贴板互通。既有两项系统剪贴板失败未关闭；首次大公式、输入长尾、后续输出视觉及其他编辑／工具栏差距继续待办，整体目标未完成。
