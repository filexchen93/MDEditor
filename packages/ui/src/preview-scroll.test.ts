import { describe, expect, it } from "vitest";
import {
  previewAnchorForTop,
  previewTopForAnchor,
  refinePreviewScrollBlocks,
} from "./preview-scroll.js";

const blocks = [
  { line: 1, endLine: 2, top: 20, height: 40 },
  { line: 4, endLine: 8, top: 90, height: 200 },
];
describe("preview scroll mapping", () => {
  it("maps by source blocks rather than unrelated full-document heights", () => {
    expect(previewTopForAnchor(blocks, { line: 6, fraction: 0.5 })).toBe(215);
    expect(previewAnchorForTop(blocks, 215)).toEqual({
      line: 4,
      endLine: 8,
      fraction: 0.625,
    });
  });
  it("bounds gaps, beginning and end, including an empty document", () => {
    expect(previewTopForAnchor(blocks, { line: 3, fraction: 0 })).toBe(60);
    expect(previewTopForAnchor(blocks, { line: 100, fraction: 0 })).toBe(290);
    expect(previewTopForAnchor([], { line: 1, fraction: 0 })).toBe(0);
    expect(previewAnchorForTop([], 0)).toEqual({
      line: 1,
      fraction: 0,
      edge: "start",
    });
    expect(previewAnchorForTop(blocks, -100)).toEqual({
      line: 1,
      fraction: 0,
      edge: "start",
    });
  });
  it("retains the page inset when the source or preview returns to its beginning", () => {
    expect(previewTopForAnchor(blocks, { line: 1, fraction: 0 })).toBe(0);
    expect(
      previewTopForAnchor(blocks, { line: 1, fraction: 0, edge: "start" }),
    ).toBe(0);
    expect(
      previewTopForAnchor([{ line: 12, endLine: 15, top: 100, height: 60 }], {
        line: 1,
        fraction: 0,
      }),
    ).toBe(0);
  });
  it("maps the visible document end independently of differing viewport heights", () => {
    const anchor = previewAnchorForTop(blocks, 160, 160);
    expect(anchor.edge).toBe("end");
    expect(previewTopForAnchor(blocks, anchor, 420)).toBe(420);
    expect(previewTopForAnchor(blocks, anchor, 0)).toBe(0);
    expect(previewAnchorForTop(blocks, 90, 160).edge).toBeUndefined();
  });
  it("keeps a rounded heading boundary on that heading instead of the preceding paragraph", () => {
    expect(
      previewAnchorForTop(
        [
          { line: 1, endLine: 2, top: 20, height: 40 },
          { line: 4, endLine: 5, top: 90.4, height: 38 },
        ],
        90,
      ),
    ).toEqual({ line: 4, fraction: 0 });
  });
  it("uses measured block progress without weighting each source line equally", () => {
    const uneven = [{ line: 1, endLine: 3, top: 10, height: 10_000 }];
    expect(
      previewTopForAnchor(uneven, { line: 1, endLine: 3, fraction: 0.4 }),
    ).toBe(4010);
  });
  it("returns a range anchor so the source editor can measure wrapped line heights", () => {
    expect(
      previewAnchorForTop(
        [{ line: 1, endLine: 3, top: 10, height: 10_000 }],
        4010,
      ),
    ).toEqual({ line: 1, endLine: 3, fraction: 0.4 });
  });
  it("bounds a saved range after the containing preview block changes", () => {
    expect(
      previewTopForAnchor([{ line: 1, endLine: 10, top: 0, height: 900 }], {
        line: 4,
        endLine: 8,
        fraction: 0.625,
      }),
    ).toBe(550);
  });
  it("keeps range anchors at the visible document end across viewport sizes", () => {
    const range = previewAnchorForTop(
      [{ line: 1, endLine: 6, top: 10, height: 5000 }],
      2300,
      2300,
    );
    expect(range.edge).toBe("end");
    expect(
      previewTopForAnchor(
        [{ line: 1, endLine: 6, top: 10, height: 5000 }],
        range,
        7000,
      ),
    ).toBe(7000);
  });

  it("refines uneven table rows for accurate bidirectional mapping", () => {
    const coarse = [{ line: 1, endLine: 7, top: 20, height: 2130 }];
    const rows = [
      { line: 1, endLine: 2, top: 20, height: 34 },
      { line: 3, endLine: 4, top: 54, height: 32 },
      { line: 4, endLine: 5, top: 86, height: 2000 },
      { line: 5, endLine: 6, top: 2086, height: 32 },
      { line: 6, endLine: 7, top: 2118, height: 32 },
    ];
    const refined = refinePreviewScrollBlocks(coarse, rows);
    expect(previewTopForAnchor(refined, { line: 5, fraction: 0 })).toBe(2086);
    expect(previewAnchorForTop(refined, 2086)).toEqual({
      line: 5,
      fraction: 0,
    });
    expect(previewAnchorForTop(refined, 1086)).toEqual({
      line: 4,
      fraction: 0.5,
    });
  });

  it("refines nested list items into strictly monotonic slices without overlap", () => {
    const coarse = [{ line: 1, endLine: 12, top: 10, height: 900 }];
    const items = [
      { line: 1, endLine: 7, top: 10, height: 420 },
      { line: 2, endLine: 5, top: 50, height: 240 },
      { line: 5, endLine: 7, top: 290, height: 140 },
      { line: 7, endLine: 12, top: 430, height: 480 },
    ];
    const refined = refinePreviewScrollBlocks(coarse, items);
    expect(refined).toEqual([
      { line: 1, endLine: 2, top: 10, height: 40 },
      { line: 2, endLine: 5, top: 50, height: 240 },
      { line: 5, endLine: 7, top: 290, height: 140 },
      { line: 7, endLine: 12, top: 430, height: 480 },
    ]);
    expect(previewTopForAnchor(refined, { line: 5, fraction: 0 })).toBe(290);
    expect(previewAnchorForTop(refined, 290)).toEqual({
      line: 5,
      endLine: 7,
      fraction: 0,
    });
  });

  it("preserves leading and trailing segments around nested sub-blocks", () => {
    const coarse = [{ line: 1, endLine: 10, top: 0, height: 500 }];
    const sub = [
      { line: 3, endLine: 4, top: 120, height: 40 },
      { line: 4, endLine: 5, top: 160, height: 40 },
    ];
    const refined = refinePreviewScrollBlocks(coarse, sub);
    expect(refined).toEqual([
      { line: 1, endLine: 3, top: 0, height: 120 },
      { line: 3, endLine: 4, top: 120, height: 40 },
      { line: 4, endLine: 5, top: 160, height: 40 },
      { line: 5, endLine: 10, top: 200, height: 300 },
    ]);
  });
});
