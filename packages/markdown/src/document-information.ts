import { isMap, isNode, isScalar, isSeq, parseDocument } from "yaml";
import { defaultMarkdownProfile, type MarkdownProfile } from "./profile.js";

export interface DocumentInformation {
  readonly title: string;
  readonly subtitle: string;
  readonly authors: readonly string[];
  readonly date: string;
  readonly subject: string;
  readonly description: string;
  readonly keywords: readonly string[];
  readonly cover: boolean;
}
export type DocumentInformationField = keyof DocumentInformation;
export type DocumentInformationPatch = Partial<DocumentInformation>;
export interface DocumentInformationEdit {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}
export interface DocumentInformationHeader {
  readonly from: number;
  readonly bodyFrom: number;
  readonly bodyTo: number;
  readonly to: number;
}
export interface DocumentInformationSource {
  readonly status: "absent" | "ready" | "invalid" | "disabled";
  readonly information: DocumentInformation;
  readonly header: DocumentInformationHeader | null;
  readonly unsupported: readonly DocumentInformationField[];
  readonly error: string | null;
}

const maximumHeaderCharacters = 64 * 1024;
const keys = {
  title: "title",
  subtitle: "subtitle",
  authors: "author",
  date: "date",
  subject: "subject",
  description: "description",
  keywords: "keywords",
  cover: "mdeditor-cover",
} as const;
const limits = {
  title: 512,
  subtitle: 512,
  date: 128,
  subject: 512,
  description: 4096,
};
const emptyInformation = (): DocumentInformation => ({
  title: "",
  subtitle: "",
  authors: [],
  date: "",
  subject: "",
  description: "",
  keywords: [],
  cover: false,
});

export function findDocumentInformationHeader(
  source: string,
): DocumentInformationHeader | null {
  const opening = /^\uFEFF?---[ \t]*\r?\n/u.exec(source);
  if (!opening) return null;
  const closing = /\n(?:---|\.\.\.)[ \t]*(?:\r?\n|(?![\s\S]))/gu;
  closing.lastIndex = opening[0].length - 1;
  const match = closing.exec(source);
  return match
    ? {
        from: source.startsWith("\uFEFF") ? 1 : 0,
        bodyFrom: opening[0].length,
        bodyTo: match.index + 1,
        to: match.index + match[0].length,
      }
    : null;
}

function textValue(node: unknown): string | null {
  if (
    !isScalar(node) ||
    (node.tag && !node.tag.startsWith("tag:yaml.org,2002:"))
  )
    return null;
  if (node.value === null) return "";
  if (typeof node.value === "string") return node.value;
  return typeof node.value === "number" && Number.isFinite(node.value)
    ? String(node.value)
    : null;
}
function textList(node: unknown): readonly string[] | null {
  if (isSeq(node) && !node.tag) {
    const values = node.items.map(textValue);
    return values.every((value) => value !== null) ? values : null;
  }
  const value = textValue(node);
  return value === null ? null : value === "" ? [] : [value];
}
function safeText(value: string, maximum: number) {
  if (value.length > maximum) return false;
  for (const character of value) {
    const code = character.codePointAt(0)!;
    if (
      code <= 8 ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127 ||
      (code >= 0xd800 && code <= 0xdfff) ||
      code === 0xfffe ||
      code === 0xffff
    )
      return false;
  }
  return true;
}
function validValue(field: DocumentInformationField, value: unknown): boolean {
  if (field === "cover") return typeof value === "boolean";
  if (field === "authors" || field === "keywords")
    return (
      Array.isArray(value) &&
      value.length <= 32 &&
      value.every(
        (item: unknown) =>
          typeof item === "string" &&
          safeText(item, field === "authors" ? 256 : 128),
      )
    );
  return typeof value === "string" && safeText(value, limits[field]);
}

function parseInformation(source: string, profile: MarkdownProfile) {
  const information = emptyInformation();
  const unsupported: DocumentInformationField[] = [];
  const header = profile.features.frontMatter
    ? findDocumentInformationHeader(source)
    : null;
  const result = (
    status: DocumentInformationSource["status"],
    error: string | null = null,
  ): DocumentInformationSource => ({
    status,
    information,
    unsupported,
    header,
    error,
  });
  if (!profile.features.frontMatter)
    return { result: result("disabled"), map: null };
  if (!header) return { result: result("absent"), map: null };
  if (header.to - header.from > maximumHeaderCharacters)
    return {
      result: result("invalid", "文档信息超过 64K 字符，请先在源码中精简。"),
      map: null,
    };
  try {
    // Inspect bounded AST nodes only. Never call toJS(), expand aliases, or
    // register custom tags from a document.
    const document = parseDocument(
      source.slice(header.bodyFrom, header.bodyTo),
      {
        version: "1.2",
        prettyErrors: false,
        uniqueKeys: true,
      },
    );
    if (document.errors.length)
      return {
        result: result(
          "invalid",
          `YAML 语法有误：${document.errors[0]!.message}`,
        ),
        map: null,
      };
    if (document.contents !== null && !isMap(document.contents))
      return {
        result: result(
          "invalid",
          "文档信息需要使用 YAML 键值格式，请先在源码中修改。",
        ),
        map: null,
      };
    const map = document.contents;
    const entries = new Map(
      map?.items.flatMap((pair) => {
        const key = textValue(pair.key);
        return key === null ? [] : [[key, pair.value] as const];
      }) ?? [],
    );
    const output = { ...information };
    for (const field of Object.keys(keys) as DocumentInformationField[]) {
      const key =
        field === "keywords" && !entries.has("keywords") ? "tags" : keys[field];
      if (!entries.has(key)) continue;
      const node = entries.get(key);
      const value =
        field === "cover"
          ? isScalar(node) && !node.tag && typeof node.value === "boolean"
            ? node.value
            : null
          : field === "authors" || field === "keywords"
            ? textList(node)
            : textValue(node);
      if (!validValue(field, value)) {
        unsupported.push(field);
        continue;
      }
      Object.assign(output, { [field]: value });
    }
    return { result: { ...result("ready"), information: output }, map };
  } catch {
    return {
      result: result("invalid", "无法解析此处 YAML，请先在源码中检查结构。"),
      map: null,
    };
  }
}

