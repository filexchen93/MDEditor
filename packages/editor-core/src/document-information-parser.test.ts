import { ensureSyntaxTree } from "@codemirror/language";
import { createMarkdownProfile } from "@mdeditor/markdown";
import { describe, expect, it } from "vitest";
import {
  collectDocumentOutline,
  createSourceEditorState,
} from "./source-editor.js";
import { collectProgressiveDecorations } from "./progressive-rendering.js";

const fixture =
  "\uFEFF--- \ntitle: A\ndescription: |\n  # GHOST\n  ```mermaid\n  [toc]\n...\n\n# BODY\n\n[toc]\n";
function parsed(state: ReturnType<typeof createSourceEditorState>) {
  const tree = ensureSyntaxTree(state, state.doc.length, 1000);
  expect(tree).not.toBeNull();
  return tree!;
}
function nodeNames(tree: ReturnType<typeof parsed>) {
  const names: string[] = [];
  tree.iterate({
    enter(node) {
      names.push(node.name);
    },
  });
  return names;
}
describe("root document information syntax", () => {
  it("keeps YAML headings, fences and TOC opaque while deriving the real body", () => {
    const state = createSourceEditorState({ text: fixture, mode: "hybrid" });
    const tree = parsed(state);
    expect(tree.topNode.firstChild?.name).toBe("FrontMatter");
    expect(
      collectDocumentOutline(state, tree).map((item) => item.text),
    ).toEqual(["BODY"]);
    const specs = collectProgressiveDecorations(state);
    expect(
      specs
        .filter((spec) => spec.kind === "extension-preview")
        .map((spec) => spec.extension?.kind),
    ).toEqual(["front-matter", "toc"]);
    expect(specs.some((spec) => spec.kind === "complex-block")).toBe(false);
    expect(state.doc.toString()).toBe(fixture);
  });
  it("completes an earlier unclosed header without losing embedded code, math or footnote syntax", () => {
    const start = "---\ntitle: A\n";
    let state = createSourceEditorState({ text: start });
    parsed(state);
    state = state.update({
      changes: {
        from: start.length,
        insert:
          "---\n\n# BODY\n\n```js\nconst answer = 42;\n```\n\n$$\nx^2\n$$\n\nref[^n]\n\n[^n]: note",
      },
    }).state;
    const tree = parsed(state);
    expect(tree.topNode.firstChild?.name).toBe("FrontMatter");
    expect(
      collectDocumentOutline(state, tree).map((item) => item.text),
    ).toEqual(["BODY"]);
    expect(
      tree.resolveInner(state.doc.toString().indexOf("answer") + 1).name,
    ).toBe("VariableDefinition");
    expect(nodeNames(tree)).toContain("MathText");
    expect(nodeNames(tree)).toContain("FootnoteReference");
  });
  it("reverts to ordinary Markdown after removing the closing separator", () => {
    let state = createSourceEditorState({
      text: "---\ntitle: A\n---\n\n# BODY",
    });
    parsed(state);
    state = state.update({
      changes: {
        from: state.doc.toString().indexOf("---", 3),
        to: state.doc.toString().indexOf("---", 3) + 3,
        insert: "missing",
      },
    }).state;
    expect(parsed(state).topNode.firstChild?.name).not.toBe("FrontMatter");
    expect(nodeNames(parsed(state))).toContain("ATXHeading1");
  });
  it("honors a disabled front-matter profile", () => {
    const state = createSourceEditorState({
      text: fixture,
      markdownProfile: createMarkdownProfile({ frontMatter: false }),
    });
    expect(nodeNames(parsed(state))).not.toContain("FrontMatter");
  });
  it("keeps CRLF information previews in CodeMirror coordinates without consuming body characters", () => {
    const text = fixture.replaceAll("\n", "\r\n");
    const state = createSourceEditorState({
      text,
      lineSeparator: "\r\n",
      mode: "hybrid",
    });
    parsed(state);
    const header = collectProgressiveDecorations(state).find(
      (spec) => spec.extension?.kind === "front-matter",
    );
    expect(header?.from).toBe(0);
    expect(header?.to).toBe(state.doc.toString().indexOf("...") + 3);
    expect(state.sliceDoc()).toBe(text);
    expect(collectDocumentOutline(state).map((item) => item.text)).toEqual([
      "BODY",
    ]);
  });
  it("keeps an ordinary leading rule when no header closes", () => {
    const state = createSourceEditorState({ text: "---\n\n# BODY\n\n正文" });
    const tree = parsed(state);
    expect(tree.topNode.firstChild?.name).toBe("HorizontalRule");
    expect(
      collectDocumentOutline(state, tree).map((item) => item.text),
    ).toEqual(["BODY"]);
  });
});
