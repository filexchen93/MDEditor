import { useEffect, useMemo, useRef, useState } from "react";
import { compareDocumentText, type DocumentDiffHunk } from "./document-diff.js";

export function DocumentConflict({
  name,
  current,
  disk,
  loading,
  busy,
  error,
  readOnly,
  onApplyHunk,
  onSaveMerge,
  onRefresh,
  onReload,
  onSaveCopy,
  onClose,
}: {
  readonly name: string;
  readonly current: string;
  readonly disk: string | null;
  readonly loading: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly readOnly: boolean;
  readonly onApplyHunk: (
    hunk: DocumentDiffHunk,
    expectedCurrent: string,
  ) => void;
  readonly onSaveMerge: () => void;
  readonly onRefresh: () => void;
  readonly onReload: () => void;
  readonly onSaveCopy: () => void;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [showDiff, setShowDiff] = useState(false);
  const diff = useMemo(
    () =>
      showDiff && disk !== null ? compareDocumentText(current, disk) : null,
    [showDiff, current, disk],
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="document-conflict"
      aria-labelledby="document-conflict-title"
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else onClose();
      }}
    >
      <h2 id="document-conflict-title">处理外部修改</h2>
      <p>“{name}”在磁盘上发生变化，当前编辑已保留。请选择如何继续。</p>
      {loading ? <p role="status">正在读取磁盘内容…</p> : null}
      {error ? (
        <p role="alert" className="document-conflict-error">
          {error}
        </p>
      ) : null}
      <div className="document-conflict-tools">
        <button
          type="button"
          disabled={loading || busy || disk === null}
          onClick={() => setShowDiff((value) => !value)}
        >
          {showDiff ? "收起差异" : "查看差异"}
        </button>
        <button type="button" disabled={loading || busy} onClick={onRefresh}>
          刷新磁盘内容
        </button>
      </div>
      {diff ? (
        <section className="document-diff" aria-label="当前编辑与磁盘内容差异">
          <p>
            {diff.identical
              ? "当前编辑与磁盘内容相同，但磁盘记录已变化。"
              : "− 当前编辑中的内容；+ 磁盘中的内容。可逐段采用磁盘内容，其余部分保留当前编辑。"}
          </p>
          {diff.simplified || diff.truncated ? (
            <p>
              文档较大，比较已简化或省略部分内容；重新载入和另存副本仍使用完整内容。
            </p>
          ) : null}
          <div
            className="document-diff-lines"
            role="region"
            aria-label="差异内容"
            tabIndex={0}
          >
            {diff.rows.map((row, index) => (
              <div key={index} data-kind={row.kind}>
                <span className="document-diff-number">
                  {row.currentLine ?? ""}
                </span>
                <span className="document-diff-number">
                  {row.diskLine ?? ""}
                </span>
                <span className="document-diff-marker">
                  {row.kind === "removed"
                    ? "−"
                    : row.kind === "added"
                      ? "+"
                      : ""}
                </span>
                <code>{row.text || " "}</code>
              </div>
            ))}
          </div>
          {diff.hunks.length > 0 ? (
            <ul className="document-diff-hunks" aria-label="逐段合并">
              {diff.hunks.map((hunk, index) => (
                <li key={`${hunk.from}:${hunk.to}`}>
                  <span>
                    差异 {index + 1}：当前第 {hunk.currentLine} 行，磁盘第{" "}
                    {hunk.diskLine} 行
                  </span>
                  <button
                    type="button"
                    disabled={readOnly || loading || busy}
                    onClick={() => onApplyHunk(hunk, current)}
                  >
                    采用磁盘片段 {index + 1}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {!diff.simplified && !diff.truncated ? (
            <div className="document-conflict-merge">
              <p>
                采用片段只修改当前编辑，可撤销。保存合并结果会用当前全文替换已比较的磁盘版本；未采用的差异保留当前内容。
              </p>
              <button
                type="button"
                disabled={readOnly || loading || busy || disk === null}
                onClick={onSaveMerge}
              >
                保存合并结果
              </button>
            </div>
          ) : null}
        </section>
      ) : null}
      <p className="document-conflict-help">
        重新载入会放弃当前未保存编辑并清空该文档的撤销记录；另存副本会保留编辑，原文件不受影响。
      </p>
      <div className="document-conflict-actions">
        <button
          type="button"
          disabled={busy || loading || disk === null}
          onClick={onReload}
        >
          重新载入磁盘版本
        </button>
        <button type="button" disabled={busy} onClick={onSaveCopy}>
          保留编辑并另存副本
        </button>
        <button type="button" disabled={busy} onClick={onClose}>
          暂不处理
        </button>
      </div>
    </dialog>
  );
}
