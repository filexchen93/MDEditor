import { describe, expect, it } from "vitest";

import {
  decodeDocument,
  encodeDocument,
  normalizeLineEndings,
} from "./codec.js";

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

function utf16Bytes(text: string, littleEndian: boolean): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = littleEndian ? 0xff : 0xfe;
  out[1] = littleEndian ? 0xfe : 0xff;
  for (let index = 0; index < text.length; index += 1) {
    const codeUnit = text.charCodeAt(index);
    const offset = 2 + index * 2;
    if (littleEndian) {
      out[offset] = codeUnit & 0xff;
      out[offset + 1] = codeUnit >> 8;
    } else {
      out[offset] = codeUnit >> 8;
      out[offset + 1] = codeUnit & 0xff;
    }
  }
  return out;
}

describe("document codec", () => {
  it.each([
    { name: "empty UTF-8", source: bytes() },
    {
      name: "LF with final newline",
      source: new TextEncoder().encode("中文🙂\n"),
    },
    {
      name: "LF without final newline",
      source: new TextEncoder().encode("no newline"),
    },
    {
      name: "CRLF with final newline",
      source: new TextEncoder().encode("first\r\nsecond\r\n"),
    },
    {
      name: "UTF-8 BOM",
      source: bytes(0xef, 0xbb, 0xbf, ...new TextEncoder().encode("标题\r\n")),
    },
    {
      name: "UTF-16 LE BOM with CJK, surrogate emoji and CRLF",
      source: utf16Bytes("# 中文标题 🙂\r\n第二行\r\n", true),
    },
    {
      name: "UTF-16 BE BOM with CJK and LF",
      source: utf16Bytes("# 标题\n正文\n", false),
    },
  ])("round-trips $name byte-for-byte", ({ source }) => {
    const decoded = decodeDocument(source, { id: "fixture" });

    expect(decoded.session.readOnly).toBe(false);
    expect(encodeDocument(decoded.text, decoded.session)).toEqual(source);
  });

  it("decodes GB18030/GBK files readably in read-only mode", () => {
    // "# 中文\r\n你好\r\n" in GB18030/GBK: 中=D6 D0, 文=CE C4, 你=C4 E3, 好=BA C3
    const gbBytes = bytes(
      0x23,
      0x20,
      0xd6,
      0xd0,
      0xce,
      0xc4,
      0x0d,
      0x0a,
      0xc4,
      0xe3,
      0xba,
      0xc3,
      0x0d,
      0x0a,
    );
    const decoded = decodeDocument(gbBytes, { id: "gb18030" });

    expect(decoded.text).toBe("# 中文\r\n你好\r\n");
    expect(decoded.session).toMatchObject({
      encoding: "gb18030",
      lineEnding: "\r\n",
      hasFinalNewline: true,
      readOnly: true,
      readOnlyReason: "unsupported-encoding",
    });
    expect(() => encodeDocument(decoded.text, decoded.session)).toThrow(
      /read-only/u,
    );
  });

  it("opens malformed odd-length UTF-16 BOM files read-only", () => {
    const malformed = bytes(0xff, 0xfe, 0x41, 0x00, 0x42);
    const decoded = decodeDocument(malformed, { id: "utf16-odd" });

    expect(decoded.session).toMatchObject({
      encoding: "utf-16le-bom",
      readOnly: true,
      readOnlyReason: "unsupported-encoding",
    });
  });

  it("records BOM, CRLF and final-newline metadata", () => {
    const source = bytes(
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode("a\r\nb\r\n"),
    );
    const decoded = decodeDocument(source, {
      id: "metadata",
      path: "C:/文档/示例.md",
      diskFingerprint: "fingerprint-1",
    });

    expect(decoded.session).toMatchObject({
      path: "C:/文档/示例.md",
      encoding: "utf-8-bom",
      lineEnding: "\r\n",
      hasFinalNewline: true,
      diskFingerprint: "fingerprint-1",
    });
  });

  it("opens invalid UTF-8 read-only without hiding its decoded content", () => {
    const decoded = decodeDocument(bytes(0x66, 0x80, 0x6f), { id: "invalid" });

    expect(decoded.text).toContain("�");
    expect(decoded.session).toMatchObject({
      readOnly: true,
      readOnlyReason: "unsupported-encoding",
    });
    expect(() => encodeDocument(decoded.text, decoded.session)).toThrow(
      /read-only/u,
    );
  });

  it("opens unsupported bare carriage-return files read-only", () => {
    const decoded = decodeDocument(new TextEncoder().encode("one\rtwo\r"), {
      id: "cr",
    });

    expect(decoded.session).toMatchObject({
      readOnly: true,
      readOnlyReason: "unsupported-line-ending",
    });
  });

  it("normalizes explicit edits only when requested", () => {
    expect(normalizeLineEndings("a\r\nb\rc\n", "\n")).toBe("a\nb\nc\n");
    expect(normalizeLineEndings("a\r\nb\rc\n", "\r\n")).toBe("a\r\nb\r\nc\r\n");
  });
});
