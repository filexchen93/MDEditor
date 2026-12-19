import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import { createPrintStressMarkdown } from "../fixtures/print-layout.js";
import {
  createTableColumnMarkdown,
  tableColumnUrl,
} from "../fixtures/table-columns.mjs";

interface PrintProbeWindow extends Window {
  __printLayoutReady?: boolean;
  __printCalls?: number;
  __releasePrintFonts?: () => void;
  __releasePrintImage?: () => void;
}

for (const [pageSize, orientation, margin, marginMm] of [
  ["A4", "portrait", "normal", 20],
  ["Letter", "landscape", "wide", 30],
] as const) {
  test(`table columns preserve readable labels, long URLs and twelve columns in ${pageSize} ${orientation}`, async ({
    page,
  }, testInfo) => {
    const original = createTableColumnMarkdown();
    await exportHtml(page, original);
    await page
      .getByRole("combobox", { name: "打印纸张" })
      .selectOption(pageSize);
    await page
      .getByRole("combobox", { name: "打印方向" })
      .selectOption(orientation);
    await page.getByRole("combobox", { name: "打印边距" }).selectOption(margin);
    const html = await downloadHtml(page);
    const pages = await inspectPdf(
      await printPdf(page, html, testInfo.outputPath("table-columns.pdf")),
    );
    const text = pages
      .map((printed) => printed.text)
      .join("")
      .replace(/\s/gu, "");
    expect(
      pages.some((printed) =>
        printed.items.some((item) => item.str.trim() === "TALL_ROW"),
      ),
    ).toBe(true);
    expect(text).toContain(tableColumnUrl);
    for (const [prefix, count] of [
      ["TCELL", 16],
      ["WIDE", 12],
    ] as const) {
      for (let index = 0; index < count; index++) {
        const marker = `${prefix}_${String(index).padStart(3, "0")}`;
        expect(text.split(marker).length - 1, marker).toBe(1);
      }
    }
    const boundary = (marginMm / 25.4) * 72;
    for (const printed of pages) {
      for (const item of printed.items.filter(
        (item) => item.str.trim() !== "",
      )) {
        expect(item.transform[4], item.str).toBeGreaterThanOrEqual(
          boundary - 1,
        );
        expect(item.transform[4] + item.width, item.str).toBeLessThanOrEqual(
          printed.width - boundary + 1,
        );
      }
      expect(printed.text.replace(/\s/gu, "")).toContain(
        `第${printed.number}/${pages.length}页`,
      );
    }
    expect(text).toContain("COLUMN_FINAL_MARKER");
    expect(await downloadHtml(page)).toBe(html);
  });
}

async function exportHtml(page: Page, source: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(source);
  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("textbox", { name: "PDF 页眉模板" }).fill("${title}");
  await page
    .getByRole("textbox", { name: "PDF 页脚模板" })
    .fill("第 ${pageNo} / ${pageCount} 页");
}

async function downloadHtml(page: Page) {
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();
  const path = await (await downloaded).path();
  if (path === null) throw new Error("HTML export has no download path");
  return readFile(path, "utf8");
}

