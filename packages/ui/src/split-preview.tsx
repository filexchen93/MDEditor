import { useEffect, useRef } from "react";
import {
  installPreviewCodeCopy,
  type SourceEditor,
  type SourceScrollAnchor,
} from "@mdeditor/editor-core";
import {
  previewAnchorForTop,
  previewTopForAnchor,
  refinePreviewScrollBlocks,
  type PreviewScrollBlock,
} from "./preview-scroll.js";
import { previewTopForVisibleTableLine } from "./preview-visible-table.js";
import {
  installPreviewCodeLineNumbers,
  previewCodeWrappingCss,
} from "./preview-code-lines.js";

const usesWebKitSandboxedEvents =
  typeof navigator !== "undefined" &&
  /AppleWebKit/u.test(navigator.userAgent) &&
  !/Chrome|Chromium|Edg/u.test(navigator.userAgent);

interface SplitPreviewProps {
  readonly html: string;
  readonly onViewKey: (event: KeyboardEvent, fromPreview: boolean) => boolean;
  readonly onOpenLink: (
    documentId: string,
    target: string,
    anchor?: SourceScrollAnchor,
  ) => void;
  readonly onRememberLinkJump: (
    documentId: string,
    origin: SourceScrollAnchor,
    destination: SourceScrollAnchor,
  ) => void;
  readonly linkReturn?: SourceScrollAnchor;
  readonly onLinkReturnApplied: (anchor: SourceScrollAnchor) => void;
  readonly getSourceEditor: () => SourceEditor | null;
  readonly synchronized: boolean;
  readonly codeLineNumbers: boolean;
  readonly wrapCode: boolean;
  readonly lineHeight: number | null;
  readonly paragraphGap: number | null;
  readonly current: boolean;
  readonly positions: Map<string, SourceScrollAnchor>;
  readonly documentId: string;
}

