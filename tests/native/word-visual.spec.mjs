/* global describe, it, KeyboardEvent, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";
import { readDocxParts, readDocxFootnotes } from "./docx-parts.mjs";
import {
  createWordVisualMarkdown,
  wordVisualDiagramLabels,
} from "../fixtures/word-visual.mjs";

async function selectAll(editor) {
  await browser.execute((element) => {
    element.focus();
    for (const type of ["keydown", "keyup"]) {
      const event = new KeyboardEvent(type, {
        key: "a",
        code: "KeyA",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperties(event, {
        keyCode: { value: 65 },
        which: { value: 65 },
      });
      element.dispatchEvent(event);
    }
  }, editor);
}

async function source(editor) {
  await selectAll(editor);
  return browser.execute((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain").replaceAll("\r\n", "\n");
  }, editor);
}

describe("DOCX Word visual corpus", () => {
  it("exports all six diagram templates, visible note images and the unchanged long corpus", async function () {
    if (!process.env.MDEDITOR_NATIVE_DOCX_REFERENCE_FILE) {
      this.skip();
      return;
    }
    const run = process.env.MDEDITOR_NATIVE_RUN_DIR;
    await browser.switchToWindow("main");
    await $('//button[@role="radio" and normalize-space(.)="源码"]').click();
    const editor = await $(
      '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
    );
    const markdown = createWordVisualMarkdown();
    await selectAll(editor);
    await browser.execute(
      (element, text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        element.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      editor,
      markdown,
    );
    assert.equal(await source(editor), markdown);
    const summary = await $("details.export-menu > summary");
    if ((await $("details.export-menu").getAttribute("open")) === null)
      await summary.click();
    const reset = await $('//button[normalize-space(.)="使用默认 DOCX 样式"]');
    if (await reset.isExisting()) {
      await reset.click();
      await browser.waitUntil(async () =>
        (await $(".document-notice").getText()).includes("DOCX 已恢复默认样式"),
      );
    }
    const button = await $(
      '//button[normalize-space(.)="导出 DOCX（Pandoc）"]',
    );
    await button.waitForEnabled();
    await button.click();
    try {
      await browser.waitUntil(
        async () => {
          const notice = await $(".document-notice").getText();
          return (
            notice.includes("DOCX 已导出") || notice.includes("DOCX 导出失败")
          );
        },
        { timeout: 60000 },
      );
      const notice = await $(".document-notice").getText();
      assert.ok(notice.includes("DOCX 已导出"), notice);
    } catch (error) {
      await writeFile(
        path.join(run, "word-visual-failure.json"),
        JSON.stringify(
          {
            notice: await $(".document-notice").getText(),
            error: String(error),
          },
          null,
          2,
        ),
      );
      await browser.saveScreenshot(path.join(run, "word-visual-failure.png"));
      throw error;
    }
    const output = path.join(run, "docx-output.docx");
    const bytes = await readFile(output);
    const parts = readDocxParts(bytes);
    const body = parts.get("word/document.xml").toString("utf8");
    const text = [...body.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/gu)]
      .map((match) => match[1])
      .join("");
    assert.ok(text.startsWith("Word 视觉验收"));
    assert.doesNotMatch(body, /<w:pStyle\b[^>]*w:val="Title"/u);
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
    for (const diagram of wordVisualDiagramLabels)
      assert.ok(text.includes(`CHART_${diagram.id.toUpperCase()}`));
    const diagrams = [...parts.entries()]
      .filter(
        ([name]) => name.startsWith("word/media/") && name.endsWith(".svg"),
      )
      .map(([name, content]) => ({ name, svg: content.toString("utf8") }));
    assert.equal(diagrams.length, 7);
    for (const diagram of diagrams) {
      assert.doesNotMatch(diagram.svg, /<(?:[a-z0-9_-]+:)?foreignObject\b/iu);
      assert.doesNotMatch(
        diagram.svg,
        /\s(?:fill|stroke|color|stop-color|flood-color|lighting-color)="\s*hsla?\(/iu,
      );
      assert.doesNotMatch(
        diagram.svg,
        /[{;]\s*(?:fill|stroke|color|stop-color|flood-color|lighting-color)\s*:\s*hsla?\(/iu,
      );
    }
    assert.ok(
      diagrams.some(
        ({ svg }) =>
          svg.includes("配色和透明度") && svg.includes("64, 191, 64"),
      ),
    );
    assert.ok(text.includes("CHART_COLORS"));
    for (const diagram of wordVisualDiagramLabels)
      assert.ok(
        diagrams.some(({ svg }) =>
          svg.replace(/<[^>]*>/gu, "").includes(diagram.text),
        ),
        diagram.id,
      );
    const notes = readDocxFootnotes(parts);
    assert.equal(notes.references.length, 2);
    assert.equal(notes.notes.length, 2);
    assert.equal(notes.imageReferences.length, 2);
    assert.ok(notes.imageReferences.every((image) => image.resolved));
    assert.ok(
      notes.notes.every((note) => note.image && note.math && note.bold),
    );
    assert.equal(await source(editor), markdown);
    await copyFile(output, path.join(run, "docx-visual-stress.docx"));
    await writeFile(path.join(run, "word-visual-source.md"), markdown);
    await writeFile(
      path.join(run, "word-visual-proof.json"),
      JSON.stringify(
        {
          status: "verified",
          sourcePreserved: true,
          all310MarkersOnce: true,
          diagramLabels: wordVisualDiagramLabels,
          svgParts: diagrams.map(({ name, svg }) => ({
            name,
            characters: svg.length,
            foreignObjects: 0,
            hslPaintAttributes: 0,
            hslPaintCssDeclarations: 0,
          })),
          notes,
          sourceSha256: createHash("sha256").update(markdown).digest("hex"),
          docxSha256: createHash("sha256").update(bytes).digest("hex"),
        },
        null,
        2,
      ),
    );
  });

  it("exports literal untitled headings and heading-free DOCX without filename title blocks", async function () {
    if (!process.env.MDEDITOR_NATIVE_DOCX_REFERENCE_FILE) {
      this.skip();
      return;
    }
    const run = process.env.MDEDITOR_NATIVE_RUN_DIR;
    await browser.switchToWindow("main");
    await $('//button[@role="radio" and normalize-space(.)="源码"]').click();
    const editor = await $(
      '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
    );
    const reports = [];
    for (const [name, markdown, expectedHeadings] of [
      [
        "literal",
        "# 未命名\n\n用户写出的未命名标题和正文都要保留。",
        ["未命名"],
      ],
      [
        "prose",
        "未命名是普通正文。\n\n\\# 这行也不是标题，保留组合字符 é 和 emoji 🙂。",
        [],
      ],
    ]) {
      await selectAll(editor);
      await browser.execute(
        (element, text) => {
          const data = new DataTransfer();
          data.setData("text/plain", text);
          element.dispatchEvent(
            new ClipboardEvent("paste", {
              clipboardData: data,
              bubbles: true,
              cancelable: true,
            }),
          );
        },
        editor,
        markdown,
      );
      assert.equal(await source(editor), markdown);
      if ((await $("details.export-menu").getAttribute("open")) === null)
        await $("details.export-menu > summary").click();
      const reset = await $(
        '//button[normalize-space(.)="使用默认 DOCX 样式"]',
      );
      if (await reset.isExisting()) {
        await reset.click();
        await browser.waitUntil(async () =>
          (await $(".document-notice").getText()).includes(
            "DOCX 已恢复默认样式",
          ),
        );
      }
      const button = await $(
        '//button[normalize-space(.)="导出 DOCX（Pandoc）"]',
      );
      await button.waitForEnabled();
      await button.click();
      await browser.waitUntil(
        async () => {
          const notice = await $(".document-notice").getText();
          return (
            notice.includes("DOCX 已导出") || notice.includes("DOCX 导出失败")
          );
        },
        { timeout: 60000 },
      );
      assert.ok(
        (await $(".document-notice").getText()).includes("DOCX 已导出"),
      );
      const bytes = await readFile(path.join(run, "docx-output.docx"));
      const parts = readDocxParts(bytes);
      const xml = parts.get("word/document.xml").toString("utf8");
      const paragraphs = [
        ...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gu),
      ].map((match) => ({
        style: /<w:pStyle\b[^>]*w:val="([^"]+)"/u.exec(match[1])?.[1] ?? null,
        text: [...match[1].matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/gu)]
          .map((text) => text[1])
          .join(""),
      }));
      const titles = paragraphs.filter((p) => p.style === "Title");
      const headings = paragraphs
        .filter((p) => p.style === "Heading1")
        .map((p) => p.text);
      assert.deepEqual(titles, []);
      assert.deepEqual(headings, expectedHeadings);
      assert.ok(paragraphs[0].text.startsWith("未命名"));
      if (name === "prose")
        assert.ok(
          paragraphs.some(
            (p) =>
              p.text.includes("é") &&
              p.text.includes("🙂") &&
              p.text.startsWith("# "),
          ),
        );
      assert.equal(await source(editor), markdown);
      const file = `docx-title-${name}.docx`;
      await copyFile(path.join(run, "docx-output.docx"), path.join(run, file));
      await writeFile(
        path.join(run, `docx-title-${name}-source.txt`),
        markdown,
      );
      reports.push({
        name,
        file,
        sourcePreserved: true,
        sourceSha256: createHash("sha256").update(markdown).digest("hex"),
        docxSha256: createHash("sha256").update(bytes).digest("hex"),
        titleParagraphs: titles,
        headings,
        paragraphs,
      });
    }
    await writeFile(
      path.join(run, "docx-titles-proof.json"),
      JSON.stringify({ status: "verified", reports }, null, 2),
    );
  });
});
