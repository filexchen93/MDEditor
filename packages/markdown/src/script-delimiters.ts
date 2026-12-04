const punctuation = /[!-/:-@[-`{-~]/u;

/** Match a single ^ or ~ span with compact text and backslash escapes. */
export function readDelimitedScript(source: string, from: number) {
  const marker = source[from];
  if (marker !== "^" && marker !== "~") return null;
  let preceding = from - 1;
  if (source[preceding] === marker) {
    while (source[preceding - 1] === "\\") preceding--;
    if ((from - 1 - preceding) % 2 === 0) return null;
  }
  const escapes: number[] = [];
  const end = Math.min(source.length, from + 32768);
  for (let at = from + 1; at < end; at++) {
    const character = source[at]!;
    if (character === marker)
      return at > from + 1 && source[at + 1] !== marker
        ? { to: at + 1, escapes }
        : null;
    const next = source[at + 1];
    if (
      character === "\\" &&
      next &&
      (next === " " || punctuation.test(next))
    ) {
      escapes.push(at++);
      continue;
    }
    // The outer Markdown grammar owns code, math, links and HTML.
    if (/\s|[`$<>[\]]/u.test(character)) return null;
  }
  return null;
}
