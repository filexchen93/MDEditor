# M4 开发进度检查点

## 2026-09-28：首版已交付，阶段关闭

0.1.0 已于 2026-09-24 正式发布，单文档写作功能已交付；发布提交的跨平台 CI 最终 12/12 通过，见 [发布记录](RELEASE_NOTES_0.1.0.md)。维护者决定停止这一阶段剩余的系统 IME、原生对话框及其他人工验收，后续按实际用户反馈迭代。M4 按“已交付、已关闭”记录，不把未完成检查标为通过。

下面的检查点、部分结果、旧“下次优先顺序”和验收要求均为历史记录，保留原来的证据边界，不能作为当前待办。当前计划以 [发布后迭代计划](POST_RELEASE_PLAN.md) 为准。

## 历史开发记录（截至 2026-09-18）

> 初始检查点：2026-09-08（Asia/Shanghai）；最近补充：2026-09-18
> 基线提交：`2b3cba2`  
> 状态：M4 进行中；下述修改仍在工作区，尚未提交。

## 2026-09-18 自动门禁复核

本轮工作区的 `pnpm check` 通过格式、ESLint、27 个测试文件中的 139 个单元测试和
生产构建；`pnpm test:e2e` 通过 62/62 个 Chromium 场景。Windows Rust 的
`cargo fmt --check`、Clippy（警告视为错误）和 35 个测试通过。10 MiB 编辑到绘制
P95 第一次为 525.1 ms，高于 500 ms 门限；同一工作区隔离复跑为 478.0 ms，
没有越界。两次结果均保留，正式发布仍需在干净提交上复核性能及跨平台 CI。
这批自动结果不代替系统 IME、实体键盘、原生对话框和显示验收。

## 2026-09-17 Windows 窗口直接操作（部分证据）

通过 Computer Use 直接启动同一 SHA-256 的 `.manual-test` 程序后，Windows 能枚举
MDEditor 窗口，并完成隔离目录 `run-Si7gvX` 的实际原生操作：打开中文/空格路径的
68 字节样例；取消一次 Markdown 另存并确认原文件哈希不变、输出目录仍为空；另存为
`另存 验收.md`，确认 UTF-8 BOM、CRLF 和新增中文、emoji；取消一次 HTML 导出且未
产生文件，随后导出 `另存 验收.html`（4011 字节，SHA-256
`0c42735f3396ca804e42051d9dcefcb7d791d7027805e3b6448ae0f1a286e7ba`）；
取消一次 Chromium 打印预览，再通过 Windows “Microsoft Print to PDF” 保存
`打印 验收.pdf`（26492 字节，SHA-256
`4a9182630055f56ff0e717bf15317914c2a4df8731ecc8e0f62dbadcecf322ca`）。
预览显示 A4 单页和完整样例正文；PDF 文件的 `%PDF-1.7` 头、`%%EOF` 结尾、
一个 `/Page` 对象和 A4 MediaBox 均已核对。当前环境缺少 PDF 渲染器，因此还没有
从最终 PDF 文件独立复核字形与裁切。

随后在该隔离 Markdown 中加入未保存编辑，并从外部将磁盘文件改为 124 字节，
SHA-256 `1da0c0feb9c2dcfa0805dfb99586217ed67cc14a348e7e2e023161a02a5447c1`。
在点击应用“保存”以验证冲突保护时，Computer Use 自动审批因用量限制拒绝操作；
磁盘文件保持上述外部版本，冲突保护的界面行为尚未验证。该次运行由窗口工具直接
启动，`artifact-summary.json` 中 `appExitCode` 仍为 `null`，且 IME 合成、
物理键盘与 M6 系统显示步骤尚未完成，所以 `MANUAL_RESULT.md` 仍全部未勾选，
不能计为完整原生验收通过。此次直接操作仅使用注入文字，不能充当系统 IME 候选窗
输入证据。Windows/macOS/Ubuntu 同一提交的 CI 也仍待取得。
后续检查时 `mdeditor.exe` 进程已退出；隔离 Markdown 的外部版本哈希仍为上述值。
由于没有启动器监控的退出码，不能把进程消失推断为正常退出，下一次直接操作需
重新启动隔离应用，并保留这次未完成记录。

## 2026-09-17 原生人工验收尝试

