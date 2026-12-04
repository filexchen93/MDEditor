import { useEffect, useRef, useState } from "react";
import type {
  OutlineSectionTarget,
  SectionPlacementSide,
} from "@mdeditor/editor-core";
import { useDialogComposition } from "./dialog-composition.js";

export function SectionPlacementDialog({
  section,
  targets,
  disabled,
  onApply,
  onClose,
}: {
  readonly section: string;
  readonly targets: readonly OutlineSectionTarget[];
  readonly disabled: boolean;
  readonly onApply: (
    target: number,
    side: SectionPlacementSide,
    stillWanted: () => boolean,
  ) => Promise<string | null>;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [filter, setFilter] = useState("");
  const [target, setTarget] = useState<OutlineSectionTarget | null>(null);
  const [side, setSide] = useState<SectionPlacementSide>("before");
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const matching = (item: OutlineSectionTarget, value: string) =>
    item.text
      .normalize("NFKC")
      .toLowerCase()
      .includes(value.normalize("NFKC").trim().toLowerCase());
  const visible = targets.filter((item) => matching(item, filter));
  const blocked = disabled || moving;
  function close() {
    pending.current?.abort();
    onClose();
  }
  const composition = useDialogComposition(dialog, close);
  useEffect(() => {
    dialog.current?.showModal();
    filterInput.current?.focus();
    return () => pending.current?.abort();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="writing-insertion section-placement"
      aria-labelledby="section-placement-title"
      aria-describedby="section-placement-description"
      {...composition}
    >
      <form
        aria-busy={moving}
        onSubmit={(event) => {
          event.preventDefault();
          if (blocked || pending.current || !target?.[side]) return;
          const request = new AbortController();
          pending.current = request;
          setError(null);
          setMoving(true);
          const finish = (message: string | null) => {
            if (request.signal.aborted) return;
            pending.current = null;
            setMoving(false);
            setError(message);
          };
          void onApply(target.from, side, () => !request.signal.aborted).then(
            finish,
            () => finish("无法移动章节，请重试。"),
          );
        }}
      >
        <div className="dialog-heading">
          <h2 id="section-placement-title">移动章节</h2>
          <button type="button" onClick={close}>
            关闭
          </button>
        </div>
        <p id="section-placement-description">{section}</p>
        <label>
          <span>筛选同级章节</span>
          <input
            ref={filterInput}
            type="search"
            value={filter}
            disabled={blocked}
            onChange={(event) => {
              const query = event.currentTarget.value;
              setFilter(query);
              if (target && !matching(target, query)) setTarget(null);
              setError(null);
            }}
          />
        </label>
        <label>
          <span>目标章节</span>
          <select
            size={Math.min(Math.max(3, visible.length), 6)}
            value={target ? String(target.from) : ""}
            disabled={blocked || visible.length === 0}
            onChange={(event) => {
              const choice = visible.find(
                (item) => item.from === Number(event.currentTarget.value),
              );
              if (!choice) return;
              setTarget(choice);
              if (!choice[side]) setSide(choice.before ? "before" : "after");
              setError(null);
            }}
          >
            <option value="" disabled hidden>
              选择目标章节
            </option>
            {visible.map((item) => (
              <option key={item.from} value={item.from}>
                {item.text} · 第 {item.line} 行
              </option>
            ))}
          </select>
        </label>
        {visible.length ? null : <p role="status">没有匹配的同级章节。</p>}
        <fieldset className="section-placement-options">
          <legend>放置位置</legend>
          <label>
            <input
              type="radio"
              name="section-placement-side"
              checked={side === "before"}
              disabled={blocked || !target?.before}
              onChange={() => setSide("before")}
            />
            <span>目标章节之前</span>
          </label>
          <label>
            <input
              type="radio"
              name="section-placement-side"
              checked={side === "after"}
              disabled={blocked || !target?.after}
              onChange={() => setSide("after")}
            />
            <span>目标章节之后</span>
          </label>
        </fieldset>
        <p className="writing-insertion-error" role="alert">
          {error ?? ""}
        </p>
        <div className="writing-insertion-actions">
          <button type="submit" disabled={blocked || !target?.[side]}>
            {moving ? "正在移动…" : "移动章节"}
          </button>
          <button type="button" onClick={close}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}
