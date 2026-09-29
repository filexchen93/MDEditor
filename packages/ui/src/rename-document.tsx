import { useEffect, useRef, useState } from "react";

import { renamedDocumentName } from "./rename-document-model.js";

export function RenameDocument({
  name,
  path,
  busy,
  error,
  onRename,
  onClose,
}: {
  readonly name: string;
  readonly path: string;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onRename: (name: string) => void;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(name);
  let validation: string | null = null;
  let newName = "";
  try {
    newName = renamedDocumentName(name, value);
  } catch (problem) {
    validation = problem instanceof Error ? problem.message : String(problem);
  }
  useEffect(() => {
    dialog.current?.showModal();
    field.current?.focus();
    field.current?.setSelectionRange(
      0,
      Math.max(0, name.lastIndexOf(".")) || name.length,
    );
  }, [name]);
  return (
    <dialog
      ref={dialog}
      className="rename-document"
      aria-labelledby="rename-document-title"
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && validation === null && newName !== name)
            onRename(newName);
        }}
      >
        <div className="dialog-heading">
          <h2 id="rename-document-title">重命名文件</h2>
        </div>
        <p className="rename-document-path" title={path}>
          {path}
        </p>
        <label>
          <span>新文件名</span>
          <input
            ref={field}
            value={value}
            disabled={busy}
            aria-describedby="rename-document-help rename-document-error"
            aria-invalid={validation !== null}
            onChange={(event) => setValue(event.currentTarget.value)}
          />
        </label>
        <small id="rename-document-help">
          文件保留在当前文件夹中；未填写扩展名时沿用原扩展名。未保存的编辑会保留。
        </small>
        <p
          id="rename-document-error"
          className="rename-document-error"
          role="alert"
        >
          {validation ?? error}
        </p>
        <div className="rename-document-actions">
          <button
            type="submit"
            disabled={busy || validation !== null || newName === name}
          >
            {busy ? "正在重命名…" : "重命名"}
          </button>
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}