`pnpm test:native:manual` 成功重建并启动隔离的非 WebDriver 应用，准备了
`test-results/native-manual/run-bLvYLG`。Windows 版本为 `10.0.26200`，
WebView2 为 `153.0.4234.32`，当前缩放为 `125% (120 DPI)`；中文/空格路径
样例仍为 68 字节，SHA-256 为
`fb24f4db7c6c35cbb7f2fb2d5621af545f9c980d25bde3927b1284cffba38333`。
本次人工版二进制 SHA-256 为
`b0824384add4c6fdffc99125de81d7102550c4f6ae58ff4efabe441c142f3a6e`。
Computer Use 可以连接 Windows，但窗口枚举未返回已运行的 MDEditor；为避免对
未知窗口发送输入，结束了空白测试进程。该运行没有 IME、原生对话框或显示验收
结果，证据校验器按预期拒绝，不能计为人工通过。

同时修正了证据校验器的显式路径入口：`pnpm test:native:manual:verify --
<run-directory>` 现在会忽略包管理器传入的 `--`，并报告该运行真正缺少的
验收项目。完整临时证据包的命令行回归测试已通过。
校验器也会解析 `files` 与每个产物的真实路径，拒绝通过目录连接或符号链接
指向隔离运行目录外的文件；临时外部目录回归测试通过。
本机可枚举到 Ubuntu 24.04 WSL，但其现有 Node 为 18.19.1，且没有 pnpm、
Rust 或 Xvfb；它不能用于当前要求 Node 22+ 的 Linux 质量门禁，仍需在
同一提交上取得 Ubuntu、Windows、macOS CI 结果。

## 2026-09-08 续作记录

现有修改全部保留，未执行 Git 提交；当前继续收紧 M4 系统级验收证据链。

- 最后一次 `pnpm check` 已结束并通过：格式、ESLint、21 个测试文件中的 106 个单元测试和全工作区构建通过。
- 格式化命令现会完整保留深层列表的空格或 Tab 缩进；有序列表按缩进层级独立编号，任务列表也能识别并切换有序任务标记。新增回归测试已纳入上述门禁。
- 修正恢复等待条件、增加恢复故障保护、异步关闭确认和原生另存为/导出取消回归后，25 个浏览器端到端场景通过。
- Playwright 改由全局初始化在 runner 进程内创建 Vite 服务器，测试结束后显式关闭；完整 25 场景已验证在 18.2 秒内正常退出，不再需要手工终止遗留的 Vite PID。
- 新增 `pnpm test:native:manual`：构建独立 `.manual-test` 应用标识、不含 WebDriver 的 Windows 人工验收程序，并在 Git 忽略的运行目录中准备中文/空格路径的 BOM+CRLF 样例、隔离的恢复/WebView 数据、结果模板和退出后的 SHA-256 产物清单。`--prepare-only` 已验证生成 68 字节样例且初始哈希与清单一致；启动器还会自动记录 Windows/WebView2 版本、DPI 缩放、已配置键盘布局、完整 Git 提交、工作区 clean/dirty 状态和人工验收二进制哈希。新增 `pnpm test:native:manual:verify` 会拒绝未勾选结果、缺少 IME/缩放信息、构建身份不匹配、越界/篡改的产物路径或哈希，以及缺少另存 Markdown、HTML 或 PDF 的证据包。Windows 原生 CI 已接入非交互的 `pnpm test:native:manual:prepare`，只验证构建与证据准备，不将其计为人工通过。
- 修复 Windows 开发启动的地址族错配：Vite、Tauri `devUrl` 与开发 CSP 现在统一使用 `127.0.0.1:5173`。普通 `pnpm desktop dev` 已验证返回 HTTP 200、启动无 WebDriver 的 `mdeditor.exe`，并建立 WebView 连接。
- 正式 Tauri 应用不再同步调用被插件重写的 `window.confirm`，改用官方异步 dialog API 和最小 `dialog:allow-message` 权限。恢复检查现区分 `checking`、`ready` 与 `unavailable`；读取或确认失败时应用解锁，但不会清除或覆盖原恢复稿。新增浏览器契约回归证明故障后未调用恢复清理/保存命令。
- 真实 Windows WebView2 的 3 个连续场景通过，包括长文档中远距离光标的打字机居中几何检查；完整源码同时通过实际 Rust 恢复快照逐字验证。迁移测试权限配置后，普通 `cargo check --no-default-features`、原生测试程序重建和 `pnpm test:native` 复跑均通过；两阶段 `pnpm test:native:restart` 也通过。测试标识符的自动确认收窄为“仅恢复工作区确认”后，已重新嵌入最新前端并复跑 `pnpm test:native:restart`；两个独立进程均通过，第二进程恢复了第一进程的精确源码。
- 本轮 `cargo fmt --check`、Clippy 和 7 个 Rust 测试通过；其中新增 2 个数据隔离测试，验证覆盖根目录必须是绝对路径，且状态文件始终位于该根目录下。普通构建最初因扫描到可选 WebDriver 权限失败，移入专用配置后已通过。
- 性能测试与 Rust 原生重编译并行时，10 MiB 输入到绘制 P95 曾为 **544 ms**，超过 500 ms 门限；随后在无并行负载下独立复测通过：1 MiB P95 47.5 ms，10 MiB P95 420.2 ms，10 MiB 大纲 3164.4 ms，部件数为 9/9，`breaches` 为 `[]`。这证明前次越界来自资源竞争，当前性能门禁通过。
- 测试产物保留在 `test-results/native/run-*`，人工验收工作区保留在 `test-results/native-manual/run-*`，性能结果保留在 `tests/performance/results/`；均为 Git 忽略目录。
- 最近一次人工验收准备目录为 `test-results/native-manual/run-preAPT`：Windows 11 Home China `10.0.26200`、WebView2 `152.0.4191.66`、缩放 `125% (120 DPI)`、键盘布局为简体中文与美式英语、完整提交 `2b3cba23e97bfcadaf14684c38bef42efe161e8b`、工作区为 dirty；样例 SHA-256 为 `fb24f4db7c6c35cbb7f2fb2d5621af545f9c980d25bde3927b1284cffba38333`，本次重新构建的人工验收二进制 SHA-256 为 `2fb64c33ef327a5565240c4eae5085a0b4c572dd618339a94428763bdf9d00e8`。这些只证明验收输入和程序身份已固定，不代表系统 IME 或原生对话框已经通过。

