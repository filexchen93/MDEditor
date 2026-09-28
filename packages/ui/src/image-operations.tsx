import { useEffect, useRef, useState } from "react";
import type { MarkdownImageTarget } from "@mdeditor/editor-core";

export function ImageOperations({
  target,
  readOnly,
  canImport,
  canReveal,
  busy,
  onApply,
  onReplace,
  onReveal,
  onSource,
  onClose,
}: {
  readonly target: MarkdownImageTarget;
  readonly readOnly: boolean;
  readonly canImport: boolean;
  readonly canReveal: boolean;
  readonly busy: boolean;
  readonly onApply: (alt: string, source?: string) => void;
  readonly onReplace: () => void;
  readonly onReveal: () => void;
  readonly onSource: () => void;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [alt, setAlt] = useState(target.alt);
  const [source, setSource] = useState(target.source ?? "");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="image-operations"
      aria-labelledby="image-operations-title"
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else onClose();
      }}
    >
      <div className="dialog-heading">
        <h2 id="image-operations-title">图片操作</h2>
        <button type="button" disabled={busy} onClick={onClose}>
          关闭
        </button>
      </div>
      <label>
        <span>图片描述</span>
        <input
          aria-label="图片描述"
          value={alt}
          disabled={readOnly || busy}
          onChange={(event) => setAlt(event.currentTarget.value)}
        />
      </label>
      <label>
        <span>图片地址</span>
        <input
          aria-label="图片地址"
          value={source}
          disabled={readOnly || busy}
          placeholder={
            target.source === null ? "引用式图片：留空可保留原引用" : undefined
          }
          onChange={(event) => setSource(event.currentTarget.value)}
        />
      </label>
      <div className="image-operation-actions">
        <button
          type="button"
          disabled={readOnly || busy}
          onClick={() =>
            onApply(alt, source !== (target.source ?? "") ? source : undefined)
          }
        >
          应用修改
        </button>
        <button
          type="button"
          disabled={!canImport || readOnly || busy}
          onClick={onReplace}
        >
          选择替换图片…
        </button>
        <button type="button" disabled={!canReveal || busy} onClick={onReveal}>
          在文件夹中显示
        </button>
        <button type="button" disabled={busy} onClick={onSource}>
          定位图片源码
        </button>
      </div>
      <small>
        修改可撤销。替换会导入新文件并更新此处引用，原图片文件会保留。
      </small>
    </dialog>
  );
}
