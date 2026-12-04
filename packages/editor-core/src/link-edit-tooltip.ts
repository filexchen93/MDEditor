import { StateEffect, StateField } from "@codemirror/state";
import { EditorView, showTooltip, type Tooltip } from "@codemirror/view";
import { typingStyleState } from "./typing-style.js";

const updateTooltip = StateEffect.define<Tooltip | null>();

const currentTooltip = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(updateTooltip)) return effect.value;
    }
    const typing = transaction.state.field(typingStyleState, false);
    return transaction.docChanged ||
      transaction.selection ||
      transaction.reconfigured ||
      typing?.composing ||
      typing?.ending
      ? null
      : value;
  },
  provide: (field) => showTooltip.from(field),
});

export const linkEditTooltip = [
  currentTooltip,
  EditorView.focusChangeEffect.of((state, focusing) =>
    !focusing && state.field(currentTooltip) ? updateTooltip.of(null) : null,
  ),
];

export function dismissLinkEditTooltip(view: EditorView) {
  if (view.state.field(currentTooltip, false))
    view.dispatch({ effects: updateTooltip.of(null) });
}

export function showLinkEditTooltip(
  view: EditorView,
  position: number,
  edit: () => void,
) {
  const tooltip: Tooltip = {
    pos: position,
    create() {
      const dom = view.dom.ownerDocument.createElement("div");
      dom.className = "cm-link-edit-tooltip";
      const button = dom.ownerDocument.createElement("button");
      button.type = "button";
      button.textContent = "编辑链接…";
      // Ctrl/Command+K and the context menu provide the same keyboard action.
      button.tabIndex = -1;
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => {
        if (view.state.field(currentTooltip) !== tooltip || view.composing)
          return;
        dismissLinkEditTooltip(view);
        edit();
      });
      dom.append(button);
      return { dom, offset: { x: 0, y: 4 } };
    },
  };
  view.dispatch({ effects: updateTooltip.of(tooltip) });
}
