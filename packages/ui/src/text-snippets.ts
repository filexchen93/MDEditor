export interface TextSnippet {
  readonly id: string;
  readonly name: string;
  readonly text: string;
}

export const textSnippetsStorageKey = "mdeditor.text-snippets.v1";
export const textSnippetLimits = { count: 64, name: 48, text: 16_000 } as const;

function validName(name: string) {
  return (
    name.length > 0 &&
    name.length <= textSnippetLimits.name &&
    !/\p{Cc}/u.test(name)
  );
}

function validText(text: string) {
  return (
    text.length <= textSnippetLimits.text &&
    text.trim() !== "" &&
    !text.includes("\0")
  );
}

function normalizeName(name: string) {
  return name.trim().normalize("NFC");
}

function normalizeText(text: string) {
  return text.replace(/\r\n?/gu, "\n");
}

export function parseTextSnippets(
  serialized: string | null,
): readonly TextSnippet[] {
  try {
    const value: unknown = JSON.parse(serialized ?? "null");
    if (!Array.isArray(value)) return [];
    const snippets: TextSnippet[] = [];
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const item of value.slice(0, textSnippetLimits.count)) {
      if (!item || typeof item !== "object") continue;
      const { id, name, text } = item as Record<string, unknown>;
      if (
        typeof id !== "string" ||
        typeof name !== "string" ||
        typeof text !== "string"
      )
        continue;
      const normalizedName = normalizeName(name);
      const normalizedText = normalizeText(text);
      const nameKey = normalizedName.toLowerCase();
      if (
        !/^[\da-f-]{36}$/iu.test(id) ||
        ids.has(id) ||
        names.has(nameKey) ||
        !validName(normalizedName) ||
        !validText(normalizedText)
      )
        continue;
      ids.add(id);
      names.add(nameKey);
      snippets.push({ id, name: normalizedName, text: normalizedText });
    }
    return snippets;
  } catch {
    return [];
  }
}

export function loadTextSnippets(): readonly TextSnippet[] {
  try {
    return parseTextSnippets(
      window.localStorage.getItem(textSnippetsStorageKey),
    );
  } catch {
    return [];
  }
}

export function changeTextSnippets(
  snippets: readonly TextSnippet[],
  previous: TextSnippet | null,
  draft: Pick<TextSnippet, "name" | "text"> | null,
):
  | {
      readonly items: readonly TextSnippet[];
      readonly saved: TextSnippet | null;
    }
  | string {
  const current = snippets.find((snippet) => snippet.id === previous?.id);
  if (
    previous &&
    (current?.name !== previous.name || current.text !== previous.text)
  )
    return "此片段已在其他窗口修改，请重新选择。";
  if (draft === null) {
    return {
      items: snippets.filter((snippet) => snippet.id !== previous?.id),
      saved: null,
    };
  }
  const name = normalizeName(draft.name);
  const text = normalizeText(draft.text);
  if (!validName(name))
    return `请输入 1 到 ${textSnippetLimits.name} 个字符的片段名称。`;
  if (!validText(text))
    return `请输入有效的 Markdown 内容，上限为 ${textSnippetLimits.text} 个字符。`;
  if (
    snippets.some(
      (snippet) =>
        snippet.id !== previous?.id &&
        snippet.name.toLowerCase() === name.toLowerCase(),
    )
  )
    return "已有同名片段，请使用其他名称。";
  if (!previous && snippets.length >= textSnippetLimits.count)
    return `最多可保存 ${textSnippetLimits.count} 个片段，请先移除一个片段。`;
  const saved = { id: previous?.id ?? crypto.randomUUID(), name, text };
  const items = previous
    ? snippets.map((snippet) => (snippet.id === previous.id ? saved : snippet))
    : [...snippets, saved];
  return { items, saved };
}
