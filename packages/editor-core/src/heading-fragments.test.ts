import { expect, it } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  collectDocumentOutline,
  createSourceEditorState,
  headingPositionForFragment,
  markdownLinkForOutlineHeading,
} from "./source-editor.js";

it.each(["\n", "\r\n"])(
  "keeps canonical heading names ahead of duplicate suffixes (%j)",
  (eol) => {
    const source = [
      "# Foo",
      "",
      "Foo",
      "---",
      "",
      "> ## Foo-2",
      "",
      "## Foo",
    ].join(eol);
    const state = createSourceEditorState({ text: source });
    expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
    const document = state.doc.toString();
    expect(headingPositionForFragment(state, "md-heading-foo-2")).toBe(
      document.indexOf("Foo-2"),
    );
    expect(headingPositionForFragment(state, "md-heading-foo-3")).toBe(
      document.indexOf("Foo", 3),
    );
    expect(headingPositionForFragment(state, "md-heading-foo-4")).toBe(
      document.lastIndexOf("Foo"),
    );
  },
);

it("gives canonical fragments priority over an earlier heading's literal label", () => {
  const source = "# Foo!\n\n# Foo\n";
  const state = createSourceEditorState({ text: source });
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  expect(headingPositionForFragment(state, "foo")).toBe(source.indexOf("Foo!"));
  expect(headingPositionForFragment(state, "foo-2")).toBe(
    source.lastIndexOf("Foo"),
  );
});

it("uses complete Setext text and separates empty headings from their display label", () => {
  const source = [
    "# ###",
    "",
    "# 无标题",
    "",
    "> 甲 & \\[乙\\]",
    "> 第二行",
    "> ---",
  ].join("\n");
  const state = createSourceEditorState({ text: source });
  const tree = ensureSyntaxTree(state, state.doc.length, 1000)!;
  const items = collectDocumentOutline(state, tree);
  const expected = [
    ["[无标题](#md-heading-section)", "md-heading-section"],
    ["[无标题](#md-heading-无标题)", "md-heading-无标题"],
    [
      "[甲 &amp; \\[乙\\] 第二行](#md-heading-甲-乙-第二行)",
      "md-heading-甲-乙-第二行",
    ],
  ];
  expect(items).toHaveLength(expected.length);
  for (const [index, [link, fragment]] of expected.entries()) {
    const from = items[index]!.from;
    expect(markdownLinkForOutlineHeading(items, from)).toBe(link);
    expect(headingPositionForFragment(state, fragment!, items)).toBe(from);
  }
  expect(markdownLinkForOutlineHeading(items, source.length)).toBeNull();
  expect(headingPositionForFragment(state, "甲-乙", items)).toBe(
    items[2]!.from,
  );
});