export function SplitPreview({
  html,
  onViewKey,
  onOpenLink,
  onRememberLinkJump,
  linkReturn,
  onLinkReturnApplied,
  getSourceEditor,
  synchronized,
  codeLineNumbers,
  wrapCode,
  lineHeight,
  paragraphGap,
  current,
  positions,
  documentId,
}: SplitPreviewProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const attach = useRef<(() => void) | null>(null);
  const lastConnection = useRef<{
    document: Document;
    documentId: string;
  } | null>(null);
  const documentSequence = useRef(0);
  const expectedDocument = useRef("");
  const displayedCodeLineNumbers = useRef(codeLineNumbers);
  const updateCodeLineNumbers = useRef<((enabled: boolean) => void) | null>(
    null,
  );
  const displayedLayout = useRef({ lineHeight, paragraphGap, wrapCode });
  const updateLayout = useRef<(() => void) | null>(null);
  const intent = useRef<{
    documentId: string;
    driver: "editor" | "preview";
    followTable: boolean;
    synchronized: boolean;
  }>({
    documentId,
    driver: "editor",
    // The first export can finish after editing has already started. Seed its
    // follow state from the focused, visible table caret when the frame mounts.
    followTable: true,
    synchronized,
  });

  useEffect(() => {
    displayedCodeLineNumbers.current = codeLineNumbers;
    updateCodeLineNumbers.current?.(codeLineNumbers);
  }, [codeLineNumbers]);

  useEffect(() => {
    displayedLayout.current = { lineHeight, paragraphGap, wrapCode };
    updateLayout.current?.();
  }, [lineHeight, paragraphGap, wrapCode]);

  useEffect(() => {
    const iframe = frame.current;
    if (iframe === null) return;
    documentSequence.current += 1;
    const marker = `md-preview-document:${documentSequence.current}`;
    expectedDocument.current = marker;
    // The exporter supplies a complete HTML document. Its head comment lets
    // connection polling distinguish a new srcdoc from the previous parsed DOM.
    iframe.srcdoc = html.replace("<head>", `<head><!--${marker}-->`);
  }, [html]);

  useEffect(() => {
    const iframe = frame.current;
    const sourceEditor = getSourceEditor();
    if (iframe === null || sourceEditor === null) return;
    if (intent.current.documentId !== documentId)
      intent.current = {
        documentId,
        driver: "editor",
        followTable: true,
        synchronized,
      };
    else if (synchronized && !intent.current.synchronized) {
      intent.current.driver = "editor";
      intent.current.followTable = false;
    }
    intent.current.synchronized = synchronized;
    let disposeDocument: (() => void) | undefined;
    let connectedDocument: Document | null = null;
    let connectionFrame = 0;
    let released = false;
    const marker = expectedDocument.current;
    const connect = () => {
      if (released) return;
      cancelAnimationFrame(connectionFrame);
      connectionFrame = 0;
      const doc = iframe.contentDocument;
      if (doc === null || doc === connectedDocument) return;
      // The initial effect can see about:blank or a partially parsed srcdoc.
      // Wait for its DOM, without waiting for unrelated image downloads.
      if (
        doc.URL === "about:blank" ||
        doc.readyState === "loading" ||
        doc.head?.firstChild?.nodeValue !== marker
      ) {
        connectionFrame = requestAnimationFrame(connect);
        return;
      }
      disposeDocument?.();
      connectedDocument = doc;
      const handleViewKey = (event: KeyboardEvent) => onViewKey(event, true);
      const linkDestination = (event: MouseEvent) => {
        const element = event.target as Element | null;
        const link =
          element?.nodeType === 1 ? element.closest("a[href]") : null;
        if (!link) return null;
        event.preventDefault();
        return link.getAttribute("href");
      };
      // Keep navigation in the parent even when no source blocks are mapped.
      const connectHandlers = (
        navigateFragment?: (href: string, trusted: boolean) => void,
        readingAnchor?: () => SourceScrollAnchor,
      ) => {
        const followLink = (event: MouseEvent) => {
          const href = linkDestination(event);
          if (
            !href ||
            released ||
            iframe.contentDocument !== doc ||
            marker !== expectedDocument.current
          )
            return;
          if (href.startsWith("#")) navigateFragment?.(href, event.isTrusted);
          else if (current && event.isTrusted && event.button === 0)
            onOpenLink(documentId, href, readingAnchor?.());
        };
        doc.addEventListener("click", followLink);
        doc.addEventListener("auxclick", linkDestination);
        doc.addEventListener("keydown", handleViewKey, true);
        return () => {
          doc.removeEventListener("click", followLink);
          doc.removeEventListener("auxclick", linkDestination);
          doc.removeEventListener("keydown", handleViewKey, true);
        };
      };
      const scroller = doc.scrollingElement;
      if (
        scroller === null ||
        doc.querySelector("[data-md-source-line]") === null
      ) {
        disposeDocument = connectHandlers();
        return;
      }
      const preserveIndependentPosition =
        !synchronized &&
        lastConnection.current?.document === doc &&
        lastConnection.current.documentId === documentId;
      lastConnection.current = { document: doc, documentId };
      const spacingStyle =
        doc.head.querySelector<HTMLStyleElement>(
          "style[data-md-writing-spacing]",
        ) ?? doc.createElement("style");
      spacingStyle.dataset.mdWritingSpacing = "";
      const applyLayout = () => {
        const { lineHeight, paragraphGap, wrapCode } = displayedLayout.current;
        doc.body?.toggleAttribute("data-md-wrap-preview-code", wrapCode);
        const css =
          (lineHeight === null
            ? ""
            : `body { line-height: ${lineHeight}; }\n`) +
          (paragraphGap === null
            ? ""
            : `
p:has(+ p),
.md-preview-block:has(+ .md-preview-block > p:first-child) > p:last-child {
  margin-block-end: ${paragraphGap}em;
}
p + p,
.md-preview-block:has(> p:last-child) + .md-preview-block > p:first-child {
  margin-block-start: ${paragraphGap}em;
}`) +
          (wrapCode ? previewCodeWrappingCss : "");
        if (spacingStyle.textContent === css) return false;
        spacingStyle.textContent = css;
        if (!spacingStyle.isConnected) doc.head.append(spacingStyle);
        return true;
      };
      applyLayout();
      const disposeCodeCopy = installPreviewCodeCopy(doc);
      let disposeCodeLineNumbers: (() => void) | undefined;
      const decorateCodeLines = (enabled: boolean) => {
        if (enabled)
          disposeCodeLineNumbers ??= installPreviewCodeLineNumbers(doc);
        else {
          disposeCodeLineNumbers?.();
          disposeCodeLineNumbers = undefined;
        }
      };
      updateCodeLineNumbers.current = decorateCodeLines;
      decorateCodeLines(displayedCodeLineNumbers.current);
      let disposed = false;
      const isLive = () =>
        !disposed &&
        iframe.contentDocument === doc &&
        iframe.clientHeight > 0 &&
        scroller.clientHeight > 0;
      let expectedPreviewTop: number | null = null;
      let observedPreviewTop = scroller.scrollTop;
      let expectedEditorAnchor: SourceScrollAnchor | null = null;
      let syncingEditor = false;
      let resizing = false;
      let driver = intent.current.driver;
      let animation = 0;
      let cachedBlocks: PreviewScrollBlock[] | null = null;
      let cachedRows: Map<number, HTMLElement | null> | null = null;
      const rowForLine = (line: number) => {
        if (cachedRows === null) {
          cachedRows = new Map();
          for (const row of doc.querySelectorAll<HTMLElement>(
            "tr[data-md-source-row]",
          )) {
            const number = Number(row.dataset.mdSourceRow);
            if (!Number.isInteger(number) || number < 1) continue;
            cachedRows.set(number, cachedRows.has(number) ? null : row);
          }
        }
        return cachedRows.get(line) ?? null;
      };
      const blocks = (): PreviewScrollBlock[] => {
        if (cachedBlocks !== null) return cachedBlocks;
        const scrollTop = scroller.scrollTop;
        const topBlocks: PreviewScrollBlock[] = [
          ...doc.querySelectorAll<HTMLElement>("[data-md-source-line]"),
        ].map((element) => {
          const bounds = element.getBoundingClientRect();
          return {
            line: Number(element.dataset.mdSourceLine),
            endLine: Number(element.dataset.mdSourceEnd),
            top: bounds.top + scrollTop,
            height: Math.max(1, bounds.height),
          };
        });
        const subBlocks: PreviewScrollBlock[] = [];
        for (const row of doc.querySelectorAll<HTMLElement>(
          "tr[data-md-source-row]",
        )) {
          const line = Number(row.dataset.mdSourceRow);
          const bounds = row.getBoundingClientRect();
          if (!Number.isInteger(line) || line < 1 || bounds.height <= 0)
            continue;
          subBlocks.push({
            line,
            endLine: line + 1,
            top: bounds.top + scrollTop,
            height: bounds.height,
          });
        }
        for (const item of doc.querySelectorAll<HTMLElement>(
          "li[data-md-source-item]",
        )) {
          const line = Number(item.dataset.mdSourceItem);
          const endLine = Number(item.dataset.mdSourceItemEnd);
          const bounds = item.getBoundingClientRect();
          if (
            !Number.isInteger(line) ||
            !Number.isInteger(endLine) ||
            line < 1 ||
            endLine <= line ||
            bounds.height <= 0
          )
            continue;
          subBlocks.push({
            line,
            endLine,
            top: bounds.top + scrollTop,
            height: bounds.height,
          });
        }
        cachedBlocks = refinePreviewScrollBlocks(topBlocks, subBlocks);
        return cachedBlocks;
      };
      const readingAnchor = () =>
        previewAnchorForTop(
          blocks(),
          scroller.scrollTop,
          scroller.scrollHeight - scroller.clientHeight,
        );
      const setPreview = (anchor: SourceScrollAnchor) => {
        if (!isLive()) return;
        const items = blocks();
        let block = items[0];
        for (const candidate of items) {
          if (candidate.line > anchor.line) break;
          block = candidate;
        }
        // Source lines can have very different wrapped heights. Keep a block
        // fraction measured in the editor instead of counting those lines.
        const mapped =
          anchor.edge === undefined &&
          anchor.endLine === undefined &&
          block !== undefined &&
          block.endLine > block.line + 1
            ? sourceEditor.getScrollAnchor({
                line: block.line,
                endLine: block.endLine,
              })
            : anchor;
        const maximumTop = scroller.scrollHeight - scroller.clientHeight;
        const mappedTop = previewTopForAnchor(items, mapped, maximumTop);
        const followsTable =
          synchronized &&
          current &&
          driver === "editor" &&
          intent.current.followTable;
        const line = followsTable ? sourceEditor.getVisibleTableLine() : null;
        const row = line === null ? null : rowForLine(line);
        const bounds = row?.getBoundingClientRect();
        const measuredRow =
          bounds && bounds.height > 0
            ? { top: bounds.top + scroller.scrollTop, height: bounds.height }
            : null;
        const top =
          followsTable && (mapped.edge === undefined || measuredRow !== null)
            ? previewTopForVisibleTableLine(
                items,
                mappedTop,
                line,
                scroller.clientHeight,
                maximumTop,
                measuredRow,
              )
            : mappedTop;
        scroller.scrollTop = top;
        expectedPreviewTop = scroller.scrollTop;
        observedPreviewTop = scroller.scrollTop;
        positions.set(
          documentId,
          top === mappedTop
            ? mapped
            : previewAnchorForTop(items, scroller.scrollTop, maximumTop),
        );
      };
      const mirrorEditor = (anchor: SourceScrollAnchor) => {
        if (!isLive()) return;
        syncingEditor = true;
        sourceEditor.scrollToAnchor(anchor, (actual, cancelled) => {
          expectedEditorAnchor = cancelled ? null : actual;
          syncingEditor = false;
          resizing = false;
        });
      };
      const fromEditor = (reason?: "input" | "layout" | "edit" | "reveal") => {
        if (reason === "input" || reason === "edit" || reason === "reveal") {
          intent.current.followTable = reason === "edit";
          intent.current.driver = "editor";
          resizing = false;
          driver = "editor";
          expectedEditorAnchor = null;
        }
        if (!synchronized || !current || !isLive()) return;
        if (reason === "reveal") {
          // Establish the expected preview position before a delayed native
          // scroll from the earlier preview gesture can requeue navigation.
          cancelAnimationFrame(animation);
          setPreview(sourceEditor.getScrollAnchor());
          return;
        }
        if (reason === "layout" && driver === "preview") {
          refreshLayout();
          return;
        }
        if (syncingEditor || resizing) return;
        const anchor = sourceEditor.getScrollAnchor();
        if (
          expectedEditorAnchor !== null &&
          (anchor.edge !== undefined
            ? anchor.edge === expectedEditorAnchor.edge
            : expectedEditorAnchor.edge === undefined &&
              anchor.line === expectedEditorAnchor.line &&
              Math.abs(anchor.fraction - expectedEditorAnchor.fraction) < 0.08)
        ) {
          // One measured jump can emit several scroll events. Its boundary
          // remains the same even when wrapping changes the line at the top.
          return;
        }
        expectedEditorAnchor = null;
        driver = "editor";
        cancelAnimationFrame(animation);
        animation = requestAnimationFrame(() =>
          setPreview(sourceEditor.getScrollAnchor()),
        );
      };
      const fromPreview = () => {
        if (!isLive()) return;
        observedPreviewTop = scroller.scrollTop;
        if (
          expectedPreviewTop !== null &&
          Math.abs(scroller.scrollTop - expectedPreviewTop) < 2
        ) {
          // A measured jump may emit several identical scroll events.
          return;
        }
        expectedPreviewTop = null;
        const anchor = previewAnchorForTop(
          blocks(),
          scroller.scrollTop,
          scroller.scrollHeight - scroller.clientHeight,
        );
        positions.set(documentId, anchor);
        if (current) sourceEditor.setOutlineReadingAnchor(anchor);
        intent.current.followTable = false;
        intent.current.driver = "preview";
        driver = "preview";
        if (synchronized && current) {
          cancelAnimationFrame(animation);
          animation = requestAnimationFrame(() => {
            mirrorEditor(anchor);
          });
        }
      };
      const navigateFragment = (href: string, trusted: boolean) => {
        if (!isLive()) return;
        let fragment = href.slice(1);
        try {
          fragment = decodeURIComponent(fragment);
        } catch {
          // Keep malformed percent escapes literal instead of navigating away.
        }
        const target =
          fragment === ""
            ? doc.body
            : (doc.getElementById(fragment) ??
              doc.getElementById(`user-content-${fragment}`));
        const origin =
          target !== null && trusted && current ? readingAnchor() : undefined;
        expectedPreviewTop = null;
        intent.current.followTable = false;
        intent.current.driver = "preview";
        driver = "preview";
        if (fragment === "") scroller.scrollTop = 0;
        else target?.scrollIntoView({ block: "start", inline: "nearest" });
        observedPreviewTop = scroller.scrollTop;
        if (target !== null) {
          if (!target.hasAttribute("tabindex")) {
            target.setAttribute("tabindex", "-1");
            target.addEventListener(
              "blur",
              () => target.removeAttribute("tabindex"),
              { once: true },
            );
          }
          target.focus({ preventScroll: true });
        }
        if (origin !== undefined)
          onRememberLinkJump(documentId, origin, readingAnchor());
      };
      const disposeHandlers = connectHandlers(navigateFragment, readingAnchor);
      doc.addEventListener("scroll", fromPreview, { passive: true });
      // WebKit suppresses event listeners attached inside script-disabled
      // sandboxed iframes; observe scrollTop from the parent context so
      // preview-to-editor sync works on WKWebView and WebKitGTK without
      // adding allow-scripts.
      const scrollPoll = usesWebKitSandboxedEvents
        ? window.setInterval(() => {
            if (!isLive()) return;
            const top = scroller.scrollTop;
            if (Math.abs(top - observedPreviewTop) < 1) return;
            observedPreviewTop = top;
            fromPreview();
          }, 50)
        : 0;
      sourceEditor.setScrollListener(fromEditor);
      if (preserveIndependentPosition && isLive()) {
        // A later scroll can arrive after cleanup but before reconnection.
        // Keep the live position of this same independent preview document.
        positions.set(
          documentId,
          previewAnchorForTop(
            blocks(),
            scroller.scrollTop,
            scroller.scrollHeight - scroller.clientHeight,
          ),
        );
      }
      if (linkReturn !== undefined && current && isLive()) {
        driver = "preview";
        intent.current.driver = "preview";
        intent.current.followTable = false;
        setPreview(linkReturn);
        iframe.focus({ preventScroll: true });
        queueMicrotask(() => {
          if (isLive()) onLinkReturnApplied(linkReturn);
        });
      } else {
        setPreview(
          synchronized && driver === "editor"
            ? sourceEditor.getScrollAnchor()
            : (positions.get(documentId) ?? sourceEditor.getScrollAnchor()),
        );
      }
      const refreshLayout = () => {
        cachedBlocks = null;
        if (!isLive()) return;
        if (driver === "preview") resizing = true;
        cancelAnimationFrame(animation);
        animation = requestAnimationFrame(() => {
          if (!isLive()) return;
          if (driver === "editor" && synchronized && current) {
            resizing = false;
            setPreview(sourceEditor.getScrollAnchor());
          } else {
            const anchor =
              positions.get(documentId) ?? sourceEditor.getScrollAnchor();
            setPreview(anchor);
            if (driver === "preview" && synchronized && current)
              mirrorEditor(anchor);
            else resizing = false;
          }
        });
      };
      const reflowLayout = () => {
        if (applyLayout()) refreshLayout();
      };
      updateLayout.current = reflowLayout;
      const resize = new ResizeObserver(refreshLayout);
      if (doc.body !== null) resize.observe(doc.body);
      resize.observe(iframe);
      disposeDocument = () => {
        disposed = true;
        if (updateCodeLineNumbers.current === decorateCodeLines)
          updateCodeLineNumbers.current = null;
        if (updateLayout.current === reflowLayout) updateLayout.current = null;
        disposeCodeLineNumbers?.();
        disposeCodeCopy();
        cancelAnimationFrame(animation);
        window.clearInterval(scrollPoll);
        resize.disconnect();
        doc.removeEventListener("scroll", fromPreview);
        disposeHandlers();
        sourceEditor.setOutlineReadingAnchor(null);
        sourceEditor.setScrollListener(null);
      };
    };
    attach.current = connect;
    // Poll for this navigation's marked DOM, without waiting for its images.
    connectionFrame = requestAnimationFrame(connect);
    return () => {
      released = true;
      cancelAnimationFrame(connectionFrame);
      attach.current = null;
      disposeDocument?.();
    };
  }, [
    getSourceEditor,
    synchronized,
    current,
    positions,
    documentId,
    html,
    onViewKey,
    onOpenLink,
    onRememberLinkJump,
    linkReturn,
    onLinkReturnApplied,
  ]);

  return (
    <iframe
      ref={frame}
      title="Markdown 实时预览"
      sandbox="allow-same-origin"
      onLoad={() => attach.current?.()}
    />
  );
}
