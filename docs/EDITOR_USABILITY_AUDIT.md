# 编辑易用性审查与实施

日期：2026-10-02。范围：现有桌面编辑器的工具栏、段落/文字格式、选区、键盘和表格内操作；目标是减少写作中寻找命令、判断格式、重新定位光标的负担。

## 2026-10-12：跨容器结构端点与右侧身份

![引用外代码与右侧已勾选任务中的代码各自保留](assets/cross-container/cross-container-task.png)

![共同外层引用保留，右侧代码仍在第二级引用中](assets/cross-container/cross-container-quotes.png)

![引用外正文与引用内表格各自保留，右列仍右对齐](assets/cross-container/cross-container-table.png)

三张最终浏览器图已逐张检查、原样复制且哈希一致。根代码保留 js / ABXQ，任务中的剩余代码保留 py / GH 和一个已勾选控件；两级引用显示独立边线，表格保留空表头/未选 GH 与原列对齐。空任务段落承载原勾选身份，不将任务标记放进代码正文。源码、角色/样式、复制载荷、真实文末光标及撤销由独立断言核对。

最终同一资源的新增 47 项及完整 Chromium 590 项通过。两级下划线标题的原始标题线、跨任务公式粘贴的任务数量、混合代码/表格光标的 `mixed` 格式反馈另有实际操作验证。范围见 [ADR 0044](adr/0044-cross-container-structural-boundaries.md)，最终桌面进度及早期失败见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。图片不证明物理键盘、OS IME 或完整读屏体验。

![桌面引用外代码与已勾选任务中的剩余代码](assets/cross-container/cross-container-task-native.png)

![桌面共同引用祖先及右侧更深层的代码](assets/cross-container/cross-container-quotes-native.png)

![桌面引用外正文与引用内表格的独立身份](assets/cross-container/cross-container-table-native.png)

三张最终桌面图逐张检查、原样复制且哈希一致；代码语言/保留正文、任务勾选、逐级引用线和表格右对齐与浏览器保持。完整 Edge 154 WebView 64 项及同一二进制的两阶段新进程恢复通过。桌面沿用完整流程中的大字号、侧栏和专注模式，非活动内容较淡。实际源码、文末光标/复制载荷、控件角色和格式反馈都有断言，图片不代替真实系统 IME 或物理键盘验证。

## 2026-10-12：嵌套原始块与正文的跨块编辑

![跨正文编辑后，列表内引用的代码保留两行字面内容](assets/nested-structural/nested-structural-code.png)

![跨正文编辑后，列表内引用的公式仍完整预览](assets/nested-structural/nested-structural-math.png)

![两级引用中的表格保留表头、列对齐和单元格粗体换行](assets/nested-structural/nested-structural-table.png)

三张最终浏览器图片逐张打开核对、原样复制且哈希一致。代码显示 ABX / YQ，公式显示保留的 ABXYQ，表格显示粗体 ABX / Y 并保持右列对齐；未选 GH、before、tail 和各级引用线保留。精确 Markdown、复制范围、后续输入和撤销由独立断言核对。截图前确认真实文末光标与选区统计同步，避免将统计更新前的画面计入最终展示。

最终完整 Chromium 543 项通过，同一资源补充截图同步检查后全部 53 条新流程再次通过。任务首段公式保留勾选及后续正文的斜体，表格/代码同时换行保持各自规则。范围见 [ADR 0043](adr/0043-nested-structural-selection-endpoints.md)，日志与最终桌面进度见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。这些图片不证明物理键盘、OS IME 或完整读屏体验。

![桌面列表内引用的代码跨块编辑结果](assets/nested-structural/nested-structural-code-native.png)

![桌面列表内引用的公式跨块编辑结果](assets/nested-structural/nested-structural-math-native.png)

![桌面两级引用中的表格保留格式和对齐](assets/nested-structural/nested-structural-table-native.png)

三张最终桌面图片逐张检查、原样复制且哈希一致，代码、公式和表格内容与浏览器保持。完整 Edge 154 WebView 60 项通过，同一二进制的两个新进程恢复阶段各一项通过；文末光标、复制载荷和 DOM/统计状态有实际证明。桌面图沿用完整流程中的大字号、侧栏和专注模式，因此非活动正文较淡。驱动修饰键及旧用例提前聚焦的失败和修正另行保留在实施记录，未改动生产光标逻辑或放宽结果断言。

## 2026-10-12：嵌套公式和图表的预览与源码衔接

![列表内引用显示完整公式](assets/nested-complex/quote-in-list-formula.png)

![两级引用内显示完整公式](assets/nested-complex/nested-quote-formula.png)

![列表内引用的图表保留全部三个节点](assets/nested-complex/quote-in-list-diagram.png)

![两级引用的图表保留全部三个节点](assets/nested-complex/nested-quote-diagram.png)

四张浏览器图片逐张打开、原样复制并核对哈希。公式显示完整的 `x² + y² = z²`，图表包含“开始 / 中间 / 完成”及两条连线；卡片和 before / after 正文留在原容器，各级引用线保持。内容与原始范围由独立精确断言核对，不从画面反推源码。激活控件后输入落在首行正文，任务首段公式保留勾选控件，公式不被粗体命令改写，撤销恢复规范 Markdown。

同一冻结前端完整 Chromium 488 项通过，追加异步光标两项通过，随后全部 25 项新流程另行通过。截图中的可疑光标残影另加证明：较高的三节点图表和公式渲染完成后，当前行复制为 `End`，DOM 主光标位于该行末尾，绘制光标上下坐标落在实际行内；输入 `Q` 仍在文末并可撤销。保存了真实证明，没有修改生产光标逻辑，也没有注入 EditorState。范围见 [ADR 0042](adr/0042-nested-formula-and-diagram-previews.md)，验收与失败记录见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。桌面完整验收通过；跨 Markdown 块拆分的数学体、超长公式和真实系统 IME 继续推进。

![桌面两级引用内的完整公式](assets/nested-complex/nested-quote-formula-native.png)

![桌面列表内引用的完整公式](assets/nested-complex/quote-in-list-formula-native.png)

![桌面两级引用的完整图表](assets/nested-complex/nested-quote-diagram-native.png)

![桌面列表内引用的完整图表](assets/nested-complex/quote-in-list-diagram-native.png)

四张最终桌面图已逐张核对、原样复制且哈希一致，内容与浏览器保持，代码容器对应的引用边线和内容起点保留。完整 Edge 154 WebView 56 项及同一二进制的两阶段重启恢复通过。活动文档选择器修正后，任务控件数量仍严格为一个，没有将隐藏文档的缓存计入。八张图片不作为物理键盘、OS IME 或完整读屏结论。

## 2026-10-12：嵌套代码正文的多行编辑

![列表内引用的代码新增行保留容器与字面内容](assets/nested-literal/quote-in-list-body.png)

