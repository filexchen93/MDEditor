import { markdown } from "./figure-pagination.mjs";
const branchLines = ["flowchart TB", "start[开始]", "subgraph 审批组"];
for (const side of ["A", "B"]) {
  for (let n = 1; n <= 6; n++)
    branchLines.push(
      `${side}${n}["步骤 ${side}${String(n).padStart(2, "0")}：审批确认"]`,
    );
  branchLines.push(
    `start -->|${side === "A" ? "条件通过" : "需要补件"}| ${side}1`,
  );
  for (let n = 1; n < 6; n++)
    branchLines.push(`${side}${n} --> ${side}${n + 1}`);
}
branchLines.push(
  "end",
  "finish[归档 TALL_LAST]",
  "A6 --> finish",
  "B6 --> finish",
);
export const continuationCases = [
  ...["TB", "BT", "LR", "RL"].map((id) => ({
    id,
    source: markdown.replace("flowchart TB", `flowchart ${id}`),
    tokens: Array.from(
      { length: 12 },
      (_, n) => `步骤${String(n + 1).padStart(2, "0")}`,
    ),
  })),
  {
    id: "branch",
    source: markdown.replace(
      /```mermaid\n[\s\S]*?```/u,
      "```mermaid\n" + branchLines.join("\n") + "\n```",
    ),
    tokens: ["A", "B"].flatMap((side) =>
      Array.from(
        { length: 6 },
        (_, n) => `步骤${side}${String(n + 1).padStart(2, "0")}`,
      ),
    ),
  },
];
