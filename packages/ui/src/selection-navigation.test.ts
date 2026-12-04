import { expect, it } from "vitest";
import { matchSelectionRevealShortcut } from "./writing-view-commands.js";

const key = (overrides: Record<string, unknown> = {}) => ({
  key: "j",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
});
for (const platform of ["Win32", "Linux x86_64", "MacIntel", "iPad"])
  it.each(["j", "J"])(
    `${platform} accepts its primary modifier with %s`,
    (value) => {
      const apple = platform === "MacIntel" || platform === "iPad";
      expect(
        matchSelectionRevealShortcut(
          key({ key: value, ctrlKey: !apple, metaKey: apple }),
          platform,
        ),
      ).toBe(true);
    },
  );
for (const platform of ["Win32", "MacIntel"])
  it.each([
    { ctrlKey: false, metaKey: false },
    { ctrlKey: true, metaKey: true },
    { altKey: true },
    { shiftKey: true },
    { key: "k" },
  ])(`${platform} leaves unrelated chords %j alone`, (override) => {
    expect(
      matchSelectionRevealShortcut(
        key({
          ctrlKey: platform === "Win32",
          metaKey: platform === "MacIntel",
          ...override,
        }),
        platform,
      ),
    ).toBe(false);
  });
it.each([
  ["Win32", { metaKey: true }],
  ["MacIntel", { ctrlKey: true }],
] as const)(
  "%s preserves the other platform modifier",
  (platform, modifier) => {
    expect(matchSelectionRevealShortcut(key(modifier), platform)).toBe(false);
  },
);
