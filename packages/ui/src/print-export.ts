const printLayoutTimeout = 15_000;

async function waitForPrintLayout(
  work: Promise<unknown>,
  timeoutMs = printLayoutTimeout,
): Promise<void> {
  let timeout = 0;
  try {
    await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(
          () => reject(new Error("打印布局加载超时，请检查图片和字体后重试")),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    window.clearTimeout(timeout);
  }
}

export interface PrintLayoutProbe {
  readonly measureRemainder: (
    precedingHtml: () => string,
  ) => Promise<number | null>;
  readonly dispose: () => void;
}

/** Measure a print-only prefix without exposing scripts or a visible window. */
export async function createPrintLayoutProbe(
  html: string,
  paperWidthMm: number,
  paperHeightMm: number,
  marginMm: number,
): Promise<PrintLayoutProbe | null> {
  const frame = document.createElement("iframe");
  frame.title = "测量流程图打印布局";
  frame.setAttribute("aria-hidden", "true");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.style.cssText = `position:absolute;left:-100000px;top:0;width:${(paperWidthMm * 96) / 25.4}px;height:${(paperHeightMm * 96) / 25.4}px;border:0;opacity:0;pointer-events:none`;
  const loaded = new Promise<void>((resolve) =>
    frame.addEventListener("load", () => resolve(), { once: true }),
  );
  frame.srcdoc = html;
  document.body.append(frame);
  try {
    await waitForPrintLayout(loaded);
    const view = frame.contentWindow as (Window & typeof globalThis) | null;
    const doc = frame.contentDocument;
    if (!view || !doc) throw new Error("打印布局不可用");
    const matchesPrint = (query: string) =>
      query.split(",").some((term) => {
        if (/^\s*not\s+screen\b/iu.test(term)) return true;
        if (/\bscreen\b/iu.test(term)) return false;
        return view.matchMedia(term.replace(/\bprint\b/giu, "all")).matches;
      });
    const printRules = (rules: CSSRuleList): string =>
      [...rules]
        .map((rule) => {
          if (rule instanceof view.CSSMediaRule)
            return matchesPrint(rule.conditionText)
              ? printRules(rule.cssRules)
              : "";
          if (rule instanceof view.CSSSupportsRule)
            return `@supports ${rule.conditionText} {${printRules(rule.cssRules)}}`;
          return rule.cssText;
        })
        .join("\n");
    for (const style of doc.querySelectorAll("style"))
      if (style.sheet) style.textContent = printRules(style.sheet.cssRules);
    const contentWidth = ((paperWidthMm - 2 * marginMm) * 96) / 25.4;
    const contentHeight = ((paperHeightMm - 2 * marginMm) * 96) / 25.4;
    const deadline = performance.now() + printLayoutTimeout;
    doc.documentElement.style.width = `${contentWidth}px`;
    const dispose = () => frame.remove();
    return {
      dispose,
      async measureRemainder(precedingHtml) {
        // This bounds optional layout work, not document/export capacity.
        if (performance.now() >= deadline) return null;
        const prefix = precedingHtml();
        if (prefix.length > 4 * 1024 * 1024) return null;
        const template = doc.createElement("template");
        template.innerHTML = prefix;
        if (
          [...template.content.querySelectorAll("img")].some(
            (image) => !image.src.startsWith("data:"),
          )
        )
          return null;
        const marker = doc.createElement("div");
        doc.body.replaceChildren(template.content, marker);
        try {
          await waitForPrintLayout(
            Promise.all([
              doc.fonts.ready,
              ...[...doc.images].map((image) => image.decode()),
            ]),
            Math.max(1, deadline - performance.now()),
          );
          let extra = 0;
          const pageBreak = (position: number) => {
            const remainder = (position + extra) % contentHeight;
            if (remainder > 0.5) extra += contentHeight - remainder;
          };
          const events: { y: number; height?: number }[] = [];
          for (const element of doc.body.querySelectorAll<HTMLElement>("*")) {
            if (element === marker) break;
            const style = view.getComputedStyle(element),
              box = element.getBoundingClientRect();
            if (
              box.height <= 0 ||
              style.position === "absolute" ||
              style.position === "fixed"
            )
              continue;
            if (/^(page|always|left|right)$/u.test(style.breakBefore))
              events.push({ y: box.top });
            if (
              style.breakInside.startsWith("avoid") &&
              box.height <= contentHeight
            ) {
              let parent = element.parentElement,
                nested = false;
              while (parent && parent !== doc.body) {
                if (
                  view
                    .getComputedStyle(parent)
                    .breakInside.startsWith("avoid") &&
                  parent.getBoundingClientRect().height <= contentHeight
                ) {
                  nested = true;
                  break;
                }
                parent = parent.parentElement;
              }
              if (!nested) events.push({ y: box.top, height: box.height });
            }
            if (/^(page|always|left|right)$/u.test(style.breakAfter))
              events.push({ y: box.bottom });
          }
          for (const event of events.sort(
            (a, b) =>
              a.y - b.y ||
              Number(a.height !== undefined) - Number(b.height !== undefined),
          ))
            if (
              event.height === undefined ||
              ((event.y + extra) % contentHeight) + event.height >
                contentHeight + 0.5
            )
              pageBreak(event.y);
          const top = marker.getBoundingClientRect().top + extra;
          const available =
            (contentHeight -
              (((top % contentHeight) + contentHeight) % contentHeight)) *
            0.75;
          return Number.isFinite(available) && available > 0 ? available : null;
        } catch {
          return null;
        }
      },
    };
  } catch {
    frame.remove();
    return null;
  }
}

export async function printSafeHtml(html: string): Promise<void> {
  const frame = document.createElement("iframe");
  frame.className = "document-print-frame";
  frame.title = "打印文档";
  frame.setAttribute("aria-hidden", "true");
  // Printing needs the sandboxed-modals exception. Scripts stay disabled;
  // the shared safe HTML shell also applies its restrictive CSP.
  frame.setAttribute("sandbox", "allow-modals allow-same-origin");
  const loaded = new Promise<void>((resolve) => {
    frame.addEventListener("load", () => resolve(), { once: true });
  });
  frame.srcdoc = html;
  document.body.append(frame);
  let cleanupTimeout = 0;
  const cleanup = () => {
    window.clearTimeout(cleanupTimeout);
    frame.contentWindow?.removeEventListener("afterprint", cleanup);
    frame.removeEventListener("afterprint", cleanup);
    frame.remove();
  };
  try {
    await waitForPrintLayout(loaded);
    const printWindow = frame.contentWindow;
    const printDocument = frame.contentDocument;
    if (printWindow === null || printDocument === null) {
      throw new Error("无法读取打印文档布局");
    }
    await waitForPrintLayout(
      Promise.all([
        printDocument.fonts.ready,
        ...[...printDocument.images].map(async (image, index) => {
          try {
            await image.decode();
          } catch {
            // WebKitGTK can reject decode() for already-loaded inline images
            // inside an offscreen sandboxed iframe; only fail when the image
            // did not decode to non-zero dimensions.
            if (image.complete && image.naturalWidth > 0) return;
            const label = image.alt.trim().slice(0, 120);
            throw new Error(
              `打印图片加载失败：第 ${index + 1} 张${label === "" ? "" : `（${label}）`}`,
            );
          }
        }),
      ]),
    );
    printWindow.addEventListener("afterprint", cleanup, { once: true });
    // WebKit suppresses event listeners on script-disabled sandboxed windows;
    // also listen on the parent-owned iframe element.
    frame.addEventListener("afterprint", cleanup, { once: true });
    cleanupTimeout = window.setTimeout(cleanup, 60_000);
    printWindow.focus();
    printWindow.print();
  } catch (error) {
    cleanup();
    throw error;
  }
}
