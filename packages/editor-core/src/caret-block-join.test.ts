import { undo } from "@codemirror/commands";
import {
  EditorSelection,
  Transaction,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createCaretDeleteTransaction } from "./block-editing.js";

function press(
  state: EditorState,
  key: "Backspace" | "Delete",
  composing = false,
) {
  let next = state;
  const view = {
    state,
    composing,
    dispatch(transaction: Transaction | TransactionSpec) {
      next =
        transaction instanceof Transaction
          ? transaction.state
          : next.update(transaction).state;
    },
  } as unknown as EditorView;
  const bindings = state
    .facet(keymap)
    .flat()
    .filter((binding) => binding.key === key);
  const handled = bindings.some((binding) => binding.run?.(view));
  return { state: next, handled };
}
function at(
  text: string,
  position: number,
  mode: "hybrid" | "source" = "hybrid",
) {
  return createSourceEditorState({ text, mode }).update({
    selection: EditorSelection.cursor(position),
  }).state;
}
const html = (text: string) => marked.parse(text, { async: false }).trim();

describe("collapsed hybrid block joining through delete bindings", () => {
  it.each([
    ["AB\n\nCD", "ABCD", "<p>ABCD</p>"],
    [
      "**AB**\n\n*CD*",
      "**AB**<!---->*CD*",
      "<p><strong>AB</strong><!----><em>CD</em></p>",
    ],
    [
      "**AB**\n*CD*",
      "**AB**<!---->*CD*",
      "<p><strong>AB</strong><!----><em>CD</em></p>",
    ],
    [
      "## **AB**\n\n*CD*",
      "## **AB**<!---->*CD*",
      "<h2><strong>AB</strong><!----><em>CD</em></h2>",
    ],
    [
      "## **AB** ##\n\n*CD*",
      "## **AB**<!---->*CD*",
      "<h2><strong>AB</strong><!----><em>CD</em></h2>",
    ],
    [
      "**AB**\n---\n\n*CD*",
      "## **AB**<!---->*CD*",
      "<h2><strong>AB</strong><!----><em>CD</em></h2>",
    ],
    [
      "**AB**\n\n## *CD*",
      "**AB**<!---->*CD*",
      "<p><strong>AB</strong><!----><em>CD</em></p>",
    ],
    [
      "- **AB**\n- *CD*",
      "- **AB**<!---->*CD*",
      "<ul>\n<li><strong>AB</strong><!----><em>CD</em></li>\n</ul>",
    ],
    [
      "> **AB**\n> *CD*",
      "> **AB**<!---->*CD*",
      "<blockquote>\n<p><strong>AB</strong><!----><em>CD</em></p>\n</blockquote>",
    ],
  ])(
    "joins both directions without dropping styling: %s",
    (text, expected, rendered) => {
      for (const key of ["Backspace", "Delete"] as const) {
        const initial = at(
          text,
          key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2,
        );
        let state = press(initial, key).state;
        expect(state.doc.toString()).toBe(expected);
        expect(html(state.doc.toString())).toBe(rendered);
        expect(state.selection.main.head).toBe(expected.indexOf("AB") + 2);
        expect(
          undo({
            state,
            dispatch(transaction) {
              state = transaction.state;
            },
          }),
        ).toBe(true);
        expect(state.doc.toString()).toBe(text);
        expect(state.selection.eq(initial.selection)).toBe(true);
      }
    },
  );
  it("retains two link targets and titles and a caret inside the left label", () => {
    const text = '[**AB**](one.md "first")\n\n[*CD*](two.md "second")';
    const result = press(at(text, text.indexOf("CD")), "Backspace").state;
    expect(result.doc.toString()).toBe(
      '[**AB**](one.md "first")[*CD*](two.md "second")',
    );
    expect(html(result.doc.toString())).toBe(
      '<p><a href="one.md" title="first"><strong>AB</strong></a><a href="two.md" title="second"><em>CD</em></a></p>',
    );
    expect(result.selection.main.head).toBe(5);
    expect(
      result.update(result.replaceSelection("X")).state.doc.toString(),
    ).toBe('[**ABX**](one.md "first")[*CD*](two.md "second")');
  });
  it.each(["**AB**", '[**AB**](one.md "first")'])(
    "removes a trailing empty paragraph beside %s",
    (left) => {
      const text = left + "\n\n";
      const result = press(at(text, text.length), "Backspace").state;
      expect(result.doc.toString()).toBe(left);
      expect(result.selection.main.head).toBe(left.indexOf("AB") + 2);
    },
  );
  it("keeps the first task checkbox when joining items", () => {
    const text = "- [x] **AB**\n- [ ] *CD*";
    const result = press(at(text, text.indexOf("CD")), "Backspace").state;
    expect(result.doc.toString()).toBe("- [x] **AB**<!---->*CD*");
    expect(html(result.doc.toString())).toContain('checked="" disabled=""');
  });
  it("leaves source-mode character deletion intact", () => {
    const text = "**AB**\n\n*CD*";
    expect(
      press(
        at(text, text.indexOf("CD"), "source"),
        "Backspace",
      ).state.doc.toString(),
    ).toBe("**AB**\n\nCD*");
  });
  it.each(["*", "**", "~~", "`"])("preserves independent %s runs", (mark) => {
    const text = `${mark}AB${mark}\n\n${mark}CD${mark}`;
    const result = press(at(text, text.indexOf("CD")), "Backspace").state;
    expect(result.doc.toString()).toBe(
      `${mark}AB${mark}<!---->${mark}CD${mark}`,
    );
    expect(html(result.doc.toString()).replace(/<[^>]*>/gu, "")).toBe("ABCD");
  });
  it.each([
    "AB\nCD",
    "*AB\nCD*",
    '[AB\nCD](one.md "title")',
    "> **AB**\n> *CD*",
  ])("joins a source line inside the same prose block: %s", (text) => {
    const result = press(at(text, text.indexOf("CD")), "Backspace").state;
    const rendered = html(result.doc.toString());
    expect(rendered.replace(/<[^>]*>/gu, "").replaceAll("\n", "")).toBe("ABCD");
    if (text.startsWith("*")) expect(rendered).toContain("<em>AB</em>");
    if (text.startsWith("["))
      expect(rendered.match(/href="one.md"/gu)).toHaveLength(2);
  });
  it.each(["## *CD* ##", "*CD*\n---"])(
    "removes right-hand heading metadata: %s",
    (right) => {
      const text = "**AB**\n\n" + right;
      const result = press(at(text, text.indexOf("CD")), "Backspace").state;
      expect(result.doc.toString()).toBe("**AB**<!---->*CD*");
    },
  );
  it.each([
    "```js\ncode\n```",
    "| A |\n| --- |\n| B |",
    "---",
    "<div>raw</div>",
    "$$\nx+y\n$$",
  ])("navigates into an adjacent raw block without deleting it: %s", (raw) => {
    for (const key of ["Backspace", "Delete"] as const) {
      const text =
        key === "Backspace" ? raw + "\n\n**AB**" : "**AB**\n\n" + raw;
      const initial = at(text, text.indexOf("AB") + (key === "Delete" ? 2 : 0));
      const result = press(initial, key);
      expect(result.handled).toBe(true);
      expect(result.state.doc.toString()).toBe(text);
      expect(result.state.selection.main.head).not.toBe(
        initial.selection.main.head,
      );
    }
  });
  it("removes one extra empty paragraph without swallowing the next one", () => {
    const text = "**AB**\n\n\n\n*CD*";
    for (const key of ["Backspace", "Delete"] as const) {
      const next = press(
        at(text, key === "Backspace" ? text.indexOf("CD") : 4),
        key,
      ).state;
      expect(next.doc.toString()).toBe("**AB**\n\n*CD*");
    }
  });
  it("joins two independent carets in one undo step and retains the main lane", () => {
    const text = "**AB**\n\n*CD*\n\n**EF**\n\n*GH*";
    const initial = at(text, 0).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    let next = press(initial, "Backspace").state;
    expect(next.doc.toString()).toBe("**AB**<!---->*CD*\n\n**EF**<!---->*GH*");
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges).toHaveLength(2);
    expect(
      undo({
        state: next,
        dispatch(tx) {
          next = tx.state;
        },
      }),
    ).toBe(true);
    expect(next.doc.toString()).toBe(text);
    expect(next.selection.eq(initial.selection)).toBe(true);
  });
  it.each(["Backspace", "Delete"] as const)(
    "maps a parked caret inside a retained link during %s",
    (key) => {
      const text = '[**ABQ**](one.md "title")\n\n*CD*\n\nEFG';
      const initial = at(text, 0).update({
        selection: EditorSelection.create(
          [
            EditorSelection.cursor(
              key === "Backspace" ? text.indexOf("Q") : text.indexOf("B"),
            ),
            EditorSelection.cursor(
              key === "Backspace" ? text.indexOf("CD") : text.indexOf("Q") + 1,
            ),
            EditorSelection.cursor(text.indexOf("G")),
          ],
          1,
        ),
      }).state;
      const next = press(initial, key).state;
      expect(next.selection.ranges).toHaveLength(3);
      expect(next.selection.mainIndex).toBe(1);
      const expectedLabel = "AQ";
      expect(html(next.doc.toString())).toContain(
        `<a href="one.md" title="title"><strong>${expectedLabel}</strong></a>`,
      );
      expect(next.doc.toString()).toContain(key === "Backspace" ? "EG" : "EF");
    },
  );
  it("preserves CRLF and Unicode and restores the original caret", () => {
    const text = "**甲🙂**\r\n\r\n*乙👨‍👩‍👧*";
    const initial = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
    }).update({ selection: EditorSelection.cursor(10) }).state;
    let next = press(initial, "Backspace").state;
    expect(next.sliceDoc()).toBe("**甲🙂**<!---->*乙👨‍👩‍👧*");
    expect(
      undo({
        state: next,
        dispatch(tx) {
          next = tx.state;
        },
      }),
    ).toBe(true);
    expect(next.sliceDoc()).toBe(text);
    expect(next.selection.eq(initial.selection)).toBe(true);
  });
  it("does not intercept composition or a read-only document", () => {
    const text = "**AB**\n\n*CD*";
    const state = at(text, text.indexOf("CD"));
    const command = state
      .facet(keymap)
      .flat()
      .find((binding) => binding.key === "Backspace")!.run!;
    expect(command({ state, composing: true } as EditorView)).toBe(false);
    expect(
      createCaretDeleteTransaction(
        createSourceEditorState({ text, mode: "hybrid", readOnly: true }),
        -1,
      ),
    ).toBeNull();
  });
  it("retains explicit and shorthand reference identities and shared definitions", () => {
    const text = '[AB][]\n\n[CD][id]\n\n[AB]: one.md "title"\n[id]: two.md';
    const next = press(at(text, text.indexOf("CD")), "Backspace").state;
    expect(html(next.doc.toString())).toBe(
      '<p><a href="one.md" title="title">AB</a><a href="two.md">CD</a></p>',
    );
    expect(next.doc.toString()).toContain('[AB]: one.md "title"\n[id]: two.md');
  });
  it("joins a shared middle paragraph at two independent boundaries", () => {
    const text = "**AB**\n\n*CD*\n\n~~EF~~";
    const initial = at(text, 0).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("EF")),
        ],
        1,
      ),
    }).state;
    const next = press(initial, "Backspace").state;
    expect(next.doc.toString()).toBe("**AB**<!---->*CD*<!---->~~EF~~");
    expect(next.selection.ranges).toHaveLength(2);
    expect(next.selection.mainIndex).toBe(1);
  });
  it("keeps a mixed nonempty selection balanced alongside a collapsed join", () => {
    const text = "**AB**\n\n*CD*\n\n**EFGH**\n\n*IJKL*";
    const initial = at(text, 0).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.range(text.indexOf("GH"), text.indexOf("KL")),
        ],
        1,
      ),
    }).state;
    const next = press(initial, "Backspace").state;
    expect(next.doc.toString()).toBe("**AB**<!---->*CD*\n\n**EF**<!---->*KL*");
    expect(next.selection.ranges).toHaveLength(2);
  });
  it("uses grapheme deletion in an ordinary lane beside a join", () => {
    const text = "**AB**\n\n*CD*\n\n甲👨‍👩‍👧乙";
    const initial = at(text, 0).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("乙")),
        ],
        1,
      ),
    }).state;
    const next = press(initial, "Backspace").state;
    expect(next.doc.toString()).toBe("**AB**<!---->*CD*\n\n甲乙");
  });
  it("joins a duplicated boundary once and normalizes the resulting duplicate carets", () => {
    const text = "**AB**\n\n*CD*";
    const initial = at(text, 0).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("*CD*")),
          EditorSelection.cursor(text.indexOf("CD")),
        ],
        1,
      ),
    }).state;
    const next = press(initial, "Backspace").state;
    expect(next.doc.toString()).toBe("**AB**<!---->*CD*");
    expect(next.selection.ranges).toHaveLength(1);
    expect(next.selection.main.head).toBe(4);
  });
  it("keeps an ordinary caret inside a Setext heading while the boundary becomes ATX", () => {
    const text = "**ABQ**\n---\n\n*CD*";
    const initial = at(text, 0).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("Q")),
          EditorSelection.cursor(text.indexOf("CD")),
        ],
        1,
      ),
    }).state;
    const next = press(initial, "Backspace").state;
    expect(next.doc.toString()).toBe("## **AQ**<!---->*CD*");
    expect(next.selection.ranges).toHaveLength(2);
  });
});
