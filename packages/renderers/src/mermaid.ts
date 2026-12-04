import mermaid from "mermaid";

import type { ComplexRenderContext } from "@mdeditor/editor-core";
import {
  paginateFlowchart,
  type FlowchartPageBox,
  type FlowchartPart,
} from "./flowchart-pagination.js";

let initialized = false;
let renderSequence = 0;
const paintColorAttributes = new Set([
  "color",
  "fill",
  "stroke",
  "stop-color",
  "flood-color",
  "lighting-color",
]);

function hasUnsafeCss(value: string): boolean {
  if (/@import|expression\s*\(|behavior\s*:|-moz-binding/iu.test(value)) {
    return true;
  }
  return [...value.matchAll(/url\s*\(\s*([^)]+?)\s*\)/giu)].some((match) => {
    const target = (match[1] ?? "").trim().replace(/^(['"])(.*)\1$/u, "$2");
    return !/^#[a-z0-9_.:-]+$/iu.test(target);
  });
}

function initializeMermaid() {
  if (initialized) return;
  mermaid.initialize({
    maxEdges: 500,
    maxTextSize: 50_000,
    securityLevel: "strict",
    startOnLoad: false,
    suppressErrorRendering: true,
    theme: "base",
    htmlLabels: false,
    // Keep source directives from replacing portable SVG text with HTML labels.
    secure: [...(mermaid.mermaidAPI.defaultConfig.secure ?? []), "htmlLabels"],
  });
  initialized = true;
}

function parseSafeSvg(svg: string): SVGElement {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (parsed.querySelector("parsererror") !== null) {
    throw new Error("Mermaid 生成了无效 SVG");
  }
  parsed.querySelectorAll("script").forEach((element) => element.remove());
  const colorStyle = document.createElement("span").style;
  parsed.querySelectorAll("*").forEach((element) => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLocaleLowerCase();
      const value = attribute.value.trim().toLocaleLowerCase();
      if (
        name.startsWith("on") ||
        (name === "style" && hasUnsafeCss(value)) ||
        ((name === "href" || name === "xlink:href") &&
          value !== "" &&
          !value.startsWith("#"))
      ) {
        element.removeAttribute(attribute.name);
      } else if (paintColorAttributes.has(name) && /^hsla?\(/iu.test(value)) {
        // Match CSS color serialization without changing paint specificity.
        colorStyle.color = "";
        colorStyle.color = attribute.value;
        if (/^rgba?\(/iu.test(colorStyle.color)) {
          element.setAttribute(attribute.name, colorStyle.color);
        }
      }
    }
  });
  parsed.querySelectorAll("style").forEach((element) => {
    if (hasUnsafeCss(element.textContent ?? "")) {
      element.remove();
    } else if (
      typeof CSSStyleSheet === "function" &&
      typeof CSSStyleSheet.prototype.replaceSync === "function"
    ) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(element.textContent ?? "");
      const css = [...sheet.cssRules].map((rule) => rule.cssText).join("\n");
      if (hasUnsafeCss(css)) element.remove();
      else element.textContent = css;
    }
  });
  const root = parsed.documentElement;
  if (root.localName !== "svg") throw new Error("Mermaid 未生成 SVG 根节点");
  return document.importNode(root, true) as unknown as SVGElement;
}

async function createSafeMermaidSvg(
  source: string,
  container?: HTMLElement,
): Promise<SVGElement> {
  initializeMermaid();
  const id = `mdeditor-mermaid-${++renderSequence}`;
  const { svg } = await mermaid.render(id, source, container);
  return parseSafeSvg(svg);
}

function layOutGanttExportDates(svg: SVGElement): void {
  if (svg.getAttribute("aria-roledescription") !== "gantt") return;
  const root = svg as SVGSVGElement;
  const original = root.viewBox.baseVal;
  if (!(original.width > 0 && original.width <= 4_000 && original.height > 0))
    return;
  const bounds = {
    left: original.x,
    top: original.y,
    right: original.x + original.width,
    bottom: original.y + original.height,
  };
  const labels: SVGTextElement[] = [];
  for (const axis of root.querySelectorAll<SVGGElement>("g.grid")) {
    const ticks = [...axis.querySelectorAll<SVGGElement>("g.tick")];
    if (ticks.length > 256) continue;
    const axisLabels = ticks.flatMap((tick) => {
      const text = tick.querySelector<SVGTextElement>("text");
      return text ? [text] : [];
    });
    if (axisLabels.length === 0) continue;
    for (const text of axisLabels)
      text.setAttribute(
        "font-size",
        String(
          Math.max(
            14,
            Number.parseFloat(text.getAttribute("font-size") ?? "14") || 14,
          ),
        ),
      );
    const positions = ticks
      .map((tick) => tick.transform.baseVal.consolidate()?.matrix.e ?? 0)
      .sort((a, b) => a - b);
    const gaps = positions
      .slice(1)
      .map((value, index) => value - positions[index]!)
      .filter((gap) => gap > 0);
    const gap = gaps.length ? Math.min(...gaps) : Infinity;
    const boxes = axisLabels.map((text) => text.getBBox());
    const width = Math.max(...boxes.map((box) => box.width));
    const height = Math.max(...boxes.map((box) => box.height));
    const angle =
      [0, 30, 45, 60, 75, 90].find(
        (value) =>
          width * Math.cos((value * Math.PI) / 180) +
            height * Math.sin((value * Math.PI) / 180) <=
          gap * 0.9,
      ) ?? 90;
    if (angle > 0)
      for (const text of axisLabels) {
        text.setAttribute("transform", `rotate(-${angle})`);
        text.style.textAnchor =
          Number.parseFloat(text.getAttribute("y") ?? "0") < 0
            ? "start"
            : "end";
      }
    labels.push(...axisLabels);
  }
  const inverse = root.getCTM()?.inverse();
  if (!inverse) return;
  // The out-of-range today marker is intentionally clipped; measure dates only.
  for (const text of labels) {
    const transform = text.getCTM();
    if (!transform) continue;
    const matrix = inverse.multiply(transform);
    const box = text.getBBox();
    for (const [x, y] of [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height],
    ] as const) {
      const left = matrix.a * x + matrix.c * y + matrix.e;
      const top = matrix.b * x + matrix.d * y + matrix.f;
      bounds.left = Math.min(bounds.left, left - 4);
      bounds.top = Math.min(bounds.top, top - 4);
      bounds.right = Math.max(bounds.right, left + 4);
      bounds.bottom = Math.max(bounds.bottom, top + 4);
    }
  }
  if (Object.values(bounds).every(Number.isFinite))
    root.setAttribute(
      "viewBox",
      `${bounds.left} ${bounds.top} ${bounds.right - bounds.left} ${bounds.bottom - bounds.top}`,
    );
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  return btoa(binary);
}

async function withMermaidExportSvg<T>(
  source: string,
  build: (svg: SVGSVGElement) => T,
): Promise<T> {
  const container = document.createElement("div");
  container.inert = true;
  container.setAttribute("aria-hidden", "true");
  container.style.cssText =
    "position:absolute;left:-10000px;top:0;width:600px;opacity:0;pointer-events:none";
  document.body.append(container);
  try {
    const svg = (await createSafeMermaidSvg(
      source,
      container,
    )) as SVGSVGElement;
    container.replaceChildren(svg);
    layOutGanttExportDates(svg);
    return build(svg);
  } finally {
    container.remove();
  }
}

export async function renderMermaidExport(
  source: string,
  page?: FlowchartPageBox,
): Promise<{
  dataUrl: string;
  parts: readonly FlowchartPart[];
  fallback: boolean;
}> {
  return withMermaidExportSvg(source, (svg) => {
    const parts = page ? paginateFlowchart(svg, source, page) : [];
    const serialized = new XMLSerializer().serializeToString(svg);
    return {
      dataUrl: `data:image/svg+xml;base64,${bytesToBase64(new TextEncoder().encode(serialized))}`,
      parts: parts ?? [],
      fallback:
        page !== undefined &&
        parts === null &&
        /^flowchart(?:-v2)?$/u.test(
          svg.getAttribute("aria-roledescription") ?? "",
        ),
    };
  });
}

export async function renderMermaidImage(source: string): Promise<{
  dataUrl: string;
  width: number;
  height: number;
}> {
  return withMermaidExportSvg(source, (root) => {
    const { width, height } = root.viewBox.baseVal;
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    )
      throw new Error("图表没有可用的图像尺寸");
    root.setAttribute("width", String(width));
    root.setAttribute("height", String(height));
    root.style.removeProperty("max-width");
    root.style.removeProperty("max-height");
    const xml = new XMLSerializer().serializeToString(root);
    const dataUrl = `data:image/svg+xml;base64,${bytesToBase64(new TextEncoder().encode(xml))}`;
    return { dataUrl, width, height };
  });
}

export async function renderMermaidDataUrl(source: string): Promise<string> {
  return (await renderMermaidExport(source)).dataUrl;
}

export async function renderMermaid({
  container,
  source,
  signal,
}: ComplexRenderContext): Promise<void> {
  if (signal.aborted) return;
  const svg = await createSafeMermaidSvg(source);
  if (signal.aborted) return;
  container.replaceChildren(svg);
}
