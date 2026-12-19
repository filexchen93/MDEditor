/* global describe, it, window, document, KeyboardEvent, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readDocxParts } from "./docx-parts.mjs";

const run = process.env.MDEDITOR_NATIVE_RUN_DIR;
const hasPandoc =
  spawnSync(process.env.MDEDITOR_TEST_PANDOC ?? "pandoc", ["--version"], {
    stdio: "ignore",
  }).status === 0;
const button = (label) =>
  $(`//button[normalize-space(.)=${JSON.stringify(label)}]`);
const fixture = `---
title: 深海项目周报 # 原有标题备注
subtitle: 第二阶段进展
author: 林川
date: 2026-10-19
subject: 开发进展
description: 中文摘要与进度
keywords: [项目, 进展]
custom:
  owner: 保留此字段 # 原有备注
---

# 本周进展

BODY_START 完成 **接口联调**，下一步进行验收。

> 引用说明保持原样。
`;
async function shortcut(editor, key) {
  await browser.execute(
    (element, key) => {
      element.focus();
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, {
          key,
          code: `Key${key.toUpperCase()}`,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperties(event, {
          keyCode: { value: key.toUpperCase().charCodeAt(0) },
          which: { value: key.toUpperCase().charCodeAt(0) },
        });
        element.dispatchEvent(event);
      }
    },
    editor,
    key,
  );
}
async function source(editor) {
  await shortcut(editor, "a");
  return browser.execute((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  }, editor);
}
async function replace(editor, text) {
  await shortcut(editor, "a");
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
    text,
  );
  assert.equal(await source(editor), text);
}
async function openInformation() {
  await $(".format-menu > summary").click();
  await $('[data-format-command="documentInfo"]').click();
  await $(".document-information-editor").waitForDisplayed();
}
async function openExport() {
  if (
    !(await browser.execute(() => document.querySelector(".export-menu").open))
  )
    await $(".export-menu > summary").click();
  await browser.waitUntil(
    async () =>
      !(await $(".export-menu").getText()).includes("正在读取 DOCX 模板"),
  );
}
async function exported(kind, name) {
  const original = path.join(
    run,
    kind === "pdf" ? "pdf-output.pdf" : "docx-output.docx",
  );
  let before = null;
  try {
    before = await stat(original);
  } catch {
    /* First output. */
  }
  await openExport();
  await button(kind === "pdf" ? "导出 PDF" : "导出 DOCX（Pandoc）").then((el) =>
    el.click(),
  );
  await browser.waitUntil(
    async () => {
      if (
        !(await $(".document-notice").getText()).includes(
          kind === "pdf" ? "PDF 已导出" : "DOCX 已导出",
        )
      )
        return false;
      try {
        const current = await stat(original);
        return (
          current.size > 0 && (!before || current.mtimeMs !== before.mtimeMs)
        );
      } catch {
        return false;
      }
    },
    { timeout: 60_000, timeoutMsg: `${kind} output not completed` },
  );
  const bytes = await readFile(original);
  await writeFile(path.join(run, name), bytes);
  return bytes;
}
async function inspectPdf(bytes, cover, only = false) {
  const loading = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const pdf = await loading.promise;
  try {
    const { info } = await pdf.getMetadata();
    assert.equal(info.Title, "深海项目周报");
    assert.equal(info.Author, "林川; 苏禾");
    assert.equal(info.Subject, "开发进展");
    assert.equal(info.Keywords, "项目, 进展");
    assert.equal(pdf.numPages, cover && !only ? 2 : 1);
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      pages.push(
        (await page.getTextContent()).items
          .filter((item) => "str" in item)
          .map((item) => item.str)
          .join(""),
      );
    }
    assert.equal(pages[0].includes("深海项目周报"), cover);
    assert.equal(
      pages.some((text) => text.includes("custom:")),
      false,
    );
    if (!only) {
      assert.ok(
        pages[cover ? 1 : 0].includes("BODY_START"),
        JSON.stringify(pages),
      );
      assert.ok(
        pages[cover ? 1 : 0].includes("本周进展"),
        JSON.stringify(pages),
      );
      assert.ok(
        (await pdf.getOutline()).some((item) => item.title === "本周进展"),
      );
    }
    return { pages, info, outline: await pdf.getOutline() };
  } finally {
    await loading.destroy();
  }
}
function inspectDocx(bytes, cover, reference = false, only = false) {
  const parts = readDocxParts(bytes);
  const core = parts.get("docProps/core.xml").toString("utf8");
  for (const text of [
    "深海项目周报",
    "林川; 苏禾",
    "开发进展",
    "中文摘要与进度",
    "项目, 进展",
  ])
    assert.ok(core.includes(text), core);
  const xml = parts.get("word/document.xml").toString("utf8");
  const text = [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)]
    .map((match) => match[1])
    .join("");
  assert.equal(text.includes("深海项目周报"), cover, text);
  assert.equal(text.includes("林川"), cover, text);
  assert.equal(text.includes("2026-10-19"), cover, text);
  assert.equal(text.includes("custom:"), false, text);
  assert.equal(
    xml.match(/w:type="page"/gu)?.length ?? 0,
    cover && !only ? 1 : 0,
  );
  if (!only) assert.equal(text.match(/BODY_START/gu)?.length, 1);
  if (reference) {
    assert.ok(
      parts
        .get("word/header1.xml")
        .toString("utf8")
        .includes("REFERENCE HEADER"),
    );
    assert.ok(
      parts
        .get("word/footer1.xml")
        .toString("utf8")
        .includes("REFERENCE FOOTER"),
    );
  }
  return {
    text,
    pageBreaks: xml.match(/w:type="page"/gu)?.length ?? 0,
    reference,
  };
}

