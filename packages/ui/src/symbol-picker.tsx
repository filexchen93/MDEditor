import { useEffect, useId, useRef, useState } from "react";
import { findWritingSymbols } from "@mdeditor/editor-core";
import { useDialogComposition } from "./dialog-composition.js";

export function SymbolPicker({
  disabled,
  onInsert,
  onClose,
}: {
  readonly disabled: boolean;
  readonly onInsert: (text: string) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const heading = useId();
  const composition = useDialogComposition(dialog, onClose);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const results = findWritingSymbols(query);

  useEffect(() => {
    dialog.current?.showModal();
    search.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="writing-insertion symbol-picker"
      aria-labelledby={heading}
      {...composition}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const button = event.nativeEvent.submitter;
          const text =
            button instanceof HTMLButtonElement
              ? button.value
              : results[0]?.text;
          if (disabled || !text) return;
          dialog.current?.close();
          const problem = onInsert(text);
          if (problem) {
            dialog.current?.showModal();
            search.current?.focus();
            setError(problem);
          }
        }}
      >
        <div className="dialog-heading">
          <h2 id={heading}>表情与符号</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <label>
          搜索表情或符号
          <input
            ref={search}
            type="text"
            role="searchbox"
            value={query}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setError(null);
            }}
          />
        </label>
        {error ? (
          <p role="alert" className="writing-insertion-error">
            {error}
          </p>
        ) : null}
        {results.length ? (
          <div
            className="symbol-results"
            role="group"
            aria-label="可插入的字符"
          >
            {results.map(({ text, name, alias, emoji }) => (
              <button
                key={alias}
                type="submit"
                value={text}
                aria-label={`插入${name}`}
                disabled={disabled}
              >
                <span className="symbol-glyph" aria-hidden="true">
                  {text}
                </span>
                <span>
                  {name}
                  <small>{emoji ? `:${alias}:` : alias}</small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p role="status">没有匹配的表情或符号。</p>
        )}
      </form>
    </dialog>
  );
}