![两级引用的代码新增行保持层级](assets/nested-literal/nested-quote-body.png)

两张最终浏览器图片已逐张打开、原样复制并核对哈希。多行输入后，before / after 正文与代码卡片留在原容器，引用线保持各自层级；新增的 `> literal` 仍在代码正文，原始空格与 Tab 通过精确源码和复制载荷核对。最终 35 条新增浏览器流程及完整 465 条 Chromium 流程通过，覆盖选区删除/换行、系统粘贴、后续输入、独立正文选区和分步撤销。三阶段模式切换诊断保留真实模型复制载荷及 DOM 选区，不直接重建编辑器状态。契约见 [ADR 0041](adr/0041-nested-literal-body-editing.md)，完整验收和失败记录见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

![桌面列表内引用中保留粘贴的反引号正文](assets/nested-literal/quote-in-list-native.png)

![桌面两级引用中加长围栏而保留代码正文](assets/nested-literal/nested-quote-native.png)

两张最终桌面图片逐张检查、原样复制且哈希相同；两个层级布局保持各自引用线与内容缩进，三个反引号位于代码卡片内。精确源码确认外层围栏增长到四个，代码内容没有被提前结束。最终完整 Edge 154 WebView 54 项及同一二进制的两阶段重启恢复通过；最终完整 Chromium 465 项和单元 1021 项通过。公式的链接形状和单个标点有真实输入/撤销验证，四种 Markdown 标记、选区及空光标有独立核心回归。

本批公式验证限于可完整识别的多行公式正文编辑；图片展示代码正文，不作为公式/图表嵌套预览已经适配的证据。真实系统 IME、跨正文至嵌套原始块的端点及复杂合并继续推进。

## 2026-10-12：嵌套表格与容器呈现

![列表内引用的代码和表格保持同一内容缩进](assets/container-layout/quote-in-list-paper.png)

![两级引用分别显示边线](assets/container-layout/nested-quote-paper.png)

![深色下的列表内引用与直接编辑表格](assets/container-layout/quote-in-list-dark.png)

![深色下的两级引用与代码、表格](assets/container-layout/nested-quote-dark.png)

四张最终构建图片已逐张打开、原样复制并核对哈希。代码卡片、表格左边和 before / middle / after 正文对齐；列表圆点保持在外围，嵌套引用显示两条独立边线。引用线延伸到代码的顶底边框，上一批全栏卡片、断开的边线和不完整的续段缩进已在这组画面中补齐。表格显示真正的 H / N 表头和 A / B 两行，没有把 `>` 当作额外单元格；行列、源码与前后续写入口可见。

实际坐标断言核对内容起点、每层边线数量、横向位置及纵向覆盖，截图用于布局核对。直接单元格编辑、Tab 增行、插列、导航、鼠标/键盘任务勾选、结构前缀编辑、代码点击输入与撤销有实际浏览器流程；源码与规范复制载荷均精确保留。代码提取的独立单元保持空格/Tab，Windows Clipboard API 的 CRLF 仅作为传输换行归一化，没有折叠或删减内容空白。范围见 [ADR 0040](adr/0040-nested-tables-and-container-presentation.md)，最终验收及失败诊断见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。截图和坐标不证明真实系统 IME 或完整读屏支持。

![最终桌面列表内引用的代码与直接编辑表格](assets/container-layout/container-layout-quote-native.png)

![最终桌面两级引用的连续边线和对齐内容](assets/container-layout/container-layout-nested-native.png)

两张最终桌面图片逐张检查、原样复制且哈希一致；代码、表格和正文的起点与各级边线保持。完整 Edge 154 WebView 52 项通过，包含七种容器的表格操作、独立事件、代码光标输入和源码/撤销；两阶段新进程恢复通过。操作驱动未发送下拉框事件的失败与诊断单独记录，完整 change 事件后的精确断言保留，不把合成事件当作真实 OS 输入法或完整辅助技术验收。

## 2026-10-12：容器内块粘贴的当前画面

![列表内引用中粘贴代码后继续正文](assets/container-paste/quote-block-paste.png)

![引用内有序项中粘贴代码后继续正文](assets/container-paste/list-block-paste.png)

两张本批冻结构建的 Chromium 图片已逐张打开检查，原样复制并核对哈希。上段链接显示 AB，下段为普通输入 Q 后接原链接 CD；代码显示语言 js 和 `const z = 1;`，没有把 Q 接到结束围栏或链接内。画面中仍有明确的视觉缺口：代码卡片使用整栏宽度，引用边线在卡片处断开，后续段落没有完整表达列表缩进。这些图片不能证明嵌套呈现已对标完成；多级引用边线和嵌套代码的连续缩进是后续修正项。

源码、独立 Markdown 容器/标题/链接、主光标、继续输入和两次撤销由运行断言核对，不能从截图推断。源码模式原始纯文本与混合模式富文本转换分开验证；混合预览沿用远程 Markdown 图片显示，源码粘贴不会转换并请求富文本图片。精确行为见 [ADR 0039](adr/0039-container-block-paste.md)，验收进度及早期差异见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

![最终桌面中列表内引用的代码粘贴](assets/container-paste/container-quote-paste-native.png)

![最终桌面中引用内有序项的代码粘贴](assets/container-paste/container-list-paste-native.png)

两张最终 Edge 154 WebView 图片也逐张打开、原样复制并核对哈希，代码语言/内容与两侧链接显示与浏览器一致，Q 保持普通文字。完整桌面 50 项通过；第一次富表格失败源于混合 DOM 辅助读取漏掉 widget 前缀，改用源码模式的完整文档核对后，原精确断言通过。桌面事件验证处理器，不等同于 OS 剪贴板或真实系统 IME；完整证据和验证边界保留于实施记录。

## 审查依据与用户目标

本次先捕获当前界面，再检查编辑事务和实际操作。应用浏览器连接不可用，截图来自项目本机 Chromium QA，保留实际 PNG 并逐张打开检查；未使用此前的发布截图。这里没有以静态截图证明输入法或读屏支持。