describe("Native document information and covers", () => {
  it("preserves source while exporting actual properties and opt-in PDF/Word covers with default and reference styles", async function () {
    if (process.platform !== "win32") {
      this.skip();
      return;
    }
    this.timeout(240_000);
    await browser.switchToWindow("main");
    await $(".file-menu > summary").click();
    await button("新建").then((el) => el.click());
    await button("源码").then((el) => el.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
    );
    await editor.waitForDisplayed();
    await replace(editor, fixture);
    await openInformation();
    await $('[aria-label="文档作者"]').setValue("林川\n苏禾");
    await button("保存文档信息").then((el) => el.click());
    const changed = await source(editor);
    assert.ok(changed.includes("# 原有标题备注"));
    assert.ok(changed.includes("owner: 保留此字段 # 原有备注"));
    assert.equal(
      changed.slice(changed.indexOf("\n# 本周进展")),
      fixture.slice(fixture.indexOf("\n# 本周进展")),
    );
    const proof = {};
    await openExport();
    const reset = await button("使用默认 DOCX 样式");
    if (await reset.isExisting()) await reset.click();
    for (const [label, value] of [
      ["打印纸张", "A4"],
      ["打印方向", "portrait"],
      ["打印边距", "normal"],
    ]) {
      await $(`[aria-label="${label}"]`).selectByAttribute("value", value);
    }
    const chapters = await $('[aria-label="一级标题间分页"]');
    if (await chapters.isSelected()) await chapters.click();
    await $('[aria-label="PDF 页眉模板"]').setValue("");
    await $('[aria-label="PDF 页脚模板"]').setValue("");
    await $(".export-menu > summary").click();
    for (const cover of [false, true]) {
      if (cover) {
        await openInformation();
        await $(".document-information-cover input").click();
        await button("保存文档信息").then((el) => el.click());
      }
      const canonical = await source(editor);
      const name = cover ? "on" : "off";
      const pdf = await exported("pdf", `metadata-cover-${name}.pdf`);
      let docx = null;
      if (hasPandoc) {
        docx = await exported("docx", `metadata-cover-${name}.docx`);
      }
      proof[name] = {
        pdf: await inspectPdf(pdf, cover),
        docx: docx ? inspectDocx(docx, cover) : null,
        pdfSha256: createHash("sha256").update(pdf).digest("hex"),
        docxSha256: docx
          ? createHash("sha256").update(docx).digest("hex")
          : null,
      };
      assert.equal(await source(editor), canonical);
      if (
        await browser.execute(() => document.querySelector(".export-menu").open)
      )
        await $(".export-menu > summary").click();
    }
    const covered = await source(editor);
    await writeFile(path.join(run, "metadata-source.txt"), covered);
    const referenceFile = process.env.MDEDITOR_NATIVE_DOCX_REFERENCE_FILE;
    if (hasPandoc && referenceFile) {
      await openExport();
      const reference = await readFile(referenceFile);
      await browser.execute((base64) => {
        const bytes = Uint8Array.from(window.atob(base64), (c) =>
          c.charCodeAt(0),
        );
        const data = new DataTransfer();
        data.items.add(
          new window.File([bytes], "文档封面参考.docx", {
            type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          }),
        );
        const input = document.querySelector(
          '[aria-label="选择 DOCX 模板文件"]',
        );
        input.files = data.files;
        input.dispatchEvent(new window.Event("change", { bubbles: true }));
      }, reference.toString("base64"));
      await browser.waitUntil(async () =>
        (await $(".document-notice").getText()).includes("已选择 DOCX 模板"),
      );
      proof.reference = inspectDocx(
        await exported("docx", "metadata-cover-reference.docx"),
        true,
        true,
      );
      await button("使用默认 DOCX 样式").then((el) => el.click());
      await $(".export-menu > summary").click();
    }
    await replace(
      editor,
      covered.slice(0, covered.indexOf("\n# 本周进展")).trimEnd(),
    );
    proof.coverOnly = {
      pdf: await inspectPdf(
        await exported("pdf", "metadata-cover-only.pdf"),
        true,
        true,
      ),
      docx: hasPandoc
        ? inspectDocx(
            await exported("docx", "metadata-cover-only.docx"),
            true,
            false,
            true,
          )
        : null,
    };
    await writeFile(
      path.join(run, "metadata-native-proof.json"),
      JSON.stringify(proof, null, 2),
    );
    if (
      await browser.execute(() => document.querySelector(".export-menu").open)
    )
      await $(".export-menu > summary").click();
    if (hasPandoc) {
      await replace(editor, "# BODY_ONLY\n\n正文保持原样。");
      const plain = await exported("docx", "metadata-body-only.docx");
      assert.equal(
        readDocxParts(plain)
          .get("word/document.xml")
          .toString("utf8")
          .includes('w:val="Title"'),
        false,
      );
      await $(".export-menu > summary").click();
    }
  });
});
