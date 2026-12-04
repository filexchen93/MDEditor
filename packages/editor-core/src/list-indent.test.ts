import { describe, expect, it } from "vitest";
import {
  EditorSelection,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { undo, redo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { createSourceEditorState } from "./source-editor.js";
import {
  createListIndentTransaction,
  getListIndentAvailability,
} from "./list-indent.js";

function keyboard(
  text: string,
  key: string,
  selection?: EditorSelection,
  options: { readOnly?: boolean; lineSeparator?: "\r\n" | "\n" } = {},
) {
  const at = text.indexOf("|");
  let state = createSourceEditorState({
    ...options,
    text: selection ? text : text.replace("|", ""),
  });
  state = state.update({
    selection: selection ?? EditorSelection.cursor(at),
  }).state;
  const dispatch = (spec: Transaction | TransactionSpec) => {
    state = spec instanceof Transaction ? spec.state : state.update(spec).state;
  };
  const view = {
    get state() {
      return state;
    },
    dispatch,
  } as EditorView;
  const handled = state
    .facet(keymap)
    .flat()
    .filter((binding) => binding.key === key)
    .some((binding) => binding.run?.(view));
  return {
    get state() {
      return state;
    },
    view,
    handled,
  };
}

describe("list level keyboard editing", () => {
  for (const [name, before, after] of [
    ["bullet", "- 调研\n- 编写|方案\n- 发布", "- 调研\n  - 编写|方案\n- 发布"],
    [
      "descendants",
      "- a\n- b|\n  - child\n\n    continued\n- c",
      "- a\n  - b|\n    - child\n\n      continued\n- c",
    ],
    [
      "ordered",
      "9. first\n10. sec|ond\n11. third",
      "9. first\n   10. sec|ond\n11. third",
    ],
    ["task", "- [x] first\n- [ ] sec|ond", "- [x] first\n  - [ ] sec|ond"],
    ["quote", "> - first\n> - sec|ond", "> - first\n>   - sec|ond"],
  ]) {
    it(`Tab nests the whole ${name} item and supports one undo/redo`, () => {
      const result = keyboard(before!, "Tab");
      expect(result.handled).toBe(true);
      expect(result.state.doc.toString()).toBe(after!.replace("|", ""));
      expect(result.state.selection.main.head).toBe(after!.indexOf("|"));
      expect(undo(result.view)).toBe(true);
      expect(result.state.doc.toString()).toBe(before!.replace("|", ""));
      expect(redo(result.view)).toBe(true);
      expect(result.state.doc.toString()).toBe(after!.replace("|", ""));
    });
  }
  it("Shift-Tab lifts a quoted child with its descendant", () => {
    const result = keyboard(
      "> - parent\n>   - ch|ild\n>     - grandchild\n> - next",
      "Shift-Tab",
    );
    expect(result.handled).toBe(true);
    expect(result.state.doc.toString()).toBe(
      "> - parent\n> - child\n>   - grandchild\n> - next",
    );
  });
});

describe("list indentation structure and boundaries", () => {
  it("reparses moved code, math and quoted continuations at the intended list depth", () => {
    for (const body of [
      "  continued\n\n  ```js\n  const x = 1\n  ```",
      "  $$\n  x+y\n  $$",
      "lazy continuation",
    ]) {
      const quoted = body.startsWith("lazy");
      const before = quoted
        ? `> - a\n> - b|\n${body}`
        : `- a\n- b|\n${body}\n- last`;
      const r = keyboard(before, "Tab");
      const tree = ensureSyntaxTree(r.state, r.state.doc.length, 100)!;
      let node = tree.resolveInner(r.state.doc.toString().indexOf("b"), 1);
      let depth = 0;
      while (node.parent) {
        if (node.name === "ListItem") depth++;
        node = node.parent;
      }
      expect(depth).toBe(2);
      const content = body.includes("const")
        ? "const"
        : body.includes("x+y")
          ? "x+y"
          : "lazy";
      let descendant = tree.resolveInner(
        r.state.doc.toString().indexOf(content),
        1,
      );
      let descendantDepth = 0;
      while (descendant.parent) {
        if (descendant.name === "ListItem") descendantDepth++;
        descendant = descendant.parent;
      }
      expect(descendantDepth).toBe(2);
    }
  });
  for (const [name, before, after] of [
    [
      "nested lists",
      "- outer\n  - first\n  - sec|ond\n- last",
      "- outer\n  - first\n    - sec|ond\n- last",
    ],
    [
      "different quote spacing",
      ">- first\n> - sec|ond",
      ">- first\n>   - sec|ond",
    ],
    [
      "quote inside a list",
      "- outer\n  > - first\n  > - sec|ond",
      "- outer\n  > - first\n  >   - sec|ond",
    ],
    [
      "body paragraphs",
      "- a\n- b\n\n  bo|dy\n\n  > quote\n- c",
      "- a\n  - b\n\n    bo|dy\n\n    > quote\n- c",
    ],
    [
      "lazy quoted continuation",
      "> - a\n> - b|\nlazy",
      "> - a\n>   - b|\n  lazy",
    ],
  ])
    it(`nests ${name} without losing body or caret`, () => {
      const r = keyboard(before!, "Tab");
      expect(r.state.doc.toString()).toBe(after!.replace("|", ""));
      expect(r.state.selection.main.head).toBe(after!.indexOf("|"));
    });
  for (const [name, before, after] of [
    [
      "four-space child",
      "- p\n    - ch|ild\n        - grand",
      "- p\n- ch|ild\n    - grand",
    ],
    [
      "tab indentation",
      "- p\n\t- ch|ild\n\t  - grand",
      "- p\n- ch|ild\n  - grand",
    ],
    ["compact empty parent", "- - ch|ild\n  - next", "- ch|ild\n  - next"],
    [
      "compact quoted parent",
      "> - - ch|ild\n>   - next",
      "> - ch|ild\n>   - next",
    ],
  ])
    it(`lifts ${name} preserving descendant relative indentation`, () => {
      const r = keyboard(before!, "Shift-Tab");
      expect(r.state.doc.toString()).toBe(after!.replace("|", ""));
      expect(r.state.selection.main.head).toBe(after!.indexOf("|"));
    });
  it("moves a reverse selection of adjacent siblings as one group with an exclusive end line", () => {
    const text = "- a\n- b\n- c\n- d";
    const from = text.indexOf("- b"),
      to = text.indexOf("- d");
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.single(to, from),
    }).state;
    const spec = createListIndentTransaction(state, "indent");
    expect(spec).not.toBeNull();
    const next = state.update(spec!).state;
    expect(next.doc.toString()).toBe("- a\n  - b\n  - c\n- d");
    expect(next.selection.main.anchor).toBeGreaterThan(
      next.selection.main.head,
    );
  });
  it("deduplicates ancestor/child targets and preserves main selection", () => {
    const text = "- a\n- b\n  - child\n- d";
    const ranges = EditorSelection.create(
      [
        EditorSelection.cursor(text.indexOf("b") + 1),
        EditorSelection.cursor(text.indexOf("child") + 2),
      ],
      1,
    );
    const r = keyboard(text, "Tab", ranges);
    expect(r.state.doc.toString()).toBe("- a\n  - b\n    - child\n- d");
    expect(r.state.selection.mainIndex).toBe(1);
    expect(r.state.selection.main.head).toBe(text.indexOf("child") + 6);
  });
  it("composes list and independent literal tab edits in one undoable transaction", () => {
    const text = "plain\n\n- a\n- b\n\nend";
    const r = keyboard(
      text,
      "Tab",
      EditorSelection.create(
        [
          EditorSelection.cursor(2),
          EditorSelection.cursor(text.indexOf("b") + 1),
        ],
        1,
      ),
    );
    expect(r.state.doc.toString()).toBe("pl\tain\n\n- a\n  - b\n\nend");
    expect(r.state.selection.mainIndex).toBe(1);
    expect(undo(r.view)).toBe(true);
    expect(r.state.doc.toString()).toBe(text);
  });
  for (const key of ["Tab", "Shift-Tab"])
    it(`keeps a first/root item unchanged for unavailable ${key}`, () => {
      const r = keyboard("- fir|st\n- second", key);
      expect(r.state.doc.toString()).toBe("- first\n- second");
      expect(getListIndentAvailability(r.state)).toEqual({
        indent: false,
        outdent: false,
      });
    });
  it("keeps code and block math on their literal tab path", () => {
    for (const text of [
      "- parent\n  ```js\n  x|y\n  ```",
      "- parent\n  $$x|y$$",
      "- parent `x|y`",
      "- parent $x|y$",
    ]) {
      const r = keyboard(text, "Tab");
      expect(r.state.doc.toString()).toBe(text.replace("|", "\t"));
    }
  });
  it("does not lift across a blockquote boundary", () => {
    const r = keyboard("- parent\n  > - ch|ild", "Shift-Tab");
    expect(r.state.doc.toString()).toBe("- parent\n  > - child");
  });
  it("retains table Tab navigation inside list items", () => {
    const text = "- parent\n\n  | a | b |\n  | --- | --- |\n  | A | B |";
    const r = keyboard(
      text,
      "Tab",
      EditorSelection.single(text.indexOf("A") + 1),
    );
    expect(r.state.doc.toString()).toBe(text);
    expect(r.state.selection.main.head).toBeGreaterThan(text.indexOf("B") - 1);
  });
  it("preserves CRLF through indentation and undo", () => {
    const text = "- a\r\n- b\r\n";
    const r = keyboard(text, "Tab", EditorSelection.single(7), {
      lineSeparator: "\r\n",
    });
    expect(r.state.sliceDoc()).toBe("- a\r\n  - b\r\n");
    expect(undo(r.view)).toBe(true);
    expect(r.state.sliceDoc()).toBe(text);
  });
  it("does not edit a read-only document", () => {
    const r = keyboard("- a\n- b|", "Tab", undefined, { readOnly: true });
    expect(r.state.doc.toString()).toBe("- a\n- b");
    expect(getListIndentAvailability(r.state)).toEqual({
      indent: false,
      outdent: false,
    });
  });
});
