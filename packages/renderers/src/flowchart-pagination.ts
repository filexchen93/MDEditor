export interface FlowchartPageBox {
  readonly widthPoints: number;
  readonly heightPoints: number;
  readonly firstPartHeightPoints?: number;
}

export interface ProtectedInterval {
  readonly start: number;
  readonly end: number;
}

export interface FlowchartPart {
  readonly dataUrl: string;
  readonly widthPoints: number;
  readonly heightPoints: number;
}

export function flowchartDirection(source: string): string {
  const body = source.replace(
    /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u,
    "",
  );
  return (
    /^[ \t]*(?:flowchart|graph)\s+(TB|TD|BT|LR|RL)\b/mu.exec(body)?.[1] ?? "TB"
  );
}

/** Cut only between complete labels/nodes; an indivisible item stays intact. */
export function planFlowchartParts(
  start: number,
  end: number,
  protectedIntervals: readonly ProtectedInterval[],
  maximumLength: number,
  firstMaximumLength = maximumLength,
): readonly number[] | null {
  if (
    ![start, end, maximumLength, firstMaximumLength].every(Number.isFinite) ||
    end <= start ||
    maximumLength <= 0 ||
    firstMaximumLength <= 0
  )
    return null;
  const intervals: { start: number; end: number }[] = [];
  for (const item of [...protectedIntervals].sort(
    (a, b) => a.start - b.start,
  )) {
    if (
      !Number.isFinite(item.start) ||
      !Number.isFinite(item.end) ||
      item.end < item.start
    )
      return null;
    if (item.end <= start || item.start >= end) continue;
    const previous = intervals.at(-1);
    if (previous && item.start <= previous.end)
      previous.end = Math.max(previous.end, item.end);
    else intervals.push({ start: item.start, end: item.end });
  }
  if (end - start <= firstMaximumLength) return [start, end];
  const gaps = intervals.slice(1).flatMap((item, index) => {
    const previous = intervals[index]!;
    return item.start > previous.end ? [(previous.end + item.start) / 2] : [];
  });
  const cuts = [start];
  while (
    end - cuts.at(-1)! >
    (cuts.length === 1 ? firstMaximumLength : maximumLength)
  ) {
    const from = cuts.at(-1)!;
    const limit =
      cuts.length === 1
        ? Math.min(firstMaximumLength, maximumLength)
        : maximumLength;
    let next = gaps.filter((gap) => gap > from && gap - from <= limit).at(-1);
    if (next === undefined && cuts.length === 1)
      next = gaps
        .filter((gap) => gap > from && gap - from <= maximumLength)
        .at(-1);
    if (next === undefined || cuts.length >= 32) return null;
    cuts.push(next);
  }
  cuts.push(end);
  return cuts;
}

