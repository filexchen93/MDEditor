import type { EditorState, SelectionRange, Text } from "@codemirror/state";

export interface TextStatistics {
  readonly words: number;
  /** Unicode code points excluding line separators. */
  readonly characters: number;
  readonly nonWhitespaceCharacters: number;
  readonly lines: number;
  readonly readingTimeMinutes: number;
}

export interface DocumentStatistics {
  readonly document: TextStatistics;
  readonly selection: TextStatistics | null;
}

interface MutableStatistics {
  words: number;
  characters: number;
  nonWhitespaceCharacters: number;
  lines: number;
}

// Text and its children are immutable. Weak keys reuse completed numeric totals
// for unchanged subtrees without retaining documents or editor states.
const documentStatistics = new WeakMap<Text, TextStatistics>();
const whitespacePattern = /\s/u;
const wordCharacterPattern = /[\p{Letter}\p{Number}\p{Mark}]/u;
const hanPattern = /\p{Script=Han}/u;
const fragmentUnits = 16_384;

interface StatisticsBudget {
  startedAt: number;
}

function emptyStatistics(lines = 0): MutableStatistics {
  return { words: 0, characters: 0, nonWhitespaceCharacters: 0, lines };
}

function countFragment(target: MutableStatistics, text: string): void {
  const normalized = text.normalize("NFC");
  target.words +=
    normalized.match(/\p{Script=Han}|[\p{Letter}\p{Number}\p{Mark}]+/gu)
      ?.length ?? 0;
  for (const character of normalized) {
    if (character === "\r" || character === "\n") continue;
    target.characters += 1;
    if (!whitespacePattern.test(character)) target.nonWhitespaceCharacters += 1;
  }
}

function finishStatistics(value: MutableStatistics): TextStatistics {
  return {
    ...value,
    readingTimeMinutes:
      value.words === 0 ? 0 : Math.max(1, Math.ceil(value.words / 300)),
  };
}

export function calculateTextStatistics(text: string): TextStatistics {
  const result = emptyStatistics(text.split(/\r\n|\r|\n/u).length);
  countFragment(result, text);
  return finishStatistics(result);
}

