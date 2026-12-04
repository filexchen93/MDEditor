export type ImageAlignment = "default" | "left" | "center" | "right";

export interface ImagePresentation {
  readonly width: string | null;
  readonly alignment: ImageAlignment;
}

export interface HtmlImage extends ImagePresentation {
  readonly source: string;
  readonly alt: string;
  readonly title: string | null;
  readonly height: string | null;
  readonly from: number;
  readonly to: number;
}

export function validImageWidth(value: string | null): boolean {
  if (value === null) return true;
  if (!/^[1-9][0-9]*(?:%)?$/u.test(value)) return false;
  return Number.parseInt(value, 10) <= (value.endsWith("%") ? 100 : 10000);
}

export function decodeImageAttribute(value: string): string | null {
  if (!value.includes("&")) return value;
  let valid = true;
  const named: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
  };
  const decoded = value.replace(
    /&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/giu,
    (entity: string, name: string) => {
      if (!name.startsWith("#")) {
        if (named[name] !== undefined) return named[name];
        valid = false;
        return entity;
      }
      const code = Number.parseInt(
        name.slice(name[1]?.toLowerCase() === "x" ? 2 : 1),
        name[1]?.toLowerCase() === "x" ? 16 : 10,
      );
      if (code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        valid = false;
        return entity;
      }
      return String.fromCodePoint(code);
    },
  );
  if (valid) return decoded;
  if (typeof document !== "undefined") {
    const text = document.createElement("textarea");
    text.innerHTML = value.replaceAll("<", "&lt;");
    return text.value;
  }
  return null;
}

/** A deliberately small HTML image grammar; other HTML stays in the existing inert path. */
export function parseHtmlImage(source: string): HtmlImage | null {
  const trimmed = source.trim();
  const wrapper = /^<p\s+align\s*=\s*(["'])(left|center|right)\1\s*>/iu.exec(
    trimmed,
  );
  let tag = trimmed;
  if (wrapper) {
    if (!trimmed.toLowerCase().endsWith("</p>")) return null;
    tag = trimmed.slice(wrapper[0].length, -4).trim();
  }
  if (!/^<img\s/iu.test(tag) || !tag.endsWith(">")) return null;
  const attributes = new Map<string, string>();
  const pattern = /\s*([a-z]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/giy;
  let body = tag.slice(4, -1).trim();
  if (body.endsWith("/")) body = body.slice(0, -1).trimEnd();
  let position = 0;
  while (position < body.length) {
    pattern.lastIndex = position;
    const attribute = pattern.exec(body);
    if (!attribute) return null;
    const name = attribute[1]!.toLowerCase();
    if (
      !["src", "alt", "title", "width", "height"].includes(name) ||
      attributes.has(name)
    )
      return null;
    const value = decodeImageAttribute(attribute[2] ?? attribute[3] ?? "");
    if (value === null) return null;
    for (const character of value)
      if (character.charCodeAt(0) < 32) return null;
    attributes.set(name, value);
    position = pattern.lastIndex;
    if (position < body.length && !/\s/u.test(body[position]!)) return null;
  }
  const url = attributes.get("src");
  const width = attributes.get("width") ?? null;
  const height = attributes.get("height") ?? null;
  if (
    !url ||
    !validImageWidth(width) ||
    !validImageWidth(height) ||
    height?.endsWith("%")
  )
    return null;
  const from = source.indexOf(trimmed);
  return {
    source: url,
    alt: attributes.get("alt") ?? "",
    title: attributes.get("title") ?? null,
    width,
    height,
    alignment: wrapper
      ? (wrapper[2]!.toLowerCase() as ImageAlignment)
      : "default",
    from,
    to: from + trimmed.length,
  };
}

export function serializeHtmlImage(
  image: Omit<HtmlImage, "from" | "to">,
): string {
  const escape = (value: string) =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  let tag = `<img src="${escape(image.source)}" alt="${escape(image.alt)}"`;
  if (image.title !== null) tag += ` title="${escape(image.title)}"`;
  if (image.width !== null) tag += ` width="${image.width}"`;
  if (image.height !== null) tag += ` height="${image.height}"`;
  tag += ">";
  return image.alignment === "default"
    ? tag
    : `<p align="${image.alignment}">${tag}</p>`;
}
