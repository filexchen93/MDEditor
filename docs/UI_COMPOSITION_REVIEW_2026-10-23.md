# 中文组合输入期间的界面按键（2026-10-23）

命令搜索、文档查找、个人词典和工作区快速打开现会识别组合输入按键，避免把
候选确认、方向键或 Esc 当作应用命令。组合完成后的普通按键仍执行原操作，
中文选区、续写和一次撤销保持。应用快捷键同时补充 `keyCode === 229` 边界保护。

## 原因与实现

原来这些输入框直接响应 Enter、方向键或 Esc；应用快捷键只检查 `isComposing`。
根据 [MDN 的 keydown 说明](https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event)，
组合边界可能出现 `isComposing` 为假的按键，229 可作为补充信号。这里保留该兼容
检查，没有将已弃用的 keyCode 用作普通快捷键匹配。

新增 `keyboard-composition.ts` 小函数，四个既有界面文件使用同一判断。输入框对
组合按键不执行应用操作，也不取消原生默认动作。应用的捕获阶段对 229 额外停止
keydown 传播：仅在外层返回仍会让 CodeMirror 后备 Ctrl+K 映射插入 Markdown，
这是第一轮修复 35/36 通过后暴露的残留问题。最终没有调用 preventDefault，
没有改动 composition/input 事件、编辑事务、文件 I/O、设置格式、Rust 源码或依赖。
此改动补全既有键盘行为，没有改变架构边界。

## 可重复对照与验证

新增三十项回归：独立文件二十二项，原 `desktop.spec.ts` 末尾追加八项快速打开
用例，复用原生适配器模拟；原文件字节完整保留为前缀。两类信号分别测试
`isComposing: true` 和 `isComposing: false, keyCode: 229`。组合事件不触发应用操作，
随后普通按键才执行一次；覆盖源码/混合模式、中文查询、选区、词典去重及文件
打开次数。编辑器中的 composing 对照显式发送 compositionstart/end，并等待两帧
完成收尾。它们是浏览器事件契约测试，不代表 Windows 实体键盘或系统输入法验收。

| 运行         | 结果                   | 实际退出码 | 说明                                      |
| ------------ | ---------------------- | ---------- | ----------------------------------------- |
| 最初筛选     | 未找到测试             | 1          | grep 错误地加了行首锚点，不能计作产品失败 |
| 初次旧版     | 1 通过、29 失败        | 1          | 一项编辑器对照缺组合生命周期，单独保留    |
| 最终旧版对照 | 2 通过、28 失败        | 1          | 补齐生命周期，仍使用已认证的旧前端        |
| 初次修复     | 35 通过、1 失败        | 1          | 229 仍落入编辑器后备 Ctrl+K 映射          |
| 最终修复     | 36 通过                | 0          | 只改应用捕获保护，测试与最终旧版对照相同  |
| 最终项目检查 | 94 文件、2846 单元通过 | 0          | 格式、构建、严格静态检查通过              |
| 完整浏览器   | 1112 通过（15.2m）     | 0          | 固定前端，独立 5177 服务，两工作进程      |

首轮筛选 argv、两版测试、三版产品源码及所有运行日志/JSON 分别保留，未覆盖
失败记录。旧版最终对照与最终绿色测试的两份测试文件 SHA-256 相同。相较阶段
0085，四个既有产品文件和追加测试文件改变，新增辅助函数与测试文件；共固定
275 项输入和 162 项前端文件。初次修复与最终修复之间只有应用入口文件变化。

最终专项与完整浏览器均无失败、跳过、重试后通过或全局错误。77 项原始产物封存，
历史证据及当前源码/构建/独立程序两项校验通过；5177 测试端口已实际绑定确认
释放，5183 预览 HTTP 200，入口 HTML 与固定清单字节相同。

默认特性 Windows Release 编译通过（约 5m54s，实际退出码 0），编译跳过前端
重建，固定字节保持一致。独立标识为 `io.github.filexchen93.mdeditor.uicomposition86`，
程序保存在 `test-results/ui-composition-2026-10-23/native-current/mdeditor.exe`。
没有生成安装包、启用 WebDriver 或替换用户安装版。

## 六张实际 Chrome 画面

以下均为已提交中文的正常操作，源码样本为 `前文 中文 后文\n\n尾段`；每张 JPEG
保存后从文件检查，无像素编辑，也没有通过浏览器工具注入组合事件。第一张只
展示旧版正常查询起点，组合误操作由上面的确定性旧版测试证明。

| 步骤 | 操作                              | 结果                               |
| ---- | --------------------------------- | ---------------------------------- |
| 1    | 旧版查询“粗体”                    | 正常查询基线，中文选区保留         |
| 2    | 新版相同查询                      | 查询与结果可读                     |
| 3    | 普通 Enter 执行                   | 只有“中文”变为粗体，编辑器取得焦点 |
| 4    | 一次撤销                          | 精确恢复原文                       |
| 5    | 查找“中文”、Enter、Esc 后输入“替” | 只替换匹配选区                     |
| 6    | 再一次撤销                        | 精确恢复原文及三行结构             |

![旧版正常查询](assets/ui-composition/screenshots/01-before-command-query.jpg)

![新版正常查询](assets/ui-composition/screenshots/02-after-command-query.jpg)

![普通回车对中文选区加粗](assets/ui-composition/screenshots/03-command-applied.jpg)

![一次撤销恢复原文](assets/ui-composition/screenshots/04-command-undo.jpg)

![查找返回后替换中文选区](assets/ui-composition/screenshots/05-find-edit.jpg)

![查找续写撤销后的最终原文](assets/ui-composition/screenshots/06-find-undo.jpg)

命令执行后的第一次即时读取曾看见事务前状态；后续观察已确认加粗提交才保存
画面，没有重复执行命令。输入、撤销后的统计也等待后续画面提交再截图。

## 原生窗口仍待验收

本轮先尝试阶段 0085 已冻结的独立程序，精确选择其返回窗口，截图全黑；刷新并
重新绑定后第二次激活仍返回 `failed to activate captured window`。仅保存已确认
空文档的只读辅助树，黑图未作为证据；没有发送编辑、剪贴板、关闭或清理输入。
这是窗口捕获/激活故障，不能据此判断桌面是否锁定，也不属于审批额度拒绝。
当前桌面会话状态仍待用户确认。

[Computer Use 技能](C:/Users/chen/.codex/plugins/cache/openai-bundled/computer-use/26.1016.61520/skills/computer-use/SKILL.md)
要求读取的 [恢复指引](C:/Users/chen/.codex/plugins/cache/openai-bundled/computer-use/26.1016.61520/docs/guidance.md:256)
规定：“Refresh the app/window selection and retry once; report the exact error if recovery fails.”
已完成刷新及一次重试，因此停止原生输入，继续独立的代码、浏览器和编译工作。
新阶段 0086 程序只完成编译，未把阶段 0085 的失败窗口尝试当作新程序交互验收。

真实候选框、实体按键、系统/跨应用剪贴板及既有 Word/PDF 后续视觉、内存和输入
长尾待办继续；整体 Typora 对标目标保持进行中。

归档及复核命令见 [证据说明](assets/ui-composition/README.md)。
