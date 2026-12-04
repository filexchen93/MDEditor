const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const chunkSize = 24 * 1024;

type NativeByteEncoder = Uint8Array & {
  readonly toBase64?: () => string;
};
type NativeByteDecoder = typeof Uint8Array & {
  readonly fromBase64?: (
    value: string,
    options: { readonly lastChunkHandling: "strict" },
  ) => Uint8Array;
};

/** Transfers the exact byte view without expanding it into JSON numbers. */
export function bytesToBase64(bytes: Uint8Array): string {
  const native = bytes as NativeByteEncoder;
  if (typeof native.toBase64 === "function") return native.toBase64();

  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(
      btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))),
    );
  }
  return chunks.join("");
}

/** Rejects noncanonical or damaged IPC data rather than silently losing bytes. */
export function bytesFromBase64(value: string): Uint8Array {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  if (
    value.length % 4 !== 0 ||
    /[^A-Za-z0-9+/=]/u.test(value) ||
    (padding > 0 && value.length < 4) ||
    (value.includes("=") && value.indexOf("=") !== value.length - padding) ||
    (padding === 2 &&
      (alphabet.indexOf(value.charAt(value.length - 3)) & 15) !== 0) ||
    (padding === 1 &&
      (alphabet.indexOf(value.charAt(value.length - 2)) & 3) !== 0)
  ) {
    throw new Error("原生字节传输数据无效");
  }

  const native = Uint8Array as NativeByteDecoder;
  if (typeof native.fromBase64 === "function")
    return native.fromBase64(value, { lastChunkHandling: "strict" });
  const decoded = atob(value);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index++) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return bytes;
}
