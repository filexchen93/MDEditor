import { expect, it } from "vitest";
import {
  fullscreenShortcut,
  matchFullscreenShortcut,
} from "./window-fullscreen.js";

it("maps the documented desktop chords without reserving common text keys", () => {
  const key = (
    key: string,
    code = key,
    modifiers: Partial<KeyboardEvent> = {},
  ) => ({
    key,
    code,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...modifiers,
  });
  expect(fullscreenShortcut("Win32")).toBe("F11");
  expect(fullscreenShortcut("MacIntel")).toBe("⌘ Alt F");
  expect(matchFullscreenShortcut(key("F11"), "Win32")).toBe(true);
  expect(
    matchFullscreenShortcut(key("F11", "F11", { shiftKey: true }), "Win32"),
  ).toBe(false);
  expect(matchFullscreenShortcut(key("F11"), "MacIntel")).toBe(false);
  expect(
    matchFullscreenShortcut(
      key("ƒ", "KeyF", { altKey: true, metaKey: true }),
      "MacIntel",
    ),
  ).toBe(true);
  expect(
    matchFullscreenShortcut(key("ƒ", "KeyF", { altKey: true }), "MacIntel"),
  ).toBe(false);
});
