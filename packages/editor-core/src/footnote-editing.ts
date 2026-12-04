import { ensureSyntaxTree } from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import {
  EditorSelection,
  type EditorState,
  type ChangeSet,
  type Text,
  type TransactionSpec,
} from "@codemirror/state";
import {
  collectMarkdownExtensionRanges,
  type MarkdownExtensionRange,
  type MarkdownProfile,
} from "@mdeditor/markdown";
import { containerBreakText, lineContentStart } from "./container-prefix.js";
import { readContainerSource } from "./container-source.js";
import { prosePasteContext } from "./container-paste.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";
import { literalBlockAt } from "./literal-block.js";
import { recordLiteralSelection } from "./selection-history.js";
import { footnoteMarkerAt } from "./footnote-markers.js";

interface NoteSpan {
  readonly from: number;
  readonly to: number;
  readonly identifier: string;
}
interface NoteDefinition extends NoteSpan {
  readonly source: string;
  readonly opening: string;
  readonly continuation: string;
  readonly content: string;
}
export interface MarkdownFootnoteTarget {
  readonly identifier: string;
  readonly content: string;
  readonly existing: boolean;
  readonly references: number;
  readonly duplicateDefinitions: number;
  readonly definition: NoteDefinition | null;
  readonly reference: NoteSpan | null;
  readonly reusableDefinitions: readonly Pick<
    NoteDefinition,
    "identifier" | "content"
  >[];
  readonly document: Text;
  readonly selection: EditorSelection;
  readonly insertAt: number;
  readonly definitionAt: number;
}
export const footnoteIdentifierKey = (identifier: string) =>
  identifier.trim().toLocaleLowerCase();
const key = footnoteIdentifierKey;
const rawBlocks = [
  "FencedCode",
  "CodeBlock",
  "HTMLBlock",
  "CommentBlock",
  "ProcessingInstructionBlock",
];
type Node = NonNullable<ReturnType<typeof ensureSyntaxTree>>["topNode"];
export interface MarkdownFootnoteIndex {
  readonly tree: NonNullable<ReturnType<typeof ensureSyntaxTree>>;
  readonly raw: string;
  readonly frontMatter: MarkdownExtensionRange | undefined;
  readonly math: readonly { from: number; to: number }[];
  readonly definitions: readonly NoteDefinition[];
  readonly references: readonly NoteSpan[];
}
const indexes = new WeakMap<
  Text,
  Map<MarkdownProfile, MarkdownFootnoteIndex>
>();
function noteScope(node: Node): Node {
  while (node.parent && !["ListItem", "Blockquote"].includes(node.name))
    node = node.parent;
  return node;
}

/** Shared source index for explicit note commands; selection-only moves reuse it. */
export function readMarkdownFootnotes(
  state: EditorState,
): MarkdownFootnoteIndex | null {
  const profile = state.facet(editingMarkdownProfile);
  if (!profile.features.footnotes) return null;
  const tree = ensureSyntaxTree(state, state.doc.length, 50);
  if (!tree) return null;
  const profiles =
    indexes.get(state.doc) ?? new Map<MarkdownProfile, MarkdownFootnoteIndex>();
  indexes.set(state.doc, profiles);
  const cached = profiles.get(profile);
  if (cached?.tree === tree) return cached;
  const raw = state.doc.toString();
  const frontMatter = collectMarkdownExtensionRanges(raw, profile).find(
    (range) => range.kind === "front-matter",
  );
  const math = protectedMathRanges(state, 0, state.doc.length, tree);
  const allowed = (at: number, definition = false) => {
    if (frontMatter && at >= frontMatter.from && at < frontMatter.to)
      return false;
    if (math.some((range) => at > range.from && at < range.to)) return false;
    if (!definition && footnoteMarkerAt(state, at, tree)?.kind !== "reference")
      return false;
    for (
      let node: Node | null = tree.resolve(at, 1);
      node;
      node = node.parent
    ) {
      if (
        [...rawBlocks, "InlineCode", "Image", "Autolink", "HTMLTag"].includes(
          node.name,
        )
      )
        return false;
    }
    return true;
  };
  const definitions: NoteDefinition[] = [];
  const references: NoteSpan[] = [];
  const scopes = [tree.topNode];
  tree.iterate({
    enter(part) {
      if (["ListItem", "Blockquote"].includes(part.name))
        scopes.push(part.node);
    },
  });
  for (const scope of scopes) {
    if (!state.doc.sliceString(scope.from, scope.to).includes("[^")) continue;
    const local = readContainerSource(state, tree, scope.from, scope.to, scope);
    const scopedProfile = {
      ...profile,
      features: {
        ...profile.features,
        frontMatter: scope.name === "Document" && profile.features.frontMatter,
      },
    };
    for (const range of collectMarkdownExtensionRanges(
      local.source,
      scopedProfile,
    )) {
      if (!range.identifier || !range.kind.startsWith("footnote-")) continue;
      const from = local.position(range.from),
        to = local.position(range.to);
      const probe = from + (/^ */u.exec(range.source)?.[0].length ?? 0);
      const actualScope = noteScope(tree.resolve(probe, 1));
      if (
        actualScope.name !== scope.name ||
        actualScope.from !== scope.from ||
        actualScope.to !== scope.to ||
        !allowed(probe, range.kind === "footnote-definition")
      )
        continue;
      if (range.kind === "footnote-reference")
        references.push({ from, to, identifier: range.identifier });
      else {
        let node = tree.resolve(probe, 1);
        while (
          node.parent &&
          !["Document", "ListItem", "Blockquote"].includes(node.parent.name)
        )
          node = node.parent;
        definitions.push({
          from,
          to,
          identifier: range.identifier,
          content: range.content ?? "",
          source: state.doc.sliceString(from, to),
          opening: /^ {0,3}\[\^[^\]\s]+\]:[ \t]*/u.exec(range.source)![0],
          continuation: containerBreakText(state, node, "line")?.slice(1) ?? "",
        });
      }
    }
  }
  definitions.sort((a, b) => a.from - b.from);
  references.sort((a, b) => a.from - b.from);
  const index = { tree, raw, frontMatter, math, definitions, references };
  profiles.set(profile, index);
  return index;
}

