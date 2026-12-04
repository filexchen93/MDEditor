import { EditorSelection } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createTableFromTextTransaction } from "./table-from-text.js";

function selected(text: string, from = 0, to = text.length) {
  return createSourceEditorState({ text, mode: "source" }).update({
    selection: EditorSelection.single(from, to),
  }).state;
}

describe("convert a data selection to a Markdown table", () => {
  it("parses CSV quoting, escaped quotes, and field newlines", () => {
    const state = selected('姓名,备注\n"林,周","他说""好""\n并继续"');
    const transaction = createTableFromTextTransaction(state);
    expect(transaction).not.toBeNull();
    const next = state.update(transaction!).state;
    expect(next.doc.toString()).toBe(
      '| 姓名 | 备注 |\n| --- | --- |\n| 林,周 | 他说"好"<br>并继续 |',
    );
    expect(
      next.sliceDoc(next.selection.main.head, next.selection.main.head + 3),
    ).toBe("林,周");
  });

  it("preserves sparse TSV data and keeps punctuation literal", () => {
    const state = selected("A\tB\tC\n甲|乙\t\t==重点== $x$ &amp;");
    const transaction = createTableFromTextTransaction(state);
    expect(transaction).not.toBeNull();
    expect(state.update(transaction!).state.doc.toString()).toBe(
      "| A | B | C |\n| --- | --- | --- |\n| 甲\\|乙 |  | \\=\\=重点\\=\\= \\$x\\$ \\&amp; |",
    );
  });

  it.each([
    [
      "开头\n名称,数量\n甲,3\n末尾",
      "名称,数量\n甲,3",
      "开头\n\n| 名称 | 数量 |\n| --- | --- |\n| 甲 | 3 |\n\n末尾",
    ],
    [
      "> 名称,数量\n> 甲,3\n>\n> 末尾",
      "> 名称,数量\n> 甲,3",
      "> | 名称 | 数量 |\n> | --- | --- |\n> | 甲 | 3 |\n>\n> 末尾",
    ],
    [
      "- 名称,数量\n  甲,3\n- 下一项",
      "- 名称,数量\n  甲,3",
      "- | 名称 | 数量 |\n  | --- | --- |\n  | 甲 | 3 |\n- 下一项",
    ],
  ])(
    "retains the container and isolates adjacent text in %s",
    (text, data, expected) => {
      const from = text.indexOf(data);
      const state = selected(text, from, from + data.length);
      const transaction = createTableFromTextTransaction(state);
      expect(transaction).not.toBeNull();
      expect(state.update(transaction!).state.doc.toString()).toBe(expected);
    },
  );

  it.each([
    ["A,B\nx,y,z", "A,B\nx,y,z"],
    ['A,B\nx,"unclosed', 'A,B\nx,"unclosed'],
    ["prefix A,B\nx,y", "A,B\nx,y"],
    ["A,B\nx,y suffix", "A,B\nx,y"],
    ["```csv\nA,B\nx,y\n```", "A,B\nx,y"],
    ["$$\nA,B\nx,y\n$$", "A,B\nx,y"],
  ])(
    "leaves partial, malformed, or protected data untouched in %s",
    (text, data) => {
      const from = text.indexOf(data);
      expect(
        createTableFromTextTransaction(
          selected(text, from, from + data.length),
        ),
      ).toBeNull();
    },
  );
});
