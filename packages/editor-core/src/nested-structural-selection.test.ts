import { undo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, Text } from "@codemirror/state";
import { expect, it } from "vitest";
import { marked } from "marked";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionEditTransaction } from "./block-editing.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { caretStyleFlags, typingStyleBits } from "./typing-style.js";
const containers = [
  ["> ", "> "],
  ["> > ", "> > "],
  ["- ", "  "],
  ["- > ", "  > "],
  ["> 3. ", ">    "],
  ["- - ", "    "],
  ["> - [x] ", ">   "],
] as const;
for (const [prefix, continuation] of containers)
  for (const leftRaw of [false, true])
    it(`nested table ${prefix} ${leftRaw ? "left" : "right"} retains cells and prose endpoints`, () => {
      const table = leftRaw
        ? `${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| **ABCD** | 1 |`
        : `${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| A | *EFGH* |\n${continuation}| keep | row |`;
      const text =
        `${prefix}before\n${continuation.trimEnd()}\n` +
        (leftRaw
          ? table + `\n${continuation.trimEnd()}\n${continuation}*EFGH*`
          : `${continuation}**ABCD**\n${continuation.trimEnd()}\n` + table) +
        `\n${continuation.trimEnd()}\n${continuation}tail\n\nEnd`;
      for (const reverse of [false, true])
        for (const kind of ["delete", "type"] as const) {
          const initial = createSourceEditorState({
            text,
            mode: "hybrid",
          }).update({
            selection: EditorSelection.range(
              text.indexOf(reverse ? "GH" : "CD"),
              text.indexOf(reverse ? "CD" : "GH"),
            ),
          }).state;
          const value = kind === "type" ? "X" : "";
          const expected =
            `${prefix}before\n${continuation.trimEnd()}\n` +
            (leftRaw
              ? `${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| **AB${value}** |  |\n${continuation.trimEnd()}\n${continuation}*GH*`
              : `${continuation}**AB${value}**\n${continuation.trimEnd()}\n${continuation}|  |  |\n${continuation}| --- | ---: |\n${continuation}|  | *GH* |\n${continuation}| keep | row |`) +
            `\n${continuation.trimEnd()}\n${continuation}tail\n\nEnd`;
          const spec =
            kind === "delete"
              ? createSelectionEditTransaction(initial, "delete")
              : createSelectionInputTransaction(
                  initial,
                  [Text.of([value])],
                  "type",
                );
          expect(spec).not.toBeNull();
          let next = initial.update(spec!).state;
          expect(next.doc.toString()).toBe(expected);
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
        }
    });
for (const [prefix, continuation] of containers)
  for (const math of [false, true])
    for (const leftRaw of [false, true]) {
      const open = math ? "$$" : "```txt",
        close = math ? "$$" : "```";
      const text =
        `${prefix}before\n${continuation.trimEnd()}\n` +
        (leftRaw
          ? `${continuation}${open}\n${continuation}ABCD\n${continuation}${close}\n${continuation.trimEnd()}\n${continuation}*EFGH*`
          : `${continuation}**ABCD**\n${continuation.trimEnd()}\n${continuation}${open}\n${continuation}EFGH\n${continuation}${close}`) +
        `\n${continuation.trimEnd()}\n${continuation}tail\n\nEnd`;
      for (const kind of [
        "delete",
        "type",
        "multiline",
        "line",
        "paragraph",
        "paste",
      ] as const)
        it(`nested ${math ? "math" : "code"} ${prefix} ${leftRaw ? "left" : "right"} retains its endpoint through ${kind}`, () => {
          for (const reverse of [false, true]) {
            const initial = createSourceEditorState({
              text,
              mode: "hybrid",
            }).update({
              selection: EditorSelection.range(
                text.indexOf(reverse ? "GH" : "CD"),
                text.indexOf(reverse ? "CD" : "GH"),
              ),
            }).state;
            const value =
              kind === "type"
                ? "X"
                : kind === "multiline" || kind === "paste"
                  ? "X\nY"
                  : "";
            const kept =
              kind === "line" || kind === "paragraph"
                ? "\n" + continuation
                : value.replace(/\n/gu, "\n" + continuation);
            const proseBreaks: Record<string, string> = {
              "> ": "\n>\n> ",
              "> > ": "\n> >\n> > ",
              "- ": "\n- ",
              "- > ": "\n  >\n  > ",
              "> 3. ": "\n> 4. ",
              "- - ": "\n  - ",
              "> - [x] ": "\n> - [ ] ",
            };
            const prose =
              kind === "line"
                ? `**AB**\n${continuation}`
                : kind === "paragraph"
                  ? `**AB**${proseBreaks[prefix]}`
                  : kind === "paste"
                    ? `**AB**\n${continuation.trimEnd()}\n${continuation}X\n${continuation}Y\n${continuation.trimEnd()}\n${continuation}`
                    : kind === "multiline"
                      ? `**ABX**${proseBreaks[prefix]}**Y**`
                      : `**AB${value}**`;
            const expected =
              `${prefix}before\n${continuation.trimEnd()}\n` +
              (leftRaw
                ? `${continuation}${open}\n${continuation}AB${kept}\n${continuation}${close}\n${continuation.trimEnd()}\n${continuation}*GH*`
                : `${continuation}${prose}\n${continuation.trimEnd()}\n${continuation}${open}\n${continuation}GH\n${continuation}${close}`) +
              `\n${continuation.trimEnd()}\n${continuation}tail\n\nEnd`;
            const spec =
              kind === "delete" || kind === "line" || kind === "paragraph"
                ? createSelectionEditTransaction(initial, kind)
                : createSelectionInputTransaction(
                    initial,
                    [Text.of(value.split("\n"))],
                    kind === "paste" ? "paste" : "type",
                  );
            expect(spec).not.toBeNull();
            let next = initial.update(spec!).state;
            expect(next.doc.toString()).toBe(expected);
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
          }
        });
    }

