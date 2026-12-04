import { EditorSelection } from "@codemirror/state";
import { createMarkdownProfile } from "@mdeditor/markdown";
import { describe, expect, it } from "vitest";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import {
  createDiagramEdit,
  prepareDiagramEdit,
  readDiagramSource,
} from "./diagram-editing.js";
import { createSourceEditorState } from "./source-editor.js";

const original =
  "前文\n\n~~~mermaid\nflowchart LR\n  A[开始] --> B[结束]\n~~~\n\n后文";

function at(text: string, word: string, lineSeparator: "\n" | "\r\n" = "\n") {
  return createSourceEditorState({ text, lineSeparator }).update({
    selection: { anchor: text.replaceAll("\r\n", "\n").indexOf(word) },
  }).state;
}

describe("existing Mermaid diagram edits", () => {
  it.each(["\n", "\r\n"] as const)(
    "preserves surrounding source with %j line endings",
    (separator) => {
      const text =
        "> - 前文\n>\n>   ~~~~MeRmAiD\n>   flowchart LR\n>     A[开始] --> B[结束]\n>   ~~~~\n>\n> - 后文".replaceAll(
          "\n",
          separator,
        );
      const state = at(text, "开始", separator);
      expect(getMarkdownFormattingContext(state).diagram).toBe(true);
      const target = prepareDiagramEdit(state)!;
      expect(target.source).toBe("flowchart LR\n  A[开始] --> B[结束]");
      const edit = createDiagramEdit(
        state,
        target,
        target.source.replace("结束", "完成") + "\n  B --> C[下一步]",
      );
      expect(edit).not.toBeNull();
      expect(
        state.update(edit!).newDoc.sliceString(0, undefined, separator),
      ).toBe(
        text
          .replace("结束", "完成")
          .replace(
            separator + ">   ~~~~" + separator,
            separator +
              ">     B --> C[下一步]" +
              separator +
              ">   ~~~~" +
              separator,
          ),
      );
    },
  );

  it("preserves original indentation on unchanged rows", () => {
    const text = "  ~~~ mermaid\n  flowchart LR\n A --> B\n    B --> C\n  ~~~";
    const state = at(text, "A");
    const target = prepareDiagramEdit(state)!;
    expect(target.source).toBe("flowchart LR\nA --> B\n  B --> C");
    const edit = createDiagramEdit(
      state,
      target,
      target.source.replace("B --> C", "B --> Z"),
    );
    expect(edit).not.toBeNull();
    expect(state.update(edit!).state.sliceDoc()).toBe(
      text.replace("B --> C", "B --> Z"),
    );
  });

  it("can add to an empty diagram and then remove its body", () => {
    const state = at("- ~~~mermaid\n  ~~~\n- Next", "mermaid");
    const target = prepareDiagramEdit(state)!;
    expect(target.source).toBe("");
    const filled = state.update(
      createDiagramEdit(state, target, "flowchart LR\nA --> B")!,
    ).state;
    expect(filled.sliceDoc()).toBe(
      "- ~~~mermaid\n  flowchart LR\n  A --> B\n  ~~~\n- Next",
    );
    const cleared = filled.update(
      createDiagramEdit(filled, prepareDiagramEdit(filled)!, "")!,
    ).state;
    expect(cleared.sliceDoc()).toBe("- ~~~mermaid\n  ~~~\n- Next");
  });

  it("rejects an early closing fence and stale edits", () => {
    const state = at(original, "开始");
    const target = prepareDiagramEdit(state)!;
    expect(
      createDiagramEdit(state, target, "flowchart LR\n~~~\nA --> B"),
    ).toBeNull();
    const newer = state.update({ changes: { from: 0, insert: "加" } }).state;
    expect(
      createDiagramEdit(newer, target, "flowchart LR\nA --> B"),
    ).toBeNull();
    const unchanged = state.update(
      createDiagramEdit(state, target, target.source)!,
    );
    expect(unchanged.docChanged).toBe(false);
    expect(unchanged.newSelection.eq(state.selection)).toBe(true);
  });

  it("requires a single selection within a closed, editable diagram", () => {
    const state = at(original, "开始");
    for (const outside of [
      at(original.split("\n~~~\n")[0]!, "开始"),
      at(original.replace("mermaid", "text"), "开始"),
      state.update({
        selection: EditorSelection.single(0, state.selection.main.head),
      }).state,
      createSourceEditorState({ text: original, readOnly: true }).update({
        selection: state.selection,
      }).state,
      createSourceEditorState({
        text: original,
        markdownProfile: createMarkdownProfile({ mermaid: false }),
      }).update({
        selection: state.selection,
      }).state,
    ]) {
      expect(getMarkdownFormattingContext(outside).diagram).toBeFalsy();
      expect(prepareDiagramEdit(outside)).toBeNull();
    }
  });

  it("reads a closed diagram in a read-only file without enabling editing", () => {
    const state = createSourceEditorState({
      text: original,
      readOnly: true,
    }).update({
      selection: { anchor: original.indexOf("开始") },
    }).state;
    expect(getMarkdownFormattingContext(state)).toMatchObject({
      diagram: false,
      diagramImage: true,
    });
    expect(readDiagramSource(state)).toBe(
      "flowchart LR\n  A[开始] --> B[结束]",
    );
    expect(
      readDiagramSource(
        state.update({
          selection: { anchor: 0, head: state.selection.main.head },
        }).state,
      ),
    ).toBeNull();
  });
});