当时的下次优先顺序（已由 2026-09-28 阶段关闭决定取代）：

1. 在工具用量限制解除后，由助手重新启动隔离的 Windows 非 WebDriver 程序，继续保存冲突、系统 IME、M5 系统文件工作流及 M6 键盘/显示检查。原生打开、另存、HTML 导出和系统打印已有部分直接操作证据，但 `run-Si7gvX` 没有启动器记录的退出码，不能作为完整验收。软件注入按键不能证明实体键盘操作，应单独保留该项的证据边界。完成记录后运行 `pnpm test:native:manual:verify`，再将通过的产物哈希写回本文档。
2. 在提交或 PR 上取得 Ubuntu、Windows、macOS CI 的实际运行结果，修复平台差异。
3. 汇总原生与跨平台证据后，再判断 M4 是否完成。

本机工具提示：`pnpm` 不在默认 PATH，可将 `D:\codex\MDEditor\.tools` 加到当前进程 PATH 后使用 `pnpm.cmd`。Rust 使用仓库的 `.cargo-local/bin`、`CARGO_HOME=D:\codex\MDEditor\.cargo-local` 和 `RUSTUP_HOME=D:\codex\MDEditor\.rustup-local`。浏览器测试使用 `PLAYWRIGHT_BROWSERS_PATH=D:\codex\MDEditor\.playwright-browsers`。原生窗口和部分 Rust 构建锁访问在沙箱内会报 `os error 5`，本轮获准在沙箱外执行后成功。

Windows 剩余人工步骤与证据格式见 [M4 Windows 人工验收清单](M4_WINDOWS_MANUAL_ACCEPTANCE.md)。

## 当时的阶段状态（历史）

M4 计划的功能批次均已进入可用闭环：统一格式化与渐进预览、版本化 `MarkdownProfile` 与扩展语法、完整表格操作、查找/替换、文档统计、大纲筛选/折叠，以及专注模式、打字机模式和 Markdown 自动配对。现已进一步通过真实 Windows Tauri WebView 的连续编辑/恢复、长文档打字机几何和文件字节保真/冲突保护三项自动验收，并通过两个独立应用进程间的恢复验收。M4 仍保持进行中，等待系统 IME、原生对话框和其他目标平台证据补齐。

