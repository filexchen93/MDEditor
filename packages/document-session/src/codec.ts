import type {
  DecodeDocumentOptions,
  DecodedDocument,
  DocumentEncoding,
  DocumentSession,
  LineEnding,
  ReadOnlyReason,
} from "./types.js";

const UTF8_BOM = new Uint8Array([0xef, 0xbb, 0xbf]);
const UTF16LE_BOM = new Uint8Array([0xff, 0xfe]);
const UTF16BE_BOM = new Uint8Array([0xfe, 0xff]);

function hasPrefix(bytes: Uint8Array, prefix: Uint8Array): boolean {
  if (bytes.length < prefix.length) return false;
  for (let index = 0; index < prefix.length; index += 1) {
    if (bytes[index] !== prefix[index]) return false;
  }
  return true;
}

function hasUtf8Bom(bytes: Uint8Array): boolean {
  return hasPrefix(bytes, UTF8_BOM);
}

function hasUtf32LeBom(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xfe &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x00
  );
}

function hasUtf16LeBom(bytes: Uint8Array): boolean {
  return hasPrefix(bytes, UTF16LE_BOM) && !hasUtf32LeBom(bytes);
}

function hasUtf16BeBom(bytes: Uint8Array): boolean {
  return hasPrefix(bytes, UTF16BE_BOM);
}

function isLikelyGb18030(bytes: Uint8Array): boolean {
  let multiByteCount = 0;
  for (let index = 0; index < bytes.length;) {
    const first = bytes[index]!;
    if (first === 0x00 || first === 0x80) return false;
    if (first < 0x80) {
      index += 1;
      continue;
    }
    if (first < 0x81 || first > 0xfe) return false;
    if (index + 1 >= bytes.length) return false;
    const second = bytes[index + 1]!;
    if (
      (second >= 0x40 && second <= 0x7e) ||
      (second >= 0x80 && second <= 0xfe)
    ) {
      multiByteCount += 1;
      index += 2;
      continue;
    }
    if (second >= 0x30 && second <= 0x39) {
      if (index + 3 >= bytes.length) return false;
      const third = bytes[index + 2]!;
      const fourth = bytes[index + 3]!;
      if (third >= 0x81 && third <= 0xfe && fourth >= 0x30 && fourth <= 0x39) {
        multiByteCount += 1;
        index += 4;
        continue;
      }
    }
    return false;
  }
  return multiByteCount > 0;
}

function encodeUtf16WithBom(text: string, littleEndian: boolean): Uint8Array {
  const bom = littleEndian ? UTF16LE_BOM : UTF16BE_BOM;
  const bytes = new Uint8Array(bom.length + text.length * 2);
  bytes.set(bom);
  for (let index = 0; index < text.length; index += 1) {
    const codeUnit = text.charCodeAt(index);
    const offset = bom.length + index * 2;
    if (littleEndian) {
      bytes[offset] = codeUnit & 0xff;
      bytes[offset + 1] = codeUnit >> 8;
    } else {
      bytes[offset] = codeUnit >> 8;
      bytes[offset + 1] = codeUnit & 0xff;
    }
  }
  return bytes;
}

function decodeUtf16Payload(
  payload: Uint8Array,
  encoding: "utf-16le" | "utf-16be",
): { readonly text: string; readonly valid: boolean } {
  if (payload.length % 2 === 0) {
    try {
      return {
        text: new TextDecoder(encoding, { fatal: true }).decode(payload),
        valid: true,
      };
    } catch {
      // Fall through to replacement decoding so the document remains inspectable.
    }
  }
  return {
    text: new TextDecoder(encoding).decode(payload),
    valid: false,
  };
}

