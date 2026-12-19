/* global describe, it, window, KeyboardEvent, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import {
  copyFile,
  mkdir,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { nativeFixturePath } from "./fixtures.mjs";
import { createPrintStressMarkdown } from "../fixtures/print-layout.mjs";
import {
  createTableColumnMarkdown,
  tableColumnUrl,
} from "../fixtures/table-columns.mjs";

const run = process.env.MDEDITOR_NATIVE_RUN_DIR;
const output = path.join(run, "pdf-output.pdf");
const reportPath = path.join(run, "pdf-proof.json");
const image =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlwsAAAAASUVORK5CYII=";
const source = [
  "# 中文 PDF 原生验收🙂",
  "",
  "[toc]",
  "",
  "## 重复章节",
  "",
  "FIRST_SECTION 中文正文。[外部链接](https://example.com/pdf)",
  "",
  "### 子节",
  "",
  "公式 $E=mc^2$，正文脚注[^来源]。",
  "",
  `<img src="${image}" alt="原生图片" width="96" height="48">`,
  "",
  "```text",
  "CODE_MARKER 保留空格  和代码",
  "```",
  "",
  "# 第二章",
  "",
  "## 重复章节",
  "",
  "SECOND_SECTION 中文正文。",
  "",
  "[^来源]: NOTE_MARKER 中文注释。",
  "",
].join("\n");

async function shortcut(editor, key) {
  await browser.execute(
    (element, key) => {
      element.focus();
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, {
          key,
          code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperties(event, {
          keyCode: {
            value: key === "End" ? 35 : key.toUpperCase().charCodeAt(0),
          },
          which: {
            value: key === "End" ? 35 : key.toUpperCase().charCodeAt(0),
          },
        });
        element.dispatchEvent(event);
      }
    },
    editor,
    key,
  );
  await browser.executeAsync((done) =>
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    ),
  );
}

async function copiedSource(editor) {
  await shortcut(editor, "a");
  return browser.execute((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
    return clipboardData.getData("text/plain").replaceAll("\r\n", "\n");
  }, editor);
}

async function inspect(file) {
  const loading = getDocument({
    data: new Uint8Array(await readFile(file)),
    useSystemFonts: true,
  });
  const pdf = await loading.promise;
  try {
    const bookmarks = [];
    async function visit(items, depth) {
      for (const item of items ?? []) {
        const destination =
          typeof item.dest === "string"
            ? await pdf.getDestination(item.dest)
            : item.dest;
        const page = Number.isInteger(destination?.[0])
          ? destination[0] + 1
          : (await pdf.getPageIndex(destination[0])) + 1;
        bookmarks.push({ title: item.title, depth, page });
        await visit(item.items, depth + 1);
      }
    }
    await visit(await pdf.getOutline(), 0);
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const view = page.getViewport({ scale: 1 });
      const items = (await page.getTextContent()).items.filter(
        (item) => "str" in item,
      );
      pages.push({
        number,
        width: view.width,
        height: view.height,
        text: items.map((item) => item.str).join(""),
        items: items.map(({ str, width, transform }) => ({
          str,
          width,
          x: transform[4],
        })),
        links: (await page.getAnnotations())
          .filter((item) => item.subtype === "Link")
          .map((item) => ({ url: item.url ?? null, dest: item.dest ?? null })),
      });
    }
    return { bookmarks, pages, metadata: await pdf.getMetadata() };
  } finally {
    await loading.destroy();
  }
}

async function noticeIncludes(text) {
  return browser.waitUntil(
    async () =>
      (await $(".document-notice").isExisting()) &&
      (await $(".document-notice").getText()).includes(text),
    { timeout: 60_000, timeoutMsg: `Missing PDF notice: ${text}` },
  );
}

async function openExportMenu() {
  const summary = await $('//summary[normalize-space(.)="导出"]');
  if ((await $("details.export-menu").getAttribute("open")) === null)
    await summary.click();
}

async function exportFromMenu() {
  await openExportMenu();
  await $('//button[normalize-space(.)="导出 PDF"]').click();
}

async function chooseSelect(label, value) {
  const control = await $(`[aria-label="${label}"]`);
  await control.waitForDisplayed();
  // The embedded driver's synthetic option.click() does not select an option.
  // Dispatch the public select change event and wait for controlled state.
  await browser.execute(
    (element, selected) => {
      element.value = selected;
      element.dispatchEvent(new window.Event("change", { bubbles: true }));
    },
    control,
    value,
  );
  await browser.executeAsync((done) =>
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    ),
  );
  assert.equal(await control.getValue(), value);
}

async function chooseTheme(value) {
  const summary = await $('//summary[normalize-space(.)="设置"]');
  if (
    !(await browser.execute((element) => element.parentElement.open, summary))
  )
    await summary.click();
  await $('//button[@role="tab" and normalize-space(.)="外观"]').click();
  await chooseSelect("主题", value);
  await summary.click();
}

describe("Native PDF export", () => {
  it("exports actual bookmarked PDF with print settings, protects failed output and resumes editing", async function () {
    if (process.platform !== "win32") {
      this.skip();
      return;
    }
    const originalDisk = await readFile(nativeFixturePath(run));
    await browser.switchToWindow("main");
    await $('//button[@role="radio" and normalize-space(.)="源码"]').click();
    const editor = await $(
      '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
    );
    await editor.waitForDisplayed();
    await browser.waitUntil(() =>
      browser.execute(
        (element) =>
          !element.closest(".cm-editor").classList.contains("cm-md-hybrid"),
        editor,
      ),
    );
    await shortcut(editor, "a");
    await editor.addValue(source);
    assert.equal(await copiedSource(editor), source);
    await chooseTheme("paper");
    await $('//summary[normalize-space(.)="导出"]').click();
    await chooseSelect("打印纸张", "A4");
    await chooseSelect("打印方向", "portrait");
    await chooseSelect("打印边距", "normal");
    const chapterBreak = await $('[aria-label="一级标题间分页"]');
    if (!(await chapterBreak.isSelected())) await chapterBreak.click();
    await $('[aria-label="PDF 页眉模板"]').setValue("${title}");
    await $('[aria-label="PDF 页脚模板"]').setValue(
      "第 ${pageNo} / ${pageCount} 页",
    );
    await exportFromMenu();
    await noticeIncludes("PDF 已导出");
    const portraitBytes = await readFile(output);
    const portrait = await inspect(output);
    assert.ok(portrait.pages.length >= 2 && portrait.pages.length <= 5);
    assert.deepEqual(
      portrait.bookmarks.map(({ title, depth }) => ({ title, depth })),
      [
        { title: "中文 PDF 原生验收🙂", depth: 0 },
        { title: "重复章节", depth: 1 },
        { title: "子节", depth: 2 },
        { title: "第二章", depth: 0 },
        { title: "重复章节", depth: 1 },
      ],
    );
    const first = portrait.pages.find((page) =>
      page.text.includes("FIRST_SECTION"),
    );
    const second = portrait.pages.find((page) =>
      page.text.includes("SECOND_SECTION"),
    );
    assert.ok(first && second && second.number > first.number);
    assert.equal(portrait.bookmarks[3].page, second.number);
    assert.equal(portrait.bookmarks[1].page, first.number);
    assert.equal(portrait.bookmarks[4].page, second.number);
    assert.ok(portrait.pages.some((page) => page.text.includes("NOTE_MARKER")));
    assert.ok(
      portrait.pages
        .flatMap((page) => page.links)
        .some((link) => link.url === "https://example.com/pdf"),
    );
    for (const page of portrait.pages) {
      assert.ok(
        Math.abs(page.width - 595.28) < 1 && Math.abs(page.height - 841.89) < 1,
      );
      assert.ok(
        page.text
          .replace(/\s/gu, "")
          .includes(`第${page.number}/${portrait.pages.length}页`),
      );
    }
    await copyFile(output, path.join(run, "pdf-portrait.pdf"));
    assert.equal(await copiedSource(editor), source);
    await shortcut(editor, "End");
    const bad = "\n\n![损坏图片](data:image/png;base64,eA==)\n";
    await browser.execute(
      (element, text) => {
        element.focus();
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", text);
        element.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      editor,
      bad,
    );
    assert.equal(await copiedSource(editor), source + bad);
    await exportFromMenu();
    await noticeIncludes("PDF 导出失败");
    assert.match(await $(".document-notice").getText(), /图片加载失败/u);
    assert.deepEqual(await readFile(output), portraitBytes);
    assert.equal(await copiedSource(editor), source + bad);
    await shortcut(editor, "z");
    assert.equal(await copiedSource(editor), source);
    await browser.waitUntil(
      async () => (await browser.getWindowHandles()).length === 1,
    );
    await chooseTheme("dark");
    await openExportMenu();
    await chooseSelect("打印纸张", "Letter");
    await chooseSelect("打印方向", "landscape");
    await exportFromMenu();
    await noticeIncludes("PDF 已导出");
    const landscape = await inspect(output);
    await copyFile(output, path.join(run, "pdf-landscape.pdf"));
    assert.ok(
      landscape.pages.every(
        (page) =>
          Math.abs(page.width - 792) < 1 && Math.abs(page.height - 612) < 1,
      ),
    );
    assert.deepEqual(
      landscape.bookmarks.map(({ title, depth }) => ({ title, depth })),
      portrait.bookmarks.map(({ title, depth }) => ({ title, depth })),
    );
    assert.equal(
      landscape.bookmarks[1].page,
      landscape.pages.find((page) => page.text.includes("FIRST_SECTION"))
        .number,
    );
    assert.equal(
      landscape.bookmarks[4].page,
      landscape.pages.find((page) => page.text.includes("SECOND_SECTION"))
        .number,
    );
    assert.equal(await copiedSource(editor), source);
    assert.deepEqual(await readFile(nativeFixturePath(run)), originalDisk);
    await browser.waitUntil(
      async () => (await browser.getWindowHandles()).length === 1,
    );
    await browser.saveScreenshot(path.join(run, "pdf-export-native.png"));
    await mkdir(path.join(run, "pdf-evidence"), { recursive: true });
    await writeFile(
      reportPath,
      JSON.stringify(
        {
          status: "verified",
          portrait,
          landscape,
          sourcePreserved: true,
          failedDestinationPreserved: true,
          sourceDiskPreserved: true,
          renderWindowsClosed: true,
        },
        null,
        2,
      ),
    );
  });

  it("rejects native active elements while preserving literal code and the previous PDF", async function () {
    if (process.platform !== "win32") {
      this.skip();
      return;
    }
    await browser.switchToWindow("main");
    const editor = await $(
      '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
    );
    const before = await copiedSource(editor);
    async function invokeHtml(html) {
      const payload = Buffer.from(html, "utf8").toString("base64");
      return browser.executeAsync((bytes, done) => {
        window.__TAURI_INTERNALS__
          .invoke("export_pdf", {
            request: { bytes, suggestedName: "policy.pdf" },
          })
          .then(
            (path) => done({ path }),
            (error) => done({ failure: String(error) }),
          );
      }, payload);
    }
    const html =
      '<!doctype html><html><head><meta charset="utf-8"><title>Native PDF policy</title><style>@page{size:A4;margin:20mm}body{font-family:"Microsoft YaHei",sans-serif}</style></head><body><h1>POLICY_中文</h1><p title="<iframe>">SAFE_BODY</p><pre>&lt;script&gt;literal&lt;/script&gt; &lt;iframe&gt;literal&lt;/iframe&gt;</pre></body></html>';
    const result = await invokeHtml(html);
    assert.equal(result.failure, undefined, result.failure);
    assert.equal(await realpath(result.path), await realpath(output));
    const pdf = await inspect(output);
    assert.ok(pdf.pages.some((page) => page.text.includes("SAFE_BODY")));
    assert.ok(
      pdf.bookmarks.some((bookmark) => bookmark.title === "POLICY_中文"),
    );
    assert.match(
      pdf.pages.map((page) => page.text).join(""),
      /<script>literal<\/script>/u,
    );
    const original = await readFile(output);
    for (const active of [
      '<script>document.querySelector("h1").textContent="SCRIPT_RAN"</script>',
      '<iframe srcdoc="<h1>FRAME_RAN</h1>"></iframe>',
    ]) {
      const rejected = await invokeHtml(
        html.replace("</body>", `${active}</body>`),
      );
      assert.match(rejected.failure, /不支持的活动标签/u);
      assert.deepEqual(await readFile(output), original);
    }
    assert.equal(await copiedSource(editor), before);
    await browser.waitUntil(
      async () => (await browser.getWindowHandles()).length === 1,
    );
    await copyFile(output, path.join(run, "pdf-policy.pdf"));
    await writeFile(
      path.join(run, "pdf-policy-proof.json"),
      JSON.stringify(
        {
          status: "verified",
          scriptAndFrameRejected: true,
          literalCodePreserved: true,
          destinationPreserved: true,
          sourcePreserved: true,
          pdf,
        },
        null,
        2,
      ),
    );
  });

  it("prints the full shared long-document corpus through the native PDF menu", async function () {
    if (process.platform !== "win32") {
      this.skip();
      return;
    }
    const editor = await $(
      '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
    );
    const markdown = createPrintStressMarkdown();
    await shortcut(editor, "a");
    await editor.addValue(markdown);
    assert.equal(await copiedSource(editor), markdown);
    await chooseTheme("paper");
    await openExportMenu();
    await chooseSelect("打印纸张", "A4");
    await chooseSelect("打印方向", "portrait");
    await chooseSelect("打印边距", "normal");
    await $('[aria-label="PDF 页眉模板"]').setValue("${title}");
    await $('[aria-label="PDF 页脚模板"]').setValue(
      "第 ${pageNo} / ${pageCount} 页",
    );
    const chapterBreak = await $('[aria-label="一级标题间分页"]');
    if (await chapterBreak.isSelected()) await chapterBreak.click();
    await exportFromMenu();
    await noticeIncludes("PDF 已导出");
    const pdf = await inspect(output);
    assert.ok(pdf.pages.length > 3);
    assert.deepEqual(
      pdf.bookmarks.map(({ title, depth }) => ({ title, depth })),
      [
        { title: "中文打印分页验收", depth: 0 },
        { title: "连续表格", depth: 1 },
        { title: "连续代码", depth: 1 },
        { title: "超高单元格", depth: 1 },
        { title: "连续引用", depth: 1 },
        { title: "文末验收", depth: 0 },
      ],
    );
    const text = pdf.pages.map((page) => page.text).join("");
    assert.ok(text.replace(/\s/gu, "").includes("组合字符é与emoji🙂"));
    assert.ok(
      pdf.pages.some((page) =>
        page.items.some((item) => item.str.trim() === "TALL_ROW"),
      ),
      "short table label remains on one line",
    );
    for (const [prefix, count] of [
      ["ROW", 55],
      ["CODE", 55],
      ["CELL", 160],
      ["QUOTE", 40],
    ]) {
      for (let index = 0; index < count; index++) {
        const marker = `${prefix}_${String(index).padStart(3, "0")}`;
        assert.equal(text.split(marker).length - 1, 1, marker);
      }
    }
    const margin = (20 / 25.4) * 72;
    for (const page of pdf.pages) {
      for (const item of page.items.filter((item) => item.str.trim() !== "")) {
        assert.ok(item.x >= margin - 1, `${item.str}: left edge`);
        assert.ok(
          item.x + item.width <= page.width - margin + 1,
          `${item.str}: right edge`,
        );
      }
      assert.ok(
        page.text
          .replace(/\s/gu, "")
          .includes(`第${page.number}/${pdf.pages.length}页`),
      );
      if (/ROW_\d{3}/u.test(page.text))
        assert.ok(page.text.includes("中文表头"));
    }
    const final = pdf.pages.find((page) => page.text.includes("FINAL_MARKER"));
    assert.ok(final);
    for (const [title, marker] of [
      ["连续表格", "ROW_000"],
      ["连续代码", "CODE_000"],
      ["超高单元格", "CELL_000"],
      ["连续引用", "QUOTE_000"],
    ]) {
      const firstContent = pdf.pages.find((page) => page.text.includes(marker));
      assert.ok(firstContent);
      assert.equal(
        pdf.bookmarks.find((item) => item.title === title).page,
        firstContent.number,
      );
      assert.ok(firstContent.text.includes(title));
    }
    assert.equal(
      pdf.bookmarks.find((item) => item.title === "文末验收").page,
      final.number,
    );
    assert.equal(await copiedSource(editor), markdown);
    await browser.waitUntil(
      async () => (await browser.getWindowHandles()).length === 1,
    );
    await copyFile(output, path.join(run, "pdf-long-document.pdf"));
    await writeFile(
      path.join(run, "pdf-long-proof.json"),
      JSON.stringify(
        {
          status: "verified",
          sourcePreserved: true,
          allMarkersOnce: true,
          horizontalBounds: true,
          pdf,
        },
        null,
        2,
      ),
    );
  });

  it("keeps short labels readable and wide columns within actual PDF page margins", async function () {
    if (process.platform !== "win32") {
      this.skip();
      return;
    }
    const editor = await $(
      '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
    );
    const markdown = createTableColumnMarkdown();
    await shortcut(editor, "a");
    await editor.addValue(markdown);
    assert.equal(await copiedSource(editor), markdown);
    const reports = [];
    for (const [pageSize, orientation, margin, mm] of [
      ["A4", "portrait", "normal", 20],
      ["Letter", "landscape", "wide", 30],
    ]) {
      await openExportMenu();
      await chooseSelect("打印纸张", pageSize);
      await chooseSelect("打印方向", orientation);
      await chooseSelect("打印边距", margin);
      const chapterBreak = await $('[aria-label="一级标题间分页"]');
      if (await chapterBreak.isSelected()) await chapterBreak.click();
      await $('[aria-label="PDF 页眉模板"]').setValue("${title}");
      await $('[aria-label="PDF 页脚模板"]').setValue(
        "第 ${pageNo} / ${pageCount} 页",
      );
      await exportFromMenu();
      await noticeIncludes("PDF 已导出");
      const pdf = await inspect(output);
      const text = pdf.pages
        .map((page) => page.text)
        .join("")
        .replace(/\s/gu, "");
      assert.ok(
        pdf.pages.some((page) =>
          page.items.some((item) => item.str.trim() === "TALL_ROW"),
        ),
        "short table label remains on one line",
      );
      assert.ok(text.includes(tableColumnUrl));
      for (const [prefix, count] of [
        ["TCELL", 16],
        ["WIDE", 12],
      ]) {
        for (let index = 0; index < count; index++) {
          const marker = `${prefix}_${String(index).padStart(3, "0")}`;
          assert.equal(text.split(marker).length - 1, 1, marker);
        }
      }
      const boundary = (mm / 25.4) * 72;
      for (const page of pdf.pages) {
        for (const item of page.items.filter(
          (item) => item.str.trim() !== "",
        )) {
          assert.ok(item.x >= boundary - 1, `${item.str}: left edge`);
          assert.ok(
            item.x + item.width <= page.width - boundary + 1,
            `${item.str}: right edge`,
          );
        }
        assert.ok(
          page.text
            .replace(/\s/gu, "")
            .includes(`第${page.number}/${pdf.pages.length}页`),
        );
      }
      assert.ok(text.includes("COLUMN_FINAL_MARKER"));
      assert.equal(await copiedSource(editor), markdown);
      await browser.waitUntil(
        async () => (await browser.getWindowHandles()).length === 1,
      );
      await copyFile(output, path.join(run, `pdf-columns-${pageSize}.pdf`));
      reports.push({
        pageSize,
        orientation,
        margin,
        shortLabelSingleLine: true,
        horizontalBounds: true,
        allMarkersOnce: true,
        sourcePreserved: true,
        pdf,
      });
    }
    await writeFile(
      path.join(run, "pdf-columns-proof.json"),
      JSON.stringify({ status: "verified", reports }, null, 2),
    );
  });
});
