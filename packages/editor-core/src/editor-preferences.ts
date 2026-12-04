import type { EditorPreferences } from "./source-editor.js";

function snapshot(preferences: EditorPreferences): EditorPreferences {
  return {
    ...preferences,
    showWhitespace: preferences.showWhitespace ?? false,
    codeLineNumbers: preferences.codeLineNumbers ?? false,
    defaultCodeLanguage: preferences.defaultCodeLanguage ?? "",
    applyCodeLanguageToTypedFences:
      preferences.applyCodeLanguageToTypedFences ?? false,
    autoIndentCodeOnShiftTab: preferences.autoIndentCodeOnShiftTab ?? false,
    codeIndentWidth: preferences.codeIndentWidth ?? null,
    focusMode: preferences.focusMode ?? false,
    typewriterMode: preferences.typewriterMode ?? false,
    markdownAutoPair: preferences.markdownAutoPair ?? true,
    emojiSuggestions: preferences.emojiSuggestions ?? true,
    copyMarkdownAsPlainText: preferences.copyMarkdownAsPlainText ?? false,
    spellcheckEnabled: preferences.spellcheckEnabled ?? false,
    spellcheckLanguage: preferences.spellcheckLanguage ?? "en-US",
    customWords: [...(preferences.customWords ?? [])],
  };
}

const scalarKeys = [
  "fontSize",
  "lineWrapping",
  "showWhitespace",
  "codeLineNumbers",
  "defaultCodeLanguage",
  "applyCodeLanguageToTypedFences",
  "autoIndentCodeOnShiftTab",
  "codeIndentWidth",
  "focusMode",
  "typewriterMode",
  "markdownAutoPair",
  "emojiSuggestions",
  "copyMarkdownAsPlainText",
  "spellcheckEnabled",
  "spellcheckLanguage",
  "onAddCustomWord",
] as const;

/** Reconfigure only changed preferences, retaining callback and dictionary updates. */
export function createEditorPreferencesUpdater(
  initial: EditorPreferences,
  apply: (preferences: EditorPreferences) => void,
) {
  let current = snapshot(initial);
  return (preferences: EditorPreferences) => {
    const next = snapshot(preferences);
    if (
      scalarKeys.every((key) => Object.is(current[key], next[key])) &&
      current.customWords!.length === next.customWords!.length &&
      current.customWords!.every(
        (word, index) => word === next.customWords![index],
      )
    )
      return false;
    apply(next);
    current = next;
    return true;
  };
}
