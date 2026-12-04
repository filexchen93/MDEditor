import {
  MapMode,
  StateEffect,
  StateField,
  type EditorState,
} from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";

export interface DocumentSearchRange {
  readonly from: number;
  readonly to: number;
}

export type DocumentSearchScope = DocumentSearchRange | "invalid" | null;

export const setDocumentSearchScope = StateEffect.define<DocumentSearchScope>();
const scopeMark = Decoration.mark({ class: "cm-document-search-scope" });

export const documentSearchScope = StateField.define<DocumentSearchScope>({
  create: () => null,
  update(scope, transaction) {
    for (const effect of transaction.effects)
      if (effect.is(setDocumentSearchScope)) return effect.value;
    if (!scope || scope === "invalid" || !transaction.docChanged) return scope;
    const from = transaction.changes.mapPos(scope.from, -1, MapMode.TrackDel);
    const to = transaction.changes.mapPos(scope.to, 1, MapMode.TrackDel);
    return from === null || to === null ? "invalid" : { from, to };
  },
  provide: (field) =>
    EditorView.decorations.from(field, (scope) =>
      scope && scope !== "invalid" && scope.from < scope.to
        ? Decoration.set([scopeMark.range(scope.from, scope.to)])
        : Decoration.none,
    ),
});

export function searchScopeContains(
  scope: DocumentSearchScope,
  from: number,
  to: number,
): boolean {
  return (
    scope === null ||
    (scope !== "invalid" &&
      scope.from <= from &&
      from < scope.to &&
      to <= scope.to)
  );
}

export function documentSearchScopeTest(
  _match: string,
  state: EditorState,
  from: number,
  to: number,
): boolean {
  return searchScopeContains(state.field(documentSearchScope), from, to);
}
