/* global describe, it, window, KeyboardEvent, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readDocxParts } from "./docx-parts.mjs";

const run = process.env.MDEDITOR_NATIVE_RUN_DIR;
const hasPandoc =
  spawnSync(process.env.MDEDITOR_TEST_PANDOC ?? "pandoc", ["--version"], {
    stdio: "ignore",
  }).status === 0;
const fixture =
  "# 硬换行输出\n\n**FIRSTALPHA SECONDBETA** 中文\n\n> QUOTEALPHA QUOTEBETA\n\n## HEADERLEFT HEADERRIGHT\n\nTAIL\n";
const hardBreakMarkers = ["SECONDBETA", "QUOTEBETA", "HEADERRIGHT"];
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const button = (label) =>
  $(`//button[normalize-space(.)=${JSON.stringify(label)}]`);

async function shortcut(editor, key) {
  await browser.execute(
    (element, key, meta) => {
      element.focus();
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, {
          key,
          code: `Key${key.toUpperCase()}`,
          ctrlKey: !meta,
          metaKey: meta,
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
    process.platform === "darwin",
  );
}

async function copySource(editor, selectAll = true) {
  if (selectAll) await shortcut(editor, "a");
  return browser.execute((element) => {
    element.focus();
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

async function placeCaret(editor, text, at) {
  await browser.execute(
    (element, steps, meta) => {
      element.focus();
      const send = (key, code, primary = false) => {
        for (const type of ["keydown", "keyup"]) {
          const event = new KeyboardEvent(type, {
            key,
            code: key,
            ctrlKey: primary && !meta,
            metaKey: primary && meta,
            bubbles: true,
            cancelable: true,
          });
          Object.defineProperties(event, {
            keyCode: { value: code },
            which: { value: code },
          });
          element.dispatchEvent(event);
        }
      };
      send("Home", 36, true);
      for (let i = 0; i < steps; i++) send("ArrowRight", 39);
    },
    editor,
    [...text.slice(0, at)].length,
    process.platform === "darwin",
  );
  await browser.executeAsync((done) =>
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    ),
  );
}

async function setPreference(enabled) {
  const summary = await $('//summary[normalize-space(.)="设置"]');
  if (
    !(await browser.execute((element) => element.parentElement.open, summary))
  )
    await summary.click();
  await button("编辑").then((element) => element.click());
  const checkbox = await $('[aria-describedby="soft-line-break-hint"]');
  await checkbox.waitForDisplayed();
  if ((await checkbox.isSelected()) !== enabled) await checkbox.click();
  assert.equal(await checkbox.isSelected(), enabled);
  await summary.click();
}

async function openExport() {
  const summary = await $(".export-menu > summary");
  if (
    !(await browser.execute((element) => element.parentElement.open, summary))
  )
    await summary.click();
  await browser.executeAsync((done) =>
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    ),
  );
  await browser.waitUntil(
    async () =>
      !(await $(".export-menu").getText()).includes("正在读取 DOCX 模板"),
  );
}

async function exported(label, file, notice) {
  let previous = null;
  try {
    previous = await stat(file);
  } catch {
    /* No previous output. */
  }
  await openExport();
  const control = await button(label);
  await control.waitForEnabled();
  await control.click();
  await browser.waitUntil(
    async () => {
      if (
        !(await $(".document-notice").isExisting()) ||
        !(await $(".document-notice").getText()).includes(notice)
      )
        return false;
      try {
        const current = await stat(file);
        return (
          current.size > 0 &&
          (!previous ||
            current.mtimeMs !== previous.mtimeMs ||
            current.ino !== previous.ino)
        );
      } catch {
        return false;
      }
    },
    { timeout: 60_000, timeoutMsg: `No new ${notice} file` },
  );
  return readFile(file);
}

async function pdfLines(bytes) {
  const loading = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const pdf = await loading.promise;
  try {
    const items = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      for (const item of (await page.getTextContent()).items)
        if ("str" in item)
          items.push({
            text: item.str,
            page: number,
            x: item.transform[4],
            y: item.transform[5],
          });
    }
    const find = (marker) => {
      const matches = items.filter((item) => item.text.includes(marker));
      assert.equal(matches.length, 1, `PDF marker ${marker}`);
      return { ...matches[0], offset: matches[0].text.indexOf(marker) };
    };
    return {
      first: find("FIRSTALPHA"),
      second: find("SECONDBETA"),
      quoteFirst: find("QUOTEALPHA"),
      quoteSecond: find("QUOTEBETA"),
      headerFirst: find("HEADERLEFT"),
      headerSecond: find("HEADERRIGHT"),
    };
  } finally {
    await loading.destroy();
  }
}

function docxBreaks(bytes) {
  const xml = readDocxParts(bytes).get("word/document.xml").toString("utf8");
  const paragraphs = [
    ...xml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gu),
  ].map((match) => match[0]);
  const count = (first, second) => {
    const matches = paragraphs.filter(
      (paragraph) => paragraph.includes(first) && paragraph.includes(second),
    );
    assert.equal(matches.length, 1, `Word paragraph ${first}/${second}`);
    return [...matches[0].matchAll(/<w:br(?:\s[^>]*)?\/>/gu)].length;
  };
  return {
    paragraph: count("FIRSTALPHA", "SECONDBETA"),
    quote: count("QUOTEALPHA", "QUOTEBETA"),
    heading: count("HEADERLEFT", "HEADERRIGHT"),
  };
}

