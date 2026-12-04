import { describe, expect, it, vi } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import { prepareManualCodeIndentation } from "./manual-code-indent.js";
import { createSourceEditorState } from "./source-editor.js";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";

function change(
  text: string,
  direction: "indent" | "outdent",
  anchor: number,
  head = anchor,
) {
  const state = createSourceEditorState({ text }).update({
    selection: { anchor, head },
  }).state;
  expect(ensureSyntaxTree(state, state.doc.length, 500)).not.toBeNull();
  const plan = prepareManualCodeIndentation(state, direction);
  return plan && state.update(plan).newDoc.toString();
}

describe("manual indentation inside code", () => {
  it("adds and removes the configured columns around authored tabs in quoted code", () => {
    const text = "> ~~~text\n> \t\tvalue\n> ~~~";
    const state = createSourceEditorState({ text, codeIndentWidth: 2 }).update({
      selection: {
        anchor: text.indexOf("value"),
        head: text.indexOf("value") + 5,
      },
    }).state;
    expect(ensureSyntaxTree(state, state.doc.length, 500)).not.toBeNull();
    const indent = createMarkdownFormattingTransaction(state, "indentList");
    const outdent = createMarkdownFormattingTransaction(state, "outdentList");
    expect(state.update(indent).newDoc.toString()).toBe(
      text.replace("\t\tvalue", "\t\t  value"),
    );
    expect(state.update(outdent).newDoc.toString()).toBe(
      text.replace("\t\tvalue", "\t  value"),
    );
  });

  it("offers line indentation at a flat code caret and maps the caret with the code", () => {
    const text = "> ~~~text\n> value\n> ~~~";
    const position = text.indexOf("value");
    const state = createSourceEditorState({ text }).update({
      selection: { anchor: position },
    }).state;
    expect(ensureSyntaxTree(state, state.doc.length, 500)).not.toBeNull();
    expect(getMarkdownFormattingContext(state).codeIndentation).toEqual({
      outdent: false,
    });
    const next = state.update(
      createMarkdownFormattingTransaction(state, "indentList"),
    ).state;
    expect(next.sliceDoc()).toBe(text.replace("> value", ">     value"));
    expect(next.selection.main.head).toBe(position + 4);
    expect(ensureSyntaxTree(next, next.doc.length, 500)).not.toBeNull();
    expect(getMarkdownFormattingContext(next).codeIndentation).toEqual({
      outdent: true,
    });
  });

  it("keeps code context and allows outdent when only late selected rows are indented", () => {
    const text =
      "> - ~~~js\n" + ">   call();\n".repeat(620) + ">       last();\n>   ~~~";
    const state = createSourceEditorState({ text }).update({
      selection: {
        anchor: text.lastIndexOf("last();") + 7,
        head: text.indexOf("call"),
      },
    }).state;
    expect(ensureSyntaxTree(state, state.doc.length, 500)).not.toBeNull();
    const context = getMarkdownFormattingContext(state);
    expect(context.active.codeBlock).toBe(true);
    expect(context.codeIndentation).toEqual({});
    expect(context.autoIndentCode).toBe(true);
    expect(context.codeLanguage).toBe(true);
    const update = vi.spyOn(state, "update");
    const transaction = createMarkdownFormattingTransaction(
      state,
      "outdentList",
    );
    const candidateUpdates = update.mock.calls.length;
    update.mockRestore();
    expect(candidateUpdates).toBe(0);
    const next = state.update(transaction).state;
    expect(next.sliceDoc()).toBe(
      text.replace(">       last();", ">   last();"),
    );
    expect(next.selection.main.anchor).toBeGreaterThan(
      next.selection.main.head,
    );
  });

  it("keeps mandatory list indentation and optional fence padding", () => {
    const text = "- item\n\n    ~~~unknown\n        A\n    B\n    ~~~\n\ntail";
    const from = text.indexOf("A");
    const to = text.indexOf("    B");
    expect(change(text, "outdent", to, from)).toBe(
      text.replace("        A", "    A"),
    );
    expect(change(text, "indent", from, to)).toBe(
      text.replace("        A", "            A"),
    );
  });

  it("dedents only the whitespace following quote and list prefixes", () => {
    const text = "> - ~~~text\n>       line\n>   ~~~\n> tail";
    expect(change(text, "outdent", text.indexOf("line"))).toBe(
      text.replace(">       line", ">   line"),
    );
  });

  it("accounts for partial fence padding before adding code indentation", () => {
    const text = "  ~~~text\nA\n  ~~~";
    expect(change(text, "indent", text.indexOf("A"))).toBe(
      text.replace("\nA", "\n      A"),
    );
  });

  it("retains the structural part of a tab crossing the fence padding", () => {
    const text = "  ~~~text\n\tA\n  ~~~";
    expect(change(text, "outdent", text.indexOf("A"))).toBe(
      text.replace("\tA", "  A"),
    );
    expect(change(text, "indent", text.indexOf("A"))).toBe(
      text.replace("\tA", "        A"),
    );
  });

  it("retains the four syntax columns of indented code", () => {
    const text = ">         A\n>     B\n\ntail";
    expect(change(text, "outdent", text.indexOf("A"))).toBe(
      text.replace(">         A", ">     A"),
    );
    expect(change(text, "outdent", text.indexOf("B"))).toBe(text);
  });

  it("continues an empty list code row with the structural prefix", () => {
    const text = "- ~~~text\n\n  ~~~";
    const blank = text.indexOf("\n") + 1;
    expect(change(text, "indent", blank)).toBe(
      text.replace("\n\n", "\n      \n"),
    );
  });

  it("keeps the block intact when outdent would expose a closing fence", () => {
    const text = "> ~~~~text\n>     ~~~~\n>     content\n> ~~~~\n";
    expect(change(text, "outdent", text.indexOf(">     ") + 2)).toBe(text);
    expect(change(text, "outdent", text.lastIndexOf("~~~~"))).toBe(text);
    expect(
      change(
        text,
        "outdent",
        text.indexOf(">     ") + 2,
        text.indexOf("content") + 7,
      ),
    ).toBe(text);
  });

  it("leaves prose and a selection crossing into code to Markdown commands", () => {
    const text = "intro\n\n~~~\ncode\n~~~";
    expect(change(text, "outdent", 1)).toBeNull();
    expect(change(text, "outdent", 1, text.indexOf("code"))).toBeNull();
  });
});
