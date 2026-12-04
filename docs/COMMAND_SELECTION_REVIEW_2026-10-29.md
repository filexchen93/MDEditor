# 命令面板状态变化与选择保持验收

2026-10-29，Stage107 已验收；整体 Typora 对标目标继续。

## 行为变化

命令面板打开后，后台保存完成可能让更靠前的命令变为可用。旧版本会把默认选中项从“查找 / 替换”切换成“编辑：复制为 Markdown”。外部打开只读文档也可能使已选“文件：保存”失效，随后选中另一条文件命令。回车使用的是变化后的选择。

现在在打开面板、修改搜索词时确定选中命令的 ID，后续状态更新保持该 ID。原命令变为不可用时清除活动选项，回车保持面板打开，并显示“命令状态已变化，请用 ↑ ↓ 或修改搜索词重新选择”。向下从第一条可用项开始，向上从最后一条开始；修改搜索词重新选择第一条可用项。原有方向键循环、跳过禁用项、组合输入保护和点击执行保持。

产品改动仅在 [command-palette.tsx](../packages/ui/src/command-palette.tsx)。[desktop.spec.ts](../tests/e2e/desktop.spec.ts) 增加六项回归；全部已有辅助函数和测试正文逐字节不变，面板执行函数也逐字节不变。命令定义、禁用条件、编辑事务、文档编码和文件操作没有改动。

## 验证结果

| 验证                         | 结果                                                  |
| ---------------------------- | ----------------------------------------------------- |
| 相同六项新测试运行旧冻结构建 | 1 通过、5 个预期回归失败                              |
| pnpm check                   | 格式、构建、静态检查；107 个文件、3273 项单元测试通过 |
| 新增场景                     | 6 通过                                                |
| 原有专项                     | 113 通过                                              |
| 完整浏览器回归               | 1354 通过，零跳过、重试或异常                         |
| 默认 Release                 | 通过，无测试功能开关                                  |
| 实际桌面 WebView             | 模拟原生外部打开事件、主动重新选择两个场景通过        |

旧构建的五项失败发生在选中项身份或活动后代断言。新测试通过公共操作开启面板；保存延迟只包裹测试原有适配器的 IPC，未增加产品测试接口。只读变化由原有外部打开事件和真实文档解码路径触发。

实际桌面验收通过启动参数打开并授权两份测试文件，使用标签中程序实际签发的规范路径调用原生读取接口，再通过原生 core event IPC 模拟外部打开事件。面板原选“保存”失效后没有替代选项，Enter 未执行；Up、Down 和搜索词编辑均能主动恢复选择。公开复制路径读出的裸 CR、中文和 emoji 与原文一致，两份测试文件的磁盘哈希保持。浏览器截图及两个实际 WebView 截图已目视检查，提示清晰可见。

![浏览器中的选项失效状态](assets/command-selection/images/browser-selection-unavailable.png)

![实际桌面状态变化](assets/command-selection/images/native-selection-unavailable.png)

![实际桌面主动重新选择](assets/command-selection/images/native-selection-recovered.png)

## 构建与证据

每阶段前后核对 343 个源代码／配置／测试和 162 个前端文件的哈希。最终 Release SHA-256：de80a51082433f93f7340ac0b1dc3a8e53ff333642c16d9c0604032ccb35fe50。

实际加载入口：/assets/index-DnMxnJ3r.js，SHA-256：201c4b2f14bbf55639136e4123006400215db916abdfe2459eb104fce5d9deba。

本地完整记录位于 test-results/command-selection-stage107，Release 副本为 test-results/command-selection-stage107/release-current/mdeditor.exe。[归档说明](assets/command-selection/README.md) 包含原始日志、结果、修改前后文件、测试程序和截图；历史及当前状态可分别运行 verify.mjs 与 verify.mjs --current 独立验证。可执行文件、WebView 缓存与批量浏览器产物留在本地。任务进程和端口已核对清理。

首次脚本错误假设单实例转发，第二个窗口未退出；核对任务进程路径后终止该测试窗口，失败报告保留。第二次脚本使用普通路径调用已授权读取接口，被现有权限校验拒绝；第三次改用标签中程序签发的规范路径后通过。原始脚本、日志及失败报告均保留，权限检查没有修改。

本轮不覆盖操作系统原生拖放或多实例文件转发。CDP 键盘和合成 DataTransfer 不代表物理 IME、读屏器或操作系统跨应用剪贴板验收。此前完整原生套件的剪贴板问题未由本轮重新验证。见 [ADR 0099](adr/0099-preserve-command-selection-through-state-updates.md)。