## 已完成

### 1. 统一格式化命令层

- 新增 `packages/editor-core/src/formatting.ts` 及对应测试。
- 已覆盖：粗体、斜体、删除线、行内代码、链接、图片、1–3 级标题、引用、无序/有序/任务列表、代码块、数学块、分隔线和表格。
- 支持空选区、多选区、Unicode、CRLF、格式切换和单事务撤销。
- 深层列表会保留完整空格/Tab 缩进；有序列表按缩进层级独立编号，任务列表可切换无序或有序任务标记。
- `SourceEditor.format` 已暴露统一入口；`Mod-B`、`Mod-I`、`Mod-K` 已接入。
- 原有任务列表和表格插入入口已委托给统一命令层。

### 2. 编辑器 UI

- 工具栏已接入上述格式与插入命令，并支持键盘导航。
- 工具栏标签更新为“Markdown 格式与插入工具”。
- 初始欢迎内容已切换到 M4 文案。

### 3. 渐进式实时预览

- `packages/editor-core/src/progressive-rendering.ts` 已扩展为可释放的 CodeMirror 装饰系统，没有创建第二份文档状态。
- 活动结构会显示 Markdown 源码；非活动结构可隐藏标题、强调、粗体、删除线、链接、引用、列表和代码等定界符。
- 图片、GFM 表格、KaTeX 数学、Mermaid 和水平分隔线支持非活动态预览。
- 表格预览复用安全 Markdown 渲染并保留左/中/右对齐；点击或按 Enter/Space 可恢复源码。
- KaTeX/Mermaid 的异步预览保持隔离，且保留 IME 组合输入保护。
- 浏览器测试辅助逻辑可从替换部件元数据重建规范 Markdown 源码。

### 4. Markdown 导出与文档

- HTML 清洗白名单已允许并校验安全的表格 `align` 属性，同时生成对应对齐样式。
- `README.md`、`docs/ROADMAP.md` 和 `docs/TYPORA_PARITY_PLAN.md` 已同步本阶段进展。

### 5. MarkdownProfile 与扩展语法

- 新增版本化 `MarkdownProfile`，集中声明 CommonMark、GFM、Front Matter、TOC、Alert、脚注、行内/块级数学和 Mermaid 能力；非标准能力可按 Profile 关闭。
- 新增共享、CRLF 偏移安全的扩展语法派生层；代码围栏和行内代码中的伪语法不会被识别为预览。
- Marked tokenizer/renderer/hooks 与 DOMPurify 安全管线现可输出 Front Matter、目录锚点、GitHub Alert、脚注/回链、数学占位和 Mermaid 语义容器。
- CodeMirror 渐进预览消费同一 Profile；扩展部件只替换视口附近的派生显示，点击或 Enter/Space 恢复规范源码。
- `$...$` 和 `$$...$$` 复用隔离的异步 KaTeX 渲染器；失败不会修改或阻塞 Markdown 源码。

### 6. 完整表格结构操作

- 新增共享 GFM 表格模型，识别转义管道、代码跨度、Unicode 单元格与四种对齐方式，并提供规范序列化。
- 新增行列增删、行列移动、默认/左/中/右对齐命令；每次操作只替换当前表格且形成一个撤销事务。
- 命令保留 CRLF 文档策略，重新定位到操作后的目标单元格；最后一列、首尾行等破坏性越界操作会安全拒绝。
- UI 增加键盘可达的“表格结构操作”面板；光标不在可操作表格内时显示明确提示，不修改文档。

### 7. 查找/替换、文档统计与大纲增强