/** Prepare a source-backed note target; neither opening nor cancelling edits text. */
export function prepareMarkdownFootnote(
  state: EditorState,
  intent: "default" | "reference" = "default",
): MarkdownFootnoteTarget | null {
  const index = readMarkdownFootnotes(state);
  if (!index) return null;
  const { tree, raw, frontMatter, math, definitions, references } = index;
  const selection = state.selection;
  const range = selection.main;
  const selectedReference =
    references.find((item) => range.from >= item.from && range.to <= item.to) ??
    null;
  const currentDefinition =
    definitions.find(
      (item) => range.head >= item.from && range.head <= item.to,
    ) ?? null;
  if (
    intent === "reference" &&
    (definitions.some((item) => range.to >= item.from && range.to <= item.to) ||
      references.some((item) => range.to > item.from && range.to < item.to))
  )
    return null;
  const reference = intent === "default" ? selectedReference : null;
  const existingIdentifier =
    intent === "default"
      ? (reference?.identifier ?? currentDefinition?.identifier)
      : undefined;
  let identifier = existingIdentifier;
  if (!identifier) {
    const used = new Set(
      [...raw.matchAll(/\[\^([^\]\s]+)\]/gu)].map((match) => key(match[1]!)),
    );
    let next = 1;
    while (used.has(String(next))) next++;
    identifier = String(next);
  }
  const matchingDefinitions = definitions.filter(
    (item) => key(item.identifier) === key(identifier),
  );
  const definition = matchingDefinitions[0] ?? null;
  let insertAt = range.to;
  if (!existingIdentifier) {
    // Inserting after a selection preserves all selected prose and Markdown.
    if (
      literalBlockAt(state, insertAt, -1) ||
      math.some((item) => insertAt > item.from && insertAt < item.to)
    )
      return null;
    const node = tree.resolve(
      insertAt,
      insertAt === state.doc.lineAt(insertAt).from ? 1 : -1,
    );
    let prose = false;
    for (let parent: Node | null = node; parent; parent = parent.parent) {
      if (
        [
          ...rawBlocks,
          "InlineCode",
          "Image",
          "Autolink",
          "HTMLTag",
          "LinkReference",
        ].includes(parent.name) &&
        insertAt > parent.from &&
        insertAt < parent.to
      )
        return null;
      if (
        parent.name === "Link" &&
        insertAt > parent.from &&
        insertAt < parent.to
      )
        return null;
      if (
        ["Paragraph", "Task", "TableCell"].includes(parent.name) ||
        /^(?:ATXHeading[1-6]|SetextHeading[12])$/u.test(parent.name)
      ) {
        prose = true;
        if (parent.name.startsWith("ATXHeading")) {
          const closing = parent.getChildren("HeaderMark").at(-1);
          if (
            closing &&
            closing.from > parent.from &&
            insertAt >= closing.from
          ) {
            insertAt = closing.from;
            while (
              insertAt > parent.from &&
              /[ \t]/u.test(state.doc.sliceString(insertAt - 1, insertAt))
            )
              insertAt--;
          }
        }
      }
    }
    const line = state.doc.lineAt(insertAt);
    const emptyContainer = prosePasteContext(state, insertAt, -1);
    if (
      (!prose && line.text.trim() !== "" && !emptyContainer) ||
      insertAt < lineContentStart(state, line, tree)
    )
      return null;
    if (
      frontMatter &&
      insertAt >= frontMatter.from &&
      insertAt <= frontMatter.to
    )
      return null;
    // Block HTML is unsafe even exactly at its line end (it may be unclosed).
    if (rawBlocks.includes(node.name)) return null;
  }
  let block = tree.resolve(
    insertAt,
    insertAt === state.doc.lineAt(insertAt).from ? 1 : -1,
  );
  while (block.parent && block.parent.name !== "Document") block = block.parent;
  const definitionAt =
    block.name === "Document"
      ? state.doc.lineAt(insertAt).to
      : state.doc.lineAt(block.to).to;
  const reusable = new Map<
    string,
    Pick<NoteDefinition, "identifier" | "content">
  >();
  if (!existingIdentifier) {
    for (const { identifier, content } of definitions) {
      const normalized = key(identifier);
      if (!reusable.has(normalized))
        reusable.set(normalized, { identifier, content });
    }
  }
  return {
    identifier,
    content: definition?.content ?? "",
    existing: existingIdentifier !== undefined,
    references: references.filter(
      (item) => key(item.identifier) === key(identifier),
    ).length,
    duplicateDefinitions: matchingDefinitions.length,
    definition,
    reference,
    reusableDefinitions: [...reusable.values()],
    document: state.doc,
    selection,
    insertAt,
    definitionAt,
  };
}

