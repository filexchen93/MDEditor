import { describe, expect, it } from "vitest";
import { previewTopForVisibleTableLine } from "./preview-visible-table.js";

const blocks = [{ line: 1, endLine: 101, top: 0, height: 5000 }];

describe("preview table row geometry", () => {
  for (const fixture of [
    {
      name: "row below viewport",
      top: 0,
      row: { top: 4000, height: 40 },
      expected: 3548,
    },
    {
      name: "row above viewport",
      top: 4000,
      row: { top: 20, height: 40 },
      expected: 12,
    },
    {
      name: "already visible row",
      top: 2000,
      row: { top: 2050, height: 80 },
      expected: 2000,
    },
    {
      name: "top context margin",
      top: 2000,
      row: { top: 2004, height: 40 },
      expected: 1996,
    },
    {
      name: "bottom context margin",
      top: 2000,
      row: { top: 2470, height: 40 },
      expected: 2018,
    },
    {
      name: "document start clamp",
      top: 4000,
      row: { top: 0, height: 40 },
      expected: 0,
    },
    {
      name: "document end clamp",
      top: 0,
      row: { top: 5000, height: 40 },
      expected: 4500,
    },
    {
      name: "oversized row below",
      top: 0,
      row: { top: 3000, height: 900 },
      expected: 2992,
    },
    {
      name: "oversized row already intersecting",
      top: 3200,
      row: { top: 3000, height: 900 },
      expected: 3200,
    },
    {
      name: "oversized row above",
      top: 4400,
      row: { top: 3000, height: 900 },
      expected: 3408,
    },
  ]) {
    it(fixture.name, () => {
      expect(
        previewTopForVisibleTableLine(
          blocks,
          fixture.top,
          51,
          500,
          4500,
          fixture.row,
        ),
      ).toBe(fixture.expected);
    });
  }

  it("does not follow an ineligible source caret", () => {
    expect(
      previewTopForVisibleTableLine(blocks, 123, null, 500, 4500, {
        top: 4000,
        height: 40,
      }),
    ).toBe(123);
  });

  it("can reveal an independently mapped row outside top-level blocks", () => {
    expect(
      previewTopForVisibleTableLine(blocks, 123, 200, 500, 4500, {
        top: 4000,
        height: 40,
      }),
    ).toBe(3548);
  });

  for (const row of [
    { top: Number.NaN, height: 40 },
    { top: 4000, height: Number.POSITIVE_INFINITY },
    { top: 4000, height: 0 },
    { top: 4000, height: -1 },
  ]) {
    it(`falls back for invalid geometry ${String(row.top)} / ${String(row.height)}`, () => {
      expect(previewTopForVisibleTableLine(blocks, 0, 51, 500, 4500, row)).toBe(
        2058,
      );
    });
  }
});