- `SourceEditor` 已暴露 CodeMirror 原生搜索面板，并在标题栏提供明确的“查找 / 替换”入口；面板已本地化大小写、全字、正则、单次替换和全部替换控件。
- 搜索继续直接操作 CodeMirror 文档与事务，不在 React Store 中复制 Markdown，原生撤销历史保持有效。
- 新增可取消、分片执行的文档统计派生层，计算全文和多选区的中英文词数、Unicode 字符数、非空白字符、行数与预计阅读时间。
- 状态栏已接入全文与选区统计；切换标签页时只订阅当前编辑器并取消旧结果，长文档计算不会发布过期数据。
- 新增纯函数大纲视图派生层：识别父子标题、按标题文本不区分大小写筛选、折叠整棵后代分支；筛选时会临时显示折叠分支内的匹配项。
- 大纲面板已增加可访问的筛选框、折叠/展开按钮、可见/总标题计数与无结果状态，跳转仍使用原始源码偏移。
- 新增统计、大纲视图和浏览器交互回归；大小写、全字、正则、全部替换、撤销、选区统计、筛选、无结果、折叠、展开与源码跳转均已覆盖。

### 8. 专注、打字机与 Markdown 输入辅助

- 专注模式从 Lezer 语法树派生当前块，只为可视区域的其他行添加淡化装饰；切换模式不修改文本、选区或历史。
- 打字机模式在选区或输入变化后通过 CodeMirror 测量阶段重定位滚动，将可滚动位置的光标保持在视口中央，并在 IME 组合期间暂停。
- 可配置 Markdown 自动配对支持 `*`、`_`、`~` 和反引号，能够包围选区、扩展空标记对、跳过闭合标记、成对退格；围栏代码内保持字面输入。
- 设置与工具栏均提供键盘可达入口；设置跨重载持久化，多标签编辑器切换时按当前设置重配置。
- 新增 4 个输入辅助单元测试和 1 个浏览器端完整写作辅助场景，并扩展工具栏键盘导航覆盖。
- 浏览器回归的重做快捷键按平台选择：Windows 使用 `Ctrl+Y`、macOS 使用 `Command+Shift+Z`、Linux 使用 `Ctrl+Shift+Z`，避免三平台 CI 把单一平台按键误当成产品失败。

### 9. 原生验收接入与构建隔离（2026-09-05）

- 完善 `wdio.native.conf.mjs` 与真实 Tauri WebView 场景；恢复、打开最近文件和保存均调用实际 Rust 命令。
- 每次运行创建独立测试目录，隔离恢复稿、最近文件、测试文档和 Windows WebView2 用户数据；测试应用使用独立标识符。
- 恢复断言由“快照非空”加强为版本、活动文档和最新文本精确一致；浏览器连续写作场景也修正了同一处重载时序漏洞。
- 新增真实文件场景，验证含中文/空格路径、UTF-8 BOM、CRLF、emoji、末尾换行的精确保存，并证明外部修改不会被覆盖、未保存编辑仍留在窗口。
- 修复测试权限文件导致普通构建失败的问题：将 WebDriver capability 从普通扫描目录移到专用配置内；CI 新增无 WebDriver 构建检查和失败日志/截图上传。
- 增加 [原生验收说明](../tests/native/README.md)，明确合成输入、拦截打印、WebView 重载与系统 IME、实际 PDF 的覆盖边界；随后增加跨两个真实应用进程的恢复验收。
- 测试专用 `.native-test` 标识符仅会自动接受匹配指定文案的恢复确认，以避免 WebDriver 被该系统模态窗口阻塞；其他确认与正式应用仍使用官方原生对话框。收窄后已重新构建，两阶段进程重启恢复复验通过；收窄前的 3 个连续 WebView 场景也已通过。

## 验证历史（本次最新状态以上方暂停记录为准）

- `pnpm check` 的各子门禁：通过。
  - Prettier、ESLint、TypeScript/Vite 构建均通过。
  - Vitest：21 个测试文件、106 个测试通过；除列表格式化回归外，新增 4 个证据校验测试，覆盖完整证据包、仅准备运行过滤、未勾选/缺失环境信息，以及越界路径与哈希篡改拒绝。
- `pnpm test:e2e`：25 个 Playwright Chromium 测试全部通过。新增场景验证恢复确认失败时原生快照不被清除或覆盖，未保存标签会等待桌面异步确认（`Cancel` 保留，随后 `Ok` 才关闭），且原生“另存为”和 HTML 导出取消时不会写出内容、丢失 dirty 状态或改写源码。增强后的连续场景覆盖脚注、Mermaid、中文 IME、撤销重做及对应导出断言。
- 2026-09-04 `pnpm benchmark`：通过，无阈值越界。2026-09-05 与 Rust 重编译并行时出现一次 P95 越界；同日独立复测通过，10 MiB P95 为 420.2 ms，`breaches` 为 `[]`。
  - 1 MiB：打开 88.9 ms；混合编辑 56.9 ms；大纲 374.0 ms；p50 33.3 ms；p95 42.0 ms。
  - 10 MiB：打开 69.4 ms；混合编辑 33.6 ms；大纲 3933.6 ms；p50 277.0 ms；p95 440.3 ms。
  - 超长行：96.8 ms；初始/最终部件数均为 9；breaches 为 `[]`。
