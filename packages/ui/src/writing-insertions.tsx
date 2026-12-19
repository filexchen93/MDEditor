import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import type {
  OpenedWorkspace,
  WorkspaceEntry,
} from "@mdeditor/document-session";
import type { MarkdownAlertKind } from "@mdeditor/markdown";
import { useDialogComposition } from "./dialog-composition.js";
import { isImeComposing } from "./keyboard-composition.js";
import {
  findWorkspaceDocumentEntry,
  findWorkspaceLinkDocument,
  relativeWorkspaceDocumentLink,
  workspaceDocumentLinkLabel,
} from "./workspace-files-model.js";
import { rankWorkspaceFiles } from "./workspace-search-model.js";
import {
  validateLinkSource,
  diagramTemplates,
  type DiagramTemplateId,
  type ComplexBlockRenderer,
  type MarkdownLinkTarget,
  type HeadingLinkTarget,
  type SourceEditor,
  type MarkdownFootnoteTarget,
  type MarkdownAlertTarget,
  type TableInsertionSize,
  getTableResizeImpact,
  validTableResizeSize,
  tableResizeLimits,
  type TableResizeTarget,
  type TableResizeSize,
  validateCodeFenceInfo,
  replaceCodeFenceLanguage,
  type CodeFenceInfoTarget,
  codeLanguageChoices,
} from "@mdeditor/editor-core";

const alertChoices = [
  ["note", "说明（NOTE）"],
  ["tip", "技巧（TIP）"],
  ["important", "重要（IMPORTANT）"],
  ["warning", "警告（WARNING）"],
  ["caution", "注意（CAUTION）"],
] as const;

