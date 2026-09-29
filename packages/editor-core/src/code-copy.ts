import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { countColumn, type EditorState } from "@codemirror/state";

/** Read the current syntax node rather than a possibly stale widget snapshot. */
export function codeTextAtRange(
  state: EditorState,
  from: number,
  to: number,
): string | null {
  if (from < 0 || to > state.doc.length) return null;
  const tree = ensureSyntaxTree(state, to, 50) ?? syntaxTree(state);
  let node = tree.resolveInner(from, 1);
  while (!["InlineCode", "FencedCode", "CodeBlock"].includes(node.name)) {
    if (node.parent === null) return null;
    node = node.parent;
  }
  if (node.from !== from || node.to !== to) return null;
  if (node.name === "InlineCode") {
    const raw = state.doc.sliceString(from, to, "\n");
    const marker = /^`+/u.exec(raw)?.[0] ?? "";
    let text = raw.slice(marker.length, -marker.length).replaceAll("\n", " ");
    if (text.startsWith(" ") && text.endsWith(" ") && /[^ ]/u.test(text))
      text = text.slice(1, -1);
    return text;
  }
  const children = node.getChildren("CodeText");
  const first = children[0];
  const opening = state.doc.lineAt(from);
  if (first === undefined) {
    if (node.name !== "FencedCode") return "";
    const closing = node.getChildren("CodeMark")[1];
    const endLine = state.doc.lineAt(closing?.from ?? node.to).number;
    return "\n".repeat(
      Math.max(0, endLine - opening.number - (closing === undefined ? 1 : 2)),
    );
  }
  const body = state.doc.lineAt(first.from);
  const indentation =
    node.name === "FencedCode"
      ? Math.max(
          0,
          Math.min(
            3,
            countColumn(opening.text.slice(0, from - opening.from), 4) -
              countColumn(body.text.slice(0, first.from - body.from), 4),
          ),
        )
      : 0;
  let previousLine = opening.number + (node.name === "FencedCode" ? 1 : 0);
  let text = "";
  for (const child of children) {
    const line = state.doc.lineAt(child.from).number;
    text += "\n".repeat(Math.max(0, line - previousLine));
    text += state.doc.sliceString(child.from, child.to, "\n");
    previousLine = state.doc.lineAt(child.to).number;
  }
  // Blank lines preceding the closing fence may not have CodeText nodes.
  if (node.name === "FencedCode") {
    const closing = node.getChildren("CodeMark")[1];
    if (closing !== undefined) {
      const closingLine = state.doc.lineAt(closing.from).number;
      text += "\n".repeat(Math.max(0, closingLine - previousLine - 1));
    }
  }
  return text
    .split("\n")
    .map((line) => {
      let columns = 0;
      let index = 0;
      while (columns < indentation && /[ \t]/u.test(line[index] ?? "")) {
        columns += line[index] === "\t" ? 4 - (columns % 4) : 1;
        index += 1;
      }
      return " ".repeat(Math.max(0, columns - indentation)) + line.slice(index);
    })
    .join("\n");
}

export const codeCopyCss = `
.md-code-copy { display:inline-flex; align-items:center; justify-content:center; vertical-align:middle; margin-left:.25em; min-width:1.7em; min-height:1.7em; padding:.1em .3em; border:1px solid currentColor; border-radius:4px; background:transparent; color:inherit; font:12px/1.4 system-ui,sans-serif; cursor:pointer; opacity:.7; }
.md-code-copy:hover, .md-code-copy:focus-visible { opacity:1; }
.md-code-copy:focus-visible { outline:2px solid currentColor; outline-offset:2px; }
.md-code-copy-block { position:absolute; right:.65em; top:.65em; min-width:5em; margin:0; }
.md-code-copy-host { position:relative; padding-right:5.5em; }
@media print { .md-code-copy { display:none !important; } }
`;

/** Event handlers execute in the application, including for a scriptless iframe. */
export function createCodeCopyButton(
  doc: Document,
  readText: () => string | null,
  block: boolean,
): { button: HTMLButtonElement; dispose: () => void } {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = `md-code-copy${block ? " md-code-copy-block" : ""}`;
  const label = block ? "复制代码块" : "复制行内代码";
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const status = (result: "ready" | "success" | "failure") => {
    button.textContent =
      result === "ready"
        ? block
          ? "复制"
          : "⧉"
        : result === "success"
          ? block
            ? "已复制"
            : "✓"
          : block
            ? "复制失败"
            : "!";
    const description =
      result === "ready"
        ? label
        : result === "success"
          ? `${label}：已复制`
          : `${label}：复制失败，请重试`;
    button.setAttribute("aria-label", description);
    button.title = description;
  };
  status("ready");
  const keepSelection = (event: MouseEvent) => event.preventDefault();
  const keepActivation = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") event.stopPropagation();
  };
  const copy = async (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (button.disabled) return;
    clearTimeout(timer);
    button.disabled = true;
    let succeeded: boolean;
    try {
      const text = readText();
      if (text === null) throw new Error("Code range is no longer available");
      await navigator.clipboard.writeText(text);
      succeeded = true;
    } catch {
      succeeded = false;
    }
    if (disposed) return;
    button.disabled = false;
    status(succeeded ? "success" : "failure");
    timer = setTimeout(() => status("ready"), 2000);
  };
  const onClick = (event: MouseEvent) => {
    void copy(event);
  };
  button.addEventListener("mousedown", keepSelection);
  button.addEventListener("click", onClick);
  button.addEventListener("keydown", keepActivation);
  return {
    button,
    dispose: () => {
      disposed = true;
      clearTimeout(timer);
      button.removeEventListener("mousedown", keepSelection);
      button.removeEventListener("click", onClick);
      button.removeEventListener("keydown", keepActivation);
    },
  };
}

export function installPreviewCodeCopy(
  root: Document | HTMLElement,
): () => void {
  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument!;
  const style = doc.createElement("style");
  style.textContent = codeCopyCss;
  (root.nodeType === 9 ? doc.head : root).append(style);
  const disposers: (() => void)[] = [];
  const copiedBlocks = new Set<HTMLElement>();
  for (const code of root.querySelectorAll<HTMLElement>("code")) {
    if (code.closest(".md-math, .md-diagram")) continue;
    const pre = code.closest("pre");
    if (pre !== null && copiedBlocks.has(pre)) continue;
    const text =
      code.dataset.mdCodeText ?? pre?.textContent ?? code.textContent ?? "";
    const { button, dispose } = createCodeCopyButton(
      doc,
      () => text,
      pre !== null,
    );
    if (pre !== null) {
      // Only one copy action per block, even for raw HTML with multiple code tags.
      copiedBlocks.add(pre);
      pre.classList.add("md-code-copy-host");
      pre.append(button);
    } else code.after(button);
    disposers.push(() => {
      dispose();
      button.remove();
      pre?.classList.remove("md-code-copy-host");
    });
  }
  return () => {
    disposers.forEach((dispose) => dispose());
    style.remove();
  };
}
