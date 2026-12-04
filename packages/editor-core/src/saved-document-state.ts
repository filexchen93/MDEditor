import {
  StateEffect,
  StateField,
  Text,
  type EditorState,
  type Extension,
} from "@codemirror/state";

const savedText = Symbol("source document save point");
/** An immutable canonical-text snapshot, portable across a document's editor remount. */
export interface SourceEditorSavePoint {
  readonly [savedText]: Text;
}
export const recordSourceSavePoint =
  StateEffect.define<SourceEditorSavePoint>();
interface SavedDocumentState {
  readonly document: Text | null;
  readonly atSavePoint: boolean;
}
export const savedDocumentState = StateField.define<SavedDocumentState>({
  create: (state) => ({ document: state.doc, atSavePoint: true }),
  update(value, transaction) {
    let document = value.document;
    for (const effect of transaction.effects) {
      if (effect.is(recordSourceSavePoint)) document = effect.value[savedText];
    }
    if (!transaction.docChanged && document === value.document) return value;
    return {
      document,
      atSavePoint: document !== null && transaction.newDoc.eq(document),
    };
  },
});
export function createSavedDocumentState(initiallyDirty = false): Extension {
  return savedDocumentState.init((state) => ({
    document: initiallyDirty ? null : state.doc,
    atSavePoint: !initiallyDirty,
  }));
}
export function captureSourceSavePoint(
  state: EditorState,
): SourceEditorSavePoint {
  return { [savedText]: state.doc };
}
/** Used only when an unmounted document was saved while an editor was being mounted. */
export function createSourceSavePoint(text: string): SourceEditorSavePoint {
  return { [savedText]: Text.of(text.split(/\r\n?|\n/u)) };
}
export function getSourceSavePointStatus(
  state: EditorState,
): boolean | undefined {
  return state.field(savedDocumentState, false)?.atSavePoint;
}
