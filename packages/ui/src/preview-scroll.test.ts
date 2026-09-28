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
      line: 6,
      fraction: 0.5,
    });
  });
  it("bounds gaps, beginning and end, including an empty document", () => {
    expect(previewTopForAnchor(blocks, { line: 3, fraction: 0 })).toBe(60);
    expect(previewTopForAnchor(blocks, { line: 100, fraction: 0 })).toBe(290);
    expect(previewTopForAnchor([], { line: 1, fraction: 0 })).toBe(0);
    expect(previewAnchorForTop([], 0)).toEqual({ line: 1, fraction: 0 });
    expect(previewAnchorForTop(blocks, -100)).toEqual({ line: 1, fraction: 0 });
  });
});