export function readDocumentInformation(
  source: string,
  profile = defaultMarkdownProfile,
): DocumentInformationSource {
  return parseInformation(source, profile).result;
}

function equalValue(a: unknown, b: unknown): boolean {
  return Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length &&
        a.every((value: unknown, index) => value === b[index])
    : a === b;
}
function valueRange(value: unknown): readonly [number, number, number] | null {
  return isNode(value) && value.range ? value.range : null;
}

/** Return local edits only; never stringify a YAML document or Markdown body. */
export function createDocumentInformationEdits(
  source: string,
  patch: DocumentInformationPatch,
  profile = defaultMarkdownProfile,
): {
  readonly changes: readonly DocumentInformationEdit[];
  readonly error: string | null;
} {
  const { result, map } = parseInformation(source, profile);
  const fail = (error: string) => ({ changes: [], error });
  if (result.status === "invalid") return fail(result.error!);
  if (result.status === "disabled") return fail("此文档未启用 YAML 文档信息。");
  const changed: [
    DocumentInformationField,
    DocumentInformation[DocumentInformationField],
  ][] = [];
  for (const name of Object.keys(patch)) {
    if (!Object.hasOwn(keys, name)) return fail("包含不支持的文档信息字段。");
    const field = name as DocumentInformationField;
    const value = patch[field];
    if (!validValue(field, value))
      return fail("文档信息格式有误或内容过长，请缩短后重试。");
    if (result.unsupported.includes(field))
      return fail("该字段使用了复杂 YAML 结构，请先在源码中修改。");
    if (!equalValue(result.information[field], value))
      changed.push([field, value!]);
  }
  if (!changed.length) return { changes: [], error: null };
  const separator = source.includes("\r\n") ? "\r\n" : "\n";
  if (!result.header) {
    const at = source.startsWith("\uFEFF") ? 1 : 0;
    const content = changed
      .map(([field, value]) => `${keys[field]}: ${JSON.stringify(value)}`)
      .join(separator);
    return {
      changes: [
        {
          from: at,
          to: at,
          insert: `---${separator}${content}${separator}---${source.length > at ? separator + separator : ""}`,
        },
      ],
      error: null,
    };
  }
  const { header } = result;
  const body = source.slice(header.bodyFrom, header.bodyTo);
  const changes: DocumentInformationEdit[] = [];
  const additions: string[] = [];
  for (const [field, value] of changed) {
    const pair = map?.items.find((item) => textValue(item.key) === keys[field]);
    if (!pair) {
      additions.push(`${keys[field]}: ${JSON.stringify(value)}`);
      continue;
    }
    const range = valueRange(pair.value);
    if (!range) return fail("无法确认该字段的源码范围，请先在源码中修改。");
    const raw = body.slice(range[0], range[1]);
    const block =
      isScalar(pair.value) &&
      /^(?:BLOCK_LITERAL|BLOCK_FOLDED)$/u.test(pair.value.type ?? "");
    const comment = block ? /^[^\r\n]*?(#[^\r\n]*)/u.exec(raw)?.[1] : undefined;
    const prefix = body[range[0] - 1] === ":" ? " " : "";
    const suffix = body[range[1]] === "#" ? " " : "";
    const endLine = block && /\r?\n$/u.test(raw) ? separator : "";
    changes.push({
      from: header.bodyFrom + range[0],
      to: header.bodyFrom + range[1],
      insert: `${prefix}${JSON.stringify(value)}${comment ? ` ${comment}` : ""}${endLine}${suffix}`,
    });
  }
  if (additions.length) {
    if (map?.flow && map.range) {
      const close = map.range[1] - 1;
      if (body[close] !== "}")
        return fail("无法确认 YAML 映射边界，请先在源码中修改。");
      const last = map.items.at(-1);
      const end =
        valueRange(last?.value)?.[1] ?? valueRange(last?.key)?.[1] ?? 0;
      const trailing = body
        .slice(end, close)
        .replace(/#[^\r\n]*/gu, "")
        .trim();
      const prefix = map.items.length && !trailing.endsWith(",") ? ", " : " ";
      changes.push({
        from: header.bodyFrom + close,
        to: header.bodyFrom + close,
        insert: prefix + additions.join(", "),
      });
    } else
      changes.push({
        from: header.bodyTo,
        to: header.bodyTo,
        insert: `${body && !body.endsWith("\n") ? separator : ""}${additions.join(separator)}${separator}`,
      });
  }
  // Validate only the edited bounded header. Other keys and the body are never
  // passed through a serializer, including comments and original scalar styles.
  let updated = source.slice(0, header.to);
  for (const edit of [...changes].reverse().sort((a, b) => b.from - a.from))
    updated =
      updated.slice(0, edit.from) + edit.insert + updated.slice(edit.to);
  const checked = readDocumentInformation(updated, profile);
  if (
    checked.status !== "ready" ||
    changed.some(
      ([field, value]) => !equalValue(checked.information[field], value),
    )
  )
    return fail("字段修改无法保持有效 YAML，请先在源码中修改。");
  return { changes: changes.sort((a, b) => a.from - b.from), error: null };
}
