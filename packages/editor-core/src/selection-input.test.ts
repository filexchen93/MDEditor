import { undo } from "@codemirror/commands";
import {
  EditorSelection,
  EditorState,
  StateEffect,
  Text,
  type Transaction,
} from "@codemirror/state";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { typingStyleComposition } from "./typing-style.js";

const html = (text: string) =>
  marked
    .parse(text, { async: false })
    .replaceAll(/<!---->/gu, "")
    .trim();
function selected(
  text: string,
  from: number,
  to: number,
  mode = "hybrid" as "hybrid" | "source",
) {
  return createSourceEditorState({ text, mode }).update({
    selection: EditorSelection.range(to, from),
  }).state;
}

describe("hybrid selection input", () => {
  it.each([false, true])(
    "keeps adjacent and retained link contexts independent across selections, reverse=%s",
    (reverse) => {
      const text =
        '[Before ](old.md "old")ABCD after\n\n[**EFGH**](next.md "next") tail';
      const from = text.indexOf("ABCD");
      const second = text.indexOf("GH");
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        effects: StateEffect.appendConfig.of(
          EditorState.allowMultipleSelections.of(true),
        ),
        selection: EditorSelection.create(
          [
            EditorSelection.range(
              reverse ? from + 4 : from,
              reverse ? from : from + 4,
            ),
            EditorSelection.range(
              reverse ? second + 2 : second,
              reverse ? second : second + 2,
            ),
          ],
          1,
        ),
      }).state;
      const value = "中文🙂";
      const expected = text.replace("ABCD", value).replace("GH", value);
      let next = initial.update({
        ...initial.replaceSelection(Text.of([value])),
        userEvent: "input.type",
      }).state;
      expect(next.doc.toString()).toBe(expected);
      expect(next.selection.mainIndex).toBe(1);
      next = next.update({
        ...next.replaceSelection(Text.of(["Q"])),
        userEvent: "input.type",
      }).state;
      expect(next.doc.toString()).toBe(expected.replaceAll(value, value + "Q"));
      expect(
        undo({
          state: next,
          dispatch: (tx) => {
            next = tx.state;
          },
        }),
      ).toBe(true);
      expect(next.doc.toString()).toBe(expected);
      expect(
        undo({
          state: next,
          dispatch: (tx) => {
            next = tx.state;
          },
        }),
      ).toBe(true);
      expect(next.doc.toString()).toBe(text);
      expect(next.selection.eq(initial.selection)).toBe(true);
    },
  );
  for (const reverse of [false, true])
    for (const value of ["X", "中文🙂"])
      for (const text of [
        '[Before ](one.md "title")ABCD after',
        "`Before `ABCD after",
        "Before **ABCD** after",
        'Before [ABCD](one.md "title") after',
        "Before `ABCD` after",
        '[Before `space `ABCD](one.md "title") after',
        '**Before [space ](one.md "title")ABCD after**',
        '[**Before ABCD after**](one.md "title")',
      ])
        it(`replaces an inline-boundary selection without moving into adjacent content: ${text}, reverse=${reverse}, value=${value}`, () => {
          const from = text.indexOf("ABCD");
          const to = from + 4;
          const state = createSourceEditorState({
            text,
            mode: "hybrid",
          }).update({
            selection: EditorSelection.range(
              reverse ? to : from,
              reverse ? from : to,
            ),
          }).state;
          let next = state.update({
            ...state.replaceSelection(Text.of([value])),
            userEvent: "input.type",
          }).state;
          const source = next.doc.toString();
          const expected = text.replace("ABCD", value);
          if (
            text.startsWith("[Before `") ||
            text.startsWith("[**") ||
            text.startsWith("**Before [")
          ) {
            const rendered = html(source);
            const visible = rendered.replaceAll(/<[^>]*>/gu, "");
            expect(visible).toBe(html(expected).replaceAll(/<[^>]*>/gu, ""));
            const labels = [
              ...rendered.matchAll(
                /<a href="one.md" title="title">(.*?)<\/a>/gu,
              ),
            ]
              .map((match) => match[1]!.replaceAll(/<[^>]*>/gu, ""))
              .join("");
            expect(labels).toBe(
              text.startsWith("**")
                ? "space "
                : text.startsWith("[Before `")
                  ? visible.replace(/ after$/u, "")
                  : visible,
            );
            if (text.startsWith("[Before `"))
              expect(rendered).toContain("<code>space </code>");
            else {
              const styled = [...rendered.matchAll(/<strong>(.*?)<\/strong>/gu)]
                .map((match) => match[1]!.replaceAll(/<[^>]*>/gu, ""))
                .join(" ")
                .split(/\s+/u);
              expect(styled).toEqual(
                text.startsWith("**")
                  ? ["Before", "space", value, "after"]
                  : ["Before", value, "after"],
              );
            }
          } else expect(source.replaceAll(/<!---->/gu, "")).toBe(expected);
          expect(next.selection.main.head).toBe(
            next.doc.toString().indexOf(value) + value.length,
          );
          expect(
            undo({
              state: next,
              dispatch: (tx) => {
                next = tx.state;
              },
            }),
          ).toBe(true);
          expect(next.doc.toString()).toBe(text);
          expect(next.selection.eq(state.selection)).toBe(true);
        });
  for (const reverse of [false, true])
    for (const value of ["X", "中文🙂"])
      for (const text of [
        "Before ABCD after",
        "Before  ABCD\t after",
        "> Before ABCD after",
        "- Before ABCD after",
        "> - [x] Before ABCD after",
        "# Before ABCD after ###",
        "Before ABCD after\n===",
        "**Before ABCD after**",
        '[Before ABCD after](one.md "title")',
      ])
        it(`retains endpoint whitespace in ${text}, reverse=${reverse}, value=${value}`, () => {
          const from = text.indexOf("ABCD");
          const to = from + 4;
          const state = createSourceEditorState({
            text,
            mode: "hybrid",
          }).update({
            selection: EditorSelection.range(
              reverse ? to : from,
              reverse ? from : to,
            ),
          }).state;
          let next = state.update({
            ...state.replaceSelection(Text.of([value])),
            userEvent: "input.type",
          }).state;
          const expected = `Before ${value} after`;
          if (text.endsWith("\n===")) {
            expect(html(next.doc.toString())).toBe(`<h1>${expected}</h1>`);
          } else if (text.startsWith("**")) {
            const rendered = html(next.doc.toString());
            expect(rendered.replaceAll(/<[^>]*>/gu, "")).toBe(expected);
            expect(
              [...rendered.matchAll(/<strong>(.*?)<\/strong>/gu)]
                .map((match) => match[1])
                .join(" ")
                .split(/\s+/u),
            ).toEqual(["Before", value, "after"]);
          } else if (text.startsWith("[")) {
            const rendered = html(next.doc.toString());
            const labels = [
              ...rendered.matchAll(
                /<a href="one.md" title="title">([^<]*)<\/a>/gu,
              ),
            ]
              .map((match) => match[1])
              .join("");
            expect(labels).toBe(expected);
            expect(rendered.replaceAll(/<[^>]*>/gu, "")).toBe(expected);
          } else {
            expect(next.doc.toString()).toBe(text.replace("ABCD", value));
          }
          expect(next.selection.main.head).toBe(
            next.doc.toString().indexOf(value) + value.length,
          );
          expect(
            undo({
              state: next,
              dispatch: (transaction) => {
                next = transaction.state;
              },
            }),
          ).toBe(true);
          expect(next.doc.toString()).toBe(text);
          expect(next.selection.eq(state.selection)).toBe(true);
        });
  it("replaces across formatted paragraphs while preserving both ends", () => {
    const text = "**ABCD**\n\n*EFGH*";
    const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
    const next = state.update({
      ...state.replaceSelection(Text.of(["X"])),
      userEvent: "input.type",
    }).state;
    expect(html(next.doc.toString())).toBe(
      "<p><strong>ABX</strong><em>GH</em></p>",
    );
  });
  it.each([
    "",
    "| A |\n| --- |\n| B |",
    "```js\ncode\n```",
    "$$\nx+y\n$$",
    "---",
    "<div>HTML</div>",
  ])(
    "types literal Unicode through a selected complete middle block: %s",
    (middle) => {
      const text = "**ABCD**\n\n" + (middle ? middle + "\n\n" : "") + "*EFGH*";
      const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
      const next = state.update({
        ...state.replaceSelection(Text.of(["甲*_[🙂"])),
        userEvent: "input.type",
      }).state;
      expect(html(next.doc.toString())).toBe(
        "<p><strong>AB甲*_[🙂</strong><em>GH</em></p>",
      );
    },
  );
  it.each(["**", "*", "~~", "`"])(
    "inherits %s after replacing its entire visible content",
    (mark) => {
      const text = mark + "ABCD" + mark;
      const state = selected(text, mark.length, text.length - mark.length);
      const next = state.update({
        ...state.replaceSelection(Text.of(["甲*🙂"])),
        userEvent: "input.type",
      }).state;
      const tag = { "**": "strong", "*": "em", "~~": "del", "`": "code" }[mark];
      expect(html(next.doc.toString())).toBe(`<p><${tag}>甲*🙂</${tag}></p>`);
    },
  );
  it.each([
    '[ABCD](one.md "title")',
    "[**ABCD**](one.md)",
    '[ABCD][ref]\n\n[ref]: one.md "title"',
    "[ABCD][]\n\n[ABCD]: one.md",
  ])("retains a fully replaced link label's original target: %s", (text) => {
    const state = selected(text, text.indexOf("A"), text.indexOf("D") + 1);
    const next = state.update({
      ...state.replaceSelection(Text.of(["新🙂"])),
      userEvent: "input.type",
    }).state;
    expect(html(next.doc.toString())).toContain('href="one.md"');
    expect(html(next.doc.toString())).toContain(
      text.includes("**") ? "<strong>新🙂</strong>" : ">新🙂</a>",
    );
    if (text.includes("[ref]:"))
      expect(next.doc.toString()).toContain('[ref]: one.md "title"');
  });
  it("retains distinct targets when typing across two link labels", () => {
    const text = '[**ABCD**](one.md "title")\n\n[EFGH](two.md)';
    const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
    const next = state.update({
      ...state.replaceSelection(Text.of(["X"])),
      userEvent: "input.type",
    }).state;
    expect(html(next.doc.toString())).toBe(
      '<p><a href="one.md" title="title"><strong>ABX</strong></a><a href="two.md">GH</a></p>',
    );
  });
  it.each([
    "**Z**",
    "[Z](new.md)",
    "```js\nconst z = 1;\n```",
    "| C |\n| --- |\n| D |",
    "## pasted",
  ])(
    "pastes Markdown independently between retained link labels: %s",
    (value) => {
      const text = "[**ABCD**](one.md)\n\n[EFGH](two.md)";
      const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
      const next = state.update({
        ...state.replaceSelection(Text.of(value.split("\n"))),
        userEvent: "input.paste",
      }).state;
      const output = html(next.doc.toString());
      expect(output).toContain('<a href="one.md"><strong>AB</strong></a>');
      expect(output).toContain('<a href="two.md">GH</a>');
      const pasted = html(value).replace(/^<p>|<\/p>$/gu, "");
      expect(output).toContain(pasted);
      if (value.includes("\n") || value.startsWith("##")) {
        expect(next.doc.toString()).toContain(`\n\n${value}\n\n`);
        expect(next.doc.sliceString(next.selection.main.head)).toBe(
          "[GH](two.md)",
        );
        const typed = next.update({
          changes: { from: next.selection.main.head, insert: "Q" },
          selection: { anchor: next.selection.main.head + 1 },
          userEvent: "input.type",
        }).state;
        expect(html(typed.doc.toString())).toContain(
          '<p>Q<a href="two.md">GH</a></p>',
        );
      } else
        expect(
          next.doc.sliceString(
            next.selection.main.head - value.length,
            next.selection.main.head,
          ),
        ).toBe(value);
    },
  );
  it("cuts across a Setext heading and restores the exact source with one undo", () => {
    const text = "**ABCD**\n---\n\n*EFGH*";
    let state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
    state = state.update({
      ...state.replaceSelection(Text.empty),
      userEvent: "delete.cut",
    }).state;
    expect(html(state.doc.toString())).toBe(
      "<h2><strong>AB</strong><em>GH</em></h2>",
    );
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(text);
    expect(state.selection.main.anchor).toBe(text.indexOf("GH"));
  });
  it.each([
    "- [x] **ABCD**\n- [ ] *EFGH*",
    "7. **ABCD**\n8. *EFGH*",
    "> **ABCD**\n>\n> *EFGH*",
  ])(
    "preserves the container of both retained ends around a pasted block: %s",
    (text) => {
      const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
      const value = "```js\ncode\n```";
      const next = state.update(
        createSelectionInputTransaction(
          state,
          [Text.of(value.split("\n"))],
          "paste",
        )!,
      ).state;
      const output = html(next.doc.toString());
      expect(output).toContain("<strong>AB</strong>");
      expect(output).toContain("<em>GH</em>");
      expect(output).toContain(
        '<pre><code class="language-js">code\n</code></pre>',
      );
      if (text.startsWith("-"))
        expect(output.match(/type="checkbox"/gu)).toHaveLength(2);
      if (text.startsWith("7"))
        expect(next.doc.toString()).toContain("\n\n8. *GH*");
      if (text.startsWith(">"))
        expect(output).toBe(
          '<blockquote>\n<p><strong>AB</strong></p>\n<pre><code class="language-js">code\n</code></pre>\n<p><em>GH</em></p>\n</blockquote>',
        );
    },
  );
  it("preserves independent selection and cursor inserts plus the main selection", () => {
    const text = "**ABCD**\n\n*EFGH*\n\n尾部";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
          EditorSelection.cursor(text.length),
        ],
        1,
      ),
    }).state;
    const next = state.update(
      createSelectionInputTransaction(
        state,
        [Text.of(["X"]), Text.of(["🙂"])],
        "type",
      )!,
    ).state;
    expect(html(next.doc.toString())).toBe(
      "<p><strong>ABX</strong><em>GH</em></p>\n<p>尾部🙂</p>",
    );
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges).toHaveLength(2);
  });
  it("keeps source mode's exact replacement", () => {
    const text = "**ABCD**\n\n*EFGH*";
    const state = selected(
      text,
      text.indexOf("CD"),
      text.indexOf("GH"),
      "source",
    );
    expect(
      state
        .update({
          ...state.replaceSelection(Text.of(["X"])),
          userEvent: "input.type",
        })
        .state.doc.toString(),
    ).toBe("**ABXGH*");
  });
  it("keeps a checked task when replacing all its bold text", () => {
    const text = "- [x] **ABCD**";
    const state = selected(text, text.indexOf("A"), text.indexOf("D") + 1);
    const next = state.update({
      ...state.replaceSelection(Text.of(["新🙂"])),
      userEvent: "input.type",
    }).state;
    expect(next.doc.toString()).toBe("- [x] **新🙂**");
  });
  it("restores the exact source and reverse selection after a paste undo", () => {
    const text = "**ABCD**\n\n*EFGH*";
    let state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
    state = state.update({
      ...state.replaceSelection(Text.of(["**Z**"])),
      userEvent: "input.paste",
    }).state;
    expect(html(state.doc.toString())).toBe(
      "<p><strong>AB</strong><strong>Z</strong><em>GH</em></p>",
    );
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(text);
    expect(state.selection.main.anchor).toBe(text.indexOf("GH"));
  });
  it("separates replacing input from continued typing and retains its style", () => {
    const text = "**ABCD**\n\n*EFGH*";
    let state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
    state = state.update({
      ...state.replaceSelection(Text.of(["X"])),
      userEvent: "input.type",
    }).state;
    state = state.update({
      ...state.replaceSelection(Text.of(["Y"])),
      userEvent: "input.type",
    }).state;
    expect(html(state.doc.toString())).toBe(
      "<p><strong>ABXY</strong><em>GH</em></p>",
    );
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(html(state.doc.toString())).toBe(
      "<p><strong>ABX</strong><em>GH</em></p>",
    );
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(text);
  });
  it("leaves composition candidates and read-only content unchanged and retains partial code", () => {
    const text = "**ABCD**\n\n*EFGH*";
    const state = selected(text, text.indexOf("CD"), text.indexOf("GH")).update(
      { effects: typingStyleComposition.of(true) },
    ).state;
    expect(
      createSelectionInputTransaction(state, [Text.of(["中"])], "type"),
    ).toBeNull();
    expect(
      state
        .update({
          ...state.replaceSelection(Text.of(["中"])),
          userEvent: "input.type.compose",
        })
        .state.doc.toString(),
    ).toBe("**AB中GH*");
    const code = "```js\nABCD\n```\n\nGH";
    const codeState = selected(code, code.indexOf("CD"), code.length - 1);
    const codeSpec = createSelectionInputTransaction(
      codeState,
      [Text.of(["X"])],
      "type",
    );
    expect(codeSpec).not.toBeNull();
    expect(codeState.update(codeSpec!).state.doc.toString()).toBe(
      "```js\nABX\n```\n\nH",
    );
    const readOnly = createSourceEditorState({
      text,
      mode: "hybrid",
      readOnly: true,
    }).update({
      selection: EditorSelection.range(4, text.indexOf("GH")),
    }).state;
    expect(
      createSelectionInputTransaction(readOnly, [Text.of(["X"])], "paste"),
    ).toBeNull();
  });
  it("preserves CRLF serialization during a block paste", () => {
    const text = "**ABCD**\r\n\r\n*EFGH*";
    const state = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
    }).update({ selection: EditorSelection.range(4, 14) }).state;
    const next = state.update(
      createSelectionInputTransaction(
        state,
        [Text.of(["first", "second"])],
        "paste",
      )!,
    ).state;
    expect(next.sliceDoc()).not.toMatch(/(?<!\r)\n/u);
    expect(html(next.doc.toString())).toContain("first\nsecond");
  });
});
