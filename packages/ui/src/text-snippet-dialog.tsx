import { useEffect, useId, useRef, useState } from "react";
import { useDialogComposition } from "./dialog-composition.js";
import { textSnippetLimits, type TextSnippet } from "./text-snippets.js";

type Draft = Pick<TextSnippet, "name" | "text">;

export function TextSnippetDialog({
  snippets,
  selection,
  disabled,
  onChange,
  onInsert,
  onClose,
}: {
  readonly snippets: readonly TextSnippet[];
  readonly selection: string;
  readonly disabled: boolean;
  readonly onChange: (
    previous: TextSnippet | null,
    draft: Draft | null,
  ) => TextSnippet | null | string;
  readonly onInsert: (snippet: TextSnippet) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const composition = useDialogComposition(dialog, onClose);
  const [base, setBase] = useState(() =>
    selection.trim() ? null : (snippets[0] ?? null),
  );
  const [draft, setDraft] = useState<Draft>(
    () => base ?? { name: "", text: selection },
  );
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const dirty =
    draft.name !== (base?.name ?? "") || draft.text !== (base?.text ?? "");
  const initialFocus = useRef(base ? picker : nameInput);

  useEffect(() => {
    dialog.current?.showModal();
    initialFocus.current.current?.focus();
  }, []);

  function edit(snippet: TextSnippet | null, content = "") {
    setBase(snippet);
    setDraft(snippet ?? { name: "", text: content });
    setError(null);
    setStatus("");
    setConfirmRemove(false);
  }

  function updateDraft(next: Draft) {
    setDraft(next);
    setError(null);
    setStatus("");
    setConfirmRemove(false);
  }

  return (
    <dialog
      ref={dialog}
      className="writing-insertion text-snippet-dialog"
      aria-labelledby={titleId}
      {...composition}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled || !dirty || confirmRemove) return;
          const saved = onChange(base, draft);
          if (typeof saved === "string") {
            setError(saved);
            return;
          }
          if (saved) {
            edit(saved);
            setStatus("片段已保存。");
          }
        }}
      >
        <div className="dialog-heading">
          <h2 id={titleId}>文本片段</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <label>
          已保存的片段
          <select
            ref={picker}
            value={base?.id ?? ""}
            onChange={(event) => {
              const snippet =
                snippets.find(({ id }) => id === event.currentTarget.value) ??
                null;
              edit(snippet, selection);
              if (!snippet) nameInput.current?.focus();
            }}
          >
            <option value="">新建片段</option>
            {snippets.map((snippet) => (
              <option key={snippet.id} value={snippet.id}>
                {snippet.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          片段名称
          <input
            ref={nameInput}
            value={draft.name}
            maxLength={textSnippetLimits.name}
            onChange={(event) =>
              updateDraft({ ...draft, name: event.currentTarget.value })
            }
          />
        </label>
        <label>
          Markdown 内容
          <textarea
            rows={8}
            spellCheck={false}
            maxLength={textSnippetLimits.text}
            value={draft.text}
            onChange={(event) =>
              updateDraft({ ...draft, text: event.currentTarget.value })
            }
          />
        </label>
        {error ? (
          <p role="alert" className="writing-insertion-error">
            {error}
          </p>
        ) : null}
        {status ? <p role="status">{status}</p> : null}
        <div className="writing-insertion-actions">
          {base ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                if (!confirmRemove) {
                  setConfirmRemove(true);
                  setError(null);
                  setStatus(`将删除片段“${base.name}”。`);
                  return;
                }
                const result = onChange(base, null);
                if (typeof result === "string") {
                  setError(result);
                  setStatus("");
                  setConfirmRemove(false);
                  return;
                }
                edit(null, selection);
                setStatus("片段已删除。");
                picker.current?.focus();
              }}
            >
              {confirmRemove ? "确认删除" : "删除片段"}
            </button>
          ) : null}
          {confirmRemove ? (
            <button
              type="button"
              onClick={() => {
                setConfirmRemove(false);
                setStatus("");
              }}
            >
              取消删除
            </button>
          ) : null}
          <button type="submit" disabled={disabled || !dirty || confirmRemove}>
            保存片段
          </button>
          <button
            type="button"
            disabled={disabled || !base || dirty || confirmRemove}
            onClick={() => {
              if (!base) return;
              dialog.current?.close();
              const problem = onInsert(base);
              if (problem) {
                dialog.current?.showModal();
                setError(problem);
              }
            }}
          >
            插入片段
          </button>
        </div>
      </form>
    </dialog>
  );
}
