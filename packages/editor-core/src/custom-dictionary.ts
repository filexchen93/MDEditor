export const MAX_CUSTOM_WORDS = 500;

export function normalizeCustomWord(value: string): string | null {
  const word = value.trim().replaceAll("’", "'").toLocaleLowerCase("en-US");
  return /^[a-z]{2,64}(?:'[a-z]{1,32})?$/u.test(word) && word.length <= 64
    ? word
    : null;
}

export function parseCustomWords(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  const words = new Set<string>();
  for (const candidate of value) {
    if (typeof candidate !== "string") continue;
    const word = normalizeCustomWord(candidate);
    if (word !== null) words.add(word);
    if (words.size >= MAX_CUSTOM_WORDS) break;
  }
  return [...words].sort();
}
