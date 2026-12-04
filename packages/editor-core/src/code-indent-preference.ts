import { Facet } from "@codemirror/state";

export const codeIndentWidths = [2, 4, 8] as const;
export type CodeIndentWidth = (typeof codeIndentWidths)[number];

export function parseCodeIndentWidth(value: unknown): CodeIndentWidth | null {
  return codeIndentWidths.find((width) => width === value) ?? null;
}

export const codeIndentWidthPreference = Facet.define<
  CodeIndentWidth | null,
  CodeIndentWidth | null
>({ combine: (values) => values[0] ?? null });
