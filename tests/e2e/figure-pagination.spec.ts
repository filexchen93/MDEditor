import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { markdown } from "../fixtures/figure-pagination.mjs";

async function source(page: Page) {
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.press("ControlOrMeta+a");
  return editor.evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
}

async function inspectPdf(bytes: Uint8Array) {
  const loading = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const pdf = await loading.promise;
  try {
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const items = (await page.getTextContent()).items.filter(
        (item) => "str" in item,
      );
      pages.push({
        number,
        width: viewport.width,
        height: viewport.height,
        items,
        text: items
          .map((item) => item.str)
          .join("")
          .replace(/\s/gu, ""),
      });
      page.cleanup();
    }
    return pages;
  } finally {
    await loading.destroy();
  }
}

for (const [paper, orientation, margin, marginMm] of [
  ["A4", "portrait", "normal", 20],
  ["A4", "landscape", "narrow", 10],
  ["Letter", "portrait", "wide", 30],
  ["Letter", "landscape", "wide", 30],
] as const) {
  test(`complete twelve-node figure fits one ${paper} ${orientation} page with ${margin} margins`, async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Markdown 源码编辑器" })
      .fill(markdown);
    await page.locator(".export-menu > summary").click();
    await page.getByRole("combobox", { name: "打印纸张" }).selectOption(paper);
    await page
      .getByRole("combobox", { name: "打印方向" })
      .selectOption(orientation);
    await page.getByRole("combobox", { name: "打印边距" }).selectOption(margin);
    const pending = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "导出带样式 HTML", exact: true })
      .click();
    const file = testInfo.outputPath("figure.html");
    await (await pending).saveAs(file);
    const html = await readFile(file, "utf8");
    const output = await page.context().newPage();
    let printed: Uint8Array;
    try {
      await output.setContent(html, { waitUntil: "load" });
      await output.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((image) => image.decode()));
      });
      const image = output.locator(".md-diagram-mermaid img");
      const screen = await image.boundingBox();
      expect(screen).not.toBeNull();
      await output.emulateMedia({ media: "print" });
      printed = await output.pdf({
        path: testInfo.outputPath("figure.pdf"),
        preferCSSPageSize: true,
        printBackground: true,
      });
      await output.emulateMedia({ media: "screen" });
      expect(await image.boundingBox()).toEqual(screen);
    } finally {
      await output.close();
    }
    const pages = await inspectPdf(printed);
    const first = pages.filter((value) => value.text.includes("步骤01"));
    const last = pages.filter((value) => value.text.includes("TALL_LAST"));
    expect(first).toHaveLength(1);
    expect(last).toHaveLength(1);
    expect(first[0]!.number).toBe(last[0]!.number);
    for (let index = 1; index <= 12; index++) {
      expect(first[0]!.text).toContain(`步骤${String(index).padStart(2, "0")}`);
    }
    const allText = pages.map((value) => value.text).join("");
    for (const marker of ["CHART_BEFORE", "CHART_AFTER", "FINAL_MARKER"])
      expect(allText.split(marker)).toHaveLength(2);
    const boundary = (marginMm / 25.4) * 72;
    for (const value of pages) {
      for (const item of value.items.filter((item) => item.str.trim() !== "")) {
        expect(item.transform[4], item.str).toBeGreaterThanOrEqual(
          boundary - 1,
        );
        expect(item.transform[4] + item.width, item.str).toBeLessThanOrEqual(
          value.width - boundary + 1,
        );
        expect(item.transform[5], item.str).toBeGreaterThanOrEqual(
          boundary - 1,
        );
        expect(
          item.transform[5] +
            Math.hypot(Number(item.transform[0]), Number(item.transform[1])),
          item.str,
        ).toBeLessThanOrEqual(value.height - boundary + 2);
      }
    }
    expect(await source(page)).toBe(markdown);
    await testInfo.attach("figure-page-proof", {
      body: JSON.stringify(
        { paper, orientation, margin, pages, sourcePreserved: true },
        null,
        2,
      ),
      contentType: "application/json",
    });
  });
}