- Windows 原生 Rust 门禁：使用仓库锁定的 Rust 1.98.0 与 VS 2022 MSVC 环境通过 `cargo fmt --check`、`cargo clippy --all-targets --all-features -- -D warnings` 和 `cargo test --all-targets --all-features`；7 个原生测试全部通过。测试覆盖恢复快照、精确字节写入与覆盖、Unicode/换行、临时文件清理、幂等清除以及人工/自动原生验收数据根的绝对路径隔离。
- CI 浏览器门禁已从 Ubuntu 单平台扩展为 Ubuntu/Windows/macOS 矩阵；需在提交或 PR 上实际跑绿后才能计为跨平台通过证据。现有 Rust 门禁本来已覆盖三平台。
- 浏览器内原生契约场景已连续验证：混合预览写作、查找替换、任务切换、Markdown 配对、大纲跳转、专注/打字机、恢复快照、重启恢复、另存为与 HTML 导出共享同一份规范 Markdown；原生命令由 Tauri IPC 契约桩承接，因此这不是实际 Tauri 窗口通过的证据。
- Windows 本地 `tauri dev` 已完成从零编译（370 个构建单元，4 分 02 秒）并运行 `target/debug/mdeditor.exe`，同时观察到 WebView2 与本地 Vite 连接。Windows 自动化助手因原生管道不可用（`os error 2`）无法取得窗口状态或注入输入，所以本次只证明原生启动链可运行，不能计为真实窗口交互场景通过。
- 2026-09-05 后续验证：通过嵌入式 WebDriver 在真实 Windows WebView2 152 中运行，3 个连续原生场景通过。沙箱内启动被系统以 `os error 5` 拒绝，获准在沙箱外运行后通过。新增场景验证长文档远距离查找后的光标到滚动区中心距离小于 90 px，且实际恢复快照仍为完整原文。文件场景通过最近文件入口打开测试文档；打印调用被拦截。另有两个独立 WebDriver 阶段通过，分别在第一进程退出前写入精确恢复稿、由第二个新进程读取并恢复。系统 IME、文件选择器、另存为/导出和打印对话框尚未验收。
- 2026-09-06 重新运行浏览器全量套件：23 个场景通过；修复前连续写作场景确实曾读回旧恢复稿，修复后精确等待最新内容再重载。Windows 上 Playwright 完成测试后未能自行回收本轮 Vite 子进程；终止该明确测试进程后 runner 以 23/23 成功退出，此工具链清理现象不计作产品通过证据。
- 2026-09-06 将 `.native-test` 自动确认收窄为仅匹配恢复文案后，重新构建原生测试程序并复跑 `pnpm test:native:restart`；seed 阶段和新进程 restore 阶段各 1 个场景通过。
- 2026-09-06 新增桌面异步关闭确认与原生对话框取消契约场景后，`pnpm check` 通过（20 个测试文件、102 个单元测试和全工作区构建），完整 `pnpm test:e2e` 以 25/25 通过。同时将 Vite 改为 Playwright runner 进程内的可释放服务器，定向场景以 1/1、完整套件以 25/25 自行退出；后者用时 18.2 秒，未再遗留需要手工清理的 Vite 进程。
- 2026-09-06 Windows 人工验收构建通过：`cargo check --no-default-features --features test-data-override`、`pnpm build:native-manual`、Clippy 全特性门禁和 7 个 Rust 测试全部通过。二进制字符检查只发现 `.manual-test` 标识与 `MDEDITOR_NATIVE_TEST_DATA`，未发现 `wdio-webdriver` 或 `.native-test`。准备模式成功生成模板和哈希清单；实际 IME/对话框结果仍待人工填写。
- 2026-09-08 增加人工证据机器校验器及 4 个回归测试，完整 `pnpm check` 以 21 个测试文件、106 个测试通过。真实 `--prepare-only` 目录被正确拒绝，不能误报成人工通过。启动器已能自动预填本机 `125% (120 DPI)` 缩放与简体中文/美式英语键盘布局。随后隔离版应用成功启动，但 Computer Use 返回 `Trusted RPC service is not configured: sky`，因此未操作或填写系统 IME/原生对话框结果；终止空白运行后确认无 `mdeditor` 进程残留。Windows CI 已增加 `pnpm test:native:manual:prepare`；补齐本机仓库 Rust PATH 后，该精确命令成功完成前端和无 WebDriver 原生构建并生成隔离证据模板，未打开应用窗口。
- 2026-09-17 UI 调整后独立重跑 `node tests/performance/editor-benchmark.mjs`：1 MiB P95 为 49.1 ms，10 MiB P95 为 335.8 ms，超长行打开为 131.1 ms，1000 张图片仍仅有 9 个视口部件，`breaches` 为 `[]`。该结果只证明 Chromium 编辑器性能门禁，不替代原生与跨平台验收。
- 2026-09-17 重建 WebDriver 测试版后，Windows WebView2 153 的连续写作、打字机、字节保真/冲突、工作区无障碍与新增布局场景以 5/5 通过。布局场景保存了默认视图和 500 字符换行的真实窗口截图，窗口、标题栏、格式栏及正文均无横向溢出。随后两次独立原生进程的恢复验收各 1/1 通过。最后重新构建不含 WebDriver 的 `.manual-test` 程序，并准备 `run-mNkmKA` 隔离验收资料；系统 IME、原生对话框与物理显示设置仍待复核。
- 2026-09-18 重新运行完整 `pnpm check`，格式、ESLint、27 个测试文件中的 139 个单元测试与生产构建全部通过。再次尝试连接 Windows Computer Use 时，在列举窗口前因系统原生管道不可用（OS error 2）失败；未将系统 IME、原生对话框或显示项目误报为通过。
- 2026-09-18 原生套件新增中文空格目录的项目文档闭环：真实 Tauri/WebView2 通过授权根打开嵌套 Markdown、读取相对路径 PNG、保存修改并通过 Rust 全局搜索定位已保存内容；完整原生场景以 6/6 通过。工作区选择仍使用仅供 WebDriver 的预置根，系统文件夹选择器不在此项通过范围内。随后重新构建不含 WebDriver 的 `.manual-test` 程序（SHA-256 `131e3d5153a12b461220eaeaf7c274a5417b3f9e7d36af0234544cc8a40856f2`），准备 `run-5wnGwt` 隔离验收资料，尚未运行系统手动项目。
- 2026-09-18 根据界面反馈把新建、打开、打开文件夹、最近文件与另存为收进“文件”菜单，保留查找和保存入口。改版后完整 `pnpm check`、62/62 浏览器场景和 6/6 Windows WebView2 原生场景通过；1100 与 360 px 截图已复核，顶部与正文没有横向溢出。最新无 WebDriver 验收程序 SHA-256 为 `5d7057dec99498c0ed315b2b8c54dfdbfe9e3622b0a090a130bda44ad5e7c332`，`run-8SGwsU` 已准备但仍无系统操作结果。
- 2026-09-18 追加真实原生缩窗：本机 125% DPI 下 WebView 内容宽度约 346 CSS px，500 字符长行在编辑器重新排版后，页面、顶部、格式栏和正文均无横向溢出，文件菜单保持在窗口内。为避免格式栏最窄宽度时换行，将无序列表命令收入“更多格式”。再次通过完整 `pnpm check`、62/62 浏览器和 6/6 原生场景。最新无 WebDriver 二进制 SHA-256 为 `630ea618e079c721e4929917627a9e00df1cb66df14b201c324084b0d8e211f9`，`run-QYPPen` 仅准备，未完成系统 IME/对话框/物理显示验收。