for (const kind of ["line", "paragraph"] as const)
  it(`mixed nested table and code ${kind} retains both containers and the main selection`, () => {
    const text =
      "> before\n>\n> | H | N |\n> | --- | ---: |\n> | **ABCD** | 1 |\n>\n> *EFGH*\n\n- before\n\n  ```js\n  IJKL\n  ```\n\n  **MNOP**\n\nEnd";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
          EditorSelection.range(text.indexOf("OP"), text.indexOf("KL")),
        ],
        1,
      ),
    }).state;
    const spec = createSelectionEditTransaction(initial, kind);
    expect(spec).not.toBeNull();
    let next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      "> before\n>\n> | H | N |\n> | --- | ---: |\n> | **AB<br>** |  |\n>\n> *GH*\n\n- before\n\n  ```js\n  IJ\n  \n  ```\n\n  **OP**\n\nEnd",
    );
    expect(next.selection.ranges).toHaveLength(2);
    expect(next.selection.mainIndex).toBe(1);
    expect(
      caretStyleFlags(next, next.selection.ranges[0]!.head) &
        typingStyleBits.bold,
    ).toBe(typingStyleBits.bold);
    expect(
      next.doc.sliceString(
        next.selection.main.head - 3,
        next.selection.main.head,
      ),
    ).toBe("\n  ");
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

for (const [prefix, continuation] of containers) {
  it(`nested first-block formula ${prefix} preserves the original opening prefix`, () => {
    const text = `${prefix}$$\n${continuation}ABCD\n${continuation}$$\n${continuation.trimEnd()}\n${continuation}*EFGH*\n\nEnd`;
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"])],
      "type",
    );
    expect(spec).not.toBeNull();
    let next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      text.replace("ABCD", "ABX").replace("*EFGH*", "*GH*"),
    );
    expect(marked.parse(next.doc.toString(), { async: false })).toContain(
      "<em>GH</em>",
    );
    if (prefix.includes("[x]"))
      expect(marked.parse(next.doc.toString(), { async: false })).toMatch(
        /<input[^>]*checked/u,
      );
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
  it(`nested table ${prefix} keeps Enter and Shift+Enter in a cell`, () => {
    const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| **ABCD** | 1 |\n${continuation.trimEnd()}\n${continuation}*EFGH*\n\nEnd`;
    for (const kind of ["paragraph", "line"] as const) {
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.range(
          text.indexOf("GH"),
          text.indexOf("CD"),
        ),
      }).state;
      const spec = createSelectionEditTransaction(initial, kind);
      expect(spec).not.toBeNull();
      let next = initial.update(spec!).state;
      expect(next.doc.toString()).toBe(
        `${prefix}before\n${continuation.trimEnd()}\n${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| **AB<br>** |  |\n${continuation.trimEnd()}\n${continuation}*GH*\n\nEnd`,
      );
      expect(ensureSyntaxTree(next, next.doc.length, 1000)).not.toBeNull();
      expect(
        caretStyleFlags(next, next.selection.ranges[0]!.head) &
          typingStyleBits.bold,
      ).toBe(typingStyleBits.bold);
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
    }
  });
  it(`nested raw endpoints ${prefix} keep both code and math fragments`, () => {
    const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}\`\`\`js\n${continuation}ABCD\n${continuation}\`\`\`\n${continuation.trimEnd()}\n${continuation}selected\n${continuation.trimEnd()}\n${continuation}$$\n${continuation}EFGH\n${continuation}$$\n\nEnd`;
    for (const reverse of [false, true]) {
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.range(
          text.indexOf(reverse ? "GH" : "CD"),
          text.indexOf(reverse ? "CD" : "GH"),
        ),
      }).state;
      const spec = createSelectionInputTransaction(
        initial,
        [Text.of(["X", "Y"])],
        "type",
      );
      expect(spec).not.toBeNull();
      let next = initial.update(spec!).state;
      expect(next.doc.toString()).toBe(
        `${prefix}before\n${continuation.trimEnd()}\n${continuation}\`\`\`js\n${continuation}ABX\n${continuation}Y\n${continuation}\`\`\`\n${continuation.trimEnd()}\n${continuation}$$\n${continuation}GH\n${continuation}$$\n\nEnd`,
      );
      expect(next.selection.main.head).toBe(
        next.doc.toString().indexOf("Y") + 1,
      );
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
    }
  });
}
