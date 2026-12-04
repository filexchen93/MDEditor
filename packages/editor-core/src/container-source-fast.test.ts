import { ensureSyntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  readContainerSource,
  readFastContainerSource,
} from "./container-source.js";

describe("container projection preserves canonical source coordinates", () => {
  const bodies = [
    "> 正文 $x+1$\n> 后续 目标",
    "> 正文\n省略引用符号 $x+1$\n> 目标",
    "> > 正文\n>> 后续 $x+1$\n> > 目标",
    "> > 正文\n> > 后续\n>> $x+1$\n> > 目标",
    "> > 正文\n> >后续 $x+1$\n> > 目标",
    "> 正文\n>后续 $x+1$\n> 目标",
    "> 正文\n>  多余空格\n>\t制表符 $x+1$\n> 目标",
    "- 正文\n  后续 $x+1$\n  目标",
    "10. 正文\n    后续 $x+1$\n    目标",
    "- [x] 正文\n  后续 $x+1$\n  目标",
    "> - [ ] 正文\n>   后续 $x+1$\n>   目标",
    "> - > 正文\n>   > 后续 $x+1$\n>   > 目标",
    "- 正文\n\t后续 $x+1$\n  目标",
    "> 正文\n  懒续行 $x+1$\n> 目标",
    "> 正文\n> 😀 é $x+1$\n> 目标",
  ];
  for (const [index, body] of bodies.entries()) {
    it(`matches every offset in container variant ${index + 1}`, () => {
      const text = "# 前文\n\n" + body + "\n\n后文";
      const state = createSourceEditorState({ text, mode: "hybrid" });
      const tree = ensureSyntaxTree(state, state.doc.length, Infinity)!;
      let examined = 0;
      tree.iterate({
        enter(node) {
          if (!["Paragraph", "Task"].includes(node.name)) return;
          let nested = false;
          for (let parent = node.node.parent; parent; parent = parent.parent)
            if (["Blockquote", "ListItem"].includes(parent.name)) nested = true;
          if (!nested) return;
          const exact = readContainerSource(
            state,
            tree,
            node.from,
            node.to,
            node.node,
          );
          const fast = readFastContainerSource(
            state,
            tree,
            node.from,
            node.to,
            node.node,
          );
          if (fast) {
            expect(fast.source).toBe(exact.source);
            const offsets = Array.from(
              { length: exact.source.length + 3 },
              (_, at) => at - 1,
            );
            for (const at of [
              ...offsets,
              ...[...offsets].reverse(),
              ...offsets.filter((at) => at % 2),
            ])
              expect(
                fast.position(at),
                `variant ${index + 1}, offset ${at}`,
              ).toBe(exact.position(at));
          }
          examined++;
          return false;
        },
      });
      expect(examined).toBeGreaterThan(0);
    });
  }
});
