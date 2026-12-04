import { Tree } from "@lezer/common";
import type { MarkdownConfig } from "@lezer/markdown";

// Match one excluded character so certifying a huge input uses no repetition stack.
// Non-ASCII text cannot introduce a delimiter in the configured core dialect.
const syntaxCharacter = /[^A-Za-z0-9 \u{80}-\u{10ffff}]/u;

/** Reuse a certified single plain paragraph when only a small plain span changes.
 * Fragments certify unchanged text; changed gaps are checked before reuse.
 * Syntax, block starts, partial ranges and stopped parses use the original parser.
 * Weak keys retain neither document text nor a history of completed trees. */
export function createPlainParagraphReuse(
  minimumLength = 1024 * 1024,
): MarkdownConfig {
  const certified = new WeakSet<Tree>();
  return {
    wrap(inner, input, fragments, ranges) {
      if (
        input.length < minimumLength ||
        ranges.length !== 1 ||
        ranges[0]!.from !== 0 ||
        ranges[0]!.to !== input.length
      )
        return inner;

      let candidate: Tree | null = null;
      let complete = false;
      if (
        fragments.length > 0 &&
        fragments[0]!.from === 0 &&
        fragments[0]!.offset === 0 &&
        fragments[0]!.to >= 16 &&
        fragments.every((fragment) => certified.has(fragment.tree))
      ) {
        let from = 0;
        let plain = true;
        const check = (to: number) =>
          to <= from ||
          (to - from <= 8192 && !syntaxCharacter.test(input.read(from, to)));
        for (const fragment of fragments) {
          if (!check(Math.min(fragment.from, input.length))) {
            plain = false;
            break;
          }
          from = Math.max(from, Math.min(fragment.to, input.length));
        }
        if (plain && check(input.length)) {
          const tree = fragments[0]!.tree;
          const paragraph = tree.children[0];
          if (paragraph instanceof Tree)
            candidate = new Tree(
              tree.type,
              [
                new Tree(
                  paragraph.type,
                  [],
                  [],
                  input.length,
                  paragraph.propValues,
                ),
              ],
              [0],
              input.length,
              tree.propValues,
            );
        }
      }
      return {
        get parsedPos() {
          return complete ? input.length : inner.parsedPos;
        },
        get stoppedAt() {
          return inner.stoppedAt;
        },
        stopAt(at) {
          inner.stopAt(at);
          if (at < input.length) candidate = null;
        },
        advance() {
          if (candidate) {
            complete = true;
            certified.add(candidate);
            return candidate;
          }
          const tree = inner.advance();
          const paragraph = tree?.children[0];
          if (
            tree?.length === input.length &&
            tree.children.length === 1 &&
            tree.positions[0] === 0 &&
            paragraph instanceof Tree &&
            paragraph.type.name === "Paragraph" &&
            paragraph.length === input.length &&
            paragraph.children.length === 0 &&
            !syntaxCharacter.test(input.read(0, input.length))
          )
            certified.add(tree);
          return tree;
        },
      };
    },
  };
}