用户希望从能阅读 Markdown 进步到能流畅编辑。Typora 的官方资料提供六级标题、正文等快捷键与即时编辑行为的参照：[快捷键](https://support.typora.io/Shortcut-Keys/)、[快速开始](https://support.typora.io/Quick-Start/)。本次采用其低摩擦的写作原则，保持本项目已有的纸张主题和 Markdown 文档模型。

## 界面与操作证据

1. **1280 px 下寻找命令**：原工具栏将标题、文字、列表、插入操作连续排列，所有按钮视觉权重接近，H3 出现在行尾，且没有正文和 H4–H6 入口。已有文字标签有利于理解功能。

   ![原宽屏工具栏](assets/toolbar-audit/before-wide.png)

2. **打开更多格式**：数学块、分页、专注/打字机和表格结构混在一个面板；写作视图与内容修改缺少区分。原生 details、关闭行为和只读禁用是可复用的基础。

   ![原更多格式面板](assets/toolbar-audit/before-menu.png)

3. **540 px 下切换标题/列表**：工具随宽度移入更多菜单，常用命令的位置变化。此前所有标题都是独立按钮，不能快速查看或切换当前级别。

   ![原窄屏工具栏](assets/toolbar-audit/before-narrow.png)

4. **执行段落格式后继续输入**：原事务选中整行，光标操作会变成替换整行；原空行上的标题、引用及普通列表命令不能直接开始写作。此项由原事务代码与新增内容/选区回归核对，不由截图推断。

5. **对标题/列表整体应用文字格式**：源码选区包含结构标记，原来可能把 `#` 和列表符号包进粗体，改变段落形状。表格骨架和跨块格式也需要保留。

6. **在单元格中使用应用快捷键**：单元格处理自己的键盘事件，阻断了顶层的新建/保存/命令面板。已改为先识别应用快捷键，保留单元格的文本与导航处理；组合输入事件仍不作为快捷键处理。

## 实施结果

- 固定的正文/标题入口：显示当前位置的级别或混合段落，提供正文与六级标题，菜单显示快捷键；`Ctrl/⌘+0–6` 在编辑区调用相同事务。
- 文字、段落/列表、插入、写作视图区分组织；窄屏保留标题入口，剩余命令进入有标签的更多菜单，每个格式命令只出现一次。
- 粗体、斜体、删除线、行内代码、链接及块格式按 Markdown 选区显示活动或混合状态；表格单元格、切换标签及重新加载同一文档同步反馈。编辑器重建后重新绑定大纲、统计和格式监听。
- 段落格式只改前缀，保留光标、局部选区及反向选区。空行可直接开始标题、引用、有序/无序列表；格式内的光标可取消粗体或行内代码，不插入占位文本。
- 对块选区应用文字格式时，保留标题/列表符号、表格管道与分隔行、空段落和围栏代码；嵌套文字格式保持完整边界。
- 工具栏使用一个 Tab 入口，左右键/Home/End 在主工具间移动；菜单支持上下键/Home/End 和 Esc 返回入口。宽度变化收起正在聚焦的按钮时，焦点移到更多入口。
- 按钮增加到至少 32 px 高；活动状态同时有语义、底色和边线；浅色活动菜单的快捷键颜色已修正。桌面与窄屏布局沿用原主题。

![新工具栏](assets/toolbar-audit/after-wide.png)

![分组菜单](assets/toolbar-audit/after-menu.png)

![窄屏标题菜单](assets/toolbar-audit/after-heading-narrow.png)

![标题与粗体状态同时显示，结构保留](assets/toolbar-audit/after-context.png)

## 无障碍与验证边界

本次检查键盘导航、可达性、尺寸和活动状态的语义，并用 axe 检查工具栏。它们不代表完整 WCAG 认证或真实读屏验收。OS 输入法、跨应用剪贴板与不同系统的辅助技术需要独立证据。

格式反馈读取规范 Markdown 的语法树，不从 HTML 反推。长选区的反馈分析有长度和行数上限，超出时采用混合状态，避免扫描大文档阻塞输入；这不等同于逐字符确认整份大选区的格式。

2026-10-02 工具栏批次的最终格式、构建、lint 与 258 项单元测试通过，完整 Chromium 流程 183 项通过，最终桌面构建的真实 WebView 流程 21 项通过。新增回归覆盖中文/emoji、正文及六级标题、光标和撤销、结构与嵌套格式、活动/混合状态、320–1280 px 布局、菜单键盘、主题对比度、表格内应用快捷键与文档重载。原生活动状态和继续输入的截图已单独打开检查。具体日志、早期失败与修复、仍存在的控制台通知警告见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

## 2026-10-10：链接与表格操作

链接入口现在打开文字与地址编辑，保留未改动的富文本样式和标题说明，并通过明确的按钮移除链接。Ctrl/⌘+K、命令面板与工具栏一致，支持表格单元格；错误地址留在对话框内提示，取消恢复原选区。共享定义保持原有作用范围，修改地址只影响当前使用。整行标题/列表中的结构标记保留；不生成跨已有链接或代码的嵌套语法。

表格插入提供行列输入、常用尺寸、表头说明和有上限的预览，插入完整块之后并保留原文。插入后直接输入、Tab 导航和撤销共用原有 Markdown 编辑行为。对话框按钮沿用纸张/深色主题，提交入口有明确的强调色。

选择、原文、光标与撤销由运行测试证明；截图只用于检查布局和视觉状态。对话框契约见 [ADR 0022](adr/0022-link-editing-and-table-insertion.md)。

![真实桌面的链接编辑入口](assets/writing-insertions/link-editor-native.png)

![真实桌面的四列两数据行表格插入](assets/writing-insertions/table-insertion-native.png)

![360 px 深色链接对话框](assets/writing-insertions/link-editor-dark.png)

![360 px 浅色表格预览和操作按钮](assets/writing-insertions/table-insertion-paper.png)

最终格式、构建、lint 和 270 项单元测试、190 项完整 Chromium 流程、22 项真实桌面 WebView 流程通过。新增覆盖选区与取消、中文/emoji、丰富文字标签、标题/列表结构、地址错误、共享引用、正确解码的打开目标、表格尺寸/位置/导航和独立撤销；两个主题的窄屏对话框及真实桌面通过 axe 检查。四张浏览器截图和两张原生截图均已打开检查并原样保留，具体日志见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。它们不证明 OS 输入法或完整读屏支持。

## 2026-10-10：局部格式与当前图片入口

选中一段粗体文字的前部、中部或尾部，现在只取消选中部分；未选择文字保留粗体，其他嵌套样式保留。混合选区先统一应用，再次执行可取消，不再逐段反向切换。跨标题、列表和表格保持骨架，格式命令与随后输入分开撤销。词内代码、字面标点、LF/CRLF 和长文解析边界有语义回归。

相邻格式片段必要时以空 HTML 注释隔开，混合模式隐藏，源码模式可见。当前选区显示剩余的斜体状态；方向键跨过隐藏边界后输入仍保留注释和原文字，修改/撤销由运行测试核对。

![混合模式下局部取消粗体并保留斜体](assets/partial-formatting/partial-nested-hybrid.png)

图片按钮现在识别当前图片并直接打开既有操作面板。描述修改保留地址和标题，应用和取消恢复焦点，不插入重复图片；其他位置沿用插入或导入流程。

![工具栏打开当前图片的描述、地址和尺寸操作](assets/partial-formatting/image-toolbar-editor.png)

本批最终格式、构建、lint 和 302 项单元测试、196 项完整 Chromium 流程、24 项真实 Edge 154 WebView 流程通过；补充隐藏边界方向键输入后，相关 22 项编辑流程再次通过。图片操作面板通过原生 axe 检查。两张浏览器和两张原生截图均已逐张打开核对并原样保留。原生局部选区由合成导航事件经过编辑器键盘处理路径建立并确认，按钮、输入与撤销仍实际执行；这不证明 OS 输入法和完整辅助技术支持。约定和详细证据见 [ADR 0023](adr/0023-partial-text-style-transactions.md) 和 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

![真实桌面中局部取消粗体并保留其他样式](assets/partial-formatting/partial-nested-native.png)

![真实桌面中的当前图片操作入口](assets/partial-formatting/image-toolbar-native.png)

## 2026-10-10：连续输入样式与代码

空光标切换样式后直接输入，不再生成示例文字。再次切换只影响下一段输入；段落中间退出粗体或代码时，前后内容保留。四种样式可组合，工具栏即时显示待输入状态；移动光标、粘贴、结构换行和撤销结束临时输入意图。

局部行内代码取消保留其余代码和其他样式，字面标点保持为文字。正文、标题和表格内的数学范围按文档配置保护，并从文字样式反馈中排除。空格和 Markdown 标点的连续输入不破坏已有格式边界。

单元格只提交变化部分，映射实际输入范围以保留边缘空格；格式化后恢复最终 Markdown 的内容和选区。组合候选保持原样，单光标提交后再格式化，多光标组合事件保留输入并清空临时意图；输入 DOM 稳定，文字与样式共用一次撤销。合成组合事件不能证明真实系统 IME 支持。

单元格已规范化的管道符与换行在样式处理中保留原有含义，预览不会多出反斜杠或显示字面的换行 HTML。

已有单元格内容的行内代码切换也保留管道符与相邻列。局部或反向选择管道转义时按完整片段处理，随后替换和撤销均保持表格结构。

![源码中的行内代码后继续普通输入](assets/typing-styles/caret-typing-styles.png)

![表格内组合提交后的斜体状态与输入内容](assets/typing-styles/cell-typing-styles.png)

![表格代码中的管道符与相邻列保留](assets/typing-styles/table-inline-code.png)

![真实桌面中保持粗体的连续中文与 emoji 输入](assets/typing-styles/caret-typing-native.png)

![真实桌面单元格组合提交与斜体反馈](assets/typing-styles/cell-typing-native.png)

最终格式、构建、lint 和 358 项单元测试、203 项完整 Chromium 流程、25 项真实 Edge 154 WebView 流程通过。精确字符统计等待后，相关桌面流程另外 1 项通过；五张最终截图均已逐张打开检查并原样保留。代码管道的语义由独立 Markdown 渲染器核对，选区替换、相邻列及撤销另有运行回归。约定、日志与验证边界见 [ADR 0024](adr/0024-caret-typing-styles-and-inline-code.md) 和 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

## 后续优先级

空光标、混合光标/选区的连续输入样式、局部行内代码及常规数学边界由 [ADR 0024](adr/0024-caret-typing-styles-and-inline-code.md) 补齐；段落与相邻块写作由 [ADR 0025](adr/0025-paragraph-breaks-and-block-navigation.md) 补齐，跨块选区回车与删除见 [ADR 0026](adr/0026-retained-selection-fragments.md)，普通输入、粘贴与剪切替换见 [ADR 0027](adr/0027-selection-input-and-clipboard.md)。多行选区输入与整段标题保留见 [ADR 0028](adr/0028-multiline-selection-input.md)，转义符与链接标题的可逆显示见 [ADR 0029](adr/0029-literal-syntax-preview.md)，光标处多行输入见 [ADR 0030](adr/0030-multiline-caret-input.md)，跨块单换行与混合光标位置见 [ADR 0031](adr/0031-retained-selection-line-breaks.md)，部分丰富复制基础见 [ADR 0032](adr/0032-semantic-selection-clipboard.md)，无选区正文块合并基础见 [ADR 0033](adr/0033-collapsed-prose-block-joins.md)。继续完善结构内部端点、复杂嵌套块边界、任意原始 HTML/容器代码复制、复制偏好/专用命令/RTF 和原生接收应用互通，并验证真实系统 IME、混合源码/正文多行输入和超长事件/数学段落的有界扫描。未在即时预算内完成解析的大选区先保留原文，需等后台解析完成后重试；含美元符号且超过 32768 字符的段落目前整段保留。PDF/DOCX 排版和发布性能继续保留在独立的对标清单中。本次不将整项 Typora 对标宣布完成。

## 2026-10-10：段落与相邻块写作

实际按键基线确认普通正文 Enter 只换行，反向单元格选区应用粗体后方向丢失。现在混合模式 Enter 新段落、Shift+Enter 换行，源码/列表/代码保留原结构操作；样式和链接文字拆分后保留两侧语义。标题首尾与下划线结构的细节另由独立 Markdown 渲染回归核对。

![带样式的标题拆分后继续普通正文](assets/block-editing/styled-heading-paragraph.png)

当前行仍提供淡色源码标记，标题保留在上方，普通“继续”文字后保留原有粗体文字。截图中统计已完成到 17 字符；视觉只证明当前布局与反馈，源文和格式语义由事务/运行断言证明。

![表格后段落入口与继续写作](assets/block-editing/table-adjacent-paragraph.png)

表格工具条提供明确的“前段/后段”，后段落可直接输入，不需要切回源码猜测分隔。上下键保留折行内移动，并在首末可见行切换相邻行或正文；Shift+Enter 换行、Ctrl/⌘+Enter 插行可撤销，反向选区保留方向。两张浏览器截图已经逐张打开并原样保留，字符统计等待与 SHA-256 复制核对均完成。

![真实 WebView 中单元格换行后进入表格后正文](assets/block-editing/table-boundary-native.png)

桌面截图去除既有菜单遮挡后，表格换行文字、前后段落入口与正文光标均可见；精确统计为 28 字符。最终格式、构建、lint、403 项单元测试、219 项 Chromium 和 27 项真实 Edge 154 WebView 流程通过；桌面截图对应流程另行 1 项通过。三张最终图片均逐张核对并校验复制哈希。本批次日志与早期失败记录见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。合成组合事件与 WebView 内键盘事件不能替代真实系统 IME 或读屏验证。

## 2026-10-10：选区直接输入与剪贴板替换

混合模式选中正文及中间完整块后，普通单行文字输入保留起点样式与链接，替换整个链接文字也保留地址和标题。粘贴富文本、Markdown 或表格保留两端内容并分隔新块；剪切删除可以撤销。列表/引用/任务的后续内容恢复前缀，替换与继续输入分别撤销。

![整段链接文字替换后继续输入](assets/selection-input/selection-typing.png)

“新🙂继续”保留粗体和链接活动反馈，光标位于文字末尾；地址与标题说明以当前编辑行的淡色源码呈现。字符统计为 26。链接目标、标题、Unicode、规范原文和撤销由实际浏览器断言核对。

![实际剪贴板粘贴标题与链接](assets/selection-input/selection-paste.png)

左侧剩余 AB、新标题、粘贴链接和右侧 GH 保留为独立段落，字符统计为 27。原文保留两端粗体/斜体，额外浏览器断言确认斜体计算样式；字体回退下的字形质量仍需单独核对，不能只由计算样式推断。

![真实 WebView 中跨表格替换后持续链接输入](assets/selection-input/selection-typing-native.png)

原生实际输入“正文”后又输入“继续”，粗体/链接反馈活动，光标位于左侧链接文字末尾，右侧剩余 GH 保留；字符统计为 31。选区先经实际处理器的完整键盘事件建立，再核对精确复制载荷和统计，随后切换混合模式并通过驱动输入。合成键盘事件、DOM 剪贴板事件与驱动输入不替代物理键盘或系统 IME。

最终格式、构建、lint、484 项单元测试、239 项完整 Chromium 与 31 项真实 Edge 154 WebView 流程通过；保留文字的计算样式断言加入后，相关浏览器流程另行 10 项通过。三张截图均逐张核对并原样复制，SHA-256 一致。约定、真实失败与修复、运行日志及剩余范围见 [ADR 0027](adr/0027-selection-input-and-clipboard.md) 和 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

## 2026-10-10：跨块选区后继续写作

混合模式选中两端正文及中间完整块后，Enter 保留两端样式/链接并开始新段落；Backspace/Delete 合并剩余内容，光标可继续输入左侧样式或链接文字。完整表格、代码和数学块可以随中间选区移除；任务首项保留勾选，新项未勾选，清空任务文字后也能继续写作。下划线标题删除合并后保留级别。

![跨块删除后继续左侧链接文字](assets/selection-editing/selection-links.png)

当前链接入口显示活动状态，光标位于 ABX 末尾，后面的 GH 保留另一链接。正在编辑的链接仍显示淡色地址与标题标记；精确统计为 33 字符。链接目标、原文、选区与撤销由实际运行断言核对，截图仅证明布局、光标和格式反馈。

![真实 WebView 中跨表格选区回车后继续正文](assets/selection-editing/selection-paragraph-native.png)

原有粗体链接 AB 保留在上段，普通“正文”后保留斜体 GH；中间选中的表格已移除。精确统计为 22 字符，截图前关闭并确认遗留菜单状态。两张最终截图均逐张打开检查并原样复制，SHA-256 核对一致。

最终格式、构建、lint、442 项单元测试、229 项完整 Chromium 与 29 项真实 Edge 154 WebView 流程通过；桌面截图对应流程另行 1 项通过。原生选区通过当前源码 DOM 的浏览器 Selection 建立并先核对实际选中文字，随后操作真实混合模式、输入与撤销；Chromium 使用实际键盘动作。约定、早期失败和验证边界见 [ADR 0026](adr/0026-retained-selection-fragments.md) 与 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。此批完成时尚未补齐的普通输入/粘贴/剪切替换，现由 ADR 0027 推进；多行输入及结构内部端点仍需完善，也未据此宣称真实系统 IME、读屏或全部对标完成。

## 2026-10-11：嵌套正文容器编辑

列表内引用、引用内列表及多层列表/引用的 Enter、Shift+Enter 和多行输入保留两侧样式、独立链接及容器源码。Enter 在最内层列表生成新项、在最内层引用生成新段落；Shift+Enter 留在当前容器。连续有序后项跟随新项递增，多光标和编号位数变化后的其他文字位置有回归；空任务沿用回车退出。约定及未覆盖的原始块/块粘贴范围见 [ADR 0038](adr/0038-nested-prose-container-editing.md)。

![引用内有序列表多行输入后继续编辑](assets/nested-prose/list-in-quote.png)

引用背景和边线内显示第 3、4 项，粗体链接文字分别为 `ABX`、`YQCD`，末段 `End` 保留，光标已移到末段。精确源码与独立 Markdown HTML 另行核对层级、列表起始编号、链接地址和标题。

![列表内引用的新段落](assets/nested-prose/quote-in-list.png)

首段保留列表标记，引用区显示上下两段链接；插入的带引用标记空行使标准 Markdown 解析也形成两个段落。截图确认段落间隔与文字保留，解析层级由独立断言证明。

![多层引用的两段链接](assets/nested-prose/nested-quote.png)

两段链接的粗体和间隔可见，完整语义源码保留两层引用。当前预览仍只显示单条边线，图片不证明多级引用已具备独立边线或充分的缩进表达；这部分显示继续完善。

![多层列表的新项](assets/nested-prose/nested-list.png)

外围父项和两个内层项的标记保留，第二个内层项可继续输入。四张浏览器图片来自同一最终资源的完整 382 项运行，已逐张打开、原样复制并核对哈希，见 `nested-prose-browser-image-hashes.json`；计算字重 750、完整源码、主范围和两次独立撤销另有实际交互断言。完整单元 861 项通过，早期失败及最终资源见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

![真实 WebView 中列表内引用的新段落](assets/nested-prose/nested-quote-native.png)

![真实 WebView 中引用内有序列表的新项](assets/nested-prose/nested-list-native.png)

同一最终构建的完整 Edge 154 WebView 48 项通过；两张桌面图片逐张打开、原样复制并核对哈希，见 `nested-prose-native-image-hashes.json`。列表/引用区域、两个粗体链接和末段输入位置可见，工作区侧栏保留。输入前核对模式、焦点、规范选区或折叠光标，输入后核对原文、链接文字、计算字重 750 和独立撤销；记录的完整事件验证 WebView 处理器，不能代替物理键盘或系统 IME。嵌套块粘贴、原始块内部选区、复杂块合并、多级引用显示继续完善。

同一构建两阶段新进程恢复各 1 项通过，恢复后实际前端和二进制哈希一致；完整结果和早期失败记录见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

## 2026-10-11：围栏代码与多行公式内部选区

顶层围栏代码和可完整识别的多行公式内部选区，与独立正文/表格范围共用一次编辑和撤销。多行输入保留原始块的字面内容，正文按段落延续格式，其他光标保持文字位置；继续输入不再留下格式器的中间字符。替换或删除形成代码结束行时加长围栏，语言、原围栏字符和缩进保留。范围与后续边界见 [ADR 0037](adr/0037-literal-block-selection-editing.md)。

![围栏代码和正文独立选区多行替换后继续输入](assets/literal-selection/literal-code-mixed.png)

代码预览保留 `txt`、复制按钮及两行 `ABX` / `YQGH`；正文分别保留 `IJX`、粗体 `YQ` 和原斜体 `OP`。精确源码、各范围和两次撤销由实际输入流程核对，图中文字及布局另行逐张查看。

![多行公式和正文独立选区多行替换后继续输入](assets/literal-selection/literal-math-mixed.png)

公式原始内容保留 `ABX\nYQGH`，预览按 TeX 的空白语义排版；源码换行不等于公式的视觉换行。正文段落、粗体输入和未选斜体片段保留。浏览器图片从最终完整 362 项运行原样复制并核对 SHA-256，见 `literal-selection-browser-image-hashes.json`。本批还通过完整 819 项单元；桌面结果和最终资源记录见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

缩进代码、复杂嵌套、单行公式跨行转换和被 Markdown 分开的数学体仍在后续范围；真实系统 IME 与物理修饰键操作需单独验证，未宣称整项 Typora 对标已完成。

![真实 WebView 中代码和正文多行替换后继续输入](assets/literal-selection/literal-code-native.png)

![真实 WebView 中公式和正文多行替换后继续输入](assets/literal-selection/literal-math-native.png)

同一最终构建的完整 Edge 154 WebView 46 项通过，两张图片逐张打开、原样复制并核对哈希，见 `literal-selection-native-image-hashes.json`。新增桌面流程在输入前确认规范选区，在输入后核对精确源码和独立撤销；完整修饰事件核对的是处理器。当前字体回退下的字形质量仍按后续计划处理。

## 2026-10-11：表格与正文混合编辑

独立表格与正文范围可一起删除、回车、换行、输入、剪切或粘贴；其他光标在单元格和正文重写后仍留在对应文字位置。多行输入按所在位置分别形成单元格换行、正文段落或字面代码换行。精确源码、独立 Markdown HTML、实际绑定、主光标及撤销有回归，范围见 [ADR 0036](adr/0036-mixed-table-and-prose-editing.md)。

截图检查发现 Ctrl/Cmd 拖选链接文字同时触发打开提示；追加回归先复现，再修正非空主选区的点击判断。提示文字为空与正常修饰键单击打开链接都有实际浏览器检查。此修复没有清除提示容器或改变链接授权规则。

![表格与正文同时输入多行粗体链接](assets/mixed-table/mixed-table-rich-input.png)

表格第一格保留粗体链接 ABX|Z 和下一行 YQ，第二格保留斜体链接 GH；正文保留粗体 IJX|Z、下一段的粗体 YQ 和原斜体 OP。两处输入都收到同一多行事件；表头、对齐及各自链接目标/标题保持。正常竖线没有增加列，源码中的文字转义在可见正文中隐藏。Q 可先独立撤销，再撤销整个混合替换。

![代码单元格与正文同时输入多行文字](assets/mixed-table/mixed-table-code-input.png)

表格的代码分为两个实际可见行，复制按钮保留，`<br>` 没有出现在代码文字中；正文仍使用各段落的文字样式。浏览器除规范源码外，还核对链接地址/标题、一个换行节点及第二行几何位置、正文可见文字、计算字重/斜体与两次撤销。两张图片逐张检查，原样复制并核对哈希，状态栏异步统计不作为精确字数证据。

![桌面中的表格与正文混合粗体输入](assets/mixed-table/mixed-table-rich-native.png)

![桌面中的代码单元格与正文混合输入](assets/mixed-table/mixed-table-code-native.png)

完整 Edge 154 WebView 44 项与同一构建的两阶段新进程恢复通过。输入前核对 Source 建立的两个范围及切换后的精确载荷；输入后核对两个表格链接的地址/标题、单个真实换行及后行几何、三个正文链接的可见文字和计算样式，再分别撤销 Q 和整个输入。旧流程移除模式就绪前的冗余聚焦；未为通过测试重建选区或放宽结果。桌面图片逐张查看、原样复制并核对哈希。

运行及早期失败记录见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。字体回退下的斜体字形质量、代码/数学同块任意选区、嵌套、其他原始块光标映射和真实系统 IME 继续完善；自动处理器事件不代表物理系统 IME。

## 2026-10-11：同表格内部的选区编辑

线性选区按单元格编辑，跨列、跨行与表头到正文选区保留表头、对齐行、行列数和未选单元格；完全选中单元格只清空文字。部分文字仍保留样式、链接目标/标题及共享定义。输入、粘贴、剪切、回车和独立撤销有精确源码与实际按键回归，当前边界见 [ADR 0035](adr/0035-table-internal-selection.md)。

![同表格内多行粗体链接输入](assets/table-selection/same-table-rich-input.png)

从第一格的 CD 到第二格 GH 前的反向选区替换后，第一格保留粗体链接“ABX|Z”和下一行“YQ”，第二格保留原斜体链接 GH，末行 keep/row 保持。H/K 表头和左右对齐不变；竖线没有增加列。两个链接分别保留 one.md/first 与 two.md/second，后续 Q 可先独立撤销，再撤销整个替换。

![同表格内多行代码链接输入](assets/table-selection/same-table-code-input.png)

同一流程在行内代码中将实际换行放在两个代码片段之间，代码文字不显示 `<br>`；两行的链接目标仍一致。代码复制按钮与行拖动按钮保留，测试只在读取正文的克隆节点中移除按钮，原渲染未改写。浏览器除精确源码外，还验证一个换行节点、第二行几何位置、各代码片段、链接地址/标题、未选末行及两次撤销。两张浏览器图片逐张查看、原样复制并核对哈希，截图中的异步统计不用于证明精确字数。

![桌面中的同表格多行粗体链接输入](assets/table-selection/same-table-rich-native.png)

![桌面中的同表格多行代码链接输入](assets/table-selection/same-table-code-native.png)

完整 Edge 154 WebView 42 项和两阶段新进程恢复通过。输入前先核对混合模式、焦点与精确选区；输入后核对折叠 DOM 光标与整行复制载荷，移到末段显示预览，再验证两个独立链接的地址/标题、换行位置和保留末行。截图等待当前文档统计并逐张检查、原样核对哈希。浏览器和 WebView 处理器的事件验证仍不等于物理系统 IME；字体回退下的斜体字形质量、嵌套、表格/正文混合选区和重写单元格内其他光标仍待完善。

## 2026-10-11：跨块结构内部端点

顶层代码、块数学及 GFM 单元格内的端点接入保留事务；删除/回车、文字替换与粘贴可保留未选片段、结构、样式和链接，反向选区及独立撤销有回归。代码保留各自语言与缩进，单元格保留列数和对齐。当前范围与尚未覆盖的同块/嵌套/混合多光标边界见 [ADR 0034](adr/0034-structural-selection-endpoints.md)。

![保留单元格中的多行粗体链接](assets/structural-selection/structural-table-input.png)

从原单元格的 CD 到后段 EF 的反向跨块选区输入后，左格显示粗体链接“ABX|Z”和下一行“YQ”，竖线保持字面内容，第二列已选内容清空；H/K 表头和左右列对齐保留。链接地址仍为 `one.md`，标题仍为 `title`。光标移到末段后再显示表格预览，当前段按既有规则显示编辑标记。浏览器断言核对规范源码、后续输入、链接地址和表格粗体计算字重 700，以及两次撤销。

![保留围栏字符的代码粘贴及继续输入](assets/structural-selection/structural-code-paste.png)

代码仍属于 js 块，粘贴的三反引号和 `*X* | YQ` 都保留为代码正文，包围它的四反引号避免提前闭合；右侧 GH 保留。光标位于 Q 后，代码块入口活动、斜体入口未活动，两项都有实际等待断言。第一次截图仍显示旧工具栏状态，现等待当前上下文后重新核对；未为截图修改生产逻辑。原样图片均已打开检查并核对复制哈希，状态栏统计不作为精确字数证据。完整检查及运行记录见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

![最终桌面代码结构保留与光标](assets/structural-selection/structural-code-input-native.png)

真实 WebView 中代码语言、四反引号围栏和正文的字面标点保持；代码块入口活动、斜体入口未活动，Q 后光标已折叠，整行复制精确为 `*X* | YQ`。截图等待旧选区统计消失及当前 27 字符统计，避免把异步刷新中的旧状态作为编辑结果。

![最终桌面单元格结构保留与换行](assets/structural-selection/structural-table-input-native.png)

表头和两列保留，粗体链接在第一格分成两行，竖线未增加列，另一格已选内容清空。原生除精确源码和撤销外，还验证地址、标题、字重 700、一个 `<br>` 及后行的几何位置；当前统计为 69 字符。完整桌面 40 项及两阶段新进程恢复通过，新增截图流程独立 2 项通过；最终四张浏览器/桌面图片均逐张查看并原样核对哈希。物理键盘修饰键、真实系统 IME、任意嵌套/同块选区不由这些图片或自动流程代为证明。

## 2026-10-11：无选区正文块合并

段首退格/段尾 Delete 在正文、标题、列表和任务边界保留两端样式及各自链接，首块标题/任务身份保留；光标回到左侧文字内部继续输入，合并与随后输入分别撤销。空段、同段源码换行、共享引用、多光标和普通删除有回归；下划线标题转换时，其他光标保留文字位置。相邻完整顶层代码、表格、分隔线、原始 HTML 或块数学采用已有导航，不压平源码。复杂嵌套、结构内部端点、真实系统 IME 和大文档延迟仍需验证。约定见 [ADR 0033](adr/0033-collapsed-prose-block-joins.md)。

![无选区合并后保留两个链接并继续输入](assets/caret-block-join/caret-block-links.png)

左侧 ABX 保持粗体，光标位于 X 后，粗体和链接工具入口活动；当前链接的灰色源码标记、地址和标题是编辑上下文，右侧 CD 保持斜体链接。源码断言独立核对 one.md/first 与 two.md/second，计算样式分别为字重 750 和 italic；两步撤销先移除 X，再恢复两个原段落。截图用于显示核对，不用底栏数值证明精确统计，也不证明真实系统 IME。

![真实 WebView 中无选区合并链接并继续输入](assets/caret-block-join/caret-block-links-native.png)

桌面截图同样显示左侧粗体 ABX、右侧斜体链接 CD 及可继续编辑的光标，菜单没有遮挡正文。当前编辑标记与地址/标题可见；底栏仍可能等待状态更新，不以截图的字符/行数断言精确统计。规范光标先通过源码中的一个字符选区定位，再用实际未修饰方向键折叠；最终 JSON 确认折叠、空 DOM 选区、混合模式和已聚焦编辑器，同时核对沿用的整行复制载荷。随后实际驱动 Backspace/Delete、精确源码、继续输入、复选框及两步撤销均通过。两张最终图片均已逐张检查、原样复制并核对哈希。

最终资源 `index-D8p59vxH.js` 通过格式、构建、全项目 lint 和 697 项单元测试（54 个文件），显式加载构建产物的完整 Chromium 291 项通过，最终桌面构建的完整 Edge 154 WebView 38 项通过；同一构建两阶段新进程恢复各 1 项通过。完整键盘事件和驱动按键不证明物理系统 IME；复杂结构内部端点、嵌套边界、显式硬换行及大文档延迟仍需继续完善或测量。实际失败与完整证据见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

## 2026-10-11：部分丰富复制

选中粗体或链接中的部分文字后复制，剪贴板 HTML 现在保留外层样式、目标、标题与共享引用；标题、任务/列表、代码语言及表格部分单元格保留对应结构和对齐。剪切同时写入富文本与精确源码，仍采用平衡删除并支持撤销。HTML 回贴保留标题/对齐，完整段落、列表、引用、表格和全文继续使用原渲染，普通网址不退化成纯文本。行为与限制见 [ADR 0032](adr/0032-semantic-selection-clipboard.md)。

![部分共享粗体链接复制后回贴](assets/selection-clipboard/selection-clipboard-link.png)

回贴后的 BC 为粗体，当前光标位于链接末尾，灰色地址和标题作为编辑上下文显示。复制前文档不变；所选 BC、原链接目标/标题、精确源码与回贴撤销另由运行断言核对。浏览器还实际粘贴到独立富文本编辑区域，核对可见文字、链接属性及计算粗体。截图证明当前回贴显示，不能证明 Word/RTF 或物理系统 IME。

![真实 WebView 中共享链接的部分复制回贴](assets/selection-clipboard/selection-clipboard-link-native.png)

真实桌面同样保留粗体 BC 和可编辑链接地址/标题。菜单已关闭；两张截图已逐张检查、原样复制并核对哈希。截图时统计仍可能等待更新，不用图中数值证明精确字符统计。原生模式/连接活动编辑器/焦点、DOM 与规范选区、HTML/精确源码载荷、回贴计算粗体及两端保留另有实际断言和 JSON 证据。

最终前端 `index-CoVOAMXW.js` 的格式、构建、全项目 lint 和 656 项单元测试、279 项完整 Chromium 流程通过。同一构建完整 Edge 154 WebView 36 项通过，两阶段新进程重启恢复各 1 项通过。原生 DOM 剪贴板事件不等同于系统 Word/RTF 互通或物理系统 IME。原始 HTML/容器代码边界、复制偏好与专用命令、RTF 和原生接收应用互通仍在后续范围。早期失败与修正、完整块保真和最终运行记录见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

## 2026-10-11：跨块选区单换行

混合模式选择跨完整表格、代码或公式等块的正文后，Shift+Enter 用单个源码换行保留左右文字样式和独立链接目标；共享引用身份保留。列表用缩进继续同一项，任务保留原勾选状态并仅保留一个复选框。普通/代码光标及段内选区仍执行原有换行缩进，位于保留样式内部的其他光标通过格式器保留语义位置。整体一次撤销，后续输入另一步撤销；结构内部的原始语法端点仍需继续完善。

最终生产源码的格式、构建、lint 与 611 项单元测试通过，完整 Chromium 263 项及最终构建的完整 Edge 154 WebView 34 项通过；补入计算样式后，8 项浏览器流程另行通过。同一原生构建的两阶段真实进程重启恢复通过。精确源码、独立 Markdown 渲染与运行断言证明样式、链接目标和历史；图片仅用于显示效果核对。行为见 [ADR 0031](adr/0031-retained-selection-line-breaks.md)，实际失败和修正见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

![跨表格单换行后保留两端链接和样式](assets/selection-line-break/selection-line-links.png)

首行 AB 保留原粗体链接，后行普通“正文🙂”之后保留原斜体 GH 及另一链接；光标位于新增文字和右侧链接之前。源码断言分别核对 one.md/title 与 two.md/other，计算样式断言核对粗体字重 750 和斜体 italic。单换行行距没有新增空段落的间隔。

![跨任务选区单换行继续同一任务](assets/selection-line-break/selection-line-task.png)

原复选框仍已勾选，右侧 GH 以续行缩进保留，整体只有一个任务。当前续行显示淡色源码标记，光标可继续输入。

![最终桌面 WebView 的跨块单换行](assets/selection-line-break/selection-line-links-native.png)

真实桌面同样显示 AB、普通新增文字与保留的 GH，菜单未遮挡正文。选区先经完整导航事件建立；模式与聚焦提交后，DOM 选中文字和规范复制载荷同时核对目标选区，再执行完整 Shift+Enter 事件、驱动输入与两次独立撤销。三张最终截图均已逐张打开核对并原样复制，SHA-256 一致；这些事件与截图不证明物理修饰键、真实系统 IME 或整项对标完成。

## 2026-10-11：光标处多行输入

无需选中文字，混合模式正文光标输入多行文字即可按段落延续粗体等样式、链接和容器。链接中的行内代码保留外层目标，含反引号的文字使用安全代码边界；简写/折叠引用保留原共享身份，末尾空段结束继承，链接外侧输入保持普通文字。多行事件与随后输入各自撤销。代码块、数学、表格及链接元数据等源码区域保留既有输入路径；混合源码/正文多光标仍需完善。

最终生产源码通过 576 项单元测试、完整 Chromium 255 项回归和最终构建的完整 Edge 154 WebView 33 项回归；同一原生构建的两阶段真实进程重启恢复通过。浏览器先核对没有选区，再实际输入，并核对精确源码、格式按钮与撤销。行为见 [ADR 0030](adr/0030-multiline-caret-input.md)，日志及真实失败见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。这些结果不证明真实系统 IME 或全部对标完成。

![光标处多行输入延续粗体链接](assets/multiline-caret/caret-multiline-link.png)

首段显示粗体链接文字“AB首*🙂”，未显示转义反斜线或标题说明。第二段光标位于“末继续”之后，右侧 CD 保留；粗体和链接入口同时活动。活动段落仍显示淡色源码标记供编辑。

![光标处多行输入延续链接中的代码](assets/multiline-caret/caret-multiline-code.png)

非编辑首段以代码样式显示“AB首*🙂”。当前代码内的“末`继续”保留字面反引号与右侧 CD，行内代码和链接入口同时活动。正确代码围栏、链接目标和撤销由实际源码断言核对，截图仅用于视觉检查。

![光标处多行输入继续任务](assets/multiline-caret/caret-multiline-task.png)

原任务保持已勾选，新续行的两个任务未勾选，末行右侧 CD 保留；粗体和任务入口同时活动。三张最终浏览器截图已逐张打开核对，原样复制的 SHA-256 与测试产物一致。

![最终桌面 WebView 的光标多行链接代码输入](assets/multiline-caret/caret-multiline-code-native.png)

桌面首段显示链接中的代码“AB首*🙂”，当前光标位于“末`继续”之后，右侧 CD 保留，行内代码和链接入口同时活动，菜单未遮挡正文。原生位置先由完整键盘事件建立一个字符选区并核对复制载荷，再由驱动左键收为光标，确认选区消失后通过驱动实际输入；源码与两次独立撤销由运行断言核对。图片已单独打开并原样复制且 SHA-256 一致；合成修饰键事件不能替代物理键盘或真实系统 IME。

## 2026-10-11：多行选区输入与非编辑段落显示

![显示修正前的浏览器截图](assets/multiline-input/before-preview-link.png)

跨表格替换和继续输入已得到正确的两段源码与链接目标，当前光标处粗体/链接入口同时活动。但非编辑的首段仍显示反斜线和链接标题；这是截图发现的实际缺陷，随后由 ADR 0029 修正。

![有效转义与标题说明隐藏后的阅读状态](assets/inline-syntax-preview/inline-syntax-preview.png)

首段显示粗体链接“中文*🙂”，有效转义的反斜线、地址与标题说明均隐藏，末段光标处没有错误沿用粗体或链接状态。浏览器实测粗体计算字重为主题既有的 750；移动到被转义字符时恢复原始链接及说明，移回末段再次隐藏，源码逐字符保持。

![多行链接输入后的最终浏览器画面](assets/multiline-input/multiline-link-input.png)

首段现在显示“AB首*🙂”，不再泄露转义前缀与标题。第二段光标仍在同一链接中的“末继续”之后，当前链接的淡色地址/标题保留便于编辑，粗体与链接入口活动，右端 GH 保持另一目标；规范源码统计为 65 字符。

![多行选区输入形成三个任务](assets/multiline-input/multiline-task-input.png)

原有任务保留勾选，新建的中、末两项未勾选；光标在第三项末字后，任务和粗体入口活动，后面 GH 保留原斜体。可见统计为 46 字符。勾选状态、精确源码与一次撤销由实际流程断言验证。

多行输入的原生选区通过完整键盘事件建立并先核对精确复制载荷；驱动实际输入两行并继续文字，Ctrl/⌘ 修饰事件不代表物理键盘或真实系统 IME。多行链接标题现在隐藏元数据，但其源行高度暂保留。最终构建、完整运行及原样截图哈希记录见 [实施记录](TYPORA_EXPERIENCE_IMPLEMENTATION.md)。

![最终原生 WebView 的链接多行替换](assets/multiline-input/multiline-link-input-native.png)

重新构建的真实 WebView 中，首段同样显示“AB首*🙂”，没有转义前缀或标题泄露；当前编辑链接的目标/标题仍保留。原生完整 32 项和 Chromium 完整 249 项通过，537 项单元回归通过；四张最终截图逐张核对并原样保留。真实系统 IME、结构内部端点与多行标题源行压缩仍需继续验证或完善。