export function AlertEditor({
  target,
  disabled,
  onClose,
  onApply,
}: {
  readonly target: MarkdownAlertTarget;
  readonly disabled: boolean;
  readonly onClose: () => void;
  readonly onApply: (kind: MarkdownAlertKind) => string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const composition = useDialogComposition(dialog, onClose);
  const [kind, setKind] = useState<MarkdownAlertKind>(target.current ?? "note");
  const [error, setError] = useState<string | null>(null);
  const title =
    target.operation === "edit"
      ? "修改提示块类型"
      : target.operation === "wrap"
        ? "转换为提示块"
        : "插入提示块";
  useEffect(() => {
    dialog.current?.showModal();
    picker.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="writing-insertion"
      aria-labelledby="alert-editor-title"
      {...composition}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) setError(onApply(kind));
        }}
      >
        <div className="dialog-heading">
          <h2 id="alert-editor-title">{title}</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <label>
          <span>提示块类型</span>
          <select
            ref={picker}
            value={kind}
            disabled={disabled}
            onChange={(event) => {
              const choice = alertChoices.find(
                ([value]) => value === event.currentTarget.value,
              );
              if (choice) setKind(choice[0]);
              setError(null);
            }}
          >
            {alertChoices.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {target.operation === "wrap" ? (
          <small>按完整段落转换，保留正文中的 Markdown 格式。</small>
        ) : null}
        <div className="writing-insertion-error" role="alert">
          {error}
        </div>
        <div className="writing-insertion-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={disabled}>
            {target.operation === "edit" ? "应用修改" : title}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function CodeFenceLanguage({
  target,
  disabled,
  onApply,
  onClose,
}: {
  readonly target: CodeFenceInfoTarget;
  readonly disabled: boolean;
  readonly onApply: (info: string) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const composition = useDialogComposition(dialog, onClose);
  const [info, setInfo] = useState(target.info),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
    input.current?.setSelectionRange(
      0,
      /^\S+/u.exec(target.info)?.[0].length ?? 0,
    );
  }, [target]);
  const first = /^\S{1,80}/u.exec(target.info)?.[0] ?? "未指定";
  return (
    <dialog
      ref={dialog}
      className="writing-insertion code-language-editor"
      aria-labelledby="code-language-title"
      {...composition}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const problem = validateCodeFenceInfo(target, info);
          if (problem) {
            setError(problem);
            input.current?.focus();
            return;
          }
          setError(onApply(info));
        }}
      >
        <div className="dialog-heading">
          <h2 id="code-language-title">设置代码块语言</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <p className="code-language-current">当前语言：{first}</p>
        <label>
          <span>语言和附加信息</span>
          <input
            ref={input}
            type="text"
            aria-label="代码语言和附加信息"
            aria-describedby="code-language-help code-language-error"
            aria-invalid={error !== null}
            autoComplete="off"
            spellCheck={false}
            value={info}
            disabled={disabled}
            onChange={(event) => {
              setInfo(event.currentTarget.value);
              setError(null);
            }}
          />
        </label>
        <div className="code-language-actions">
          <label>
            <span>快捷选择</span>
            <select
              aria-label="选择常用代码语言"
              value=""
              disabled={disabled}
              onChange={(event) => {
                setInfo(
                  replaceCodeFenceLanguage(info, event.currentTarget.value),
                );
                setError(null);
                input.current?.focus();
              }}
            >
              <option value="" disabled>
                选择常用语言…
              </option>
              {codeLanguageChoices.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setInfo("");
              setError(null);
              input.current?.focus();
            }}
          >
            清除围栏信息
          </button>
        </div>
        <small id="code-language-help">
          第一个词是语言标识，后面可保留附加信息。快捷选择只替换第一个词；也可输入自定义标识。常用语言支持本地高亮，未知标识按纯文本显示；代码正文和围栏保持。
        </small>
        {info === "" && target.info !== "" ? (
          <p role="status" className="code-language-clear">
            将清除本栏的语言和附加信息，代码正文保持。
          </p>
        ) : null}
        <p
          id="code-language-error"
          className="writing-insertion-error"
          role="alert"
        >
          {error ?? ""}
        </p>
        <div className="dialog-actions">
          <button type="submit" disabled={disabled}>
            应用语言
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function TableResizing({
  target,
  disabled,
  onApply,
  onClose,
}: {
  readonly target: TableResizeTarget;
  readonly disabled: boolean;
  readonly onApply: (size: TableResizeSize) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    columnsInput = useRef<HTMLInputElement>(null),
    rowsInput = useRef<HTMLInputElement>(null);
  const composition = useDialogComposition(dialog, onClose);
  const [columns, setColumns] = useState(String(target.columns)),
    [rows, setRows] = useState(String(target.rows));
  const [error, setError] = useState<string | null>(null),
    [validationRequested, setValidationRequested] = useState(false);
  const size = { columns: Number(columns), rows: Number(rows) };
  const columnsValid =
    columns !== "" && validTableResizeSize({ columns: size.columns, rows: 0 });
  const rowsValid =
    rows !== "" && validTableResizeSize({ columns: 1, rows: size.rows });
  const valid = columnsValid && rowsValid;
  const impact = valid ? getTableResizeImpact(target, size) : null;
  const message =
    validationRequested && !valid
      ? `请输入 1–${tableResizeLimits.columns} 列、0–${tableResizeLimits.rows} 行的整数。`
      : error;
  useEffect(() => {
    dialog.current?.showModal();
    columnsInput.current?.focus();
    columnsInput.current?.select();
  }, []);
  const preview = (text: string) => {
    let result = "",
      count = 0;
    for (const character of text) {
      if (count++ === 80) return result + "…";
      result += character;
    }
    return result;
  };
  return (
    <dialog
      ref={dialog}
      className="writing-insertion"
      aria-labelledby="table-resize-title"
      {...composition}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) {
            setValidationRequested(true);
            setError(null);
            const input = (columnsValid ? rowsInput : columnsInput).current;
            input?.focus();
            input?.select();
            return;
          }
          setValidationRequested(false);
          setError(onApply(size));
        }}
      >
        <div className="dialog-heading">
          <h2 id="table-resize-title">调整表格尺寸</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <p className="table-resize-current">
          当前 {target.columns} 列，{target.rows} 行数据
        </p>
        <div className="table-insertion-size">
          <label>
            <span>列数</span>
            <input
              ref={columnsInput}
              type="number"
              aria-label="调整表格列数"
              min={1}
              max={tableResizeLimits.columns}
              step={1}
              value={columns}
              disabled={disabled}
              aria-invalid={validationRequested && !columnsValid}
              aria-describedby={
                validationRequested && !columnsValid
                  ? "table-resize-help table-resize-error"
                  : "table-resize-help"
              }
              onChange={(event) => {
                setColumns(event.currentTarget.value);
                setError(null);
              }}
            />
          </label>
          <label>
            <span>数据行数</span>
            <input
              ref={rowsInput}
              type="number"
              aria-label="调整表格数据行数"
              min={0}
              max={tableResizeLimits.rows}
              step={1}
              value={rows}
              disabled={disabled}
              aria-invalid={validationRequested && !rowsValid}
              aria-describedby={
                validationRequested && !rowsValid
                  ? "table-resize-help table-resize-error"
                  : "table-resize-help"
              }
              onChange={(event) => {
                setRows(event.currentTarget.value);
                setError(null);
              }}
            />
          </label>
        </div>
        <small id="table-resize-help">
          保留左上角内容，新增单元格为空白。表头另计；0 行数据只保留表头。
        </small>
        {impact ? (
          <p className="table-resize-impact" role="status">
            {impact.removedRows || impact.removedColumns
              ? `将移除 ${impact.removedRows} 行数据、${impact.removedColumns} 列，其中 ${impact.nonEmptyCells} 个单元格有内容。应用后可撤销。`
              : "已有内容保留，新增单元格为空白。"}
          </p>
        ) : null}
        {valid ? (
          <div
            className="table-insertion-preview table-resize-preview"
            aria-label="调整后的表格预览"
          >
            <table>
              <thead>
                <tr>
                  {Array.from(
                    { length: Math.min(size.columns, 6) },
                    (_, column) => (
                      <th key={column}>
                        {preview(target.cells[0]?.[column] ?? "") ||
                          `列 ${column + 1}`}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: Math.min(size.rows, 4) }, (_, row) => (
                  <tr key={row}>
                    {Array.from(
                      { length: Math.min(size.columns, 6) },
                      (_, column) => (
                        <td key={column}>
                          {preview(target.cells[row + 1]?.[column] ?? "") ||
                            "\u00a0"}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <small>
              {size.columns} 列，{size.rows} 行数据（预览显示部分内容）
            </small>
          </div>
        ) : null}
        <p
          id="table-resize-error"
          className="writing-insertion-error"
          role="alert"
        >
          {message ?? ""}
        </p>
        <div className="writing-insertion-actions">
          <button type="submit" disabled={disabled}>
            {impact?.nonEmptyCells ? "调整并移除内容" : "调整表格"}
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function FootnoteEditor({
  target,
  disabled,
  initiallyReuse,
  onApply,
  onClose,
}: {
  readonly target: MarkdownFootnoteTarget;
  readonly disabled: boolean;
  readonly initiallyReuse: boolean;
  readonly onApply: (
    value:
      | { kind: "content"; content: string }
      | { kind: "reference"; identifier: string },
  ) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const composition = useDialogComposition(dialog, onClose);
  const [content, setContent] = useState(target.content);
  const [error, setError] = useState<string | null>(null);
  const [reuse, setReuse] = useState(initiallyReuse);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState("");
  const canReuse = !target.existing && target.reusableDefinitions.length > 0;
  const reusing = reuse && canReuse;
  const options = useMemo(() => {
    if (!reusing) return [];
    const term = query.trim().toLocaleLowerCase();
    return target.reusableDefinitions.filter(
      ({ identifier, content }) =>
        !term ||
        identifier.toLocaleLowerCase().includes(term) ||
        content.toLocaleLowerCase().includes(term),
    );
  }, [query, reusing, target.reusableDefinitions]);
  const selected =
    options.find(({ identifier }) => identifier === chosen) ?? options[0];
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    (reusing ? search.current : input.current)?.focus();
  }, [reusing]);
  function chooseMode(reference: boolean) {
    setReuse(reference);
    setError(null);
  }
  return (
    <dialog
      ref={dialog}
      className="writing-insertion footnote-editor"
      aria-labelledby="footnote-editor-title"
      {...composition}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled) return;
          if (reusing) {
            if (selected)
              setError(
                onApply({ kind: "reference", identifier: selected.identifier }),
              );
            return;
          }
          if (!content.trim()) {
            setError("请输入脚注内容。");
            input.current?.focus();
            return;
          }
          setError(onApply({ kind: "content", content }));
        }}
      >
        <div className="dialog-heading">
          <h2 id="footnote-editor-title">
            {target.existing ? "编辑脚注" : "插入脚注"}
          </h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        {canReuse ? (
          <div
            className="writing-insertion-actions footnote-modes"
            role="group"
            aria-label="脚注插入方式"
          >
            <button
              type="button"
              aria-pressed={!reusing}
              disabled={disabled}
              onClick={() => chooseMode(false)}
            >
              新建脚注
            </button>
            <button
              type="button"
              aria-pressed={reusing}
              disabled={disabled}
              onClick={() => chooseMode(true)}
            >
              引用已有脚注
            </button>
          </div>
        ) : null}
        {reusing ? (
          <>
            <label>
              <span>筛选已有脚注</span>
              <input
                ref={search}
                type="search"
                placeholder="输入编号或脚注内容"
                value={query}
                disabled={disabled}
                onChange={(event) => {
                  setQuery(event.currentTarget.value);
                  setError(null);
                }}
              />
            </label>
            <label>
              <span>选择已有脚注</span>
              <select
                value={selected?.identifier ?? ""}
                disabled={disabled || !selected}
                aria-describedby="footnote-editor-help footnote-editor-error"
                onChange={(event) => {
                  setChosen(event.currentTarget.value);
                  setError(null);
                }}
              >
                {options.length ? (
                  options.map(({ identifier, content }) => {
                    const summary = content.replace(/\s+/gu, " ").trim();
                    const excerpt = /^.{0,48}/u.exec(summary)?.[0] ?? "";
                    return (
                      <option key={identifier} value={identifier}>
                        [{identifier}] {excerpt}
                        {excerpt.length < summary.length ? "…" : ""}
                      </option>
                    );
                  })
                ) : (
                  <option value="">没有匹配的脚注</option>
                )}
              </select>
            </label>
            <small id="footnote-editor-help" aria-live="polite">
              {selected
                ? "共享原有定义，引用插入到光标或所选文字末尾。"
                : "没有匹配的脚注。"}
            </small>
          </>
        ) : (
          <>
            <p className="footnote-identifier">
              脚注编号：{target.identifier}
              {target.existing && !target.definition ? "（待补全定义）" : ""}
            </p>
            <label>
              <span>脚注内容</span>
              <textarea
                ref={input}
                aria-label="脚注内容"
                value={content}
                disabled={disabled}
                aria-invalid={error !== null}
                aria-describedby="footnote-editor-help footnote-editor-error"
                rows={6}
                placeholder="输入补充说明或参考来源"
                onChange={(event) => {
                  setContent(event.currentTarget.value);
                  setError(null);
                }}
              />
            </label>
            <small id="footnote-editor-help">
              支持换行、分段和 Markdown 格式。
              {target.existing
                ? "修改定义会更新文档中所有同名脚注引用。"
                : "保留正文，在光标或所选文字末尾添加引用，定义放在当前完整块之后。"}
              {target.duplicateDefinitions > 1
                ? "当前存在重复定义，将修改首个有效定义。"
                : ""}
            </small>
          </>
        )}
        <p
          id="footnote-editor-error"
          className="writing-insertion-error"
          role="alert"
        >
          {error ?? ""}
        </p>
        <div className="writing-insertion-actions">
          <button type="submit" disabled={disabled || (reusing && !selected)}>
            {reusing ? "插入引用" : target.existing ? "保存脚注" : "插入脚注"}
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}

function DraftPreview({
  source,
  label,
  render,
  delay = 0,
  failure,
  displayMode,
  math = false,
}: {
  readonly source: string;
  readonly label: string;
  readonly render: ComplexBlockRenderer;
  readonly delay?: number;
  readonly failure: string;
  readonly displayMode?: boolean;
  readonly math?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("正在生成预览…");
  useEffect(() => {
    const controller = new AbortController();
    const hostElement = host.current;
    async function renderDraft() {
      const hasSource = Boolean(source.trim());
      if (!math || !hasSource) hostElement?.replaceChildren();
      setStatus(hasSource ? "正在生成预览…" : "输入源码后显示预览。");
      if (!hasSource) return;
      const container = document.createElement("div");
      try {
        await render({
          container,
          source,
          signal: controller.signal,
          displayMode,
        });
        if (controller.signal.aborted) return;
        hostElement?.replaceChildren(...container.childNodes);
        setStatus("");
      } catch {
        if (!controller.signal.aborted)
          setStatus(
            math && hostElement?.hasChildNodes()
              ? "LaTeX 暂无法渲染，预览保留上一次有效结果。"
              : failure,
          );
      }
    }
    const timer = window.setTimeout(() => void renderDraft(), delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [delay, displayMode, failure, math, render, source]);
  return (
    <>
      <div
        className="diagram-insertion-preview"
        role={math ? "group" : "img"}
        aria-label={label}
        ref={host}
      />
      <p className="diagram-insertion-status" role="status">
        {status}
      </p>
    </>
  );
}

export function DiagramInsertion({
  disabled,
  renderPreview,
  onApply,
  onClose,
}: {
  readonly disabled: boolean;
  readonly renderPreview: ComplexBlockRenderer;
  readonly onApply: (template: DiagramTemplateId) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const typeInput = useRef<HTMLSelectElement>(null);
  const composition = useDialogComposition(dialog, onClose);
  const [id, setId] = useState<DiagramTemplateId>("flowchart");
  const [error, setError] = useState<string | null>(null);
  const template = diagramTemplates.find((item) => item.id === id)!;
  useEffect(() => {
    dialog.current?.showModal();
    typeInput.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="writing-insertion diagram-insertion"
      aria-labelledby="diagram-insertion-title"
      {...composition}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setError(onApply(id));
        }}
      >
        <div className="dialog-heading">
          <h2 id="diagram-insertion-title">插入图表</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <label>
          <span>图表类型</span>
          <select
            ref={typeInput}
            aria-label="图表类型"
            value={id}
            disabled={disabled}
            aria-describedby="diagram-insertion-description"
            onChange={(event) => {
              setId(event.currentTarget.value as DiagramTemplateId);
              setError(null);
            }}
          >
            {diagramTemplates.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <p id="diagram-insertion-description">{template.description}</p>
        <DraftPreview
          key={id}
          source={template.source}
          label={`${template.label}模板预览`}
          render={renderPreview}
          failure="预览暂不可用，仍可插入模板后编辑。"
        />
        <small>
          图表插在当前段落或选区末尾所在块之后，保留原文及列表、引用层级。插入后可修改选中的标签，离开图表即可预览。
        </small>
        <p className="writing-insertion-error" role="alert">
          {error ?? ""}
        </p>
        <div className="writing-insertion-actions">
          <button type="submit" disabled={disabled}>
            插入图表
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function SourcePreviewEditor({
  format,
  inline = false,
  initialSource,
  disabled,
  renderPreview,
  onApply,
  onClose,
}: {
  readonly format: "mermaid" | "latex";
  readonly inline?: boolean;
  readonly initialSource: string;
  readonly disabled: boolean;
  readonly renderPreview: ComplexBlockRenderer;
  readonly onApply: (source: string) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sourceInput = useRef<HTMLTextAreaElement>(null);
  const inlineInput = useRef<HTMLInputElement>(null);
  const composition = useDialogComposition(dialog, onClose);
  const [source, setSource] = useState(initialSource);
  const [error, setError] = useState<string | null>(null);
  const math = format === "latex";
  const title = math ? "编辑 LaTeX 公式" : "编辑 Mermaid 图表";
  const field = {
    value: source,
    disabled,
    spellCheck: false,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setSource(event.currentTarget.value);
      setError(null);
    },
    onKeyDown: (
      event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      if (
        event.key === "Enter" &&
        (event.ctrlKey || event.metaKey) &&
        !isImeComposing(event.nativeEvent)
      ) {
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }
    },
  };
  useEffect(() => {
    dialog.current?.showModal();
    (inlineInput.current ?? sourceInput.current)?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`writing-insertion source-preview-editor ${math ? "formula-editor" : "diagram-editor"}`}
      aria-labelledby="source-preview-editor-title"
      {...composition}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) setError(onApply(source));
        }}
      >
        <div className="dialog-heading">
          <h2 id="source-preview-editor-title">{title}</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="source-preview-editor-content">
          <label>
            <span>{math ? "LaTeX 源码" : "Mermaid 源码"}</span>
            {inline ? (
              <input type="text" ref={inlineInput} {...field} />
            ) : (
              <textarea ref={sourceInput} wrap="off" {...field} />
            )}
          </label>
          <div>
            <div className="source-preview-editor-label">预览</div>
            <DraftPreview
              source={source}
              label={math ? "LaTeX 公式预览" : "Mermaid 图表预览"}
              render={renderPreview}
              delay={180}
              math={math}
              displayMode={!inline}
              failure={
                math
                  ? "公式无法预览，请检查 LaTeX 语法。"
                  : "图表无法预览，请检查 Mermaid 语法。"
              }
            />
          </div>
        </div>
        <p className="writing-insertion-error" role="alert">
          {error ?? ""}
        </p>
        <div className="writing-insertion-actions">
          <button
            type="submit"
            disabled={disabled}
            title="Ctrl/⌘ Enter"
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            应用修改
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}

function LinkPickerFilter({
  label,
  query,
  list,
  disabled,
  onChange,
}: {
  readonly label: string;
  readonly query: string;
  readonly list: RefObject<HTMLUListElement | null>;
  readonly disabled: boolean;
  readonly onChange: (query: string) => void;
}) {
  const filter = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = filter.current;
    input?.focus();
    input?.scrollIntoView({ block: "center" });
  }, []);
  return (
    <label>
      <span>{label}</span>
      <input
        ref={filter}
        type="search"
        value={query}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (isImeComposing(event.nativeEvent)) return;
          if (event.key !== "ArrowDown" && event.key !== "Enter") return;
          event.preventDefault();
          list.current?.querySelector("button")?.focus();
        }}
      />
    </label>
  );
}

type WorkspaceHeadingLink = HeadingLinkTarget & {
  readonly confirm: (stillWanted: () => boolean) => Promise<boolean>;
};

function HeadingLinkPicker<T extends HeadingLinkTarget>({
  loadHeadings,
  onChoose,
  disabled,
  workspace = false,
}: {
  readonly loadHeadings: (
    stillWanted: () => boolean,
  ) => Promise<readonly T[] | null>;
  readonly onChoose: (target: T) => void;
  readonly disabled: boolean;
  readonly workspace?: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const batchSize = 60;
  const [visibleCount, setVisibleCount] = useState(batchSize);
  const [headings, setHeadings] = useState<readonly T[] | null>();

  useEffect(() => {
    let current = true;
    void Promise.resolve().then(() => {
      if (!current) return;
      void loadHeadings(() => current).then(
        (links) => {
          if (current) setHeadings(links);
        },
        () => {
          if (current) setHeadings(null);
        },
      );
    });
    return () => {
      current = false;
    };
  }, [loadHeadings]);

  const search = query.trim().normalize("NFKC").toLocaleLowerCase();
  const results =
    headings?.filter(({ label }) =>
      label.normalize("NFKC").toLocaleLowerCase().includes(search),
    ) ?? [];
  const current = results.find((heading) => heading.current);
  const matches = current
    ? [current, ...results.filter((heading) => heading !== current)]
    : results;
  const hasMore = matches.length > visibleCount;
  const message =
    headings === undefined
      ? "正在读取文档标题…"
      : headings === null
        ? "暂时无法读取标题，请重新打开后重试。"
        : headings.length === 0
          ? workspace
            ? "目标文档没有标题。"
            : "当前文档没有标题。"
          : matches.length === 0
            ? "没有匹配的标题。"
            : hasMore
              ? `显示前 ${visibleCount} 个匹配，共 ${matches.length} 个。`
              : null;
  return (
    <div id={workspace ? "workspace-heading-picker" : "link-heading-picker"}>
      <LinkPickerFilter
        label={workspace ? "筛选目标标题" : "筛选文内标题"}
        query={query}
        list={list}
        disabled={disabled}
        onChange={(value) => {
          setQuery(value);
          setVisibleCount(batchSize);
        }}
      />
      {message ? <small role="status">{message}</small> : null}
      {matches.length > 0 ? (
        <ul
          ref={list}
          className="link-heading-results"
          aria-label={workspace ? "匹配的目标标题" : "匹配的文内标题"}
        >
          {matches.slice(0, visibleCount).map((heading) => (
            <li key={heading.fragment}>
              <button
                type="button"
                aria-current={heading.current ? "location" : undefined}
                disabled={disabled}
                onClick={() => onChoose(heading)}
              >
                <span>{heading.label}</span>
                <small>第 {heading.line} 行</small>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {hasMore ? (
        <button
          className="link-heading-more"
          type="button"
          disabled={disabled}
          onClick={() => {
            setVisibleCount(visibleCount + batchSize);
            window.requestAnimationFrame(() =>
              list.current?.querySelectorAll("button")[visibleCount]?.focus(),
            );
          }}
        >
          显示更多标题
        </button>
      ) : null}
    </div>
  );
}

function WorkspaceLinkPicker({
  entries,
  sourcePath,
  selectedPath,
  onChoose,
  disabled,
}: {
  readonly entries: readonly WorkspaceEntry[];
  readonly sourcePath: string;
  readonly selectedPath?: string;
  readonly onChoose: (entry: WorkspaceEntry) => void;
  readonly disabled: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const batchSize = 60;
  const [visibleCount, setVisibleCount] = useState(batchSize);
  const candidates = useMemo(
    () => entries.filter(({ relativePath }) => relativePath !== sourcePath),
    [entries, sourcePath],
  );
  const current = candidates.find(
    ({ relativePath }) => relativePath === selectedPath,
  );
  const matchingCurrent = current && rankWorkspaceFiles([current], query, 1)[0];
  const results = rankWorkspaceFiles(candidates, query, visibleCount + 1);
  const matches = matchingCurrent
    ? [matchingCurrent, ...results.filter((entry) => entry !== matchingCurrent)]
    : results;
  return (
    <div id="link-workspace-picker">
      <LinkPickerFilter
        label="筛选工作区文档"
        query={query}
        list={list}
        disabled={disabled}
        onChange={(value) => {
          setQuery(value);
          setVisibleCount(batchSize);
        }}
      />
      {matches.length === 0 ? (
        <small role="status">
          {query.trim()
            ? "没有匹配的文档。"
            : "工作区中没有其他 Markdown 文档。"}
        </small>
      ) : (
        <ul
          ref={list}
          className="link-heading-results link-file-results"
          aria-label="匹配的工作区文档"
        >
          {matches.slice(0, visibleCount).map((entry) => {
            const directory = entry.relativePath.slice(
              0,
              entry.relativePath.lastIndexOf("/") + 1,
            );
            return (
              <li key={entry.relativePath}>
                <button
                  type="button"
                  aria-current={
                    entry === matchingCurrent ? "location" : undefined
                  }
                  disabled={disabled}
                  onClick={() => onChoose(entry)}
                >
                  <span>{entry.name}</span>
                  {directory ? <small>{directory}</small> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {matches.length > visibleCount ? (
        <button
          className="link-heading-more"
          type="button"
          disabled={disabled}
          onClick={() => {
            setVisibleCount(visibleCount + batchSize);
            window.requestAnimationFrame(() =>
              list.current?.querySelectorAll("button")[visibleCount]?.focus(),
            );
          }}
        >
          显示更多文档
        </button>
      ) : null}
    </div>
  );
}

export function LinkEditor({
  target,
  clipboardAddress,
  loadHeadings,
  loadWorkspaceHeadings,
  workspace,
  documentPath,
  disabled: editDisabled,
  onApply,
  onApplyHeading,
  onClose,
}: {
  readonly target: MarkdownLinkTarget;
  readonly clipboardAddress?: Promise<string | null>;
  readonly loadHeadings: SourceEditor["readHeadingLinks"];
  readonly loadWorkspaceHeadings: (
    root: string,
    relativePath: string,
    stillWanted: () => boolean,
    currentFragment?: string,
  ) => Promise<readonly WorkspaceHeadingLink[] | null>;
  readonly workspace: OpenedWorkspace | null;
  readonly documentPath: string | null;
  readonly disabled: boolean;
  readonly onApply: (
    label: string,
    source: string,
    remove: boolean,
  ) => string | null;
  readonly onApplyHeading: (
    label: string,
    heading: HeadingLinkTarget,
    isCurrent: () => boolean,
    source: string,
  ) => Promise<string | null>;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const textInput = useRef<HTMLInputElement>(null);
  const sourceInput = useRef<HTMLInputElement>(null);
  const addressTouched = useRef(false);
  const selectSuggestedAddress = useRef(false);
  const pendingHeading = useRef<AbortController | null>(null);
  const [label, setLabel] = useState(target.label);
  const [automaticLabel, setAutomaticLabel] = useState<string | null>(null);
  const [source, setSource] = useState(target.source);
  const [heading, setHeading] = useState<HeadingLinkTarget | null>(null);
  const [checkingHeading, setCheckingHeading] = useState(false);
  const [picker, setPicker] = useState<
    "heading" | "workspace" | "workspace-heading" | null
  >(null);
  const [chosenFile, setFile] = useState<{
    readonly root: string;
    readonly from: string;
    readonly to: string;
    readonly confirmHeading?: WorkspaceHeadingLink["confirm"];
  } | null>(null);
  const workspaceSource = useMemo(
    () => findWorkspaceDocumentEntry(workspace, documentPath),
    [workspace, documentPath],
  );
  const workspaceTarget = useMemo(
    () =>
      workspace && workspaceSource
        ? findWorkspaceLinkDocument(
            workspace,
            workspaceSource.relativePath,
            source,
          )
        : undefined,
    [workspace, workspaceSource, source],
  );
  const file =
    chosenFile ??
    (workspace &&
    workspaceSource &&
    workspaceTarget !== undefined &&
    workspaceTarget.relativePath !== workspaceSource.relativePath
      ? {
          root: workspace.root,
          from: workspaceSource.relativePath,
          to: workspaceTarget.relativePath,
        }
      : null);
  const fileRoot = file?.root;
  const filePath = file?.to;
  const address = source.trim();
  const anchorIndex = address.indexOf("#");
  const fragment = anchorIndex >= 0 ? address.slice(anchorIndex) : undefined;
  const currentLocalFragment =
    anchorIndex === 0 ||
    (workspaceTarget && workspaceTarget === workspaceSource)
      ? fragment
      : undefined;
  const readLocalHeadings = useCallback(
    (stillWanted: () => boolean) =>
      loadHeadings(stillWanted, currentLocalFragment),
    [loadHeadings, currentLocalFragment],
  );
  const readTargetHeadings = useCallback(
    (stillWanted: () => boolean) =>
      fileRoot !== undefined && filePath !== undefined
        ? loadWorkspaceHeadings(fileRoot, filePath, stillWanted, fragment)
        : Promise.resolve(null),
    [fileRoot, filePath, loadWorkspaceHeadings, fragment],
  );
  const [error, setError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<"label" | "source" | null>(
    null,
  );
  const disabled = editDisabled || checkingHeading;
  const togglePicker = (next: NonNullable<typeof picker>) => {
    addressTouched.current = true;
    setPicker(picker === next ? null : next);
  };
  const suggestLabel = (next: string) => {
    if (label.trim() && label !== automaticLabel) return;
    setAutomaticLabel(next);
    setLabel(next);
  };
  const close = () => {
    pendingHeading.current?.abort();
    onClose();
  };
  const composition = useDialogComposition(dialog, close);
  useEffect(() => () => pendingHeading.current?.abort(), []);
  useEffect(() => {
    if (!clipboardAddress) return;
    let current = true;
    void clipboardAddress.then((suggestion) => {
      if (!current || !suggestion || addressTouched.current) return;
      selectSuggestedAddress.current = true;
      setSource(suggestion);
    });
    return () => {
      current = false;
    };
  }, [clipboardAddress]);
  useLayoutEffect(() => {
    if (!selectSuggestedAddress.current) return;
    selectSuggestedAddress.current = false;
    const input = sourceInput.current;
    if (input && input.ownerDocument.activeElement === input) input.select();
  }, [source]);
  useEffect(() => {
    dialog.current?.showModal();
    const input = target.label ? sourceInput.current : textInput.current;
    input?.focus();
    input?.select();
  }, [target]);
  return (
    <dialog
      ref={dialog}
      className="writing-insertion link-editor"
      aria-labelledby="link-editor-title"
      {...composition}
    >
      <form
        aria-busy={checkingHeading}
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled || pendingHeading.current) return;
          addressTouched.current = true;
          const emptyLabel = label.trim() === "";
          const fileChanged =
            chosenFile !== null &&
            (workspace?.root !== chosenFile.root ||
              workspaceSource?.relativePath !== chosenFile.from ||
              !workspace.entries.some(
                (entry) =>
                  entry.kind === "file" && entry.relativePath === chosenFile.to,
              ));
          const message = emptyLabel
            ? "请输入链接文字。"
            : fileChanged
              ? "所选工作区文档已变化，请重新选择或修改地址。"
              : validateLinkSource(source);
          if (message) {
            setError(message);
            setInvalidField(emptyLabel ? "label" : "source");
            (emptyLabel ? textInput : sourceInput).current?.focus();
            return;
          }
          setInvalidField(null);
          if (heading === null && !chosenFile?.confirmHeading) {
            setError(onApply(label, source, false));
            return;
          }
          const request = new AbortController();
          pendingHeading.current = request;
          setCheckingHeading(true);
          setError(null);
          const finish = (problem: string | null) => {
            if (request.signal.aborted) return;
            pendingHeading.current = null;
            setCheckingHeading(false);
            setError(problem);
          };
          const stillWanted = () => !request.signal.aborted;
          const confirmation = chosenFile?.confirmHeading;
          const result =
            heading !== null
              ? onApplyHeading(label, heading, stillWanted, address)
              : confirmation!(stillWanted).then((valid) =>
                  !stillWanted()
                    ? null
                    : valid
                      ? onApply(label, source, false)
                      : "目标文档已变化，请重新选择目标标题。",
                );
          void result.then(finish, () => finish("无法确认标题链接，请重试。"));
        }}
      >
        <div className="dialog-heading">
          <h2 id="link-editor-title">
            {target.existing ? "编辑链接" : "插入链接"}
          </h2>
          <button type="button" onClick={close}>
            关闭
          </button>
        </div>
        <div className="link-editor-body">
          <label>
            <span>链接文字</span>
            <input
              ref={textInput}
              aria-label="链接文字"
              value={label}
              disabled={disabled}
              aria-invalid={invalidField === "label"}
              aria-describedby={
                invalidField === "label" ? "writing-insertion-error" : undefined
              }
              onChange={(event) => {
                setLabel(event.currentTarget.value);
                setAutomaticLabel(null);
                setError(null);
                setInvalidField(null);
              }}
            />
          </label>
          <label>
            <span>链接地址</span>
            <input
              ref={sourceInput}
              aria-label="链接地址"
              value={source}
              disabled={disabled}
              placeholder="https://example.com、章节.md 或 #标题"
              aria-describedby={
                invalidField === "source"
                  ? "link-address-help writing-insertion-error"
                  : "link-address-help"
              }
              aria-invalid={invalidField === "source"}
              onChange={(event) => {
                addressTouched.current = true;
                setSource(event.currentTarget.value);
                setHeading(null);
                setFile(null);
                setPicker(null);
                setError(null);
                setInvalidField(null);
              }}
            />
          </label>
          <small id="link-address-help">
            支持网页、邮箱、相对文件路径和文内锚点。
            {target.referenceLabel
              ? "修改只作用于当前链接，其他共享引用保留。"
              : ""}
          </small>
          <div className="link-heading-control">
            <div className="link-destination-actions">
              <button
                type="button"
                disabled={disabled}
                aria-expanded={picker === "heading"}
                aria-controls={
                  picker === "heading" ? "link-heading-picker" : undefined
                }
                onClick={() => togglePicker("heading")}
              >
                选择文内标题
              </button>
              {workspaceSource ? (
                <button
                  type="button"
                  disabled={disabled}
                  aria-expanded={picker === "workspace"}
                  aria-controls={
                    picker === "workspace" ? "link-workspace-picker" : undefined
                  }
                  onClick={() => togglePicker("workspace")}
                >
                  选择工作区文档
                </button>
              ) : null}
              {file &&
              workspace?.root === file.root &&
              workspaceSource?.relativePath === file.from ? (
                <button
                  type="button"
                  disabled={disabled}
                  aria-expanded={picker === "workspace-heading"}
                  aria-controls={
                    picker === "workspace-heading"
                      ? "workspace-heading-picker"
                      : undefined
                  }
                  onClick={() => togglePicker("workspace-heading")}
                >
                  选择目标标题
                </button>
              ) : null}
            </div>
            {picker === "heading" ? (
              <HeadingLinkPicker
                loadHeadings={readLocalHeadings}
                disabled={disabled}
                onChoose={(heading) => {
                  setHeading(heading);
                  setFile(null);
                  if (!heading.current) {
                    setSource(heading.fragment);
                    suggestLabel(heading.label);
                  }
                  setError(null);
                  setInvalidField(null);
                  setPicker(null);
                  sourceInput.current?.focus();
                }}
              />
            ) : null}
            {picker === "workspace-heading" &&
            file &&
            workspace?.root === file.root &&
            workspaceSource?.relativePath === file.from ? (
              <HeadingLinkPicker
                workspace
                loadHeadings={readTargetHeadings}
                disabled={disabled}
                onChoose={(heading) => {
                  if (!heading.current) {
                    setFile({ ...file, confirmHeading: heading.confirm });
                    setHeading(null);
                    const path =
                      address.split("#", 1)[0] ||
                      relativeWorkspaceDocumentLink(file.from, file.to);
                    setSource(path + heading.fragment);
                    suggestLabel(heading.label);
                  }
                  setError(null);
                  setInvalidField(null);
                  setPicker(null);
                  sourceInput.current?.focus();
                }}
              />
            ) : null}
            {picker === "workspace" && workspace && workspaceSource ? (
              <WorkspaceLinkPicker
                entries={workspace.entries}
                sourcePath={workspaceSource.relativePath}
                selectedPath={filePath}
                disabled={disabled}
                onChoose={(entry) => {
                  setFile({
                    root: workspace.root,
                    from: workspaceSource.relativePath,
                    to: entry.relativePath,
                  });
                  setHeading(null);
                  setSource(
                    relativeWorkspaceDocumentLink(
                      workspaceSource.relativePath,
                      entry.relativePath,
                    ),
                  );
                  suggestLabel(workspaceDocumentLinkLabel(entry.name));
                  setError(null);
                  setInvalidField(null);
                  setPicker(null);
                  sourceInput.current?.focus();
                }}
              />
            ) : null}
          </div>
        </div>
        <div className="link-editor-footer">
          <p
            id="writing-insertion-error"
            className="writing-insertion-error"
            role="alert"
          >
            {error ?? ""}
          </p>
          <div className="writing-insertion-actions">
            <button type="submit" disabled={disabled}>
              {checkingHeading
                ? "正在确认标题…"
                : target.existing
                  ? "应用修改"
                  : "插入链接"}
            </button>
            {target.existing ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setInvalidField(null);
                  setError(onApply(target.label, target.source, true));
                }}
              >
                移除链接
              </button>
            ) : null}
            <button type="button" onClick={close}>
              取消
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

export function TableInsertion({
  disabled,
  onApply,
  onClose,
}: {
  readonly disabled: boolean;
  readonly onApply: (size: TableInsertionSize) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const columnsInput = useRef<HTMLInputElement>(null);
  const rowsInput = useRef<HTMLInputElement>(null);
  const composition = useDialogComposition(dialog, onClose);
  const [columns, setColumns] = useState("3");
  const [rows, setRows] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [validationRequested, setValidationRequested] = useState(false);
  const size = { columns: Number(columns), rows: Number(rows) };
  const columnsValid =
    Number.isInteger(size.columns) && size.columns >= 1 && size.columns <= 20;
  const rowsValid =
    Number.isInteger(size.rows) && size.rows >= 1 && size.rows <= 100;
  const valid = columnsValid && rowsValid;
  const invalidColumns = validationRequested && !columnsValid;
  const invalidRows = validationRequested && !rowsValid;
  const message =
    invalidColumns || invalidRows ? "请输入 1–20 列、1–100 行的整数。" : error;
  useEffect(() => {
    dialog.current?.showModal();
    columnsInput.current?.focus();
    columnsInput.current?.select();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="writing-insertion"
      aria-labelledby="table-insertion-title"
      {...composition}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) {
            setValidationRequested(true);
            setError(null);
            const input = (columnsValid ? rowsInput : columnsInput).current;
            input?.focus();
            input?.select();
            return;
          }
          setValidationRequested(false);
          setError(onApply(size));
        }}
      >
        <div className="dialog-heading">
          <h2 id="table-insertion-title">插入表格</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="table-insertion-size">
          <label>
            <span>列数</span>
            <input
              ref={columnsInput}
              type="number"
              aria-label="表格列数"
              min={1}
              max={20}
              step={1}
              value={columns}
              disabled={disabled}
              aria-invalid={invalidColumns}
              aria-describedby={
                invalidColumns
                  ? "table-insertion-help table-insertion-error"
                  : "table-insertion-help"
              }
              onChange={(event) => {
                setColumns(event.currentTarget.value);
                setError(null);
              }}
            />
          </label>
          <label>
            <span>数据行数</span>
            <input
              ref={rowsInput}
              type="number"
              aria-label="表格数据行数"
              min={1}
              max={100}
              step={1}
              value={rows}
              disabled={disabled}
              aria-invalid={invalidRows}
              aria-describedby={
                invalidRows
                  ? "table-insertion-help table-insertion-error"
                  : "table-insertion-help"
              }
              onChange={(event) => {
                setRows(event.currentTarget.value);
                setError(null);
              }}
            />
          </label>
        </div>
        <small id="table-insertion-help">
          另外包含一行表头。表格插在当前段落或选区之后，保留已有内容。
        </small>
        <div
          className="table-size-presets"
          role="group"
          aria-label="常用表格尺寸"
        >
          {[
            { columns: 2, rows: 2 },
            { columns: 3, rows: 3 },
            { columns: 4, rows: 4 },
          ].map((preset) => (
            <button
              key={preset.columns}
              type="button"
              disabled={disabled}
              aria-pressed={
                size.columns === preset.columns && size.rows === preset.rows
              }
              onClick={() => {
                setColumns(String(preset.columns));
                setRows(String(preset.rows));
                setError(null);
                setValidationRequested(false);
              }}
            >
              {preset.columns} 列 × {preset.rows} 行
            </button>
          ))}
        </div>
        {valid ? (
          <div className="table-insertion-preview" aria-label="表格尺寸预览">
            <table>
              <thead>
                <tr>
                  {Array.from(
                    { length: Math.min(size.columns, 6) },
                    (_, index) => (
                      <th key={index}>列 {index + 1}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: Math.min(size.rows, 4) }, (_, row) => (
                  <tr key={row}>
                    {Array.from(
                      { length: Math.min(size.columns, 6) },
                      (_, column) => (
                        <td key={column}>&nbsp;</td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <small>
              {size.columns} 列，{size.rows} 行数据
              {size.columns > 6 || size.rows > 4
                ? "（预览显示部分单元格）"
                : ""}
            </small>
          </div>
        ) : null}
        <p
          id="table-insertion-error"
          className="writing-insertion-error"
          role="alert"
        >
          {message ?? ""}
        </p>
        <div className="writing-insertion-actions">
          <button type="submit" disabled={disabled}>
            插入表格
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </dialog>
  );
}
