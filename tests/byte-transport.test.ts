import { describe, expect, it } from "vitest";
import {
  bytesFromBase64,
  bytesToBase64,
} from "../apps/desktop/src/byte-transport.js";

describe("native byte transport", () => {
  it("preserves BOMs, CRLF, binary bytes and empty files", () => {
    const samples = [
      new Uint8Array(),
      new TextEncoder().encode("\uFEFF# 中文🙂\r\n尾部"),
      Uint8Array.from([0xff, 0xfe, 0x2d, 0x4e, 0x0d, 0, 0x0a, 0]),
      Uint8Array.from({ length: 256 }, (_, index) => index),
    ];
    for (const bytes of samples) {
      const encoded = Buffer.from(bytes).toString("base64");
      expect(bytesToBase64(bytes)).toBe(encoded);
      expect(bytesFromBase64(encoded)).toEqual(bytes);
    }
  });

  it("preserves byte views and large fallback chunks at every padding boundary", () => {
    for (const length of [
      24 * 1024 - 1,
      24 * 1024,
      24 * 1024 + 1,
      1024 * 1024,
    ]) {
      const backing = Uint8Array.from(
        { length: length + 20 },
        (_, index) => index % 251,
      );
      const bytes = backing.subarray(7, 7 + length);
      const encoded = Buffer.from(bytes).toString("base64");
      expect(bytesToBase64(bytes)).toBe(encoded);
      expect(
        Buffer.from(bytesFromBase64(encoded)).equals(Buffer.from(bytes)),
      ).toBe(true);
    }
  });

  it("rejects whitespace, URL alphabets, missing padding and nonzero trailing bits", () => {
    for (const encoded of [
      "YQ",
      "YQ=",
      "YQ===",
      "YQ==\n",
      " YQ==",
      "Y=Q=",
      "====",
      "YR==",
      "YWJ=",
      "_w==",
      "-w==",
    ]) {
      expect(() => bytesFromBase64(encoded)).toThrow("字节传输数据无效");
    }
  });
});
