import { describe, expect, it } from "vitest";
import { Marked } from "marked";
import { ensureSyntaxTree } from "@codemirror/language";
import { undo, redo } from "@codemirror/commands";
import {
  EditorSelection,
  StateEffect,
  type EditorState,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  createMarkdownMarkedExtension,
  createMarkdownProfile,
} from "@mdeditor/markdown";
import { createSourceEditorState } from "./source-editor.js";
import {
  prepareMarkdownFootnote,
  createMarkdownFootnoteEdit,
  createMarkdownFootnoteReferenceEdit,
} from "./footnote-editing.js";
import { dispatchEditorTransactions } from "./selection-history.js";
import { previewCellState, editPreviewCell } from "./table-preview.js";

function select(text: string, anchor = text.length, head = anchor) {
  const state = createSourceEditorState({ text }).update({
    selection: EditorSelection.single(anchor, head),
  }).state;
  // Semantic unit cases require a completed parse; runtime tests cover scheduling.
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  return state;
}
function edit(state: EditorState, content: string) {
  const target = prepareMarkdownFootnote(state);
  expect(target).not.toBeNull();
  const transaction = createMarkdownFootnoteEdit(state, target!, content);
  expect(transaction).not.toBeNull();
  return state.update(transaction!).state;
}
function html(text: string) {
  const parser = new Marked({ async: false, gfm: true });
  parser.use(createMarkdownMarkedExtension(text));
  return parser.parse(text) as string;
}
describe("footnote writing operations", () => {
  it("reuses the first effective definition and preserves selected Markdown and the caret", () => {
    const text =
      "旧文[^sOuRcE]\n\n**所选正文**\n\n[^Source]: 原始说明\n\n[^SOURCE]: 重复定义\n\n[^补记]: 其他说明";
    const start = text.indexOf("**所选");
    const end = text.indexOf("\n\n[^Source]");
    const state = select(text, end, start);
    const target = prepareMarkdownFootnote(state)!;
    expect(target.reusableDefinitions).toEqual([
      { identifier: "Source", content: "原始说明" },
      { identifier: "补记", content: "其他说明" },
    ]);
    const edited = state.update(
      createMarkdownFootnoteReferenceEdit(state, target, "SOURCE")!,
    ).state;
    expect(edited.sliceDoc()).toBe(
      text.replace("**所选正文**", "**所选正文**[^Source]"),
    );
    expect(edited.selection.main.head).toBe(end + "[^Source]".length);
    expect(
      html(edited.sliceDoc()).match(/class="md-footnote-ref"/gu),
    ).toHaveLength(2);
    expect(
      createMarkdownFootnoteReferenceEdit(state, target, "未知"),
    ).toBeNull();
    expect(
      createMarkdownFootnoteReferenceEdit(edited, target, "Source"),
    ).toBeNull();
  });

  it("allows the direct reuse command just after a marker but rejects placement inside one", () => {
    const text = "正文[^一]\n\n[^一]: 原文\n\n[^二]: 补充";
    const after = text.indexOf("]") + 1;
    const state = select(text, after);
    expect(prepareMarkdownFootnote(state)?.existing).toBe(true);
    const target = prepareMarkdownFootnote(state, "reference")!;
    const next = state.update(
      createMarkdownFootnoteReferenceEdit(state, target, "二")!,
    ).state;
    expect(next.sliceDoc()).toBe(text.replace("正文[^一]", "正文[^一][^二]"));
    expect(
      prepareMarkdownFootnote(select(text, after - 2), "reference"),
    ).toBeNull();
    expect(
      prepareMarkdownFootnote(select(text, text.indexOf("原文")), "reference"),
    ).toBeNull();
  });

  it.each([
    ["原文\\", 3],
    [": 原文", 0],
  ])(
    "rejects a marker that would be escaped or parsed as a definition: %s",
    (prose, at) => {
      const state = select(`${prose}\n\n[^来源]: 原注释`, at);
      const target = prepareMarkdownFootnote(state, "reference")!;
      expect(target.reusableDefinitions).toHaveLength(1);
      expect(
        createMarkdownFootnoteReferenceEdit(state, target, "来源"),
      ).toBeNull();
    },
  );
  it("does not retain cell ownership for a reverse selection extending into an appended prose block", () => {
    const text = "| H | N |\n| --- | --- |\n| 中文 | 保留 |";
    let state = select(text, text.indexOf("中文") + 1);
    state = state.update({
      effects: StateEffect.appendConfig.of(previewCellState),
    }).state;
    state = state.update({
      effects: editPreviewCell.of({
        from: 0,
        to: text.length,
        row: 1,
        column: 0,
      }),
    }).state;
    const next = state.update({
      changes: { from: text.length, insert: "\n\n后文" },
      selection: EditorSelection.single(
        text.length + 4,
        text.indexOf("中文") + 1,
      ),
    }).state;
    expect(next.field(previewCellState)).toBeNull();
    expect(next.selection.main.from).toBe(text.indexOf("中文") + 1);
    expect(next.selection.main.to).toBe(text.length + 4);
  });
  it.each([
    "| H | N |\n| --- | --- |\n| 中文 | 保留 |",
    "H | N\n--- | ---\n中文 | 保留",
  ])(
    "retains the active cell when a new definition follows the table at EOF: %s",
    (text) => {
      let state = select(text, text.indexOf("中文") + 2);
      state = state.update({
        effects: StateEffect.appendConfig.of(previewCellState),
      }).state;
      state = state.update({
        effects: editPreviewCell.of({
          from: 0,
          to: text.length,
          row: 1,
          column: 0,
        }),
      }).state;
      const next = edit(state, "脚注说明");
      const cell = next.field(previewCellState);
      expect(cell).not.toBeNull();
      expect(cell?.to).toBe(next.sliceDoc().indexOf("\n\n"));
      expect(cell?.row).toBe(1);
      expect(cell?.column).toBe(0);
      expect(next.sliceDoc()).toContain("中文[^1]");
    },
  );
  it("starts an empty document and leaves a prose caret after the reference", () => {
    const next = edit(select(""), "中文来源😀");
    expect(next.sliceDoc()).toBe("[^1]\n\n[^1]: 中文来源😀");
    expect(next.selection.main.head).toBe(4);
    expect(html(next.sliceDoc())).toContain('class="md-footnote-ref"');
    expect(html(next.sliceDoc())).toContain("中文来源😀");
  });
  it.each([false, true])(
    "preserves selected text and its styles, reverse=%s",
    (reverse) => {
      const text = "# **中文正文**\n\n后文";
      const initial = select(text, reverse ? 8 : 4, reverse ? 4 : 8);
      const next = edit(initial, "*说明*\n换行\n\n第二段");
      expect(next.sliceDoc()).toBe(
        "# **中文正文[^1]**\n\n[^1]: *说明*\n    换行\n    \n    第二段\n\n后文",
      );
      expect(html(next.sliceDoc())).toContain("<em>说明</em>");
      expect(html(next.sliceDoc())).toContain("<p>第二段</p>");
      expect(next.selection.main.head).toBe(12);
    },
  );
  it.each([
    [
      "- 当前事项\n- 后续事项\n\n尾部",
      6,
      "- 当前事项[^1]\n- 后续事项\n\n[^1]: 说明\n\n尾部",
    ],
    [
      "> - [x] 中文\n> - 后续\n\n尾部",
      10,
      "> - [x] 中文[^1]\n> - 后续\n\n[^1]: 说明\n\n尾部",
    ],
    ["# 标题 #\n\n尾部", 6, "# 标题[^1] #\n\n[^1]: 说明\n\n尾部"],
    [
      "| H | N |\n| --- | --- |\n| 中文 | 保留 |\n\n后文",
      28,
      "| H | N |\n| --- | --- |\n| 中文[^1] | 保留 |\n\n[^1]: 说明\n\n后文",
    ],
    ["- ", 2, "- [^1]\n\n[^1]: 说明"],
    ["> ", 2, "> [^1]\n\n[^1]: 说明"],
    ["正文\n\n```txt\n未闭合", 2, "正文[^1]\n\n[^1]: 说明\n\n```txt\n未闭合"],
  ])("retains structural boundaries in %s", (text, at, expected) => {
    const next = edit(select(text, at), "说明");
    expect(next.sliceDoc()).toBe(expected);
    expect(html(next.sliceDoc())).toContain('class="md-footnote-ref"');
  });
  it("reserves existing definitions, unresolved references and literal labels", () => {
    const text = "正文[^2]\n\n[^3]: 已有\n\n`[^1]`\n\n```txt\n[^4]\n```";
    const initial = select(text, 1);
    expect(prepareMarkdownFootnote(initial)?.identifier).toBe("5");
    const next = edit(initial, "新定义");
    expect(next.sliceDoc()).toContain("正[^5]文[^2]");
    expect(next.sliceDoc()).toContain("[^5]: 新定义");
    expect(next.sliceDoc()).toContain("`[^1]`");
  });
  it("completes an unresolved Unicode reference without adding another marker", () => {
    const initial = select("正文[^来源]和后文", 5);
    const target = prepareMarkdownFootnote(initial)!;
    expect(target.existing).toBe(true);
    expect(target.definition).toBeNull();
    expect(target.identifier).toBe("来源");
    const next = edit(initial, "补全资料");
    expect(next.sliceDoc()).toBe("正文[^来源]和后文\n\n[^来源]: 补全资料");
    expect(next.selection.main.head).toBe(7);
  });
  it("updates one shared definition and keeps links, spelling and other notes untouched", () => {
    const text =
      '正文[^A]，再次[^a]。\n\n[^A]: **原文** [网址](target.md "title")\n    续行\n\n[^other]: 不变';
    const initial = select(text, 4);
    const target = prepareMarkdownFootnote(initial)!;
    expect(target.references).toBe(2);
    expect(target.content).toBe('**原文** [网址](target.md "title")\n续行');
    const next = edit(initial, "新文\n\n第二段");
    expect(next.sliceDoc()).toBe(
      text.replace(
        '**原文** [网址](target.md "title")\n    续行',
        "新文\n    \n    第二段",
      ),
    );
    expect(html(next.sliceDoc()).match(/md-footnote-backref/gu)).toHaveLength(
      2,
    );
  });
  it.each([
    ["> [^a]: 内容\n>     续行\n\n后文", "> [^a]: 新文\n>     段落\n\n后文"],
    [
      "- 正文[^a]\n\n  [^a]: 内容\n      续行\n\n后文",
      "- 正文[^a]\n\n  [^a]: 新文\n      段落\n\n后文",
    ],
    [
      "> - [^a]: 内容\n>       续行\n\n后文",
      "> - [^a]: 新文\n>       段落\n\n后文",
    ],
  ])(
    "edits a nested definition with its exact outer container: %s",
    (text, expected) => {
      const next = edit(select(text, text.indexOf("内容") + 1), "新文\n段落");
      expect(next.sliceDoc()).toBe(expected);
    },
  );
  it("reads an existing multi-paragraph definition without consuming later prose", () => {
    const text = "正文[^a]\n\n[^a]: 首段\n\n    第二段\n\n后文";
    const initial = select(text, 3);
    expect(prepareMarkdownFootnote(initial)?.content).toBe("首段\n\n第二段");
    const next = edit(initial, "新段");
    expect(next.sliceDoc()).toBe("正文[^a]\n\n[^a]: 新段\n\n后文");
  });
  it("keeps an unchanged definition byte-for-byte and does not create history", () => {
    const text = "正文[^a]\n\n  [^a]:   内容\n\t续行\n\n后文";
    const initial = select(text, 3);
    const target = prepareMarkdownFootnote(initial)!;
    const transaction = initial.update(
      createMarkdownFootnoteEdit(initial, target, target.content)!,
    );
    expect(transaction.docChanged).toBe(false);
    expect(transaction.state.sliceDoc()).toBe(text);
  });
  it("makes duplicate definitions explicit and edits the first renderer-owned definition", () => {
    const text = "正文[^a]\n\n[^a]: 首定义\n\n[^A]: 重复定义";
    const initial = select(text, text.indexOf("重复") + 1);
    expect(prepareMarkdownFootnote(initial)?.duplicateDefinitions).toBe(2);
    expect(edit(initial, "新定义").sliceDoc()).toBe(
      text.replace("首定义", "新定义"),
    );
  });
  it.each([
    ["```txt\n[^a]: 代码\n```", "代码"],
    ["    缩进代码[^a]", "代码"],
    ["`行内代码`", "代码"],
    ["[链接](target.md)", "链接"],
    ["![图片](image.png)", "图片"],
    ["<script>raw", "raw"],
    ["<!-- 注释 -->", "注释"],
    ["$$\nx^2\n$$", "x^2"],
    ["正文 $x^2$", "x^2"],
    ["---\ntitle: 数据\n---", "数据"],
  ])("refuses to insert inside protected Markdown: %s", (text, word) => {
    expect(
      prepareMarkdownFootnote(select(text, text.indexOf(word) + 1)),
    ).toBeNull();
  });
  it("does not treat escaped or literal reference spelling as an existing note", () => {
    const text = "转义 \\[^a]，代码 `[^b]`，正文";
    expect(
      prepareMarkdownFootnote(select(text, text.indexOf("a")))?.existing,
    ).toBe(false);
    expect(prepareMarkdownFootnote(select(text, text.indexOf("b")))).toBeNull();
  });
  it("preserves CRLF and a final newline", () => {
    const initial = createSourceEditorState({
      text: "中文\r\n\r\n后文\r\n",
      lineSeparator: "\r\n",
    }).update({ selection: { anchor: 2 } }).state;
    const next = edit(initial, "首段\r\n\r\n次段");
    expect(next.sliceDoc()).toBe(
      "中文[^1]\r\n\r\n[^1]: 首段\r\n    \r\n    次段\r\n\r\n后文\r\n",
    );
    expect(next.selection.main.head).toBe(6);
  });
  it("rejects empty content, changed snapshots, read-only state and disabled footnotes", () => {
    const initial = select("正文", 2);
    const target = prepareMarkdownFootnote(initial)!;
    expect(createMarkdownFootnoteEdit(initial, target, " \n ")).toBeNull();
    expect(
      createMarkdownFootnoteEdit(
        initial.update({ changes: { from: 0, insert: "变化" } }).state,
        target,
        "说明",
      ),
    ).toBeNull();
    const readOnly = createSourceEditorState({ text: "正文", readOnly: true });
    expect(
      createMarkdownFootnoteEdit(
        readOnly,
        prepareMarkdownFootnote(readOnly)!,
        "说明",
      ),
    ).toBeNull();
    expect(
      prepareMarkdownFootnote(
        createSourceEditorState({
          text: "正文",
          markdownProfile: createMarkdownProfile({
            footnotes: false,
          }),
        }),
      ),
    ).toBeNull();
  });
  it("restores exact original source and selection with one undo and one redo", () => {
    let state = select("中文原文", 3, 1);
    const original = state;
    const view = {
      get state() {
        return state;
      },
      update(transactions: readonly Transaction[]) {
        state = transactions.at(-1)!.state;
      },
      dispatch(spec: TransactionSpec) {
        dispatchEditorTransactions([state.update(spec)], view);
      },
    } as unknown as EditorView;
    view.dispatch(
      createMarkdownFootnoteEdit(
        state,
        prepareMarkdownFootnote(state)!,
        "首段\n\n次段",
      )!,
    );
    const inserted = state;
    undo({
      state,
      dispatch: (transaction: Transaction) =>
        dispatchEditorTransactions([transaction], view),
    });
    expect(state.sliceDoc()).toBe(original.sliceDoc());
    expect(state.selection.eq(original.selection)).toBe(true);
    redo({
      state,
      dispatch: (transaction: Transaction) =>
        dispatchEditorTransactions([transaction], view),
    });
    expect(state.sliceDoc()).toBe(inserted.sliceDoc());
    expect(state.selection.eq(inserted.selection)).toBe(true);
  });
  it.each([
    [
      "> [^a]: 引用脚注\n>\n>     次段\n\n    外部代码\n\n正文[^a]",
      "> [^a]: 新定义\n\n    外部代码\n\n正文[^a]",
    ],
    [
      "- [^a]: 列表脚注\n\n      次段\n\n- 后项\n\n正文[^a]",
      "- [^a]: 新定义\n\n- 后项\n\n正文[^a]",
    ],
    [
      "> -    [^a]: 嵌套\n>\n>          次段\n\n尾部",
      "> -    [^a]: 新定义\n\n尾部",
    ],
    [
      "> [^a]: 引用脚注\n\n  外部正文[^b]\n\n[^b]: 外部脚注",
      "> [^a]: 新定义\n\n  外部正文[^b]\n\n[^b]: 外部脚注",
    ],
  ])(
    "never consumes a different container while editing %s",
    (text, expected) => {
      const next = edit(select(text, text.indexOf("[^a]") + 2), "新定义");
      expect(next.sliceDoc()).toBe(expected);
    },
  );
});
