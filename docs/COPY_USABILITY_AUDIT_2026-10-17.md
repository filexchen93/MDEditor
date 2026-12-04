# 显式复制操作审查（2026-10-17）

本轮检查 MDEditor 从混合选区到复制菜单、命令搜索的四步流程。沿用
ADR 0056 中用户已批准的隔离 Playwright/Chromium 替代方式；本轮检查时
IAB 不可用、浏览器列表为空。截图来自本次本地构建，没有操作个人浏览器。

对照 [Typora 官方复制说明](https://support.typora.io/Copy-and-Paste/)，本轮补充
复制为 Markdown 与复制为 HTML 代码。官方资料用于功能对照，未直接运行 Typora。

## 四步流程

1. **混合模式选择文字：正常。** 同一中文样本中，选择粗体内部的 `BC`，
   状态栏显示两个选中字。普通复制已有纯文本和语义 HTML 输出。
2. **打开“更多格式”：已补齐。** 原来菜单没有显式复制入口。现在“复制内容”
   位于菜单上部，两条命令名称、Markdown 快捷键和无选区时的行为说明可见。
3. **搜索“复制为 Markdown”：已补齐。** 原来无结果，现在命令面板返回唯一对应
   命令，显示 Ctrl/⌘+Shift+C，并支持 Enter 执行。
4. **搜索“复制为 HTML”：已补齐。** 原来无结果，现在返回“复制为 HTML 代码”。
   输出为清洗后的 HTML 源码文本。截图在搜索结果完成绘制后重新捕获并打开核对。

| 步骤             | 修复前                                                                  | 修复后                                                                 |
| ---------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1. 选区          | ![选区前](assets/clipboard-commands/before/01-selection.png)            | ![选区后](assets/clipboard-commands/after/01-selection.png)            |
| 2. 更多          | ![菜单前](assets/clipboard-commands/before/02-more.png)                 | ![菜单后](assets/clipboard-commands/after/02-more.png)                 |
| 3. Markdown 搜索 | ![Markdown 前](assets/clipboard-commands/before/03-markdown-search.png) | ![Markdown 后](assets/clipboard-commands/after/03-markdown-search.png) |
| 4. HTML 搜索     | ![HTML 前](assets/clipboard-commands/before/04-html-search.png)         | ![HTML 后](assets/clipboard-commands/after/04-html-search-ready.png)   |

以上八张画面均在本轮保存后打开检查。另检查 320×800 和 360×800 的菜单：
复制命令与说明可读，较低位置的其他命令位于菜单内部滚动区域，没有横向溢出。

## 行为与边界

隔离浏览器使用标准剪贴板 API 的模拟实现核对输出：该选区的 Markdown 是
`**BC**`，HTML 代码是 `<p><strong>BC</strong></p>`；普通复制仍是纯文本 `BC`
及相同语义 HTML，切回源码逐字一致。这是内容及界面证据，不是系统剪贴板证据。

源码模式保留选中源码；混合模式保留选区样式、链接和结构语义。无选区复制当前行，
表格预览中复制当前单元格，矩形选区生成独立 GFM 表格。只读文档允许复制。
空目标不覆盖剪贴板，写入失败保留源文和选区，复制不创建撤销步骤。
完整契约与体积限制见 [ADR 0070](adr/0070-explicit-clipboard-copy.md)。

## 验收状态

格式、构建、lint 及 **84 文件、2635 项单元测试通过**。复制专项浏览器
13 项及既有只读流程专项通过。**919 项完整浏览器通过（10.2 分钟）**。完整桌面共 99 项，**97 项通过、2 项失败**，总运行 13 分 16 秒；两项失败均包含系统剪贴板匹配检查，未记为通过。

桌面专项中，真实 WebView 的原生 `navigator.clipboard.writeText` 返回成功，
但独立 PowerShell 读取失败；Win32 无内容诊断确认 `OpenClipboard` 返回
`ERROR_ACCESS_DENIED`。WebView 的读取权限为 `prompt`，未自动授予。
因此系统剪贴板内容匹配与跨应用互操作尚未通过，不能用模拟输出替代这一结论。
已保留初始失败日志与权限诊断。物理 IME、屏幕阅读器、RTF、默认复制偏好及
其他平台行为继续待验证；本轮不宣称完整 Typora 对标完成。

完整桌面复制用例完成源文、焦点、中文/emoji 续写、撤销及 axe 检查后，才对收集的
四次系统匹配失败作最终断言。只读用例也完成磁盘字节核对与关闭标签后再抛出错误。
没有删除、跳过或放宽系统断言。实际 Pandoc 默认/参考模板与原生 PDF 流程均执行。
下图是已打开检查的真实桌面现场，显示保留的两字选区及复制成功通知，不能单凭通知
证明系统内容匹配。

![真实桌面复制](assets/clipboard-commands/after/copy-commands-native-full.png)

[本轮证据目录](assets/clipboard-commands/README.md)保存固定构建、完整日志、
界面断言与无内容权限诊断；所有结论按已通过和未验证分别记录。
