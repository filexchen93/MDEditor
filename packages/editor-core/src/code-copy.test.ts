import { describe, expect, it } from "vitest";
import { collectProgressiveDecorations } from "./progressive-rendering.js";
import { createSourceEditorState } from "./source-editor.js";
import { codeTextAtRange } from "./code-copy.js";

describe("code clipboard content", () => {
  it.each([
    ["> ", "> "],
    ["> > ", "> > "],
    ["- ", "  "],
    ["- > ", "  > "],
    ["> 3. ", ">    "],
    ["- - ", "    "],
    ["> - [x] ", ">   "],
  ])(
    "keeps literal spaces and tabs in code after prose within %s",
    (prefix, continuation) => {
      const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}\`\`\`js\n${continuation}  const z = "> literal";\n${continuation}\tkeep\n${continuation}\`\`\`\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
      const state = createSourceEditorState({ text, mode: "hybrid" });
      const range = collectProgressiveDecorations(state).find(
        (spec) => spec.codeCopy?.block,
      )?.codeCopy;
      expect(range).toBeDefined();
      expect(codeTextAtRange(state, range!.from, range!.to)).toBe(
        '  const z = "> literal";\n\tkeep',
      );
      expect(state.doc.toString()).toBe(text);
    },
  );
  it.each([
    ["正文 `npm run build`", "npm run build"],
    ["`` `name` ``", "`name`"],
    ["`<b>& 中文`", "<b>& 中文"],
    ["`  padded  `", " padded "],
    ["`   `", "   "],
    ["`one\ntwo`", "one two"],
    ["```js\n  中文\n\tworld  \n```", "  中文\n\tworld  "],
    ["  ```js\n    hi\n  world\n  ```", "  hi\nworld"],
    ["```\n\nhi\n\n\n```", "\nhi\n\n"],
    ["```\n```", ""],
    ["```\n\n\n```", "\n"],
    ["```\n\n", "\n"],
    ["    hi\n\n    world", "hi\n\nworld"],
    ["```\nhi\n", "hi\n"],
    ["    hi\n      world", "hi\n  world"],
    ["> ```js\n> hi\n> world\n> ```", "hi\nworld"],
    ["- ```js\n  hi\n  world\n  ```", "hi\nworld"],
    ["- bullet\n\n      hi\n        world", "hi\n  world"],
    ["```\r\n\t中文\r\n```", "\t中文"],
  ])("extracts %j without syntax or presentation labels", (text, expected) => {
    const state = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: text.includes("\r\n") ? "\r\n" : "\n",
    });
    const target = collectProgressiveDecorations(state).find(
      ({ codeCopy }) => codeCopy !== undefined,
    )?.codeCopy;
    expect(target).toBeDefined();
    expect(codeTextAtRange(state, target!.from, target!.to)).toBe(expected);
    expect(state.sliceDoc()).toBe(text);
  });

  it("rejects stale ranges and reads changed content without editing the document", () => {
    const state = createSourceEditorState({ text: "`abc`", mode: "hybrid" });
    const updated = state.update({
      changes: { from: 1, to: 4, insert: "中文d" },
    }).state;
    expect(codeTextAtRange(updated, 0, 5)).toBe("中文d");
    expect(codeTextAtRange(updated, 0, 4)).toBeNull();
    expect(codeTextAtRange(updated, 0, 100)).toBeNull();
  });
});
