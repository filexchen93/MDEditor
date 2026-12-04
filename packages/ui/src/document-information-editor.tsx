import { useEffect, useRef, useState } from "react";
import type { MarkdownDocumentInformationTarget } from "@mdeditor/editor-core";
import type { DocumentInformationPatch } from "@mdeditor/markdown";
import { useDialogComposition } from "./dialog-composition.js";

const textFields = [
  "title",
  "subtitle",
  "date",
  "subject",
  "description",
] as const;
type TextField = (typeof textFields)[number] | "authors" | "keywords";

export function DocumentInformationEditor({
  target,
  disabled,
  onApply,
  onClose,
}: {
  readonly target: MarkdownDocumentInformationTarget;
  readonly disabled: boolean;
  readonly onApply: (patch: DocumentInformationPatch) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const composition = useDialogComposition(dialog, onClose);
  const information = target.source.information;
  const initial = {
    ...information,
    authors: information.authors.join("\n"),
    keywords: information.keywords.join("\n"),
  };
  const [draft, setDraft] = useState(initial);
  const sourceError =
    target.source.error ??
    (target.source.status === "disabled"
      ? "此文档未启用 YAML 文档信息。"
      : null);
  const [error, setError] = useState<string | null>(sourceError);
  const locked = disabled || sourceError !== null;
  useEffect(() => {
    dialog.current?.showModal();
    title.current?.focus();
  }, []);
  const set = (field: TextField, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setError(null);
  };
  const blocked = (field: TextField | "cover") =>
    locked || target.source.unsupported.includes(field);
  const unsupported = (field: TextField | "cover") =>
    target.source.unsupported.includes(field) ? (
      <small>
        此字段使用了复杂或过长的 YAML 值，请在源码中修改；其他字段仍可编辑。
      </small>
    ) : null;
  function apply() {
    const authors = draft.authors
      .split(/\r?\n/u)
      .map((value) => value.trim())
      .filter(Boolean);
    const keywords = draft.keywords
      .split(/\r?\n/u)
      .map((value) => value.trim())
      .filter(Boolean);
    if (authors.length > 32 || authors.some((value) => value.length > 256)) {
      setError("作者最多 32 位，每位最多 256 个字符。");
      return;
    }
    if (keywords.length > 32 || keywords.some((value) => value.length > 128)) {
      setError("关键词最多 32 项，每项最多 128 个字符。");
      return;
    }
    if (
      draft.cover &&
      ![draft.title, draft.subtitle, draft.authors, draft.date].some((value) =>
        value.trim(),
      )
    ) {
      setError("请至少填写一项标题、作者或日期信息，再开启封面。");
      title.current?.focus();
      return;
    }
    let patch: DocumentInformationPatch = {};
    for (const field of textFields)
      if (draft[field] !== initial[field])
        patch = { ...patch, [field]: draft[field] };
    if (draft.authors !== initial.authors) patch = { ...patch, authors };
    if (draft.keywords !== initial.keywords) patch = { ...patch, keywords };
    if (draft.cover !== initial.cover) patch = { ...patch, cover: draft.cover };
    setError(onApply(patch));
  }
  return (
    <dialog
      ref={dialog}
      className="writing-insertion document-information-editor"
      aria-labelledby="document-information-title"
      {...composition}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <div className="dialog-heading">
          <h2 id="document-information-title">文档信息</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <small id="document-information-help">
          信息保存在此 Markdown 文档的开头。其他字段和正文保持原样。
        </small>
        <p
          className="writing-insertion-error"
          id="document-information-error"
          role="alert"
        >
          {error ?? ""}
        </p>
        <label>
          <span>标题</span>
          <textarea
            ref={title}
            aria-label="文档标题"
            rows={2}
            maxLength={512}
            value={draft.title}
            disabled={blocked("title")}
            aria-describedby="document-information-help document-information-error"
            onChange={(event) => set("title", event.currentTarget.value)}
          />
          {unsupported("title")}
        </label>
        <label>
          <span>副标题</span>
          <input
            aria-label="文档副标题"
            maxLength={512}
            value={draft.subtitle}
            disabled={blocked("subtitle")}
            onChange={(event) => set("subtitle", event.currentTarget.value)}
          />
          {unsupported("subtitle")}
        </label>
        <label>
          <span>作者（每行一位）</span>
          <textarea
            aria-label="文档作者"
            rows={2}
            value={draft.authors}
            disabled={blocked("authors")}
            onChange={(event) => set("authors", event.currentTarget.value)}
          />
          {unsupported("authors")}
        </label>
        <label>
          <span>日期</span>
          <input
            aria-label="文档日期"
            placeholder="例如：2026-10-19"
            maxLength={128}
            value={draft.date}
            disabled={blocked("date")}
            onChange={(event) => set("date", event.currentTarget.value)}
          />
          {unsupported("date")}
        </label>
        <label className="document-information-cover">
          <input
            type="checkbox"
            checked={draft.cover}
            disabled={blocked("cover")}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setDraft((current) => ({
                ...current,
                cover: checked,
              }));
              setError(null);
            }}
          />
          <span>在正文前显示封面</span>
        </label>
        {unsupported("cover")}
        <small>
          预览、HTML 和图片显示封面信息；PDF、打印和 Word
          使用单独封面页。不填写的信息不显示。
        </small>
        <details className="document-information-more">
          <summary>更多信息</summary>
          <label>
            <span>主题</span>
            <input
              aria-label="文档主题"
              maxLength={512}
              value={draft.subject}
              disabled={blocked("subject")}
              onChange={(event) => set("subject", event.currentTarget.value)}
            />
            {unsupported("subject")}
          </label>
          <label>
            <span>摘要</span>
            <textarea
              aria-label="文档摘要"
              rows={3}
              maxLength={4096}
              value={draft.description}
              disabled={blocked("description")}
              onChange={(event) =>
                set("description", event.currentTarget.value)
              }
            />
            {unsupported("description")}
          </label>
          <label>
            <span>关键词（每行一项）</span>
            <textarea
              aria-label="文档关键词"
              rows={3}
              value={draft.keywords}
              disabled={blocked("keywords")}
              onChange={(event) => set("keywords", event.currentTarget.value)}
            />
            {unsupported("keywords")}
          </label>
        </details>
        <div className="writing-insertion-actions">
          <button type="submit" disabled={locked}>
            保存文档信息
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}