function encodeSvg(svg: SVGSVGElement): string {
  const bytes = new TextEncoder().encode(
    new XMLSerializer().serializeToString(svg),
  );
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

/** The caller supplies the actual sanitized, attached Mermaid SVG. */
export function paginateFlowchart(
  svg: SVGSVGElement,
  source: string,
  page: FlowchartPageBox,
): readonly FlowchartPart[] | null {
  if (
    !/^flowchart(?:-v2)?$/u.test(svg.getAttribute("aria-roledescription") ?? "")
  )
    return null;
  const direction = flowchartDirection(source);
  const horizontal = direction === "LR" || direction === "RL";
  const reverse = direction === "BT" || direction === "RL";
  const original = svg.viewBox.baseVal;
  const box = {
    x: original.x,
    y: original.y,
    width: original.width,
    height: original.height,
  };
  if (
    ![
      box.x,
      box.y,
      box.width,
      box.height,
      page.widthPoints,
      page.heightPoints,
    ].every(Number.isFinite) ||
    box.width <= 0 ||
    box.height <= 0 ||
    page.widthPoints <= 0 ||
    page.heightPoints <= 18
  )
    return null;
  const scale = Math.min(
    1,
    horizontal
      ? (page.heightPoints - 18) / 0.75 / box.height
      : page.widthPoints / 0.75 / box.width,
  );
  const maximum = horizontal
    ? page.widthPoints / 0.75 / scale
    : (page.heightPoints - 18) / 0.75 / scale;
  if (scale < 0.98) return null;
  const length = horizontal ? box.width : box.height;
  const first =
    page.firstPartHeightPoints === undefined || horizontal
      ? maximum
      : Math.min(
          maximum,
          Math.max(1, page.firstPartHeightPoints - 18) / 0.75 / scale,
        );
  // Long figures can use the remaining first-page space at a safe node gap.
  if (
    length <= maximum &&
    (horizontal || length <= maximum / 2 || length <= first)
  )
    return [];
  const rootMatrix = svg.getCTM();
  if (rootMatrix === null) return null;
  const inverse = rootMatrix.inverse();
  const elements = [
    ...svg.querySelectorAll<SVGGraphicsElement>("g.node,g.edgeLabel,text"),
  ];
  if (!svg.querySelector("g.node")) return null;
  const measured = elements.map((element) => {
    const current = element.getCTM();
    if (current === null) return { start: NaN, end: NaN };
    const m = inverse.multiply(current),
      b = element.getBBox();
    const positions = [
      [b.x, b.y],
      [b.x + b.width, b.y],
      [b.x, b.y + b.height],
      [b.x + b.width, b.y + b.height],
    ].map(([x, y]) =>
      horizontal ? m.a * x! + m.c * y! + m.e : m.b * x! + m.d * y! + m.f,
    );
    let padding = 4;
    const shapes = [
      element,
      ...element.querySelectorAll<SVGGraphicsElement>(
        "rect,path,ellipse,polygon,circle,line,text",
      ),
    ];
    for (const shape of shapes) {
      const style = getComputedStyle(shape);
      if (style.stroke === "none") continue;
      const local = shape.getCTM();
      if (!local) return { start: NaN, end: NaN, padding };
      const transform =
        style.vectorEffect === "non-scaling-stroke"
          ? inverse
          : inverse.multiply(local);
      let stroke = Number.parseFloat(style.strokeWidth);
      if (style.strokeWidth.endsWith("%"))
        stroke *= Math.hypot(box.width, box.height) / Math.SQRT2 / 100;
      const axisScale = horizontal
        ? Math.hypot(transform.a, transform.c)
        : Math.hypot(transform.b, transform.d);
      padding = Math.max(padding, (stroke * axisScale) / 2 + 2);
    }
    return {
      start: Math.min(...positions),
      end: Math.max(...positions),
      padding,
    };
  });
  const start = horizontal ? box.x : box.y;
  // Reverse flows need their smaller first part at the opposite end.
  const projected = reverse
    ? measured.map((item) => ({
        start: 2 * start + length - item.end,
        end: 2 * start + length - item.start,
        padding: item.padding,
      }))
    : measured;
  const cuts = planFlowchartParts(
    start,
    start + length,
    projected.map((item) => ({
      start: item.start - (item.padding ?? 4),
      end: item.end + (item.padding ?? 4),
    })),
    maximum,
    first,
  );
  if (cuts === null) return null;
  if (
    new XMLSerializer().serializeToString(svg).length *
      1.4 *
      (cuts.length - 1) >
    64 * 1024 * 1024
  )
    return null;
  const parts = cuts.slice(1).map((to, index) => {
    let from = cuts[index]!;
    if (reverse)
      [from, to] = [2 * start + length - to, 2 * start + length - from];
    const copy = svg.cloneNode(true) as SVGSVGElement;
    const copied = [
      ...copy.querySelectorAll<SVGGraphicsElement>("g.node,g.edgeLabel,text"),
    ];
    for (const [position, element] of copied.entries()) {
      const interval = measured[position]!;
      if (interval.end <= from || interval.start >= to) element.remove();
    }
    const width = horizontal ? to - from : box.width;
    const height = horizontal ? box.height : to - from;
    copy.setAttribute(
      "viewBox",
      `${horizontal ? from : box.x} ${horizontal ? box.y : from} ${width} ${height}`,
    );
    copy.setAttribute("width", String(width * scale));
    copy.setAttribute("height", String(height * scale));
    copy.style.maxWidth = "none";
    return {
      dataUrl: encodeSvg(copy),
      widthPoints: width * scale * 0.75,
      heightPoints: height * scale * 0.75,
    };
  });
  return parts;
}
