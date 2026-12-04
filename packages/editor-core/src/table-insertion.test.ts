import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createTableInsertionTransaction } from "./formatting.js";
import { parseGfmTable } from "./table.js";

describe("sized table insertion", () => {
  it("inserts the chosen dimensions and leaves a writable first data cell", () => {
    const initial = createSourceEditorState({ text: "" });
    const state = initial.update(
      createTableInsertionTransaction(initial, { columns: 4, rows: 3 })!,
    ).state;
    const model = parseGfmTable(state.doc.toString())!;
    expect(model.header).toEqual(["列 1", "列 2", "列 3", "列 4"]);
    expect(model.rows).toHaveLength(3);
    expect(model.rows.every((row) => row.length === 4)).toBe(true);
    const next = state.update({
      changes: { from: state.selection.main.head, insert: "中文🙂" },
    }).state;
    expect(parseGfmTable(next.doc.toString())?.rows[0]?.[0]).toBe("中文🙂");
  });
  it("preserves selected text and inserts after paragraphs, lists and fenced blocks", () => {
    for (const text of [
      "中文段落",
      "- one\n- two",
      "```md\n代码\n```",
      "| h |\n| --- |\n| cell |",
    ]) {
      const initial = createSourceEditorState({
        text: `${text}\n\n后文`,
      }).update({ selection: { anchor: 1, head: 2 } }).state;
      const next = initial.update(
        createTableInsertionTransaction(initial, { columns: 1, rows: 1 })!,
      ).state;
      expect(next.doc.toString()).toBe(
        `${text}\n\n| 列 1 |\n| --- |\n|  |\n\n后文`,
      );
    }
  });
  it("validates bounds, retains CRLF and respects read-only documents", () => {
    const initial = createSourceEditorState({
      text: "段落",
      lineSeparator: "\r\n",
    });
    const next = initial.update(
      createTableInsertionTransaction(initial, { columns: 2, rows: 2 })!,
    ).state;
    expect(next.sliceDoc()).toBe(
      "段落\r\n\r\n| 列 1 | 列 2 |\r\n| --- | --- |\r\n|  |  |\r\n|  |  |",
    );
    for (const size of [
      { columns: 0, rows: 1 },
      { columns: 21, rows: 1 },
      { columns: 1, rows: 0 },
      { columns: 1, rows: 101 },
      { columns: 1.5, rows: 2 },
    ])
      expect(createTableInsertionTransaction(initial, size)).toBeNull();
    expect(
      createTableInsertionTransaction(
        createSourceEditorState({ text: "", readOnly: true }),
        { columns: 2, rows: 2 },
      ),
    ).toBeNull();
  });
});