function detectLineEnding(text: string): {
  readonly lineEnding: LineEnding;
  readonly readOnlyReason: ReadOnlyReason;
} {
  let crlfCount = 0;
  let lfCount = 0;
  let hasBareCarriageReturn = false;

  for (let index = 0; index < text.length; index += 1) {
    const codePoint = text.charCodeAt(index);
    if (codePoint === 13) {
      if (text.charCodeAt(index + 1) === 10) {
        crlfCount += 1;
        index += 1;
      } else {
        hasBareCarriageReturn = true;
      }
    } else if (codePoint === 10) {
      lfCount += 1;
    }
  }

  return {
    lineEnding: crlfCount > lfCount ? "\r\n" : "\n",
    readOnlyReason: hasBareCarriageReturn ? "unsupported-line-ending" : null,
  };
}

function hasFinalNewline(text: string): boolean {
  return text.endsWith("\n") || text.endsWith("\r");
}

export function decodeDocument(
  bytes: Uint8Array,
  options: DecodeDocumentOptions,
): DecodedDocument {
  let encoding: DocumentEncoding = "utf-8";
  let text: string;
  let readOnlyReason: ReadOnlyReason = null;

  if (hasUtf8Bom(bytes)) {
    encoding = "utf-8-bom";
    const payload = bytes.subarray(UTF8_BOM.length);
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(payload);
    } catch {
      text = new TextDecoder("utf-8").decode(payload);
      readOnlyReason = "unsupported-encoding";
    }
  } else if (hasUtf16LeBom(bytes)) {
    encoding = "utf-16le-bom";
    const decoded = decodeUtf16Payload(
      bytes.subarray(UTF16LE_BOM.length),
      "utf-16le",
    );
    text = decoded.text;
    if (!decoded.valid) readOnlyReason = "unsupported-encoding";
  } else if (hasUtf16BeBom(bytes)) {
    encoding = "utf-16be-bom";
    const decoded = decodeUtf16Payload(
      bytes.subarray(UTF16BE_BOM.length),
      "utf-16be",
    );
    text = decoded.text;
    if (!decoded.valid) readOnlyReason = "unsupported-encoding";
  } else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      let decodedGb18030: string | null = null;
      if (isLikelyGb18030(bytes)) {
        try {
          decodedGb18030 = new TextDecoder("gb18030", { fatal: true }).decode(
            bytes,
          );
        } catch {
          decodedGb18030 = null;
        }
      }
      if (decodedGb18030 !== null) {
        encoding = "gb18030";
        text = decodedGb18030;
      } else {
        text = new TextDecoder("utf-8").decode(bytes);
      }
      readOnlyReason = "unsupported-encoding";
    }
  }

  const lineAnalysis = detectLineEnding(text);
  readOnlyReason ??= lineAnalysis.readOnlyReason;

  return {
    text,
    session: {
      id: options.id,
      path: options.path ?? null,
      encoding,
      lineEnding: lineAnalysis.lineEnding,
      hasFinalNewline: hasFinalNewline(text),
      diskFingerprint: options.diskFingerprint ?? null,
      savedRevision: 0,
      currentRevision: 0,
      readOnly: readOnlyReason !== null,
      readOnlyReason,
    },
  };
}

export function encodeDocument(
  text: string,
  session: DocumentSession,
): Uint8Array {
  if (session.readOnly) {
    throw new Error(
      `Cannot encode a read-only document: ${session.readOnlyReason ?? "unknown reason"}`,
    );
  }

  switch (session.encoding) {
    case "utf-8":
      return new TextEncoder().encode(text);
    case "utf-8-bom": {
      const payload = new TextEncoder().encode(text);
      const bytes = new Uint8Array(UTF8_BOM.length + payload.length);
      bytes.set(UTF8_BOM);
      bytes.set(payload, UTF8_BOM.length);
      return bytes;
    }
    case "utf-16le-bom":
      return encodeUtf16WithBom(text, true);
    case "utf-16be-bom":
      return encodeUtf16WithBom(text, false);
    case "gb18030":
      throw new Error("Cannot encode a read-only encoding: gb18030");
  }
}

export function normalizeLineEndings(
  text: string,
  lineEnding: LineEnding,
): string {
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  return lineEnding === "\n" ? normalized : normalized.replaceAll("\n", "\r\n");
}
