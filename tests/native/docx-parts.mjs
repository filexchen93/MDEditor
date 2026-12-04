// QA reader for the small, non-ZIP64 DOCX fixtures produced by our actual Pandoc tests.
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { posix } from "node:path";

export function readDocxParts(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0 && end + 22 <= bytes.length, "Missing ZIP directory");
  const count = bytes.readUInt16LE(end + 10);
  assert.ok(count <= 1024, "Too many ZIP entries");
  let offset = bytes.readUInt32LE(end + 16);
  const parts = new Map();
  for (let index = 0; index < count; index += 1) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
    const method = bytes.readUInt16LE(offset + 10);
    const compressed = bytes.readUInt32LE(offset + 20);
    const expanded = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString("utf8");
    assert.ok(expanded <= 32 * 1024 * 1024 && compressed !== 0xffffffff);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);
    const start =
      local +
      30 +
      bytes.readUInt16LE(local + 26) +
      bytes.readUInt16LE(local + 28);
    assert.ok(start + compressed <= bytes.length);
    const data = bytes.subarray(start, start + compressed);
    assert.ok(method === 0 || method === 8, "Unsupported QA ZIP compression");
    const decoded =
      method === 0
        ? data
        : inflateRawSync(data, { maxOutputLength: 32 * 1024 * 1024 });
    assert.equal(decoded.length, expanded);
    assert.equal(parts.has(name), false);
    parts.set(name, decoded);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return parts;
}

/** Inspect actual Pandoc OpenXML output, including note bodies and relationships. */
export function readDocxFootnotes(parts) {
  const body = parts.get("word/document.xml")?.toString("utf8") ?? "";
  const notes = parts.get("word/footnotes.xml")?.toString("utf8") ?? "";
  const relationships =
    parts.get("word/_rels/footnotes.xml.rels")?.toString("utf8") ?? "";
  const decode = (value) =>
    value.replace(
      /&(amp|quot|apos|lt|gt);/gu,
      (_, name) => ({ amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" })[name],
    );
  const relationshipById = new Map(
    [...relationships.matchAll(/<Relationship\b([^>]*)\/?>/gu)].map((match) => {
      const attrs = Object.fromEntries(
        [...match[1].matchAll(/(\w+)="([^"]*)"/gu)].map((attribute) => [
          attribute[1],
          decode(attribute[2]),
        ]),
      );
      return [attrs.Id, attrs];
    }),
  );
  const imageReferences = [...notes.matchAll(/\br:embed="([^"]+)"/gu)].map(
    (match) => {
      const id = match[1];
      const relationship = relationshipById.get(id);
      const target = relationship?.Target ?? "";
      const part = posix.join("word", target);
      const size = parts.get(part)?.length ?? 0;
      return {
        id,
        target,
        part,
        size,
        resolved:
          relationship?.Type?.endsWith("/relationships/image") === true &&
          (!relationship.TargetMode ||
            relationship.TargetMode === "Internal") &&
          target.startsWith("media/") &&
          !target.split("/").includes("..") &&
          size > 0,
      };
    },
  );
  const text = (xml) =>
    [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/gu)]
      .map((match) => match[1])
      .join("");
  return {
    bodyText: text(body),
    references: [
      ...body.matchAll(/<w:footnoteReference\b[^>]*w:id="([^"]+)"/gu),
    ].map((match) => match[1]),
    notes: [
      ...notes.matchAll(/<w:footnote\b([^>]*)>([\s\S]*?)<\/w:footnote>/gu),
    ]
      .map((match) => ({
        id: /\bw:id="([^"]+)"/u.exec(match[1])?.[1] ?? "",
        xml: match[2],
      }))
      .filter((note) => Number(note.id) > 0)
      .map((note) => ({
        id: note.id,
        text: text(note.xml),
        paragraphs: [...note.xml.matchAll(/<w:p(?:\s|>)/gu)].length,
        bold: /<w:b(?:\s|\/|>)/u.test(note.xml),
        math: note.xml.includes("<m:oMath"),
        image: note.xml.includes("<a:blip"),
        hyperlink: note.xml.includes("<w:hyperlink"),
      })),
    hasExternalLinkRelationship:
      relationships.includes('TargetMode="External"') &&
      relationships.includes("https://example.com"),
    hasImageRelationship: relationships.includes('/relationships/image"'),
    imageReferences,
  };
}