## 当前未提交文件

已修改：

- `README.md`
- `.github/workflows/ci.yml`
- `apps/desktop/package.json`
- `apps/desktop/src/main.tsx`
- `apps/desktop/vite.config.ts`
- `apps/desktop/src-tauri/capabilities/default.json`
- `apps/desktop/src-tauri/src/lib.rs`
- `docs/ROADMAP.md`
- `docs/TYPORA_PARITY_PLAN.md`
- `packages/editor-core/package.json`
- `packages/editor-core/src/index.ts`
- `packages/editor-core/src/progressive-rendering.test.ts`
- `packages/editor-core/src/progressive-rendering.ts`
- `packages/editor-core/src/source-editor.ts`
- `packages/markdown/src/export.ts`
- `packages/markdown/src/index.ts`
- `packages/ui/src/index.tsx`
- `packages/ui/src/settings.ts`
- `packages/ui/src/settings.test.ts`
- `packages/ui/src/styles.css`
- `playwright.config.ts`
- `pnpm-lock.yaml`
- `package.json`、`pnpm-workspace.yaml`
- `apps/desktop/src-tauri/Cargo.toml`、`Cargo.lock`、`tauri.conf.json`
- `tests/e2e/desktop.spec.ts`

新增但未跟踪：

- `packages/editor-core/src/formatting.ts`
- `packages/editor-core/src/formatting.test.ts`
- `packages/editor-core/src/input-assistance.test.ts`
- `packages/editor-core/src/table.ts`
- `packages/editor-core/src/table.test.ts`
- `packages/editor-core/src/outline.ts`
- `packages/editor-core/src/outline.test.ts`
- `packages/editor-core/src/statistics.ts`
- `packages/editor-core/src/statistics.test.ts`
- `packages/markdown/src/extensions.ts`
- `packages/markdown/src/extensions.test.ts`
- `packages/markdown/src/profile.ts`
- `packages/markdown/src/profile.test.ts`
- `docs/M4_PROGRESS.md`（本文档）
- `apps/desktop/src-tauri/tauri.webdriver.conf.json`
- `apps/desktop/src-tauri/tauri.manual.conf.json`
- `wdio.native.conf.mjs`
- `scripts/native-restart-test.mjs`
- `scripts/native-manual-acceptance.mjs`
- `scripts/native-manual-evidence.mjs`
- `tests/native/fixtures.mjs`、`m4-native.spec.mjs`、`restart-restore.spec.mjs`、`README.md`
- `tests/e2e/global-setup.ts`
- `tests/native/manual-evidence.test.ts`

