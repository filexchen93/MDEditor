import { describe, expect, it } from "vitest";
import { undo, redo } from "@codemirror/commands";
import {
  EditorSelection,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { marked, type Token } from "marked";
import { createSourceEditorState } from "./source-editor.js";
import {
  createDiagramInsertionTransaction,
  diagramTemplates,
  type DiagramTemplateId,
} from "./diagram-insertion.js";
import { dispatchEditorTransactions } from "./selection-history.js";

function diagrams(text: string): string[] {
  const sources: string[] = [];
  void marked.walkTokens(marked.lexer(text), (token: Token) => {
    if (
      token.type === "code" &&
      token.lang === "mermaid" &&
      typeof token.text === "string"
    )
      sources.push(token.text);
  });
  return sources;
}
function select(text: string, at: number, head = at) {
  return createSourceEditorState({ text }).update({
    selection: EditorSelection.single(at, head),
  }).state;
}

describe("diagram template insertion", () => {
  it.each(diagramTemplates)(
    "inserts an editable and independently parsed $label",
    (template) => {
      const initial = select("", 0);
      const next = initial.update(
        createDiagramInsertionTransaction(initial, template.id)!,
      ).state;
      expect(diagrams(next.sliceDoc())).toEqual([template.source]);
      expect(
        next.sliceDoc(next.selection.main.from, next.selection.main.to),
      ).toBe(template.edit);
      const changed = next.update({
        changes: {
          from: next.selection.main.from,
          to: next.selection.main.to,
          insert: "中文😀",
        },
      }).state;
      expect(diagrams(changed.sliceDoc())[0]).toContain("中文😀");
      expect(next.sliceDoc().endsWith("\n")).toBe(false);
    },
  );

  it.each([
    ["普通中文段落", "段落"],
    ["# 中文标题", "标题"],
    ["标题\n===", "标题"],
    ["`行内代码`和[链接](target.md)", "代码"],
    ["```txt\n原代码\n```", "代码"],
    ["~~~txt\n原代码\n~~~", "代码"],
    ["    缩进代码\n    下一行", "代码"],
    ["$$\nx^2\n$$", "x^2"],
    ["| h |\n| --- |\n| 单元格 |", "单元格"],
    ["---\ntitle: 中文\n---", "中文"],
  ])("preserves a whole containing block: %s", (block, word) => {
    const text = block + "\n\n后文";
    const initial = select(text, text.indexOf(word) + 1);
    const next = initial.update(
      createDiagramInsertionTransaction(initial, "flowchart")!,
    ).state;
    expect(next.sliceDoc()).toBe(
      block + "\n\n```mermaid\n" + diagramTemplates[0].source + "\n```\n\n后文",
    );
    expect(diagrams(next.sliceDoc())).toEqual([diagramTemplates[0].source]);
  });

  it.each([
    ["- 当前事项\n- 下一事项", "事项", "  "],
    ["12. 当前事项\n13. 下一事项", "事项", "    "],
    ["- [x] 当前任务\n- 下一事项", "任务", "  "],
    ["> 当前引用\n>\n> 后续引用", "引用", "> "],
    ["> - 当前事项\n> - 下一事项", "事项", ">   "],
    ["- 外层\n  > 当前引用\n\n后文", "引用", "  > "],
    ["> - [x] 当前任务\n>\n>   后续段落", "任务", ">   "],
    ["> 当前引用\n懒续行\n\n后文", "续行", "> "],
    ["- 当前事项\n  ```txt\n  原代码\n  ```\n- 下一事项", "代码", "  "],
  ])("retains nested ownership in %s", (text, word, prefix) => {
    const initial = select(text, text.indexOf(word) + 1);
    const next = initial.update(
      createDiagramInsertionTransaction(initial, "sequence")!,
    ).state;
    const inserted: { from: number; text: string }[] = [];
    initial
      .update(createDiagramInsertionTransaction(initial, "sequence")!)
      .changes.iterChanges((from, to, _a, _b, value) => {
        expect(from).toBe(to);
        inserted.push({ from, text: value.toString() });
      });
    expect(inserted).toHaveLength(1);
    expect(next.sliceDoc().replace(inserted[0]!.text, "")).toBe(text);
    expect(diagrams(next.sliceDoc())).toEqual([diagramTemplates[1].source]);
    const tokens = marked.lexer(next.sliceDoc());
    expect(tokens[0]?.type).toBe(marked.lexer(text)[0]?.type);
    expect(inserted[0]!.text).toContain("\n" + prefix + "```mermaid\n");
    expect(
      next.sliceDoc(next.selection.main.from, next.selection.main.to),
    ).toBe("请求内容");
  });

  it("keeps the nearest item when the caret is exactly at its paragraph end", () => {
    const text = "> - 当前事项\n> - 下一事项";
    const initial = select(text, text.indexOf("\n"));
    const next = initial.update(
      createDiagramInsertionTransaction(initial, "flowchart")!,
    ).state;
    expect(next.sliceDoc()).toContain("> - 当前事项\n>\n>   ```mermaid\n");
    expect(next.sliceDoc()).toContain("\n>   ```\n>\n> - 下一事项");
    expect(diagrams(next.sliceDoc())).toEqual([diagramTemplates[0].source]);
  });

  it.each([
    ["- ", "  "],
    ["> ", "> "],
    ["> - [ ] ", ">   "],
  ])("retains an empty marked container: %s", (text, prefix) => {
    const initial = select(text, text.length);
    const next = initial.update(
      createDiagramInsertionTransaction(initial, "flowchart")!,
    ).state;
    expect(next.sliceDoc()).toContain("\n" + prefix + "```mermaid\n");
    expect(diagrams(next.sliceDoc())).toEqual([diagramTemplates[0].source]);
    expect(marked.lexer(next.sliceDoc())[0]?.type).toBe(
      marked.lexer(text)[0]?.type,
    );
  });

  it("preserves a reverse selection spanning blocks and inserts after its far end", () => {
    const text = "第一段\n\n第二段\n\n尾部";
    const initial = select(text, 8, 1);
    const next = initial.update(
      createDiagramInsertionTransaction(initial, "pie")!,
    ).state;
    expect(next.sliceDoc().startsWith("第一段\n\n第二段\n\n```mermaid")).toBe(
      true,
    );
    expect(next.sliceDoc().endsWith("尾部")).toBe(true);
    expect(diagrams(next.sliceDoc())).toEqual([diagramTemplates[5].source]);
  });

  it("preserves CRLF while selection offsets stay in document coordinates", () => {
    const initial = createSourceEditorState({
      text: "> 中文\r\n> 后文",
      lineSeparator: "\r\n",
    }).update({ selection: { anchor: 3 } }).state;
    const next = initial.update(
      createDiagramInsertionTransaction(initial, "state")!,
    ).state;
    expect(next.sliceDoc()).toContain("\r\n> ```mermaid\r\n");
    expect(next.sliceDoc().replaceAll("\r\n", "")).not.toContain("\n");
    expect(
      next.sliceDoc(next.selection.main.from, next.selection.main.to),
    ).toBe("处理中");
  });

  it.each([
    "```txt\n未闭合",
    "> ```txt\n> 未闭合",
    "<script>\n未闭合",
    "<!-- 未闭合",
  ])("refuses a block that may absorb the new diagram: %s", (text) => {
    expect(
      createDiagramInsertionTransaction(select(text, text.length), "flowchart"),
    ).toBeNull();
  });

  it("rejects unknown templates and read-only documents without mutations", () => {
    expect(
      createDiagramInsertionTransaction(
        select("中文", 1),
        "invalid" as DiagramTemplateId,
      ),
    ).toBeNull();
    expect(
      createDiagramInsertionTransaction(
        createSourceEditorState({ text: "中文", readOnly: true }),
        "pie",
      ),
    ).toBeNull();
  });

  it("undoes and redoes the insertion with the exact original and editable selections", () => {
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
    view.dispatch(createDiagramInsertionTransaction(state, "flowchart")!);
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
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("处理事项");
  });
});
