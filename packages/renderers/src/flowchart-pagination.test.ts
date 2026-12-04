import { describe, expect, it } from "vitest";
import {
  flowchartDirection,
  planFlowchartParts,
} from "./flowchart-pagination.js";

describe("flowchart page planning", () => {
  it("reads graph direction after front matter rather than from a literal title", () => {
    expect(
      flowchartDirection("---\ntitle: |\n graph LR\n---\nflowchart BT\nA-->B"),
    ).toBe("BT");
    expect(
      flowchartDirection("\uFEFF---\r\ntitle: 图表\r\n---\r\ngraph RL; A-->B"),
    ).toBe("RL");
  });
  it("accepts multiline declarations and defaults top-down", () => {
    expect(flowchartDirection("%% 中文注释\nflowchart\nLR\nA-->B")).toBe("LR");
    expect(flowchartDirection("flowchart\nA-->B")).toBe("TB");
  });
  const nodes = [10, 110, 210, 310, 410, 510].map((start) => ({
    start,
    end: start + 50,
  }));
  it("uses complete node gaps and a shorter first page remainder", () => {
    expect(planFlowchartParts(0, 580, nodes, 250, 100)).toEqual([
      0, 85, 285, 485, 580,
    ]);
  });
  it("merges branches and edge labels before finding a safe break", () => {
    expect(
      planFlowchartParts(
        0,
        580,
        [...nodes, { start: 60, end: 140 }, { start: 205, end: 270 }],
        300,
      ),
    ).toEqual([0, 290, 580]);
  });
  it("keeps a fitting complete diagram", () => {
    expect(planFlowchartParts(-10, 580, nodes, 600)).toEqual([-10, 580]);
  });
  it("does not bisect an indivisible node or overlapping labels", () => {
    expect(
      planFlowchartParts(0, 600, [{ start: 0, end: 590 }], 300),
    ).toBeNull();
  });
  it("rejects nonfinite and inverted geometry", () => {
    expect(
      planFlowchartParts(0, 600, [{ start: 2, end: NaN }], 300),
    ).toBeNull();
    expect(planFlowchartParts(0, 600, [{ start: 4, end: 2 }], 300)).toBeNull();
    expect(planFlowchartParts(0, 600, nodes, 0)).toBeNull();
  });
  it("moves a complete first node to a later page when the first remainder is too short", () => {
    expect(planFlowchartParts(0, 580, nodes, 250, 40)).toEqual([
      0, 185, 385, 580,
    ]);
  });
  it("falls back without losing content when fragment expansion would be excessive", () => {
    const many = Array.from({ length: 40 }, (_, index) => ({
      start: index * 100,
      end: index * 100 + 40,
    }));
    expect(planFlowchartParts(0, 4000, many, 101)).toBeNull();
  });
});
