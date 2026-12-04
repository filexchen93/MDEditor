import { expect, it } from "vitest";
import type { EditorPreferences } from "./source-editor.js";
import { createEditorPreferencesUpdater } from "./editor-preferences.js";

const initial: EditorPreferences = { fontSize: 16, lineWrapping: false };
it("does not apply equivalent defaults or copied dictionaries on tab activation", () => {
  const applied: EditorPreferences[] = [];
  const update = createEditorPreferencesUpdater(initial, (value) =>
    applied.push(value),
  );
  for (let index = 0; index < 20; index++)
    expect(
      update({
        ...initial,
        focusMode: false,
        typewriterMode: false,
        markdownAutoPair: true,
        spellcheckEnabled: false,
        spellcheckLanguage: "en-US",
        customWords: [],
      }),
    ).toBe(false);
  expect(applied).toEqual([]);
});
for (const change of [
  { fontSize: 20 },
  { lineWrapping: true },
  { showWhitespace: true },
  { focusMode: true },
  { typewriterMode: true },
  { markdownAutoPair: false },
  { copyMarkdownAsPlainText: true },
  { spellcheckEnabled: true },
  { spellcheckLanguage: "en-GB" as const },
])
  it(`applies an actual preference change once: ${JSON.stringify(change)}`, () => {
    const applied: EditorPreferences[] = [];
    const update = createEditorPreferencesUpdater(initial, (value) =>
      applied.push(value),
    );
    expect(update({ ...initial, ...change })).toBe(true);
    expect(update({ ...initial, ...change })).toBe(false);
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject(change);
    expect(update(initial)).toBe(true);
    expect(applied).toHaveLength(2);
  });
it("retains caller dictionary mutations as a real update without sharing a snapshot", () => {
  const words = ["First"];
  const applied: EditorPreferences[] = [];
  const update = createEditorPreferencesUpdater(
    { ...initial, customWords: words },
    (value) => applied.push(value),
  );
  words.push("Second");
  expect(update({ ...initial, customWords: words })).toBe(true);
  words.push("Third");
  expect(applied[0]!.customWords).toEqual(["First", "Second"]);
  expect(update({ ...initial, customWords: words })).toBe(true);
  expect(update({ ...initial, customWords: [...words] })).toBe(false);
});
it("uses a changed dictionary callback even when other values remain equal", () => {
  const words: string[] = [];
  const first = (word: string) => words.push(`first:${word}`);
  const second = (word: string) => words.push(`second:${word}`);
  let applied: EditorPreferences | undefined;
  const update = createEditorPreferencesUpdater(
    { ...initial, onAddCustomWord: first },
    (value) => {
      applied = value;
    },
  );
  expect(update({ ...initial, onAddCustomWord: second })).toBe(true);
  applied!.onAddCustomWord!("test");
  expect(words).toEqual(["second:test"]);
  expect(update({ ...initial, onAddCustomWord: second })).toBe(false);
});
it("retries failed reconfiguration rather than caching unapplied values", () => {
  let attempts = 0;
  const update = createEditorPreferencesUpdater(initial, () => {
    if (++attempts === 1) throw new Error("failed");
  });
  expect(() => update({ ...initial, fontSize: 20 })).toThrow("failed");
  expect(update({ ...initial, fontSize: 20 })).toBe(true);
  expect(attempts).toBe(2);
});
