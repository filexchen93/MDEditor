import katex from "katex";
import "katex/dist/katex.min.css";

import type { ComplexRenderContext } from "@mdeditor/editor-core";

const katexSafetyOptions = {
  maxExpand: 1000,
  maxSize: 20,
  strict: "error",
  throwOnError: true,
  trust: false,
} as const;

export function renderKatexMathMl(
  source: string,
  displayMode: boolean,
): string {
  return katex.renderToString(source, {
    ...katexSafetyOptions,
    displayMode,
    output: "mathml",
  });
}

export function renderKatexHtml(source: string, displayMode: boolean): string {
  return katex.renderToString(source, {
    ...katexSafetyOptions,
    displayMode,
    output: "html",
  });
}

export function renderKatex({
  container,
  source,
  signal,
  displayMode = true,
}: ComplexRenderContext): void {
  if (signal.aborted) return;
  const options = {
    ...katexSafetyOptions,
    displayMode,
    output: "htmlAndMathml" as const,
  };
  // Parse only KaTeX-generated markup with trust:false. A fragment avoids
  // thousands of individual MathML appendChild calls for long formulas.
  const markup = katex.renderToString(source, options);
  // HTML parsing normalizes CR and replaces NUL/unpaired surrogates. Inspect
  // generated output: ASCII commands such as \char can produce these values.
  if (
    markup.includes("\r") ||
    markup.includes("\0") ||
    /[\uD800-\uDFFF]/u.test(markup)
  ) {
    katex.render(source, container, options);
    return;
  }
  const template = container.ownerDocument.createElement("template");
  template.innerHTML = markup;
  container.replaceChildren(template.content);
}
