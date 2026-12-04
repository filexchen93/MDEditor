import {
  StateEffect,
  StateField,
  type EditorSelection,
  type EditorState,
} from "@codemirror/state";
import { ViewPlugin, type EditorView } from "@codemirror/view";

const setPointerSelection = StateEffect.define<boolean>();
const pointerSelection = StateField.define<EditorSelection | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setPointerSelection))
        return effect.value
          ? (value ?? transaction.startState.selection)
          : null;
    }
    if (
      transaction.docChanged ||
      transaction.reconfigured ||
      (transaction.selection && !transaction.isUserEvent("select.pointer"))
    )
      return null;
    return value;
  },
});

export function selectionForRendering(state: EditorState): EditorSelection {
  return state.field(pointerSelection, false) ?? state.selection;
}

class PointerSelectionRendering {
  private gesture: AbortController | null = null;
  private frame = 0;
  private readonly window: Window | null;

  constructor(private readonly view: EditorView) {
    this.window = view.dom.ownerDocument.defaultView;
  }

  start(event: PointerEvent) {
    const window = this.window;
    if (
      !window ||
      !event.isPrimary ||
      event.button !== 0 ||
      event.pointerType === "touch" ||
      this.view.composing ||
      !(event.target instanceof Element)
    )
      return;
    const control = event.target.closest(
      'input, textarea, button, [contenteditable="false"]',
    );
    if (control && control !== this.view.contentDOM) return;

    this.destroy();
    this.gesture = new AbortController();
    const document = this.view.dom.ownerDocument;
    const options = { signal: this.gesture.signal, capture: true };
    this.view.dispatch({ effects: setPointerSelection.of(true) });
    const finishAfterClick = () => {
      // CodeMirror still needs the same geometry for its mouseup and click.
      if (!this.frame) this.frame = window.requestAnimationFrame(this.finish);
    };
    const released = (next: PointerEvent) => {
      if (next.pointerId === event.pointerId) finishAfterClick();
    };
    document.addEventListener("pointerup", released, options);
    document.addEventListener("pointercancel", released, options);
    document.addEventListener(
      "pointermove",
      (next) => {
        if (next.pointerId === event.pointerId && !(next.buttons & 1))
          finishAfterClick();
      },
      options,
    );
    document.addEventListener("dragstart", finishAfterClick, options);
    window.addEventListener("blur", this.finish, options);
  }

  private finish = () => {
    this.destroy();
    if (this.view.state.field(pointerSelection, false))
      this.view.dispatch({ effects: setPointerSelection.of(false) });
  };

  destroy() {
    this.gesture?.abort();
    this.gesture = null;
    if (this.frame) this.window?.cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
}

export const pointerSelectionRendering = [
  pointerSelection,
  ViewPlugin.fromClass(PointerSelectionRendering, {
    eventObservers: {
      pointerdown(event) {
        this.start(event);
      },
    },
  }),
];
