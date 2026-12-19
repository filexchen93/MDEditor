/* global describe, it, window, KeyboardEvent, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, readFile, writeFile } from "node:fs/promises";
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
  "# 连续空格输出\n\n**LEFT**    *RIGHT* 中文\n\n> **QUOTE**    *VALUE*\n\nINLINE `CODE    TEXT`\n\nTAIL\n";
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

async function setPreference(enabled) {
  const summary = await $('//summary[normalize-space(.)="设置"]');
  if (
    !(await browser.execute((element) => element.parentElement.open, summary))
  )
    await summary.click();
  await button("编辑").then((element) => element.click());
  const checkbox = await $('[aria-describedby="consecutive-space-hint"]');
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
    previous = hash(await readFile(file));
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
        return hash(await readFile(file)) !== previous;
      } catch {
        return false;
      }
    },
    { timeout: 60_000, timeoutMsg: `No new ${notice} file` },
  );
  return readFile(file);
}

async function pdfGaps(bytes) {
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
            width: item.width,
          });
    }
    const find = (marker) => {
      const matches = items.filter((item) => item.text.trim() === marker);
      assert.equal(
        matches.length,
        1,
        "Separate PDF marker " + marker + ": " + JSON.stringify(items),
      );
      return matches[0];
    };
    const measure = (first, second) => {
      const left = find(first),
        right = find(second);
      assert.equal(left.page, right.page);
      assert.ok(Math.abs(left.y - right.y) < 1);
      const gap = right.x - left.x - left.width;
      assert.ok(gap > 0, JSON.stringify({ left, right }));
      return { left, right, gap };
    };
    return {
      paragraph: measure("LEFT", "RIGHT"),
      quote: measure("QUOTE", "VALUE"),
    };
  } finally {
    await loading.destroy();
  }
}

function docxSpaces(bytes) {
  const xml = readDocxParts(bytes).get("word/document.xml").toString("utf8");
  const paragraphs = [
    ...xml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gu),
  ].map((match) =>
    [...match[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)]
      .map((run) => run[1])
      .join(""),
  );
  const gap = (first, second) => {
    const matches = paragraphs.filter(
      (p) => p.includes(first) && p.includes(second),
    );
    assert.equal(matches.length, 1);
    const between = matches[0].slice(
      matches[0].indexOf(first) + first.length,
      matches[0].indexOf(second),
    );
    assert.match(between, /^[ \u00a0]+$/u);
    return between.length;
  };
  const code = paragraphs.find((p) => p.includes("CODE") && p.includes("TEXT"));
  assert.ok(
    code.includes("CODE    TEXT"),
    "Raw ordinary spaces survive in Word code",
  );
  assert.ok(!code.includes("\u00a0"), "No substituted code spaces");
  return {
    paragraph: gap("LEFT", "RIGHT"),
    quote: gap("QUOTE", "VALUE"),
    codeOrdinarySpaces: 4,
  };
}

describe("Native consecutive space output", () => {
  it("preserves configured consecutive spaces in actual PDF and DOCX without rewriting source", async function () {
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
          fixture,
          "Selection must survive preference changes",
        );
        if (enabled) {
          await $('//summary[normalize-space(.)="设置"]').click();
          await browser.saveScreenshot(
            path.join(run, "consecutive-space-native.png"),
          );
          await $('//summary[normalize-space(.)="设置"]').click();
        }
        const name = enabled ? "on" : "off";
        const pdf = await exported(
          "导出 PDF",
          path.join(run, "pdf-output.pdf"),
          "PDF 已导出",
        );
        await copyFile(
          path.join(run, "pdf-output.pdf"),
          path.join(run, `pdf-spaces-${name}.pdf`),
        );
        const gaps = await pdfGaps(pdf);
        let spaces = null;
        let docxSha256 = null;
        if (hasPandoc) {
          const docx = await exported(
            "导出 DOCX（Pandoc）",
            path.join(run, "docx-output.docx"),
            "DOCX 已导出",
          );
          await copyFile(
            path.join(run, "docx-output.docx"),
            path.join(run, `docx-spaces-${name}.docx`),
          );
          spaces = docxSpaces(docx);
          assert.deepEqual(spaces, {
            paragraph: enabled ? 4 : 1,
            quote: enabled ? 4 : 1,
            codeOrdinarySpaces: 4,
          });
          docxSha256 = hash(docx);
        }
        assert.equal(await copySource(editor), fixture);
        outcomes[name] = {
          pdf: gaps,
          docx: spaces,
          pdfSha256: hash(pdf),
          docxSha256,
        };
      }
      for (const key of ["paragraph", "quote"]) {
        const off = outcomes.off.pdf[key],
          on = outcomes.on.pdf[key];
        assert.ok(Math.abs(on.left.x - off.left.x) < 0.1);
        assert.ok(
          Math.abs(on.gap / off.gap - 4) < 0.1,
          JSON.stringify({ off, on }),
        );
      }
      await editor.addValue("续写😀");
      assert.equal(await copySource(editor), "续写😀");
      await shortcut(editor, "z");
      assert.equal(await copySource(editor), fixture);
      await writeFile(
        path.join(run, "consecutive-space-proof.json"),
        JSON.stringify(
          {
            outcomes,
            sourceSha256: hash(fixture),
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
      await writeFile(path.join(run, "consecutive-space-source.txt"), fixture);
    } catch (error) {
      await browser.saveScreenshot(
        path.join(run, "consecutive-space-failure.png"),
      );
      await writeFile(
        path.join(run, "consecutive-space-failure.html"),
        await browser.getPageSource(),
      );
      throw error;
    } finally {
      await setPreference(false);
    }
  });
});
