import { useEffect, useId, useRef, useState } from "react";
import type {
  SourceLineColumn,
  SourceLineColumnContext,
} from "@mdeditor/editor-core";
import { useDialogComposition } from "./dialog-composition.js";

export function GoToLine({
  initial,
  resolve,
  onJump,
  onClose,
}: {
  readonly initial: SourceLineColumnContext;
  readonly resolve: (location: SourceLineColumn) => string | number;
  readonly onJump: (position: number) => void;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [value, setValue] = useState(`${initial.line}:${initial.column}`);
  const [error, setError] = useState<string | null>(null);

  function dismiss() {
    dialog.current?.close();
    onClose();
  }

  const composition = useDialogComposition(dialog, dismiss);
  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    input.current?.focus();
    input.current?.select();
  }, []);

  function jump() {
    const match = /^([+-])?(\d+)?(?:\s*:\s*(\d+))?(%)?$/u.exec(
      value.normalize("NFKC").trim(),
    );
    const [, sign, digits, columnDigits, percent] = match ?? [];
    const number = Number(digits ?? initial.line);
    const column = Number(columnDigits ?? "1");
    if (
      !match ||
      (!digits && (!columnDigits || sign || percent)) ||
      !Number.isSafeInteger(number) ||
      !Number.isSafeInteger(column) ||
      (!sign && !percent && number < 1) ||
      column < 1
    ) {
      setError("请输入正整数行号，可在冒号后填写列号。");
      input.current?.focus();
      return;
    }
    let line = number;
    if (sign || percent) {
      const offset = percent ? (number / 100) * initial.lineCount : number;
      const destination =
        sign === "+"
          ? initial.line + offset
          : sign === "-"
            ? initial.line - offset
            : offset;
      line = Math.max(1, Math.min(initial.lineCount, Math.round(destination)));
    }
    const result = resolve({ line, column });
    if (typeof result === "string") {
      setError(result);
      input.current?.focus();
      return;
    }
    dialog.current?.close();
    onJump(result);
  }

  return (
    <dialog
      ref={dialog}
      className="writing-insertion"
      aria-labelledby={`${id}-title`}
      {...composition}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          jump();
        }}
      >
        <div className="dialog-heading">
          <h2 id={`${id}-title`}>跳转到行</h2>
          <button type="button" onClick={dismiss}>
            取消
          </button>
        </div>
        <label>
          <span>行或行:列</span>
          <input
            ref={input}
            type="text"
            value={value}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={`${id}-help${error === null ? "" : ` ${id}-error`}`}
            aria-invalid={error !== null}
            onChange={(event) => {
              setValue(event.currentTarget.value);
              setError(null);
            }}
          />
        </label>
        <small id={`${id}-help`}>
          例如 12、12:4、+5 或 50%。行和列均从 1 开始，列按 UTF-16 计数。
        </small>
        {error !== null ? (
          <p
            id={`${id}-error`}
            className="writing-insertion-error"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <button type="submit">跳转</button>
      </form>
    </dialog>
  );
}
