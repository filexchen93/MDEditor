export interface DocumentDiffRow {
  readonly kind: "equal" | "removed" | "added" | "omitted";
  readonly currentLine: number | null;
  readonly diskLine: number | null;
  readonly text: string;
}

export interface DocumentDiffHunk {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
  readonly currentLine: number;
  readonly diskLine: number;
  readonly currentText: string;
  readonly diskText: string;
}

/** Bounded line comparison; the original strings remain the reload/save source. */
export function compareDocumentText(
  current: string,
  disk: string,
): {
  readonly rows: readonly DocumentDiffRow[];
  readonly identical: boolean;
  readonly simplified: boolean;
  readonly truncated: boolean;
  readonly hunks: readonly DocumentDiffHunk[];
} {
  const excerpt = (text: string) =>
    text.length > 250_000
      ? `${text.slice(0, 200_000)}\n…（中间内容未参与比较）…\n${text.slice(-50_000)}`
      : text;
  const a = excerpt(current).split(/\r?\n/u),
    b = excerpt(disk).split(/\r?\n/u);
  let prefix = 0,
    suffix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix])
    prefix += 1;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  )
    suffix += 1;
  const rows: DocumentDiffRow[] = [];
  const hunks: DocumentDiffHunk[] = [];
  const separator = current.includes("\r\n") ? "\r\n" : "\n";
  const mixedNewlines = /(?<!\r)\n/u.test(current) && current.includes("\r\n");
  const addHunk = (
    startA: number,
    endA: number,
    startB: number,
    endB: number,
  ) => {
    if (current.length > 250_000 || disk.length > 250_000 || mixedNewlines)
      return;
    const replacement = [
      ...a.slice(0, startA),
      ...b.slice(startB, endB),
      ...a.slice(endA),
    ].join(separator);
    let from = 0;
    while (
      from < current.length &&
      from < replacement.length &&
      current[from] === replacement[from]
    )
      from++;
    let suffix = 0;
    while (
      suffix < current.length - from &&
      suffix < replacement.length - from &&
      current[current.length - 1 - suffix] ===
        replacement[replacement.length - 1 - suffix]
    )
      suffix++;
    if (from === current.length && from === replacement.length) return;
    hunks.push({
      from,
      to: current.length - suffix,
      insert: replacement.slice(from, replacement.length - suffix),
      currentLine: startA + 1,
      diskLine: startB + 1,
      currentText: a.slice(startA, endA).join("\n"),
      diskText: b.slice(startB, endB).join("\n"),
    });
  };
  const add = (
    kind: DocumentDiffRow["kind"],
    i: number | null,
    j: number | null,
    text: string,
  ) =>
    rows.push({
      kind,
      currentLine: i === null ? null : i + 1,
      diskLine: j === null ? null : j + 1,
      text: text.length > 2000 ? `${text.slice(0, 2000)}…` : text,
    });
  if (prefix > 3) add("omitted", null, null, "相同内容已折叠");
  for (let i = Math.max(0, prefix - 3); i < prefix; i += 1)
    add("equal", i, i, a[i]!);
  const m = a.length - prefix - suffix,
    n = b.length - prefix - suffix;
  const simplified = (m + 1) * (n + 1) > 100_000;
  if (simplified) {
    for (let i = prefix; i < a.length - suffix; i += 1)
      add("removed", i, null, a[i]!);
    for (let j = prefix; j < b.length - suffix; j += 1)
      add("added", null, j, b[j]!);
  } else {
    const width = n + 1,
      lengths = new Uint32Array((m + 1) * width);
    for (let i = m - 1; i >= 0; i -= 1)
      for (let j = n - 1; j >= 0; j -= 1) {
        lengths[i * width + j] =
          a[prefix + i] === b[prefix + j]
            ? 1 + lengths[(i + 1) * width + j + 1]!
            : Math.max(
                lengths[(i + 1) * width + j]!,
                lengths[i * width + j + 1]!,
              );
      }
    let i = 0,
      j = 0;
    let startA = -1,
      startB = -1;
    while (i < m || j < n) {
      if (i < m && j < n && a[prefix + i] === b[prefix + j]) {
        if (startA !== -1) {
          addHunk(prefix + startA, prefix + i, prefix + startB, prefix + j);
          startA = startB = -1;
        }
        add("equal", prefix + i, prefix + j, a[prefix + i]!);
        i += 1;
        j += 1;
      } else if (
        i < m &&
        (j >= n || lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!)
      ) {
        if (startA === -1) {
          startA = i;
          startB = j;
        }
        add("removed", prefix + i, null, a[prefix + i]!);
        i += 1;
      } else {
        if (startA === -1) {
          startA = i;
          startB = j;
        }
        add("added", null, prefix + j, b[prefix + j]!);
        j += 1;
      }
    }
    if (startA !== -1)
      addHunk(prefix + startA, prefix + i, prefix + startB, prefix + j);
  }
  for (let i = 0; i < Math.min(3, suffix); i += 1)
    add(
      "equal",
      a.length - suffix + i,
      b.length - suffix + i,
      a[a.length - suffix + i]!,
    );
  if (suffix > 3) add("omitted", null, null, "相同内容已折叠");
  const truncated =
    current.length > 250_000 ||
    disk.length > 250_000 ||
    rows.length > 600 ||
    a.some((line) => line.length > 2000) ||
    b.some((line) => line.length > 2000);
  const visible =
    rows.length > 600
      ? [
          ...rows.slice(0, 300),
          {
            kind: "omitted" as const,
            currentLine: null,
            diskLine: null,
            text: "部分比较内容已省略",
          },
          ...rows.slice(-300),
        ]
      : rows;
  return {
    rows: visible,
    identical:
      current === disk ||
      current.replaceAll("\r\n", "\n") === disk.replaceAll("\r\n", "\n"),
    simplified,
    truncated,
    hunks: simplified || truncated ? [] : hunks,
  };
}
