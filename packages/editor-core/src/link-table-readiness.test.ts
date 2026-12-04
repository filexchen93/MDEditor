import { describe, expect, it, vi } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { undo, redo } from "@codemirror/commands";
import {
  ensureSyntaxTree,
  syntaxTree,
  syntaxTreeAvailable,
} from "@codemirror/language";
import {
  createSourceEditorState,
  getTableCellTarget,
} from "./source-editor.js";
import { prepareMarkdownLink, createMarkdownLinkEdit } from "./link-editing.js";

const word = "目标编辑🙂";
function pending(text: string, from: number, to = from) {
  let clock = 0;
  const mocked = vi
    .spyOn(Date, "now")
    .mockImplementation(() => (clock += 1000));
  try {
    return createSourceEditorState({ text }).update({
      selection: EditorSelection.single(from, to),
    }).state;
  } finally {
    mocked.mockRestore();
  }
}
const prefixes = ["", "> ", "- ", "> - "];
describe("unfinished link ranges", () => {
  it("rejects a backward multiline range without parsing its unneeded document tail", () => {
    const text = "Before\n\n" + "Spacing words 中文\n\n".repeat(2000),
      state = pending(text, text.length, 0);
    expect(ensureSyntaxTree(state, 1, 1000)).not.toBeNull();
    expect(syntaxTreeAvailable(state, 1)).toBe(true);
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    const published = syntaxTree(state),
      clock = vi.spyOn(Date, "now");
    try {
      expect(prepareMarkdownLink(state)).toBeNull();
      expect(clock).not.toHaveBeenCalled();
      expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
      expect(syntaxTree(state)).toBe(published);
    } finally {
      clock.mockRestore();
    }
    expect(state.doc.toString()).toBe(text);
  });
  for (const literal of [false, true])
    it(`never guesses a target from an unfinished ${literal ? "code" : "prose"} range`, () => {
      const text =
          "Before\n\nSpacer\n\nSpacer two\n\n" +
          (literal ? "`" + word + "`" : word),
        at = text.indexOf(word),
        state = pending(text, at, at + word.length),
        published = syntaxTree(state);
      let clock = 0;
      const mocked = vi
        .spyOn(Date, "now")
        .mockImplementation(() => (clock += 1000));
      try {
        expect(syntaxTreeAvailable(state, state.selection.main.to)).toBe(false);
        expect(prepareMarkdownLink(state)).toBeNull();
        expect(syntaxTreeAvailable(state, state.selection.main.to)).toBe(false);
        expect(syntaxTree(state)).toBe(published);
      } finally {
        mocked.mockRestore();
      }
      expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
      const target = prepareMarkdownLink(state);
      if (literal) expect(target).toBeNull();
      else expect(target?.label).toBe(word);
      expect(state.doc.toString()).toBe(text);
    });
});
describe("complete link context and authored prefixes", () => {
  for (const reverse of [false, true])
    for (const prefix of ["", "> ", "- ", "> - "])
      for (const [kind, body] of [
        ["indented-code", "    " + word],
        ["image", "![" + word + "](pic.png)"],
        ["rich-reference", "[**" + word + "**][ref]\n\n[ref]: old.md"],
      ])
        it(`${kind} in ${JSON.stringify(prefix)}, reverse=${reverse}`, () => {
          const text =
            "Before\n\n" +
            body!
              .split("\n")
              .map(
                (line, index) =>
                  (index ? prefix.replace("- ", "  ") : prefix) + line,
              )
              .join("\n") +
            "\n\nAfter";
          const at = text.indexOf(word),
            state = pending(
              text,
              reverse ? at + word.length : at,
              reverse ? at : at + word.length,
            );
          const published = syntaxTree(state),
            target = prepareMarkdownLink(state);
          if (kind === "rich-reference") {
            expect(target?.label).toBe(word);
            expect(target?.rawLabel).toBe("**" + word + "**");
            expect(target?.source).toBe("old.md");
          } else expect(target).toBeNull();
          expect(syntaxTree(state)).toBe(published);
          expect(state.doc.toString()).toBe(text);
        });
  for (const prefix of ["- > ", "> - > ", "> 3. ", "- - "])
    for (const reverse of [false, true])
      it(`links a whole rich heading without capturing ${JSON.stringify(prefix)}, reverse=${reverse}`, () => {
        const body = prefix + "## **" + word + "** ##",
          text = "Before\n\n" + body + "\n\nAfter",
          from = text.indexOf(body),
          to = from + body.length;
        const state = pending(text, reverse ? to : from, reverse ? from : to),
          target = prepareMarkdownLink(state)!;
        expect(target.label).toBe(word);
        expect(
          state
            .update(createMarkdownLinkEdit(state, target, word, "new.md")!)
            .state.doc.toString(),
        ).toBe(text.replace("**" + word + "**", "[**" + word + "**](new.md)"));
      });
});

