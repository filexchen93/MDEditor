# 命令搜索连续键盘操作审查（2026-10-29）

命令面板现在可在上下选择结果后继续输入或修改搜索，Enter 执行当前选中项，Esc 首次即可关闭并回到编辑区。首个可用结果默认选中，上下键循环跳过禁用项；查询变化重新选择首个可用项，无结果或全部禁用时不执行。文档原文、选区和撤销沿用既有编辑事务。

## 问题与改动

旧构建中，搜索“格式”再按 ↓ 会将 DOM 焦点移至“粗体”结果，继续输入不能修改查询。搜索框原生的 Escape 行为也可能先清空文字，与底部“Esc 关闭”提示不符。相同最终测试在旧固定构建出现 14 个预期失败，其中包含新候选状态／组合框语义的前置断言，并不代表 14 个独立产品缺陷。

生产修改仅 `packages/ui/src/command-palette.tsx` 和 `packages/ui/src/styles.css`：搜索框采用 combobox，控制 listbox 和 option；焦点始终留在输入框，通过活动后代和选中状态表达候选。当前项自动滚入可见区域，两种主题均有背景／轮廓反馈。鼠标仍能点击候选，禁用命令仍可见；普通文字编辑键和带修饰键的方向键不被导航逻辑接管。组合输入及 keyCode 229 检查在导航、执行和退出之前。

这些选择参考 [W3C 组合框键盘说明](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)。本轮不是同版本 Typora 的实机对照，也不以自动化语义检查替代读屏器实测。

![旧构建按下方向键后结果获得焦点](assets/command-search/runs/before-final-artifacts/command-palette-navigation-3e7f6-d-preserves-selection-in-源码-chromium/after-arrow.png)

![新构建搜索框保持焦点且当前斜体命令选中](assets/command-search/runs/focused-final-artifacts/command-palette-navigation-3e7f6-d-preserves-selection-in-源码-chromium/after-arrow.png)

上图为同一输入和视口。新版默认首项已选中，按 ↓ 后选择下一项“斜体”；输入框仍有焦点，可直接继续搜索。源码与混合模式两张新图均已打开检查，选中结果与输入焦点一致；原文和选区以运行断言核对。

| 360px 布局 | 图像                                                                                                                                                   | 检查                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| 浅色       | [当前候选](assets/command-search/runs/focused-final-artifacts/command-palette-navigation-eba0e-le-at-narrow-width-in-paper-chromium/palette-paper.png) | 末项已滚入视野，输入框与关闭按钮保持可见 |
| 深色       | [当前候选](assets/command-search/runs/focused-final-artifacts/command-palette-navigation-fdcf2-ble-at-narrow-width-in-dark-chromium/palette-dark.png)  | 当前项轮廓与背景可见，未撑出视口         |

两张窄屏图已分别打开检查。该视觉结论只覆盖所示视口和主题，不宣称全套无障碍合规。

## 验收与保真

新增 14 项流程覆盖源码／混合模式的继续搜索、当前候选执行、循环及跳过禁用项、空结果、首次 Esc 关闭、中文与 emoji 保留、格式后的单次撤销、组合／229 按键和窄屏可见性。最终同一测试文件的旧构建对照与新版输入哈希一致。

完整项目检查通过：106 文件／3,225 单元；74 专项和 1,341 完整浏览器测试全部通过，无跳过、重试或意外失败。默认特性 Release 构建通过，340 项选定源码／配置／测试与 162 前端产物固定。Release SHA-256 为 `724ed3d4da5fd06a89b51469f5c13bf13fbbee205ccc3bfe9786eab2e818e231`。

16 个原有测试文件同步了 52 处角色定位；此前“结果按钮有 DOM 焦点”的断言改为“输入框有焦点且结果被选中”。完整 token 比较确认仅这些定位与加强后的焦点断言改变，其他源文、撤销、安全和可用性断言保留。没有修改旧图像基线或放宽阈值。

初次测试把“列表”查询的可用项误计为三项，实际分组名称也匹配“引用”，已在最终正反对照前修正为四项。首次专项为 73 通过／1 失败，原因是历史测试的简写名称属性遗漏角色迁移；补齐一处 option 定位后，最终全部质量检查与专项重新通过。两次准备／定位失败及原始产物保留，不当作产品回归或通过结果。

完整浏览器之后，实际默认 Release WebView 专项验证两种模式：方向键后仍能输入查询、实际执行粗体或斜体、撤销恢复精确原文及“中文”选区；非空搜索首次 Esc 关闭并恢复编辑焦点。任务文件磁盘哈希保持，加载入口资源与固定前端哈希相同。键盘由 CDP 驱动，不能据此宣称物理键盘、真实系统 IME 或 OS 剪贴板已验收。

实际 WebView 的[源码模式](assets/command-search/runs/native/source-active.png)和[混合模式](assets/command-search/runs/native/hybrid-active.png)截图均已打开检查：搜索框保持焦点，粗体或斜体候选可见，中文选区保留；实际执行及撤销以对应原文断言核对。

## 证据与后续

见 [ADR 0097](adr/0097-editable-command-search-navigation.md) 与 [证据包](assets/command-search/README.md)。保留两版测试准备、最终正反对照、首次与最终门禁、角色迁移证明、原文与源文件快照、截图、默认 Release／WebView 记录和进程审计。程序、WebView 数据目录与成批浏览器产物留在本地任务目录；最终任务进程和 9394／5184 监听已退出。

整体 Typora 对标保持进行中。真实系统 IME、读屏器、跨应用剪贴板、输出后续视觉和长尾／内存仍需独立验收；历史完整原生门禁的两项系统剪贴板失败没有被本轮专项替代。
