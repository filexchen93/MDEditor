import {
  useEffect,
  useRef,
  type DialogHTMLAttributes,
  type RefObject,
} from "react";
import { isImeComposing } from "./keyboard-composition.js";

/** Preserve the draft while IME confirmation/dismissal reaches a native form. */
export function useDialogComposition(
  dialog: RefObject<HTMLDialogElement | null>,
  onClose: () => void,
): Pick<
  DialogHTMLAttributes<HTMLDialogElement>,
  | "onCompositionStartCapture"
  | "onCompositionEndCapture"
  | "onSubmitCapture"
  | "onCancel"
> {
  const composing = useRef(false);
  const imeAction = useRef(false);
  useEffect(() => {
    let timer: number | undefined;
    const reset = () => {
      imeAction.current = false;
      window.clearTimeout(timer);
      timer = undefined;
    };
    const inside = (event: Event) =>
      event.target instanceof Node && dialog.current?.contains(event.target);
    const keydown = (event: KeyboardEvent) => {
      if (!inside(event)) return;
      reset();
      imeAction.current =
        (event.key === "Enter" || event.key === "Escape") &&
        isImeComposing(event);
    };
    const keyup = (event: KeyboardEvent) => {
      if (!inside(event) || !imeAction.current) return;
      // Retain the guard through this key's default action, including when
      // compositionend preceded a processed (229) keydown.
      window.clearTimeout(timer);
      timer = window.setTimeout(reset, 0);
    };
    const pointerdown = (event: PointerEvent) => {
      if (inside(event)) reset();
    };
    // The app's capture listener stops processed keys before they reach React.
    // Observe on the same window without cancelling IME key/input events.
    window.addEventListener("keydown", keydown, true);
    window.addEventListener("keyup", keyup, true);
    window.addEventListener("pointerdown", pointerdown, true);
    return () => {
      window.removeEventListener("keydown", keydown, true);
      window.removeEventListener("keyup", keyup, true);
      window.removeEventListener("pointerdown", pointerdown, true);
      window.clearTimeout(timer);
    };
  }, [dialog]);
  return {
    onCompositionStartCapture: () => {
      composing.current = true;
    },
    onCompositionEndCapture: () => {
      composing.current = false;
    },
    onSubmitCapture: (event) => {
      if (!composing.current && !imeAction.current) return;
      event.preventDefault();
      event.stopPropagation();
    },
    onCancel: (event) => {
      if (composing.current || imeAction.current) event.preventDefault();
      else onClose();
    },
  };
}