describe("Native explicit hard line breaks", () => {
  it("inserts hard breaks through the toolbar and preserves them in actual PDF and DOCX under either soft policy", async function () {
    if (process.platform !== "win32") {
      this.skip();
      return;
    }
    await browser.switchToWindow("main");
    await $(".file-menu > summary").click();
    await button("新建").then((element) => element.click());
    await button("源码").then((element) => element.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
    );
    await editor.waitForDisplayed();
    await shortcut(editor, "a");
    await editor.addValue(fixture);
    assert.equal(await copySource(editor), fixture);
    const outcomes = {};
    try {
      for (const marker of hardBreakMarkers) {
        const before = await copySource(editor);
        await placeCaret(editor, before, before.indexOf(marker));
        await $(".format-menu > summary").click();
        const control = await $('[aria-label="插入硬换行"]');
        assert.equal(await control.isEnabled(), true);
        await browser.execute((element) => element.click(), control);
        assert.equal(
          await browser.execute(
            (element) => element === window.document.activeElement,
            editor,
          ),
          true,
        );
        const after = await copySource(editor);
        assert.notEqual(after, before);
        assert.ok(after.includes(marker));
      }
      const insertedSource = await copySource(editor);
      for (const marker of [
        "FIRSTALPHA",
        "SECONDBETA",
        "QUOTEALPHA",
        "QUOTEBETA",
        "HEADERLEFT",
        "HEADERRIGHT",
        "TAIL",
      ])
        assert.ok(insertedSource.includes(marker));
      await writeFile(
        path.join(run, "hard-break-inserted.txt"),
        insertedSource,
      );
      await openExport();
      const clearReference = await button("使用默认 DOCX 样式");
      if (await clearReference.isExisting()) {
        await clearReference.click();
        await browser.waitUntil(async () =>
          (await $(".export-menu").getText()).includes("DOCX 模板：默认样式"),
        );
      }
      const chapter = await $('[aria-label="一级标题间分页"]');
      for (const [label, value] of [
        ["打印纸张", "A4"],
        ["打印方向", "portrait"],
        ["打印边距", "normal"],
      ]) {
        const control = await $(`[aria-label="${label}"]`);
        await browser.execute(
          (element, selected) => {
            element.value = selected;
            element.dispatchEvent(
              new window.Event("change", { bubbles: true }),
            );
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
      if (await chapter.isSelected()) await chapter.click();
      await $('[aria-label="PDF 页眉模板"]').setValue("");
      await $('[aria-label="PDF 页脚模板"]').setValue("");
      await $(".export-menu > summary").click();
      for (const enabled of [false, true]) {
        await setPreference(enabled);
        assert.equal(
          await copySource(editor, false),
          insertedSource,
          "Selection must survive preference changes",
        );
        if (enabled) {
          await placeCaret(
            editor,
            insertedSource,
            insertedSource.indexOf("SECONDBETA"),
          );
          await $(".format-menu > summary").click();
          await browser.saveScreenshot(path.join(run, "hard-break-native.png"));
          await $(".format-menu > summary").click();
          await shortcut(editor, "a");
        }
        const name = enabled ? "on" : "off";
        const pdf = await exported(
          "导出 PDF",
          path.join(run, "pdf-output.pdf"),
          "PDF 已导出",
        );
        await copyFile(
          path.join(run, "pdf-output.pdf"),
          path.join(run, `pdf-hard-lines-${name}.pdf`),
        );
        const lines = await pdfLines(pdf);
        for (const [first, second] of [
          [lines.first, lines.second],
          [lines.quoteFirst, lines.quoteSecond],
          [lines.headerFirst, lines.headerSecond],
        ]) {
          assert.equal(first.page, second.page);
          assert.ok(first.y - second.y > 10, JSON.stringify({ first, second }));
          assert.ok(
            Math.abs(first.x - second.x) < 1,
            JSON.stringify({ first, second }),
          );
        }
        let breaks = null;
        let docxSha256 = null;
        if (hasPandoc) {
          const docx = await exported(
            "导出 DOCX（Pandoc）",
            path.join(run, "docx-output.docx"),
            "DOCX 已导出",
          );
          await copyFile(
            path.join(run, "docx-output.docx"),
            path.join(run, `docx-hard-lines-${name}.docx`),
          );
          breaks = docxBreaks(docx);
          assert.deepEqual(breaks, {
            paragraph: 1,
            quote: 1,
            heading: 1,
          });
          docxSha256 = hash(docx);
        }
        assert.equal(await copySource(editor), insertedSource);
        outcomes[name] = {
          pdf: lines,
          docx: breaks,
          pdfSha256: hash(pdf),
          docxSha256,
        };
      }
      await editor.addValue("续写😀");
      assert.equal(await copySource(editor), "续写😀");
      await shortcut(editor, "z");
      assert.equal(await copySource(editor), insertedSource);
      for (const marker of hardBreakMarkers) {
        assert.ok(insertedSource.includes(marker));
        await shortcut(editor, "z");
      }
      assert.equal(await copySource(editor), fixture);
      await writeFile(
        path.join(run, "hard-break-proof.json"),
        JSON.stringify(
          {
            outcomes,
            sourceSha256: hash(fixture),
            insertedSourceSha256: hash(insertedSource),
            commandUndoRestored: true,
            sourceRestored: true,
            selectionPreserved: true,
            undoRestored: true,
            syntheticClipboardEvent: true,
            osClipboardEvidence: false,
          },
          null,
          2,
        ) + "\n",
      );
      await writeFile(path.join(run, "hard-break-source.txt"), fixture);
    } catch (error) {
      await browser.saveScreenshot(path.join(run, "hard-break-failure.png"));
      await writeFile(
        path.join(run, "hard-break-failure.html"),
        await browser.getPageSource(),
      );
      throw error;
    } finally {
      await setPreference(false);
    }
  });
});