/** Insert another reference to the first effective definition, without editing it. */
export function createMarkdownFootnoteReferenceEdit(
  state: EditorState,
  target: MarkdownFootnoteTarget,
  identifier: string,
): TransactionSpec | null {
  if (state.readOnly || target.existing || !target.document.eq(state.doc))
    return null;
  const canonical = key(identifier);
  const index = readMarkdownFootnotes(state);
  const note = index?.definitions.find(
    (definition) => key(definition.identifier) === canonical,
  );
  if (
    !note ||
    !index ||
    index.definitions.some(
      (item) => target.insertAt >= item.from && target.insertAt <= item.to,
    )
  )
    return null;
  const from = target.insertAt;
  const marker = `[^${note.identifier}]`;
  const changes = state.changes({ from, insert: marker });
  const draft = state.update({ changes, filter: false }).state;
  const to = from + marker.length;
  const tree = ensureSyntaxTree(draft, Math.min(draft.doc.length, to + 1), 50);
  const inserted = tree ? footnoteMarkerAt(draft, from + 1, tree) : null;
  if (
    inserted?.kind !== "reference" ||
    inserted.from !== from ||
    inserted.to !== to
  )
    return null;
  return {
    changes,
    selection: EditorSelection.single(to),
    annotations: isolateHistory.of("full"),
    effects: recordLiteralSelection.of(),
    scrollIntoView: true,
    userEvent: "input.footnote.reference",
  };
}

/** One local, undoable edit, keeping original source and a writing caret by the reference. */
export function createMarkdownFootnoteEdit(
  state: EditorState,
  target: MarkdownFootnoteTarget,
  value: string,
): TransactionSpec | null {
  const content = value.replace(/\r\n?/gu, "\n");
  if (state.readOnly || !content.trim() || !target.document.eq(state.doc))
    return null;
  const definition = target.definition;
  if (definition && content === target.content)
    return { selection: target.selection, scrollIntoView: true };
  const lines = content.split("\n");
  const body =
    (definition?.opening ?? `[^${target.identifier}]: `) +
    lines[0]! +
    lines
      .slice(1)
      .map((line) => "\n" + (definition?.continuation ?? "") + "    " + line)
      .join("");
  let changes: ChangeSet;
  let selection: EditorSelection;
  if (definition) {
    changes = state.changes({
      from: definition.from,
      to: definition.to,
      insert: body.replaceAll("\n", state.lineBreak),
    });
    selection = target.reference
      ? EditorSelection.single(changes.mapPos(target.reference.to, 1))
      : target.selection.map(changes);
  } else {
    const marker = target.reference ? "" : `[^${target.identifier}]`;
    const position = target.definitionAt;
    const trailing =
      state.doc
        .sliceString(Math.max(0, position - 2), position)
        .match(/\n*$/u)?.[0].length ?? 0;
    const before = "\n".repeat(
      marker && position === target.insertAt
        ? 2
        : position === 0
          ? 0
          : Math.max(0, 2 - trailing),
    );
    const after =
      position === state.doc.length ||
      state.doc.sliceString(position, position + 2) === "\n\n"
        ? ""
        : "\n";
    const note = before + body + after;
    changes = state.changes(
      position === target.insertAt
        ? {
            from: position,
            insert: (marker + note).replaceAll("\n", state.lineBreak),
          }
        : [
            { from: target.insertAt, insert: marker },
            { from: position, insert: note.replaceAll("\n", state.lineBreak) },
          ],
    );
    selection = EditorSelection.single(
      target.reference?.to ?? target.insertAt + marker.length,
    );
  }
  return {
    changes,
    selection,
    annotations: isolateHistory.of("full"),
    effects: recordLiteralSelection.of(),
    scrollIntoView: true,
    userEvent: "input.footnote.edit",
  };
}