async function printPdf(page: Page, html: string, path: string) {
  const output = await page.context().newPage();
  try {
    await output.setContent(html, { waitUntil: "load" });
    await output.evaluate(() => document.fonts.ready);
    return await output.pdf({
      path,
      preferCSSPageSize: true,
      outline: true,
      tagged: true,
    });
  } finally {
    await output.close();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function inspectOutline(bytes: Uint8Array) {
  const loading = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const pdf = await loading.promise;
  const entries: { title: string; depth: number; page: number }[] = [];
  async function walk(items: unknown, depth = 0) {
    if (!Array.isArray(items))
      throw new Error("PDF outline children are not an array");
    for (const item of items) {
      if (!isRecord(item) || typeof item.title !== "string")
        throw new Error("PDF outline title is missing");
      const destination: unknown =
        typeof item.dest === "string"
          ? await pdf.getDestination(item.dest)
          : item.dest;
      const reference: unknown = Array.isArray(destination)
        ? destination[0]
        : null;
      if (
        !isRecord(reference) ||
        typeof reference.num !== "number" ||
        typeof reference.gen !== "number"
      )
        throw new Error("PDF outline destination is missing a page reference");
      entries.push({
        title: item.title,
        depth,
        page:
          (await pdf.getPageIndex({ num: reference.num, gen: reference.gen })) +
          1,
      });
      await walk(item.items, depth + 1);
    }
  }
  try {
    await walk((await pdf.getOutline()) ?? []);
    return entries;
  } finally {
    await loading.destroy();
  }
}

async function inspectPdf(bytes: Uint8Array) {
  const loading = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const pdf = await loading.promise;
  try {
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const textItems = content.items.filter((item) => "str" in item);
      const annotations: unknown[] = await page.getAnnotations();
      const links = [];
      for (const annotation of annotations) {
        if (!isRecord(annotation) || annotation.annotationType !== 2) continue;
        let destination: unknown = annotation.dest;
        if (typeof destination === "string") {
          destination = await pdf.getDestination(destination);
        }
        const reference: unknown = Array.isArray(destination)
          ? destination[0]
          : null;
        const targetPage =
          isRecord(reference) &&
          typeof reference.num === "number" &&
          typeof reference.gen === "number"
            ? (await pdf.getPageIndex({
                num: reference.num,
                gen: reference.gen,
              })) + 1
            : typeof reference === "number"
              ? reference + 1
              : null;
        links.push({ url: annotation.url, targetPage });
      }
      pages.push({
        number,
        width: viewport.width,
        height: viewport.height,
        text: textItems
          .map((item) => item.str)
          .join("")
          .normalize("NFKC")
          .replaceAll("\u2EDA", "页")
          .replaceAll("\u2ED3", "长"),
        items: textItems,
        links,
      });
      page.cleanup();
    }
    return pages;
  } finally {
    await loading.destroy();
  }
}

test("long Chinese tables, code and quotes print completely with live PDF links", async ({
  page,
}, testInfo) => {
  const source = createPrintStressMarkdown();
  await exportHtml(page, source);
  const html = await downloadHtml(page);
  const bytes = await printPdf(
    page,
    html,
    testInfo.outputPath("long-document.pdf"),
  );
  const pages = await inspectPdf(bytes);
  const outline = await inspectOutline(bytes);
  expect(outline.map(({ title, depth }) => ({ title, depth }))).toEqual([
    { title: "中文打印分页验收", depth: 0 },
    { title: "连续表格", depth: 1 },
    { title: "连续代码", depth: 1 },
    { title: "超高单元格", depth: 1 },
    { title: "连续引用", depth: 1 },
    { title: "文末验收", depth: 0 },
  ]);
  expect(pages.length).toBeGreaterThan(3);
  const text = pages.map((item) => item.text).join("");
  expect(text).toContain("中文打印分页验收");
  expect(text.replace(/\s/gu, "")).toContain("组合字符é与emoji🙂");
  expect(
    pages.some((page) =>
      page.items.some((item) => item.str.trim() === "TALL_ROW"),
    ),
  ).toBe(true);
  const bodyText = pages
    .map((item) =>
      item.text
        .replace(/未命名/gu, "")
        .replace(/第\s*\d+\s*\/\s*\d+\s*页/gu, ""),
    )
    .join("");
  expect(bodyText.replace(/\s/gu, "")).toContain(
    `WIDE_START_${"abcdefghij".repeat(90)}_WIDE_END`,
  );
  for (const [prefix, count] of [
    ["ROW", 55],
    ["CODE", 55],
    ["CELL", 160],
    ["QUOTE", 40],
  ] as const) {
    for (let index = 0; index < count; index += 1) {
      const marker = `${prefix}_${String(index).padStart(3, "0")}`;
      expect(text.split(marker).length - 1, marker).toBe(1);
    }
  }
  // These markers occur after the TOC: the actual headings must stay with
  // the start of their contents, rather than strand headings on prior pages.
  for (const [heading, marker] of [
    ["连续表格", "ROW_000"],
    ["连续代码", "CODE_000"],
    ["超高单元格", "CELL_000"],
    ["连续引用", "QUOTE_000"],
    ["文末验收", "FINAL_MARKER"],
  ]) {
    expect(
      pages.find((item) => item.text.includes(marker ?? ""))?.text,
    ).toContain(heading);
    expect(outline.find((item) => item.title === heading)?.page).toBe(
      pages.find((item) => item.text.includes(marker ?? ""))?.number,
    );
  }
  expect(pages[0]?.text).toContain("ROW_000");
  const margin = (20 / 25.4) * 72;
  for (const printed of pages) {
    expect(printed.width).toBeCloseTo((210 / 25.4) * 72, 0);
    expect(printed.height).toBeCloseTo((297 / 25.4) * 72, 0);
    expect(printed.text.replace(/\s/gu, "")).toContain(
      `第${printed.number}/${pages.length}页`,
    );
    if (/ROW_\d{3}/u.test(printed.text)) {
      expect(printed.text).toContain("中文表头");
    }
    for (const item of printed.items.filter((item) => item.str.trim() !== "")) {
      expect(item.transform[4], item.str).toBeGreaterThanOrEqual(margin - 1);
      expect(
        (item.transform[4] ?? 0) + item.width,
        item.str,
      ).toBeLessThanOrEqual(printed.width - margin + 1);
    }
  }
  const links = pages.flatMap((item) => item.links);
  expect(links.some((link) => link.url === "https://example.com/print")).toBe(
    true,
  );
  const finalPage = pages.find((item) => item.text.includes("FINAL_MARKER"));
  expect(finalPage).toBeDefined();
  expect(links.some((link) => link.targetPage === finalPage?.number)).toBe(
    true,
  );
  // Re-exporting after printing must preserve the full canonical source,
  // including content beyond CodeMirror's visible viewport.
  expect(await downloadHtml(page)).toBe(html);
});

test("PDF bookmarks preserve repeated words, duplicate chapters and rich heading glyphs", async ({
  page,
}, testInfo) => {
  const source = [
    "# 标题边界 é🙂",
    "",
    "BODY_START",
    "",
    "## **粗体 gjpqy** _斜体_ [链接](https://example.com/) `代码`",
    "",
    "BODY_FORMATTED",
    "",
    "## 原文原文",
    "",
    "BODY_FIRST",
    "",
    "### 上标<sup>2</sup>与下标<sub>2</sub>",
    "",
    "BODY_SCRIPT",
    "",
    "## 原文原文",
    "",
    "BODY_SECOND",
    "",
  ].join("\n");
  await exportHtml(page, source);
  const html = await downloadHtml(page);
  const bytes = await printPdf(
    page,
    html,
    testInfo.outputPath("rich-heading.pdf"),
  );
  const outline = await inspectOutline(bytes);
  expect(
    outline.map(({ title, depth }) => ({
      title: title.replace(/\s/gu, ""),
      depth,
    })),
  ).toEqual([
    { title: "标题边界é🙂", depth: 0 },
    { title: "粗体gjpqy斜体链接代码", depth: 1 },
    { title: "原文原文", depth: 1 },
    { title: "上标2与下标2", depth: 2 },
    { title: "原文原文", depth: 1 },
  ]);
  const pages = await inspectPdf(bytes);
  for (const [index, marker] of [
    "BODY_START",
    "BODY_FORMATTED",
    "BODY_FIRST",
    "BODY_SCRIPT",
    "BODY_SECOND",
  ].entries())
    expect(outline[index]?.page).toBe(
      pages.find((item) => item.text.includes(marker))?.number,
    );
  expect(await downloadHtml(page)).toBe(html);
});

test("Letter landscape honors chapter and manual breaks without empty pages", async ({
  page,
}, testInfo) => {
  const source = [
    "# 第一章",
    "",
    "CHAPTER_ONE 中文正文。",
    "",
    "```text",
    `LANDSCAPE_START_${"abcdefghij".repeat(30)}_LANDSCAPE_END`,
    "```",
    "",
    "# 第二章",
    "",
    "CHAPTER_TWO 中文正文。",
    "",
    '<div class="page-break"></div>',
    "",
    "# 第三章",
    "",
    "CHAPTER_THREE 中文正文。",
  ].join("\n");
  await exportHtml(page, source);
  await page.getByRole("combobox", { name: "打印纸张" }).selectOption("Letter");
  await page
    .getByRole("combobox", { name: "打印方向" })
    .selectOption("landscape");
  await page.getByRole("combobox", { name: "打印边距" }).selectOption("narrow");
  await page.getByRole("checkbox", { name: "一级标题间分页" }).check();
  const html = await downloadHtml(page);
  const pages = await inspectPdf(
    await printPdf(page, html, testInfo.outputPath("chapters.pdf")),
  );
  expect(pages).toHaveLength(3);
  for (const [index, marker] of [
    "CHAPTER_ONE",
    "CHAPTER_TWO",
    "CHAPTER_THREE",
  ].entries()) {
    expect(pages[index]?.text).toContain(marker);
    expect(pages[index]?.width).toBeCloseTo(792, 0);
    expect(pages[index]?.height).toBeCloseTo(612, 0);
  }
  expect(pages[0]?.text.replace(/\s/gu, "")).toContain(
    `LANDSCAPE_START_${"abcdefghij".repeat(30)}_LANDSCAPE_END`,
  );
});

test("system printing waits for image decoding and fonts and removes its frame", async ({
  page,
}) => {
  await exportHtml(
    page,
    "# 打印资源验收\n\n![有效图片](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8ioAAAAASUVORK5CYII=)",
  );
  await page.evaluate(() => {
    const root = window as PrintProbeWindow;
    root.__printCalls = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (
            !(node instanceof HTMLIFrameElement) ||
            !node.classList.contains("document-print-frame")
          )
            continue;
          observer.disconnect();
          node.addEventListener(
            "load",
            () => {
              const child = node.contentWindow;
              const document = node.contentDocument;
              if (child === null || document === null) return;
              Object.defineProperty(document, "fonts", {
                value: {
                  ready: new Promise<void>((resolve) => {
                    root.__releasePrintFonts = resolve;
                  }),
                },
              });
              const image = document.images[0];
              if (image === undefined) throw new Error("Print image not found");
              image.decode = () =>
                new Promise<void>((resolve) => {
                  root.__releasePrintImage = resolve;
                });
              child.print = () => {
                root.__printCalls = (root.__printCalls ?? 0) + 1;
                child.dispatchEvent(new Event("afterprint"));
              };
              root.__printLayoutReady = true;
            },
            { capture: true, once: true },
          );
        }
      }
    });
    observer.observe(document.body, { childList: true });
  });
  await page.getByRole("button", { name: "打印 / PDF" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as PrintProbeWindow).__printLayoutReady),
    )
    .toBe(true);
  expect(
    await page.evaluate(() => (window as PrintProbeWindow).__printCalls),
  ).toBe(0);
  await page.evaluate(async () => {
    (window as PrintProbeWindow).__releasePrintFonts?.();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  });
  expect(
    await page.evaluate(() => (window as PrintProbeWindow).__printCalls),
  ).toBe(0);
  await page.evaluate(() =>
    (window as PrintProbeWindow).__releasePrintImage?.(),
  );
  await expect(page.getByRole("status")).toContainText("已打开系统打印");
  expect(
    await page.evaluate(() => (window as PrintProbeWindow).__printCalls),
  ).toBe(1);
  await expect(page.locator(".document-print-frame")).toHaveCount(0);
});

