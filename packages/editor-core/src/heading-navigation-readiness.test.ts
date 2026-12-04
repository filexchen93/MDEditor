import { describe, expect, it, vi } from "vitest";
import {
  ensureSyntaxTree,
  syntaxTree,
  syntaxTreeAvailable,
} from "@codemirror/language";
import {
  createSourceEditorState,
  headingPositionForFragment,
} from "./source-editor.js";

function pending(text: string, lineSeparator: "\n" | "\r\n" = "\n") {
  let clock = 0;
  const mocked = vi
    .spyOn(Date, "now")
    .mockImplementation(() => (clock += 1000));
  try {
    return createSourceEditorState({ text, lineSeparator });
  } finally {
    mocked.mockRestore();
  }
}

describe("heading navigation before parser publication", () => {
  it.each(["", "#"])(
    "resolves the empty fragment %j to the start without parsing",
    (fragment) => {
      const state = pending("Before\n\n# Target");
      const clock = vi.spyOn(Date, "now");
      try {
        expect(headingPositionForFragment(state, fragment)).toBe(0);
        expect(clock).not.toHaveBeenCalled();
      } finally {
        clock.mockRestore();
      }
      expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    },
  );

  it.each(
    [
      { source: "Before\n\n# Target", fragment: "target", at: "Target" },
      {
        source: "Before\n\nSetext\n---\n\n> ## Target",
        fragment: "md-heading-target",
        at: "Target",
      },
      {
        source: "Before\n\n# Foo\n\n# Foo\n\n# Foo-2",
        fragment: "md-heading-foo-2",
        at: "Foo-2",
      },
      {
        source: "Before\n\n# 中文标题",
        fragment: "%E4%B8%AD%E6%96%87%E6%A0%87%E9%A2%98",
        at: "中文标题",
      },
    ].flatMap((fixture) =>
      (["\n", "\r\n"] as const).map((separator) => ({
        ...fixture,
        source: fixture.source.replaceAll("\n", separator),
        separator,
        eol: separator === "\n" ? "LF" : "CRLF",
      })),
    ),
  )(
    "resolves completed $fragment in $eol without a new parse or publication",
    ({ source, fragment, at, separator }) => {
      const state = pending(source, separator),
        published = syntaxTree(state);
      expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
      expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
      expect(syntaxTree(state)).toBe(published);
      const clock = vi.spyOn(Date, "now");
      try {
        expect(headingPositionForFragment(state, fragment)).toBe(
          state.doc.toString().indexOf(at),
        );
        expect(clock).not.toHaveBeenCalled();
      } finally {
        clock.mockRestore();
      }
      expect(syntaxTree(state)).toBe(published);
      expect(state.sliceDoc()).toBe(source);
    },
  );

  it("does not declare a missing heading from unfinished syntax", () => {
    const source = "Before\n\n# Target",
      state = pending(source);
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    expect(headingPositionForFragment(state, "target")).toBeNull();
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
  });

  it("rejects malformed fragments without starting a parse", () => {
    const state = pending("Before\n\n# Target");
    const clock = vi.spyOn(Date, "now");
    try {
      expect(headingPositionForFragment(state, "%ZZ")).toBeNull();
      expect(clock).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
  });
});