## 下一步：M4 原生与跨平台验收

### 目标架构

在不把 Web 结果外推为桌面结果的前提下，用同一组文档和操作验证 Windows 原生壳及其他支持平台，完成 M4 退出门禁。

建议按以下顺序继续：

1. 在 Windows 原生窗口人工复核系统中文 IME及原生打开/另存为/导出与打印对话框；现有原生自动验收已覆盖合成输入下的配对、撤销重做、查找替换、模式切换、打字机滚动几何、打印入口、WebView 重载恢复和进程退出后重启恢复。
2. 提交或创建 PR 后观察新增的 Ubuntu/Windows/macOS Playwright 矩阵，修复键盘修饰键、字体或滚动差异；不能以工作流配置存在代替实际绿灯。
3. 在真实 Tauri 窗口复核已由浏览器契约场景覆盖的混合预览写作、恢复、另存为和 HTML 导出连续流程；所有平台证据齐全后再将 M4 标记为完成。

### 后续 M4 待办

- 完成 Windows 原生与其他目标平台回归；本轮性能门禁已独立复测通过。
- 根据跨平台证据修复差异后，才可把 M4 标记为完成。

## 继续执行时的检查清单

1. 运行 `git status --short`，确认上述工作区修改仍然存在，不要覆盖用户或其他并行修改。
2. 先阅读 `packages/markdown/src/export.ts`、`packages/editor-core/src/progressive-rendering.ts` 和本文件。
3. 搜索继续使用 CodeMirror 状态和事务；统计只保留派生结果，不复制 Markdown 文档。
4. 保持以下约束：Markdown 为唯一规范数据；所有预览都可回到源码；不允许脚本或 iframe；异步渲染隔离；装饰尽量限制在视口附近；不得破坏 CRLF、Unicode、多选区、撤销和 IME 行为。
5. 完成一组可独立验收的变更后运行：

   ```powershell
   pnpm check
   pnpm test:e2e
   pnpm benchmark
   ```

6. 验证通过后更新本文档与 M4 路线图；在用户明确要求前不要擅自提交或重置工作区。