test("an undecodable print image reports its label and cleans up without opening print", async ({
  page,
}) => {
  await exportHtml(
    page,
    "# 错误定位\n\n![流程图](data:image/png;base64,aGVsbG8=)",
  );
  await page.evaluate(() => {
    const root = window as PrintProbeWindow;
    root.__printCalls = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (
            node instanceof HTMLIFrameElement &&
            node.classList.contains("document-print-frame")
          ) {
            node.addEventListener("load", () => {
              if (node.contentWindow !== null)
                node.contentWindow.print = () => {
                  root.__printCalls = 1;
                };
            });
          }
        }
      }
    });
    observer.observe(document.body, { childList: true });
  });
  await page.getByRole("button", { name: "打印 / PDF" }).click();
  await expect(page.getByRole("status")).toContainText(
    "打印图片加载失败：第 1 张（流程图）",
  );
  expect(
    await page.evaluate(() => (window as PrintProbeWindow).__printCalls),
  ).toBe(0);
  await expect(page.locator(".document-print-frame")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "打印 / PDF" })).toBeEnabled();
});

test("a stalled print layout times out and unlocks the export controls", async ({
  page,
}) => {
  await exportHtml(page, "# 字体加载超时\n\n正文保留。");
  await page.clock.install();
  await page.evaluate(() => {
    const root = window as PrintProbeWindow;
    root.__printCalls = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (
            !(node instanceof HTMLIFrameElement) ||
            !node.classList.contains("document-print-frame")
          )
            continue;
          observer.disconnect();
          node.addEventListener(
            "load",
            () => {
              if (node.contentDocument === null || node.contentWindow === null)
                return;
              Object.defineProperty(node.contentDocument, "fonts", {
                value: { ready: new Promise<void>(() => undefined) },
              });
              node.contentWindow.print = () => {
                root.__printCalls = 1;
              };
              root.__printLayoutReady = true;
            },
            { capture: true, once: true },
          );
        }
      }
    });
    observer.observe(document.body, { childList: true });
  });
  await page.getByRole("button", { name: "打印 / PDF" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as PrintProbeWindow).__printLayoutReady),
    )
    .toBe(true);
  await page.clock.fastForward(15_001);
  await expect(page.getByRole("status")).toContainText("打印布局加载超时");
  expect(
    await page.evaluate(() => (window as PrintProbeWindow).__printCalls),
  ).toBe(0);
  await expect(page.locator(".document-print-frame")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "打印 / PDF" })).toBeEnabled();
});

test("dark-theme quotes retain readable ink on the white print page", async ({
  page,
}, testInfo) => {
  await exportHtml(page, "# 深色主题打印\n\n> 中文引用正文。\n\n普通正文。");
  await page.getByText("设置", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "主题", exact: true })
    .selectOption("dark");
  await page.getByText("导出", { exact: true }).click();
  const html = await downloadHtml(page);
  expect(html).toContain('data-theme="dark"');
  const output = await page.context().newPage();
  try {
    await output.setContent(html);
    await output.emulateMedia({ media: "print" });
    expect(
      await output
        .locator("blockquote")
        .evaluate((quote) => getComputedStyle(quote).color),
    ).toBe("rgb(85, 85, 85)");
    expect(
      await output
        .locator("body")
        .evaluate((body) => getComputedStyle(body).backgroundColor),
    ).toBe("rgb(255, 255, 255)");
    const bytes = await output.pdf({
      path: testInfo.outputPath("dark-theme.pdf"),
      preferCSSPageSize: true,
    });
    const pages = await inspectPdf(bytes);
    expect(pages).toHaveLength(1);
    expect(pages[0]?.text).toContain("中文引用正文。");
  } finally {
    await output.close();
  }
});
