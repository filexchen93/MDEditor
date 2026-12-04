import { expect, it } from "vitest";
import { previewTopForVisibleTableLine } from "./preview-visible-table.js";

const blocks = [{ line: 10, endLine: 110, top: 100, height: 4000 }];
it("reveals a lower edited row when preview rows are taller than source rows", () => {
  expect(previewTopForVisibleTableLine(blocks, 0, 100, 500, 5000)).toBe(3248);
});
it("reveals an upper edited row using the nearest edge", () => {
  expect(previewTopForVisibleTableLine(blocks, 4000, 20, 500, 5000)).toBe(492);
});
it("retains an already visible row", () => {
  expect(previewTopForVisibleTableLine(blocks, 3400, 100, 500, 5000)).toBe(
    3400,
  );
});
it("leaves reading anchors unchanged without a visible table caret", () => {
  expect(previewTopForVisibleTableLine(blocks, 123, null, 500, 5000)).toBe(123);
});
it("does not guess a line before the mapped block", () => {
  expect(previewTopForVisibleTableLine(blocks, 123, 9, 500, 5000)).toBe(123);
});
it("does not guess a line after the mapped block", () => {
  expect(previewTopForVisibleTableLine(blocks, 123, 110, 500, 5000)).toBe(123);
});
it("retains the existing mapping for an oversized source-line band", () => {
  expect(
    previewTopForVisibleTableLine(
      [{ line: 10, endLine: 11, top: 100, height: 4000 }],
      2000,
      10,
      500,
      5000,
    ),
  ).toBe(2000);
});
it("bounds a reveal at the document start", () => {
  expect(
    previewTopForVisibleTableLine(
      [{ line: 1, endLine: 11, top: 0, height: 400 }],
      100,
      1,
      500,
      1000,
    ),
  ).toBe(0);
});
it("bounds a reveal by the current scroll maximum", () => {
  expect(previewTopForVisibleTableLine(blocks, 0, 100, 500, 3000)).toBe(3000);
});
it("keeps the anchor while a frame has no viewport height", () => {
  expect(previewTopForVisibleTableLine(blocks, 123, 100, 0, 5000)).toBe(123);
});
