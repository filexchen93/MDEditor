import type { Tokenizer, Tokens } from "marked";

interface SetextPlan {
  readonly first: RegExp;
  readonly next: RegExp;
  readonly underline: RegExp;
}

const plans = new WeakMap<RegExp, SetextPlan | null>();
const nonDot = /[\r\u2028\u2029]/u;

function planFor(rule: RegExp): SetextPlan | null {
  // Reuse the installed grammar's interruptions and underline rule. If its
  // structure changes, return false from the tokenizer and let Marked handle it.
  const begin = "((?:.|\\n(?!";
  const end = "))+?)\\n";
  const from = rule.source.indexOf(begin);
  const to = rule.source.indexOf(end, from + begin.length);
  if (
    rule.flags !== "" ||
    !rule.source.startsWith("^(?!") ||
    from <= 4 ||
    to <= from
  )
    return null;
  return {
    first: new RegExp("^(?:" + rule.source.slice(4, from - 1) + ")"),
    next: new RegExp("^(?:" + rule.source.slice(from + begin.length, to) + ")"),
    underline: new RegExp("^" + rule.source.slice(to + end.length)),
  };
}

/** Match Setext headings without keeping one regexp backtracking frame per character. */
export function tokenizeSetextHeading(
  this: Tokenizer,
  source: string,
): Tokens.Heading | undefined | false {
  if (!source.includes("\n")) return undefined;
  const rule = this.rules.block.lheading;
  let plan = plans.get(rule);
  if (plan === undefined) {
    plan = planFor(rule);
    plans.set(rule, plan);
  }
  // Marked normally consumes leading blank lines before this tokenizer.
  if (plan === null || source[0] === "\n") return false;
  if (plan.first.test(source)) return undefined;

  let from = 0;
  for (;;) {
    const newline = source.indexOf("\n", from);
    if (newline < 0 || nonDot.test(source.slice(from, newline)))
      return undefined;
    const following = source.slice(newline + 1);
    const heading = plan.underline.exec(following);
    if (heading !== null) {
      const text = source.slice(0, newline);
      return {
        type: "heading",
        raw: source.slice(0, newline + 1 + heading[0].length),
        depth: heading[1]![0] === "=" ? 1 : 2,
        text,
        tokens: this.lexer.inline(text),
      };
    }
    if (plan.next.test(following)) return undefined;
    from = newline + 1;
  }
}
