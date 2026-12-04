import { describe, expect, it, vi } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import {
  ensureSyntaxTree,
  syntaxTree,
  syntaxTreeAvailable,
} from "@codemirror/language";
import { collectSpellcheckWords } from "./spellcheck.js";

function pending(text: string) {
  let clock = 0;
  const mocked = vi
    .spyOn(Date, "now")
    .mockImplementation(() => (clock += 1000));
  try {
    return EditorState.create({
      doc: text,
      extensions: [markdown({ base: markdownLanguage })],
    });
  } finally {
    mocked.mockRestore();
  }
}

describe("spelling before syntax tree publication", () => {
  it("uses a completed visible prefix without parsing an unfinished tail", () => {
    const text = "wrng\n\n".repeat(5000);
    const state = pending(text);
    expect(ensureSyntaxTree(state, 4, 1000)).not.toBeNull();
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    const clock = vi.spyOn(Date, "now");
    try {
      expect(
        collectSpellcheckWords(state, [
          { from: 0, to: 4 },
          { from: 20, to: state.doc.length },
        ]),
      ).toEqual([{ from: 0, to: 4, word: "wrng" }]);
      expect(clock).not.toHaveBeenCalled();
      expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    } finally {
      clock.mockRestore();
    }
  });

  it("retains the 2500-word bound when completed work has not been published", () => {
    const state = pending("wrng ".repeat(2600));
    expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
    const clock = vi.spyOn(Date, "now");
    try {
      expect(
        collectSpellcheckWords(state, [{ from: 0, to: state.doc.length }]),
      ).toHaveLength(2500);
      expect(clock).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it.each([
    "```js\nwrng\n```",
    "`wrng`",
    "<div>wrng</div>",
    "<!-- wrng -->",
    "[label](https://example.com/wrng)",
  ])("uses completed syntax for %s without starting another parse", (body) => {
    const text = "A wrng sentence.\n\n" + body + "\n\nAnother wrng sentence.";
    const state = pending(text);
    const published = syntaxTree(state);
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
    expect(syntaxTree(state)).toBe(published);
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(true);
    const clock = vi.spyOn(Date, "now");
    try {
      expect(
        collectSpellcheckWords(state, [{ from: 0, to: state.doc.length }])
          .filter((w) => w.word === "wrng")
          .map((w) => w.from),
      ).toEqual([text.indexOf("wrng"), text.lastIndexOf("wrng")]);
      expect(clock).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
    expect(syntaxTree(state)).toBe(published);
    expect(state.doc.toString()).toBe(text);
  });

  it("does not guess spelling candidates in an unfinished range", () => {
    const text = "Before\n\n```js\nwrng\n```\n\nAfter wrng";
    const state = pending(text);
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    const clock = vi.spyOn(Date, "now");
    try {
      expect(
        collectSpellcheckWords(state, [{ from: 0, to: state.doc.length }]),
      ).toEqual([]);
      expect(clock).not.toHaveBeenCalled();
      expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    } finally {
      clock.mockRestore();
    }
  });
});
