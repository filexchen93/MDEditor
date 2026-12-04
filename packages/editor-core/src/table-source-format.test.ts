import { redo, undo } from "@codemirror/commands";
import { EditorSelection, type Transaction } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createTableEditTransaction,
  getTableEditAvailability,
} from "./table.js";

function at(
  text: string,
  needle: string,
  end = 0,
  lineSeparator: "\n" | "\r\n" = "\n",
) {
  const state = createSourceEditorState({
    text: text.replaceAll("\n", lineSeparator),
    lineSeparator,
  });
  const start = text.indexOf(needle);
  return state.update({ selection: EditorSelection.single(start + end, start) })
    .state;
}

describe("format table source", () => {
  it("aligns CJK and emoji cells and preserves delimiter alignment", () => {
    const original =
      "|城市|代码|说明|\n|:---|:---:|---:|\n|北京|B-2|短|\n|武汉|👩‍💻|完成|";
    const state = at(original, "B-2", 3);
    expect(getTableEditAvailability(state).formatTableSource).toBe(true);
    const formatted = createTableEditTransaction(state, "formatTableSource")!;
    expect(formatted).not.toBeNull();
    const next = state.update(formatted).state;
    expect(next.sliceDoc()).toBe(
      "| 城市 | 代码  | 说明 |\n| :--- | :---: | ---: |\n| 北京 | B-2   | 短   |\n| 武汉 | 👩‍💻    | 完成 |",
    );
    expect(next.selection.main.anchor).toBeGreaterThan(
      next.selection.main.head,
    );
    expect(
      next.sliceDoc(next.selection.main.from, next.selection.main.to),
    ).toBe("B-2");
    expect(createTableEditTransaction(next, "formatTableSource")).toEqual({});
  });

  it("formats a quoted list table with CRLF and never rewrites links or escaped pipes", () => {
    const original =
      "> - 说明\n>\n>   名称|值\n>   ---|:---\n>   [文档](file.md)|a\\|b\n>   |短|末尾|保留附带字样|\n>\n> - 后续";
    let state = at(original, "a\\|b", 4, "\r\n");
    const fmt = createTableEditTransaction(state, "formatTableSource");
    expect(fmt).not.toBeNull();
    const apply = (tr: Transaction) => {
      state = tr.state;
    };
    apply(state.update(fmt!));
    const expected = [
      "> - 说明",
      ">",
      ">   | 名称            | 值   |",
      ">   | --------------- | :--- |",
      ">   | [文档](file.md) | a\\|b |",
      ">   | 短              | 末尾 | 保留附带字样 |",
      ">",
      "> - 后续",
    ].join("\r\n");
    expect(state.sliceDoc()).toBe(expected);
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("a\\|b");
    expect(undo({ state, dispatch: apply })).toBe(true);
    expect(state.sliceDoc()).toBe(original.replaceAll("\n", "\r\n"));
    expect(redo({ state, dispatch: apply })).toBe(true);
    expect(state.sliceDoc()).toBe(expected);
  });

  it("keeps short rows and combines accented characters into one display column", () => {
    const original = "|A|BB|\n|---|---|\n|e\u0301|\n|xy|丙丁|";
    const state = at(original, "e\u0301", 2);
    const next = state.update(
      createTableEditTransaction(state, "formatTableSource")!,
    ).state;
    expect(next.sliceDoc()).toBe(
      "| A   | BB   |\n| --- | ---- |\n| e\u0301   |\n| xy  | 丙丁 |",
    );
    expect(
      next.sliceDoc(next.selection.main.from, next.selection.main.to),
    ).toBe("e\u0301");
  });

  it("preserves an oversized value and avoids propagating its width into other rows", () => {
    const long = "x".repeat(4096);
    const original = "|name|other|\n|---|---|\n|" + long + "|v|\n|small|y|";
    const state = at(original, "small");
    const next = state.update(
      createTableEditTransaction(state, "formatTableSource")!,
    ).state;
    expect(next.sliceDoc()).toContain("| " + long + " | v");
    expect(next.doc.line(4).length).toBeLessThan(100);
  });

  it("does not target ordinary prose or a selection spanning raw table separators", () => {
    expect(
      createTableEditTransaction(
        at("ordinary prose", "prose"),
        "formatTableSource",
      ),
    ).toBeNull();
    expect(
      createTableEditTransaction(
        at("| A | B |\n| --- | --- |\n| x | y |", "x | y", 5),
        "formatTableSource",
      ),
    ).toBeNull();
  });
});