describe("source table append and typing history", () => {
  for (const prefix of prefixes)
    for (const separator of ["\n", "\r\n"] as const)
      it(`separates row creation and input in ${JSON.stringify(prefix)}, separator=${JSON.stringify(separator)}`, () => {
        const continuation = prefix.replace("- ", "  ");
        const canonical =
          "Before\n\n" +
          prefix +
          "| A | B |\n" +
          continuation +
          "| --- | --- |\n" +
          continuation +
          "| C | D |\n\nAfter";
        let state = createSourceEditorState({
          text: canonical.replaceAll("\n", separator),
          lineSeparator: separator,
        });
        const at = canonical.indexOf("D |"),
          parsed = ensureSyntaxTree(state, state.doc.length, 1000);
        expect(parsed).not.toBeNull();
        state = state.update({ selection: { anchor: at } }).state;
        const command = state
          .facet(keymap)
          .flat()
          .find((binding) => binding.key === "Tab")!.run!;
        const view = {
          get state() {
            return state;
          },
          dispatch(spec: Parameters<typeof state.update>[0]) {
            state = state.update(spec).state;
          },
        } as unknown as EditorView;
        expect(command(view)).toBe(true);
        const empty = canonical.replace(
          "| C | D |",
          "| C | D |\n" + continuation + "|  |  |",
        );
        expect(state.doc.lines).toBe(empty.split("\n").length);
        expect(state.sliceDoc()).toBe(empty.replaceAll("\n", separator));
        state = state.update({
          changes: { from: state.selection.main.head, insert: word },
          userEvent: "input.type",
        }).state;
        const changed = empty.replace(
          continuation + "|  |  |",
          continuation + "| " + word + " |  |",
        );
        expect(state.sliceDoc()).toBe(changed.replaceAll("\n", separator));
        const history = {
          get state() {
            return state;
          },
          dispatch(transaction: ReturnType<typeof state.update>) {
            state = transaction.state;
          },
        };
        expect(undo(history)).toBe(true);
        expect(state.sliceDoc()).toBe(empty.replaceAll("\n", separator));
        expect(undo(history)).toBe(true);
        expect(state.sliceDoc()).toBe(canonical.replaceAll("\n", separator));
        expect(redo(history)).toBe(true);
        expect(state.sliceDoc()).toBe(empty.replaceAll("\n", separator));
        expect(redo(history)).toBe(true);
        expect(state.sliceDoc()).toBe(changed.replaceAll("\n", separator));
      });
});
describe("link first-query readiness", () => {
  for (const prefix of prefixes)
    for (const [name, content] of [
      ["inline-code", "`" + word + "`"],
      ["fenced-code", "```js\n" + word + "\n```"],
      ["styled-link", "[**" + word + '**](old.md "说明")'],
      ["ordinary-prose", word],
    ])
      it(`${JSON.stringify(prefix)} ${name} uses its own completed parse`, () => {
        const body = content!
          .split("\n")
          .map((line, i) => (i ? prefix.replace("- ", "  ") : prefix) + line)
          .join("\n");
        const text = "Before\n\n" + body + "\n\nAfter",
          at = text.indexOf(word),
          state = pending(text, at, at + word.length),
          published = syntaxTree(state);
        expect(syntaxTreeAvailable(state, state.selection.main.to)).toBe(false);
        const target = prepareMarkdownLink(state);
        expect(syntaxTreeAvailable(state, state.selection.main.to)).toBe(true);
        expect(syntaxTree(state)).toBe(published);
        if (name!.endsWith("code")) expect(target).toBeNull();
        else {
          expect(target?.label).toBe(word);
          expect(target?.rawLabel).toBe(
            name === "styled-link" ? "**" + word + "**" : word,
          );
          const next = state.update(
            createMarkdownLinkEdit(state, target!, target!.label, "new.md")!,
          ).state;
          expect(next.doc.toString()).toBe(
            name === "styled-link"
              ? text.replace('old.md "说明"', 'new.md "说明"')
              : text.replace(word, "[" + word + "](new.md)"),
          );
        }
        expect(state.doc.toString()).toBe(text);
      });
  for (const prefix of prefixes)
    it(`does not turn ${JSON.stringify(prefix)} footnote identifiers into links`, () => {
      const text = "Before\n\n" + prefix + "[^" + word + "]: note\n\nAfter",
        at = text.indexOf(word),
        state = pending(text, at, at + word.length);
      expect(prepareMarkdownLink(state)).toBeNull();
    });
});
describe("source table navigation", () => {
  for (const prefix of prefixes) {
    const continuation = prefix.replace("- ", "  ");
    const text =
      "Before\n\n" +
      prefix +
      "| header-one | header-two |\n" +
      continuation +
      "| --- | --- |\n" +
      continuation +
      "| body-one | body-two |\n\nAfter";
    const ready = () => {
      const state = createSourceEditorState({ text });
      expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
      return state.update({}).state;
    };
    it(`Shift+Tab in first header cell ${JSON.stringify(prefix)} never enters a container marker`, () => {
      expect(
        getTableCellTarget(ready(), text.indexOf("header-one") + 1, -1),
      ).toBeNull();
    });
    it(`Tab from last header ${JSON.stringify(prefix)} skips the delimiter and container markers`, () => {
      expect(
        getTableCellTarget(ready(), text.indexOf("header-two") + 1, 1),
      ).toEqual({ anchor: text.indexOf("body-one") });
    });
    it(`Tab appends exactly two cells with ${JSON.stringify(prefix)} container continuation`, () => {
      const target = getTableCellTarget(
        ready(),
        text.indexOf("body-two") + 1,
        1,
      )!;
      expect(target.append?.insert).toBe("\n" + continuation + "|  |  |");
      expect(target.anchor).toBe(
        target.append!.from + 1 + continuation.length + 2,
      );
    });
    it(`uses completed but unpublished table context ${JSON.stringify(prefix)} without starting new parsing`, () => {
      const state = pending(text, text.indexOf("body-one") + 1),
        published = syntaxTree(state);
      expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
      expect(syntaxTree(state)).toBe(published);
      const clock = vi.spyOn(Date, "now");
      try {
        expect(getTableCellTarget(state, state.selection.main.head, 1)).toEqual(
          { anchor: text.indexOf("body-two") },
        );
        expect(clock).not.toHaveBeenCalled();
      } finally {
        clock.mockRestore();
      }
    });
  }
  it("leaves an unfinished table lookup cheap and unavailable", () => {
    const text = "Before\n\n| A | B |\n| --- | --- |\n| one | two |",
      state = pending(text, text.indexOf("one") + 1),
      published = syntaxTree(state),
      clock = vi.spyOn(Date, "now");
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    try {
      expect(
        getTableCellTarget(state, state.selection.main.head, 1),
      ).toBeNull();
      expect(clock).not.toHaveBeenCalled();
      expect(syntaxTree(state)).toBe(published);
      expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    } finally {
      clock.mockRestore();
    }
  });
});
