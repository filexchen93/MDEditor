import { expect, it } from "vitest";
import { portableSpaceRun } from "./render-whitespace.js";

it.each([0, 1, 2, 3, 4, 5, 6, 17, 1024, 100_001])(
  "preserves %i space cells with bounded nonbreaking runs",
  (length) => {
    const result = portableSpaceRun(length);
    expect(result.replaceAll("\u00a0", " ")).toBe(" ".repeat(length));
    expect(result).not.toMatch(/\u00a0{3}/u);
    if (length > 1) {
      expect(result.startsWith("\u00a0")).toBe(true);
      expect(result.endsWith("\u00a0")).toBe(true);
    } else expect(result).toBe(" ".repeat(length));
  },
);
