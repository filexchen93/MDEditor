import { useEffect, useRef, useState } from "react";
import type { MarkdownImageTarget } from "@mdeditor/editor-core";
import {
  validImageWidth,
  type ImageAlignment,
  type ImagePresentation,
} from "@mdeditor/markdown";
import { useDialogComposition } from "./dialog-composition.js";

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
  readonly onApply: (
    alt: string,
    source?: string,
    scope?: "current" | "definition",
    presentation?: ImagePresentation,
  ) => void;
  readonly onReplace: () => void;
  readonly onReveal: () => void;
  readonly onSource: () => void;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const description = useRef<HTMLInputElement>(null);
  const composition = useDialogComposition(dialog, onClose);
  const [alt, setAlt] = useState(target.alt);
  const [source, setSource] = useState(target.source ?? "");
  const [scope, setScope] = useState<"current" | "definition">("current");
  const [width, setWidth] = useState(
    target.presentation.width?.replace("%", "") ?? "",
  );
  const [unit, setUnit] = useState(
    target.presentation.width?.endsWith("%") ? "%" : "px",
  );
  const [alignment, setAlignment] = useState<ImageAlignment>(
    target.presentation.alignment,
  );
  const imageWidth =
    width.trim() === "" ? null : `${width}${unit === "%" ? "%" : ""}`;
  const layoutChanged =
    imageWidth !== target.presentation.width ||
    alignment !== target.presentation.alignment;
  const widthValid = validImageWidth(imageWidth);
  useEffect(() => {
    dialog.current?.showModal();
    description.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="image-operations"
      aria-labelledby="image-operations-title"
      {...composition}
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else composition.onCancel?.(event);
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (readOnly || busy || !widthValid) return;
          onApply(
            alt,
            source !== (target.source ?? "") ? source : undefined,
            scope,
            { width: imageWidth, alignment },
          );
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
            ref={description}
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
              target.source === null
                ? "引用式图片：留空可保留原引用"
                : undefined
            }
            onChange={(event) => setSource(event.currentTarget.value)}
          />
        </label>
        {target.reference ? (
          <label>
            <span>地址修改范围</span>
            <select
              aria-label="地址修改范围"
              value={scope}
              disabled={readOnly || busy}
              onChange={(event) =>
                setScope(event.currentTarget.value as "current" | "definition")
              }
            >
              <option value="current">仅此处图片</option>
              <option
                value="definition"
                disabled={!target.reference.complete || layoutChanged}
              >
                共享定义 [{target.reference.label}]
              </option>
            </select>
            <small>
              {!target.reference.complete
                ? "全文解析尚未完成，共享修改暂不可用。已解析范围中："
                : ""}
              此定义由本文 {target.reference.images} 处图片、
              {target.reference.links} 处链接引用。
              {scope === "definition"
                ? "修改地址会影响这些引用；描述只修改当前图片。"
                : "修改地址仅将当前图片改为行内引用，其他引用保留。"}
            </small>
          </label>
        ) : null}
        <div className="image-size-controls">
          <label>
            <span>图片宽度</span>
            <input
              aria-label="图片宽度"
              inputMode="numeric"
              value={width}
              placeholder="原始尺寸"
              disabled={readOnly || busy}
              aria-invalid={!widthValid}
              aria-describedby="image-size-help"
              onChange={(event) => {
                setWidth(event.currentTarget.value);
                setScope("current");
              }}
            />
          </label>
          <label>
            <span>单位</span>
            <select
              aria-label="图片宽度单位"
              value={unit}
              disabled={readOnly || busy}
              onChange={(event) => {
                setUnit(event.currentTarget.value);
                setScope("current");
              }}
            >
              <option value="px">像素</option>
              <option value="%">百分比</option>
            </select>
          </label>
          <label>
            <span>对齐</span>
            <select
              aria-label="图片对齐"
              value={alignment}
              disabled={readOnly || busy || !target.canAlign}
              onChange={(event) => {
                setAlignment(event.currentTarget.value as ImageAlignment);
                setScope("current");
              }}
            >
              <option value="default">跟随正文</option>
              <option value="left">左对齐</option>
              <option value="center">居中</option>
              <option value="right">右对齐</option>
            </select>
          </label>
        </div>
        <small id="image-size-help">
          {widthValid
            ? "宽度留空使用原始尺寸，按比例显示且不超出页面。"
            : `请输入 1–${unit === "%" ? 100 : 10000} 的整数，或留空。`}
          {!target.canAlign ? "图片单独成段时可设置对齐。" : ""}
          {target.reference && layoutChanged
            ? "尺寸与对齐仅作用于当前图片；此处将不再跟随共享地址变化。"
            : ""}
        </small>
        <div className="image-operation-actions">
          <button type="submit" disabled={readOnly || busy || !widthValid}>
            应用修改
          </button>
          <button
            type="button"
            disabled={!canImport || readOnly || busy}
            onClick={onReplace}
          >
            选择替换图片…
          </button>
          <button
            type="button"
            disabled={!canReveal || busy}
            onClick={onReveal}
          >
            在文件夹中显示
          </button>
          <button type="button" disabled={busy} onClick={onSource}>
            定位图片源码
          </button>
        </div>
        <small>
          修改可撤销。替换会导入新文件并更新此处引用，原图片文件会保留。
        </small>
      </form>
    </dialog>
  );
}
