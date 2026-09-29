import { useEffect, useRef } from "react";
import {
  installPreviewCodeCopy,
  type SourceEditor,
  type SourceScrollAnchor,
} from "@mdeditor/editor-core";
import {
  previewAnchorForTop,
  previewTopForAnchor,
  type PreviewScrollBlock,
} from "./preview-scroll.js";

interface SplitPreviewProps {
  readonly html: string;
  readonly getSourceEditor: () => SourceEditor | null;
  readonly synchronized: boolean;
  readonly current: boolean;
  readonly positions: Map<string, SourceScrollAnchor>;
  readonly documentId: string;
}

export function SplitPreview({
  html,
  getSourceEditor,
  synchronized,
  current,
  positions,
  documentId,
}: SplitPreviewProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const attach = useRef<(() => void) | null>(null);

  useEffect(() => {
    const iframe = frame.current;
    const sourceEditor = getSourceEditor();
    if (iframe === null || sourceEditor === null) return;
    let disposeDocument: (() => void) | undefined;
    const connect = () => {
      disposeDocument?.();
      const doc = iframe.contentDocument;
      const scroller = doc?.scrollingElement;
      if (
        doc === null ||
        doc === undefined ||
        scroller === null ||
        scroller === undefined
      )
        return;
      if (doc.querySelector("[data-md-source-line]") === null) return;
      const disposeCodeCopy = installPreviewCodeCopy(doc);
      let expectedPreviewTop: number | null = null;
      let expectedEditorAnchor: SourceScrollAnchor | null = null;
      let driver: "editor" | "preview" = "editor";
      let animation = 0;
      let cachedBlocks: PreviewScrollBlock[] | null = null;
      const blocks = (): PreviewScrollBlock[] => {
        if (cachedBlocks !== null) return cachedBlocks;
        const scrollTop = scroller.scrollTop;
        cachedBlocks = [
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
        return cachedBlocks;
      };
      const setPreview = (anchor: SourceScrollAnchor) => {
        const top = previewTopForAnchor(blocks(), anchor);
        scroller.scrollTop = top;
        expectedPreviewTop = scroller.scrollTop;
        positions.set(documentId, anchor);
      };
      const fromEditor = () => {
        if (!synchronized || !current) return;
        const anchor = sourceEditor.getScrollAnchor();
        if (
          expectedEditorAnchor !== null &&
          anchor.line === expectedEditorAnchor.line &&
          Math.abs(anchor.fraction - expectedEditorAnchor.fraction) < 0.08
        ) {
          expectedEditorAnchor = null;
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
        if (
          expectedPreviewTop !== null &&
          Math.abs(scroller.scrollTop - expectedPreviewTop) < 2
        ) {
          expectedPreviewTop = null;
          return;
        }
        expectedPreviewTop = null;
        const anchor = previewAnchorForTop(blocks(), scroller.scrollTop);
        positions.set(documentId, anchor);
        driver = "preview";
        if (synchronized && current) {
          cancelAnimationFrame(animation);
          animation = requestAnimationFrame(() => {
            sourceEditor.scrollToAnchor(anchor, (actual) => {
              expectedEditorAnchor = actual;
            });
          });
        }
      };
      // The frame runs no scripts. Navigation is handled by the application;
      // an untrusted link must never replace this same-origin document.
      const preventNavigation = (event: Event) => {
        const element = event.target as Element | null;
        const link =
          element?.nodeType === 1 ? element.closest("a[href]") : null;
        if (link !== null && !link.getAttribute("href")?.startsWith("#"))
          event.preventDefault();
      };
      doc.addEventListener("click", preventNavigation);
      doc.addEventListener("scroll", fromPreview, { passive: true });
      sourceEditor.setScrollListener(fromEditor);
      setPreview(
        synchronized
          ? sourceEditor.getScrollAnchor()
          : (positions.get(documentId) ?? sourceEditor.getScrollAnchor()),
      );
      const resize = new ResizeObserver(() => {
        cachedBlocks = null;
        cancelAnimationFrame(animation);
        animation = requestAnimationFrame(() => {
          if (driver === "editor" && synchronized && current)
            setPreview(sourceEditor.getScrollAnchor());
          else
            setPreview(
              positions.get(documentId) ?? sourceEditor.getScrollAnchor(),
            );
        });
      });
      if (doc.body !== null) resize.observe(doc.body);
      disposeDocument = () => {
        disposeCodeCopy();
        cancelAnimationFrame(animation);
        resize.disconnect();
        doc.removeEventListener("scroll", fromPreview);
        doc.removeEventListener("click", preventNavigation);
        sourceEditor.setScrollListener(null);
      };
    };
    attach.current = connect;
    connect();
    return () => {
      attach.current = null;
      disposeDocument?.();
    };
  }, [getSourceEditor, synchronized, current, positions, documentId]);

  return (
    <iframe
      ref={frame}
      title="Markdown 实时预览"
      sandbox="allow-same-origin"
      srcDoc={html}
      onLoad={() => attach.current?.()}
    />
  );
}