function mergedSelectionRanges(
  ranges: readonly SelectionRange[],
): Array<{ from: number; to: number }> {
  const selected = ranges
    .filter((range) => !range.empty)
    .map((range) => ({ from: range.from, to: range.to }))
    .sort((left, right) => left.from - right.from || left.to - right.to);
  const merged: Array<{ from: number; to: number }> = [];
  for (const range of selected) {
    const previous = merged.at(-1);
    if (previous !== undefined && range.from <= previous.to) {
      previous.to = Math.max(previous.to, range.to);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

async function yieldStatistics(
  isCurrent: () => boolean,
): Promise<number | null> {
  await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
  return isCurrent() ? performance.now() : null;
}

async function pauseStatistics(
  budget: StatisticsBudget,
  isCurrent: () => boolean,
): Promise<boolean> {
  const nextStartedAt = await yieldStatistics(isCurrent);
  if (nextStartedAt === null) return false;
  budget.startedAt = nextStartedAt;
  return true;
}

async function countLongFragment(
  target: MutableStatistics,
  text: string,
  budget: StatisticsBudget,
  isCurrent: () => boolean,
): Promise<boolean> {
  // Let a queued edit cancel this work before normalization or a large scan.
  if (!(await pauseStatistics(budget, isCurrent))) return false;
  let from = 0;
  let continuingWord = false;
  while (from < text.length) {
    let to = Math.min(from + fragmentUnits, text.length);
    if (to < text.length) {
      // ASCII has NFC_Quick_Check=Yes and combining class 0. A boundary BEFORE
      // it is safe; arbitrary UTF-16, combining or Hangul boundaries are not.
      let boundary = to;
      while (boundary > from && text.charCodeAt(boundary) > 0x7f) boundary--;
      if (boundary > from) to = boundary;
      else {
        let examined = 0;
        while (to < text.length && text.charCodeAt(to) > 0x7f) {
          to++;
          if (++examined === fragmentUnits) {
            examined = 0;
            if (performance.now() - budget.startedAt >= 8) {
              if (!(await pauseStatistics(budget, isCurrent))) return false;
            }
          }
        }
      }
    }
    const normalized = text.slice(from, to).normalize("NFC");
    if (performance.now() - budget.startedAt >= 8) {
      if (!(await pauseStatistics(budget, isCurrent))) return false;
    }
    let examined = 0;
    for (const character of normalized) {
      const code = character.charCodeAt(0);
      const ascii = code < 0x80;
      const han = code >= 0x4e00 && code <= 0x9fff;
      // Avoid per-character Unicode regex calls for common assigned letter
      // blocks. Other characters keep the original Unicode-property checks.
      const letter =
        !ascii &&
        (han ||
          (code >= 0xc0 && code <= 0xd6) ||
          (code >= 0xd8 && code <= 0xf6) ||
          (code >= 0xf8 && code <= 0xff) ||
          (code >= 0xac00 && code <= 0xd7a3));
      const wordCharacter = ascii
        ? (code >= 0x30 && code <= 0x39) ||
          (code >= 0x41 && code <= 0x5a) ||
          (code >= 0x61 && code <= 0x7a)
        : letter || wordCharacterPattern.test(character);
      if (!continuingWord || !wordCharacter) {
        continuingWord = false;
        if (han || (!ascii && !letter && hanPattern.test(character)))
          target.words++;
        else if (wordCharacter) {
          target.words++;
          continuingWord = true;
        }
      }
      if (character !== "\r" && character !== "\n") {
        target.characters++;
        const whitespace = ascii
          ? code === 0x20 || (code >= 0x09 && code <= 0x0d)
          : !letter && whitespacePattern.test(character);
        if (!whitespace) target.nonWhitespaceCharacters++;
      }
      if (++examined === 2048) {
        examined = 0;
        if (performance.now() - budget.startedAt >= 8) {
          if (!(await pauseStatistics(budget, isCurrent))) return false;
        }
      }
    }
    from = to;
  }
  return isCurrent();
}

async function countDocument(
  state: EditorState,
  isCurrent: () => boolean,
): Promise<TextStatistics | null> {
  const budget = { startedAt: performance.now() };

  async function countText(text: Text): Promise<TextStatistics | null> {
    const cached = documentStatistics.get(text);
    if (cached) return cached;
    const result = emptyStatistics(text.lines);
    if (text.children) {
      // Text children are separated by line breaks, so their independent word
      // and character totals add without crossing a token or NFC boundary.
      for (const child of text.children) {
        const statistics =
          documentStatistics.get(child) ?? (await countText(child));
        if (statistics === null) return null;
        result.words += statistics.words;
        result.characters += statistics.characters;
        result.nonWhitespaceCharacters += statistics.nonWhitespaceCharacters;
      }
    } else {
      const lines = text.iterLines();
      for (; !lines.next().done;) {
        if (lines.value.length > fragmentUnits) {
          if (
            !(await countLongFragment(result, lines.value, budget, isCurrent))
          )
            return null;
        } else countFragment(result, lines.value);
        // Share one slice budget across the tree, not one per leaf.
        if (performance.now() - budget.startedAt >= 8) {
          if (!(await pauseStatistics(budget, isCurrent))) return null;
        }
      }
    }
    if (!isCurrent()) return null;
    const completed = finishStatistics(result);
    documentStatistics.set(text, completed);
    return completed;
  }

  return countText(state.doc);
}

async function countSelections(
  state: EditorState,
  isCurrent: () => boolean,
): Promise<TextStatistics | null | undefined> {
  const ranges = mergedSelectionRanges(state.selection.ranges);
  if (ranges.length === 0) return undefined;
  const result = emptyStatistics();
  const budget = { startedAt: performance.now() };
  for (const range of ranges) {
    const firstLine = state.doc.lineAt(range.from);
    const finalLine = state.doc.lineAt(
      Math.max(range.from, range.to - 1),
    ).number;
    const lines = state.doc.iterLines(firstLine.number, finalLine + 1);
    let lineFrom = firstLine.from;
    for (; !lines.next().done;) {
      const from = Math.max(0, range.from - lineFrom);
      const to = Math.min(lines.value.length, range.to - lineFrom);
      const fragment = lines.value.slice(from, to);
      if (fragment.length > fragmentUnits) {
        if (!(await countLongFragment(result, fragment, budget, isCurrent)))
          return null;
      } else countFragment(result, fragment);
      result.lines += 1;
      lineFrom += lines.value.length + 1;
      if (performance.now() - budget.startedAt >= 8) {
        if (!(await pauseStatistics(budget, isCurrent))) return null;
      }
    }
  }
  return finishStatistics(result);
}

/** Computes disposable statistics in short slices and supports cancellation. */
export async function calculateEditorStatistics(
  state: EditorState,
  isCurrent: () => boolean = () => true,
): Promise<DocumentStatistics | null> {
  if (!isCurrent()) return null;
  const document =
    documentStatistics.get(state.doc) ??
    (await countDocument(state, isCurrent));
  if (document === null) return null;
  if (!isCurrent()) return null;
  const selection = await countSelections(state, isCurrent);
  if (selection === null || !isCurrent()) return null;
  return { document: { ...document }, selection: selection ?? null };
}
