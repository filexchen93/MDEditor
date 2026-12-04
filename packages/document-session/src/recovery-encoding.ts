import type { RecoverySnapshot } from "./types.js";

const FRAGMENT_LENGTH = 16 * 1024;
const WORK_BUDGET_MS = 8;
const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

function* stringParts(value: string): Generator<string> {
  yield '"';
  for (let from = 0; from < value.length;) {
    let to = Math.min(value.length, from + FRAGMENT_LENGTH);
    // A paired surrogate must reach JSON.stringify and TextEncoder together.
    if (
      to < value.length &&
      value.charCodeAt(to - 1) >= 0xd800 &&
      value.charCodeAt(to - 1) <= 0xdbff &&
      value.charCodeAt(to) >= 0xdc00 &&
      value.charCodeAt(to) <= 0xdfff
    )
      to++;
    yield JSON.stringify(value.slice(from, to)).slice(1, -1);
    from = to;
  }
  yield '"';
}

function omitted(value: unknown): boolean {
  return (
    value === undefined ||
    typeof value === "function" ||
    typeof value === "symbol"
  );
}

/** Recovery DTOs consist of plain objects, arrays and JSON primitives. */
function* jsonParts(value: unknown, parents: Set<object>): Generator<string> {
  if (typeof value === "string") {
    yield* stringParts(value);
    return;
  }
  if (typeof value !== "object" || value === null) {
    yield JSON.stringify(value) ?? "null";
    return;
  }
  const object = value as Record<string, unknown>;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (
    typeof object.toJSON === "function" ||
    (!Array.isArray(value) &&
      prototype !== Object.prototype &&
      prototype !== null)
  ) {
    yield JSON.stringify(value) ?? "null";
    return;
  }
  if (parents.has(value))
    throw new TypeError("Converting circular structure to JSON");
  parents.add(value);
  try {
    if (Array.isArray(value)) {
      const items = value as readonly unknown[];
      yield "[";
      for (let index = 0; index < items.length; index++) {
        if (index) yield ",";
        yield* jsonParts(items[index], parents);
      }
      yield "]";
    } else {
      yield "{";
      let first = true;
      for (const key of Object.keys(object)) {
        const item = object[key];
        if (omitted(item)) continue;
        if (!first) yield ",";
        first = false;
        yield* stringParts(key);
        yield ":";
        yield* jsonParts(item, parents);
      }
      yield "}";
    }
  } finally {
    parents.delete(value);
  }
}

/** Preserve JSON/UTF-8 bytes while yielding between bounded text fragments. */
export async function serializeRecoverySnapshotAsync(
  snapshot: RecoverySnapshot,
): Promise<Uint8Array> {
  // Capture references to immutable text and copies of its matching metadata
  // before the first yield. Later edits must not alter this in-flight snapshot.
  const owned: RecoverySnapshot = {
    ...snapshot,
    documents: snapshot.documents.map((document) => ({
      ...document,
      session: { ...document.session },
    })),
  };
  if (
    owned.documents.length > 16 ||
    owned.documents.some(({ text }) => text.length > FRAGMENT_LENGTH)
  )
    await nextTask();
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let deadline = performance.now() + WORK_BUDGET_MS;
  let pending: string[] = [];
  let pendingLength = 0;
  let byteLength = 0;
  const flush = () => {
    if (!pendingLength) return;
    const bytes = encoder.encode(pending.join(""));
    chunks.push(bytes);
    byteLength += bytes.length;
    pending = [];
    pendingLength = 0;
  };
  for (const part of jsonParts(owned, new Set())) {
    if (performance.now() >= deadline) {
      await nextTask();
      deadline = performance.now() + WORK_BUDGET_MS;
    }
    pending.push(part);
    pendingLength += part.length;
    if (pendingLength >= FRAGMENT_LENGTH) flush();
  }
  flush();
  const result = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    if (performance.now() >= deadline) {
      await nextTask();
      deadline = performance.now() + WORK_BUDGET_MS;
    }
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
