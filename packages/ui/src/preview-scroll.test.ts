import { describe, expect, it } from "vitest";
import { previewAnchorForTop, previewTopForAnchor } from "./preview-scroll.js";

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
});
