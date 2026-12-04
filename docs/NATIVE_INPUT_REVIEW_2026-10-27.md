# 原生窗口与恢复验收（2026-10-27）

本次恢复后，本地校验命令已正常执行。代码语言阶段的历史证据、当前源码、
前端资源和独立程序均通过复核。原生窗口已能唯一定位，但激活失败，原生
视觉、系统输入和物理 IME 仍未验收。整体 Typora 对标继续。

## 已完成结果的复核

2970 项单元、64 项浏览器专项、1175 项完整浏览器和默认特性独立 Release
均有 10 月 26 日的实际退出 0 记录。10 月 27 日再次运行历史证据与当前构建
两项校验，280 项输入、162 项前端文件和独立程序与已通过版本一致；浏览器
记录无失败、跳过、重试后通过或全局错误。没有重跑未变化的整套测试。

程序为代码语言阶段的独立产物：

```text
test-results/code-language-2026-10-26/native-current/mdeditor.exe
SHA-256: 397a4be6f59f935d810b7ad8552f56c37d170d257d1c2a97c66a650696abb191
```

完整功能和 Chrome 操作结果见[代码语言审查](CODE_LANGUAGE_REVIEW_2026-10-27.md)。
本记录补充其封存后的原生尝试，不改写阶段 0091 的历史产物或运行日期。

## 本轮原生观察

使用 Computer Use 的 `@oai/sky`，先列出应用和窗口，再从实际返回的候选绑定。
新会话最初没有运行中的 MDEditor。直接传可执行文件路径启动后，窗口清单
只出现安装版路径，目标计数为零；未绑定或操作该安装版窗口。

随后使用文档支持的完整 `process:` 路径标识启动，清单返回且仅返回一个
目标产物窗口，ID 为 `132590`。这证明本次可以唯一定位目标进程；不能据此
推断前一种启动形式为何只返回安装版。

目标窗口返回了完整可访问性树，标题为 MDEditor，页面为 `tauri.localhost`，
空白文档无修改。截图为黑图，未保留截图载荷，因此没有可交付的原生视觉
截图，也没有将可访问性树当作视觉通过的依据。

首次激活失败后，刷新窗口清单、重新绑定同一个唯一目标，只恢复重试一次。
两次均返回相同错误：

```text
Error: failed to activate captured window
```

没有发送编辑输入，没有使用猜测的句柄，没有关闭其他窗口或更改系统设置。
黑图和激活错误不足以判断桌面是否锁定，也不能认定为编辑器代码缺陷。

[Computer Use 技能](C:/Users/chen/.codex/plugins/cache/openai-bundled/computer-use/26.1016.62342/skills/computer-use/SKILL.md)
引用的[恢复规则](C:/Users/chen/.codex/plugins/cache/openai-bundled/computer-use/26.1016.62342/docs/guidance.md)
要求：“Refresh the app/window selection and retry once”。本轮已完成这一次
恢复重试；已询问用户桌面是否解锁及目标窗口能否手动激活，等待实际桌面
状态变化后再继续依赖它的原生操作。额度恢复不代表桌面状态已确认。

## 证据与边界

[证据清单](assets/native-input-2026-10-27/evidence.json)保存五项原始文件的
大小和 SHA-256：原生尝试记录、恢复核对结果、两项校验日志、核对脚本。
原始文件使用 `.txt` 后缀按字节封存；其时间和错误未改写。可执行：

```shell
node docs/assets/native-input-2026-10-27/verify-evidence.mjs
node docs/assets/code-language/verify-evidence.mjs
node docs/assets/code-language/verify-fixed-build.mjs
```

第一项只核对本次归档和结论的一致性；后两项分别验证已有功能证据及当前
固定文件。它们不能替代尚未执行的原生编辑、系统剪贴板、跨应用复制或
物理输入法验收。本次没有修改产品源码、安装用户程序或发布 0.2.0；输入
P95、峰值内存、输出后续页与跨查看器视觉等既有范围继续保留。
