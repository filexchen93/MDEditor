const whitespace = /\s/u;
const inlineMath = /^\$(?!\$|\s)(?:\\.|[^\\$\r\n])+?(?<!\s)\$(?!\$)/u;
const linkDestination = /^\]\((?:\\.|[^\\()\r\n]|\([^()\r\n]*\))*\)/u;
const htmlTag = /^(?:<!--[^\r\n]*?-->|<\/?[a-zA-Z][^<>\r\n]*>)/u;

function escapedAt(text: string, at: number): boolean {
  let preceding = at;
  while (preceding > 0 && text[preceding - 1] === "\\") preceding--;
  return (at - preceding) % 2 !== 0;
}

/** Match one same-line highlight without consuming escaped or literal delimiters. */
export function highlightEnd(text: string, from: number): number {
  const first = text[from + 2];
  if (
    text[from] !== "=" ||
    text[from + 1] !== "=" ||
    !first ||
    first === "=" ||
    whitespace.test(first) ||
    (text[from - 1] === "=" && !escapedAt(text, from - 1))
  )
    return -1;
  const end = Math.min(text.length, from + 32768);
  for (let at = from + 2; at < end;) {
    const char = text[at];
    if (char === "\n" || char === "\r") break;
    if (char === "\\") {
      if (text[at + 1] === "\n" || text[at + 1] === "\r") break;
      at += 2;
      continue;
    }
    if (char === "`") {
      let after = at + 1;
      while (text[after] === "`") after++;
      const ticks = text.slice(at, after);
      while (after < end) {
        const match = text.indexOf(ticks, after);
        if (
          match < 0 ||
          match >= end ||
          /[\r\n]/u.test(text.slice(after, match))
        )
          break;
        after = match + ticks.length;
        if (text[match - 1] !== "`" && text[after] !== "`") {
          at = after;
          break;
        }
      }
      if (text[at] === "`") {
        at++;
        while (text[at] === "`") at++;
      }
      continue;
    }
    const protectedMatch =
      char === "$"
        ? inlineMath
        : char === "]"
          ? linkDestination
          : char === "<"
            ? htmlTag
            : null;
    if (protectedMatch) {
      const match = protectedMatch.exec(text.slice(at, end));
      if (match) {
        at += match[0].length;
        continue;
      }
    }
    if (char === "=" && text[at + 1] === "=") {
      if (text[at + 2] === "=") {
        do {
          at++;
        } while (text[at] === "=");
        continue;
      }
      if (!whitespace.test(text[at - 1]!)) return at + 2;
      if (text[at + 2] && !whitespace.test(text[at + 2]!)) return -1;
      at += 2;
      continue;
    }
    at++;
  }
  return -1;
}
