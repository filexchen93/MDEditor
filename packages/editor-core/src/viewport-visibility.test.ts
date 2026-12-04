import { describe, expect, it } from "vitest";
import { viewportResizeIntent } from "./viewport-visibility.js";

describe("viewport height loss", () => {
  it.each([
    { top: 580, bottom: 600 },
    { top: 566, bottom: 590 },
    { top: 570, bottom: 580 },
  ])("reveals previously visible focus at $top..$bottom", (target) => {
    expect(viewportResizeIntent(600, 566, target, null)).toBe("focus");
  });
  it.each([
    { top: 0, bottom: 20 },
    { top: 546, bottom: 566 },
    { top: -1, bottom: 20 },
    { top: 590, bottom: 610 },
    { top: 1000, bottom: 1020 },
    { top: -40, bottom: -20 },
    { top: 20, bottom: 20 },
    { top: 30, bottom: 20 },
    { top: 0, bottom: 590 },
    { top: Number.NaN, bottom: 590 },
    { top: 580, bottom: Number.POSITIVE_INFINITY },
  ])("leaves reading alone for focus at $top..$bottom", (target) => {
    expect(viewportResizeIntent(600, 566, target, null)).toBeNull();
  });
  it("leaves reading alone when focus belongs to another control", () => {
    expect(viewportResizeIntent(600, 566, null, null)).toBeNull();
  });
  it("preserves an already visible end without losing bottom focus", () => {
    expect(viewportResizeIntent(600, 566, { top: 580, bottom: 600 }, 34)).toBe(
      "end",
    );
  });
  it("does not hide visible top focus to retain the document end", () => {
    expect(
      viewportResizeIntent(600, 566, { top: 10, bottom: 30 }, 34),
    ).toBeNull();
  });
  it.each([null, { top: -40, bottom: -20 }, { top: 620, bottom: 640 }])(
    "retains the end while reading with offscreen or absent focus %o",
    (target) => {
      expect(viewportResizeIntent(600, 566, target, 34)).toBe("end");
    },
  );
  it.each([0, -1, 600, 700, Number.NaN, Number.POSITIVE_INFINITY])(
    "does not restore focus for a non-shrinking/hidden viewport %s",
    (height) => {
      expect(
        viewportResizeIntent(600, height, { top: 580, bottom: 600 }, 34),
      ).toBeNull();
    },
  );
  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])(
    "ignores invalid document-end geometry %s",
    (endShift) => {
      expect(
        viewportResizeIntent(600, 566, { top: 580, bottom: 600 }, endShift),
      ).toBe("focus");
    },
  );
});
