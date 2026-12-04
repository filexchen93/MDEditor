import { isolateHistory } from "@codemirror/commands";
import {
  Text,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import {
  createDocumentInformationEdits,
  readDocumentInformation,
  type DocumentInformationPatch,
  type DocumentInformationSource,
  type MarkdownProfile,
} from "@mdeditor/markdown";
import { editingMarkdownProfile } from "./editing-context.js";
import { recordLiteralSelection } from "./selection-history.js";
import { typingStyleState } from "./typing-style.js";

export interface MarkdownDocumentInformationTarget {
  readonly document: Text;
  readonly profile: MarkdownProfile;
  readonly source: DocumentInformationSource;
}
export function prepareMarkdownDocumentInformation(
  state: EditorState,
): MarkdownDocumentInformationTarget {
  const profile = state.facet(editingMarkdownProfile);
  return {
    document: state.doc,
    profile,
    source: readDocumentInformation(state.doc.toString(), profile),
  };
}
export function createMarkdownDocumentInformationEdit(
  state: EditorState,
  target: MarkdownDocumentInformationTarget,
  patch: DocumentInformationPatch,
): {
  readonly transaction: TransactionSpec | null;
  readonly error: string | null;
} {
  const fail = (error: string) => ({ transaction: null, error });
  if (state.readOnly) return fail("文档为只读，不能修改文档信息。");
  if (state.field(typingStyleState, false)?.composing)
    return fail("请先完成当前输入，再修改文档信息。");
  if (
    state.doc !== target.document ||
    state.facet(editingMarkdownProfile) !== target.profile
  )
    return fail("文档已变化，请关闭后重新打开文档信息。");
  const result = createDocumentInformationEdits(
    state.doc.toString(),
    patch,
    target.profile,
  );
  if (result.error) return fail(result.error);
  if (!result.changes.length) return { transaction: null, error: null };
  return {
    transaction: {
      changes: result.changes.map(({ insert, ...change }) => ({
        ...change,
        insert: Text.of(insert.split("\n")),
      })),
      effects: recordLiteralSelection.of(),
      annotations: isolateHistory.of("full"),
      userEvent: "input.documentInformation",
    },
    error: null,
  };
}
