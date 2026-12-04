/* global describe, it, window, document, KeyboardEvent, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { browser, $ } from "@wdio/globals";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { markdown } from "../fixtures/figure-pagination.mjs";
import { continuationCases } from "../fixtures/flowchart-continuation.mjs";
import { readDocxParts } from "./docx-parts.mjs";

const button = (name) =>
  $(`//button[normalize-space(.)=${JSON.stringify(name)}]`);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const execute = promisify(execFile);

async function unscaledControl(run, name, svg) {
  const input = path.join(run, `figure-${name}-control.html`);
  const output = path.join(run, `figure-${name}-unbounded.docx`);
  await writeFile(
    input,
    `<!doctype html><html><head><meta charset="utf-8"></head><body><div class="md-diagram md-diagram-mermaid"><img class="md-diagram-image" alt="Mermaid 图表" src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}"></div></body></html>`,
  );
  const args = ["--sandbox", "--from=html", "--to=docx", "--output", output];
  if (name === "reference")
    args.push(
      "--reference-doc",
      process.env.MDEDITOR_NATIVE_DOCX_REFERENCE_FILE,
    );
  args.push(input);
  await execute(process.env.MDEDITOR_TEST_PANDOC ?? "pandoc", args, {
    windowsHide: true,
    timeout: 60000,
  });
  const parts = readDocxParts(await readFile(output));
  const image = [...parts.entries()].find(([file]) =>
    /^word\/media\/.+\.svg$/u.test(file),
  );
  assert.ok(image, "control must contain the same SVG");
  assert.equal(sha(image[1]), sha(svg));
  const match = /<wp:extent\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/u.exec(
    parts.get("word/document.xml").toString("utf8"),
  );
  assert.ok(match, "control must have a drawing extent");
  return {
    widthPoints: Number(match[1]) / 12700,
    heightPoints: Number(match[2]) / 12700,
  };
}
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
async function menu() {
  if ((await $("details.export-menu").getAttribute("open")) === null)
    await $("details.export-menu > summary").click();
  await browser.waitUntil(
    async () =>
      !(await $(".export-menu").getText()).includes("正在读取 DOCX 模板"),
  );
}
async function notice(success, failure) {
  await browser.waitUntil(
    async () => {
      const text = await $(".document-notice").getText();
      return text.includes(success) || text.includes(failure);
    },
    { timeout: 60000 },
  );
  const text = await $(".document-notice").getText();
  assert.ok(text.includes(success), text);
  return text;
}

function continuationDrawings(bytes) {
  const parts = readDocxParts(bytes),
    xml = parts.get("word/document.xml").toString("utf8");
  const relations = parts.get("word/_rels/document.xml.rels").toString("utf8");
  const targets = new Map(
    [...relations.matchAll(/<Relationship\b([^>]+)>/gu)].map((match) => {
      const attrs = new Map(
        [...match[1].matchAll(/([\w:.-]+)="([^"]*)"/gu)].map((a) => [
          a[1],
          a[2],
        ]),
      );
      return [attrs.get("Id"), attrs.get("Target")];
    }),
  );
  const drawings = [...xml.matchAll(/<wp:inline\b[\s\S]*?<\/wp:inline>/gu)].map(
    (match) => {
      const extent = /<wp:extent\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/u.exec(
        match[0],
      );
      assert.ok(extent);
      const svgPaths = [
        ...match[0].matchAll(
          /<(?:a:blip|asvg:svgBlip)\b[^>]*\br:embed="([^"]+)"/gu,
        ),
      ].flatMap((blip) => {
        const target = targets.get(blip[1]);
        return target && target.endsWith(".svg")
          ? [path.posix.normalize("word/" + target)]
          : [];
      });
      assert.equal(new Set(svgPaths).size, 1);
      const file = svgPaths[0];
      assert.ok(file.startsWith("word/media/"));
      const svg = parts.get(file).toString("utf8");
      const rawView = /viewBox="([^"]+)"/u.exec(svg);
      assert.ok(rawView);
      const viewBox = rawView[1].trim().split(/\s+/u).map(Number);
      assert.equal(viewBox.length, 4);
      const widthPoints = Number(extent[1]) / 12700,
        heightPoints = Number(extent[2]) / 12700;
      return {
        file,
        svgSha256: sha(parts.get(file)),
        viewBox,
        widthPoints,
        heightPoints,
        labelSizePoints: (16 * widthPoints) / viewBox[2],
        text: svg.replace(/<[^>]*>/gu, "").replace(/\s/gu, ""),
      };
    },
  );
  const paragraphs = [
    ...xml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gu),
  ].map((match) => match[0]);
  const captions = paragraphs.flatMap((paragraph, index) =>
    /<w:t\b[^>]*>流程图 /u.test(paragraph) ? [{ paragraph, index }] : [],
  );
  assert.equal(captions.length, drawings.length);
  for (const caption of captions) {
    assert.ok(
      caption.paragraph.includes("<w:keepNext/>") &&
        caption.paragraph.includes("<w:keepLines/>"),
    );
    assert.ok(paragraphs[caption.index + 1]?.includes("<w:drawing>"));
  }
  return { xml, drawings };
}

describe("Actual figure pagination", () => {
  it("retains native Word continuation geometry for reverse horizontal and branched flows", async function () {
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
    await menu();
    const control = await $('[aria-label="长流程清晰分页"]');
    if (!(await control.isSelected())) await control.click();
    const reports = [];
    try {
      for (const fixture of continuationCases.filter((c) => c.id !== "TB")) {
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
          fixture.source,
        );
        await menu();
        const reset = await button("使用默认 DOCX 样式");
        if (await reset.isExisting()) {
          await reset.click();
          await notice("DOCX 已恢复默认样式", "DOCX 模板移除失败");
        }
        for (const name of ["default", "reference"]) {
          await menu();
          if (name === "reference") {
            const reference = await readFile(
              process.env.MDEDITOR_NATIVE_DOCX_REFERENCE_FILE,
            );
            await browser.execute((encoded) => {
              const bytes = Uint8Array.from(atob(encoded), (c) =>
                c.charCodeAt(0),
              );
              const data = new DataTransfer();
              data.items.add(
                new window.File([bytes], "continuation-reference.docx", {
                  type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                }),
              );
              const input = document.querySelector(
                '[aria-label="选择 DOCX 模板文件"]',
              );
              input.files = data.files;
              input.dispatchEvent(
                new window.Event("change", { bubbles: true }),
              );
            }, reference.toString("base64"));
            await notice("已选择 DOCX 模板", "DOCX 模板选择失败");
          }
          await menu();
          await button("导出 DOCX（Pandoc）").then((b) => b.click());
          await notice("DOCX 已导出", "DOCX 导出失败");
          const bytes = await readFile(path.join(run, "docx-output.docx"));
          await writeFile(
            path.join(run, `continuation-${fixture.id}-${name}.docx`),
            bytes,
          );
          const result = continuationDrawings(bytes);
          assert.ok(result.drawings.length > 1);
          const labels = result.drawings.map((d) => d.text).join("");
          for (const token of fixture.tokens)
            assert.equal(labels.split(token).length - 1, 1, token);
          assert.equal(labels.split("TALL_LAST").length - 1, 1);
          for (const drawing of result.drawings) {
            assert.ok(drawing.labelSizePoints >= 11.5, JSON.stringify(drawing));
            assert.ok(drawing.heightPoints <= (name === "default" ? 624 : 444));
            assert.ok(drawing.widthPoints <= (name === "default" ? 432 : 612));
          }
          for (const marker of ["CHART_BEFORE", "CHART_AFTER", "FINAL_MARKER"])
            assert.ok(result.xml.includes(marker));
          assert.ok(!/<w:t[^>]*>未命名<\/w:t>/u.test(result.xml));
          reports.push({
            id: fixture.id,
            name,
            sourceSha256: sha(fixture.source),
            sha256: sha(bytes),
            drawings: result.drawings,
          });
        }
        assert.equal(await source(editor), fixture.source);
        await writeFile(
          path.join(run, `continuation-${fixture.id}-source.md.txt`),
          fixture.source,
        );
      }
      await writeFile(
        path.join(run, "continuation-variants-proof.json"),
        JSON.stringify({ sourcePreserved: true, reports }, null, 2) + "\n",
      );
    } finally {
      await menu();
      if (await control.isSelected()) await control.click();
    }
  });
  it("continues tall flowcharts at readable size in actual PDF and default/reference Word", async function () {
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
    await menu();
    const continuation = await $('[aria-label="长流程清晰分页"]');
    if (!(await continuation.isSelected())) await continuation.click();
    try {
      for (const [label, value] of [
        ["打印纸张", "A4"],
        ["打印方向", "portrait"],
        ["打印边距", "normal"],
      ]) {
        await browser.execute(
          (label, value) => {
            const element = document.querySelector(`[aria-label="${label}"]`);
            element.value = value;
            element.dispatchEvent(
              new window.Event("change", { bubbles: true }),
            );
          },
          label,
          value,
        );
      }
      await button("导出 PDF").then((b) => b.click());
      await notice("PDF 已导出", "PDF 导出失败");
      const pdfBytes = await readFile(path.join(run, "pdf-output.pdf"));
      await writeFile(path.join(run, "continuation.pdf"), pdfBytes);
      const loading = getDocument({
        data: new Uint8Array(pdfBytes),
        useSystemFonts: true,
      });
      const pdf = await loading.promise,
        pages = [];
      try {
        for (let n = 1; n <= pdf.numPages; n++) {
          const page = await pdf.getPage(n),
            content = await page.getTextContent();
          const items = content.items.filter((i) => "str" in i);
          const labels = items.filter((i) => i.str.includes("步骤"));
          const sizes = labels.map((i) =>
            Math.hypot(Number(i.transform[2]), Number(i.transform[3])),
          );
          assert.ok(
            sizes.every((size) => size >= 11.5),
            JSON.stringify(sizes),
          );
          pages.push({
            page: n,
            text: items
              .map((i) => i.str)
              .join("")
              .replace(/\s/gu, ""),
            labelSizes: sizes,
          });
          page.cleanup();
        }
      } finally {
        await loading.destroy();
      }
      const pdfText = pages.map((p) => p.text).join("");
      assert.ok(pages.flatMap((p) => p.labelSizes).length >= 12);
      for (let n = 1; n <= 12; n++)
        assert.equal(
          pdfText.split(`步骤${String(n).padStart(2, "0")}`).length - 1,
          1,
        );
      for (const marker of [
        "CHART_BEFORE",
        "TALL_LAST",
        "CHART_AFTER",
        "FINAL_MARKER",
      ])
        assert.equal(pdfText.split(marker).length - 1, 1);
      assert.ok(pages.filter((p) => /步骤\d/u.test(p.text)).length > 1);
      await menu();
      const reset = await button("使用默认 DOCX 样式");
      if (await reset.isExisting()) {
        await reset.click();
        await notice("DOCX 已恢复默认样式", "DOCX 模板移除失败");
      }
      const reports = [];
      for (const name of ["default", "reference"]) {
        await menu();
        if (name === "reference") {
          const bytes = await readFile(
            process.env.MDEDITOR_NATIVE_DOCX_REFERENCE_FILE,
          );
          await browser.execute((encoded) => {
            const bytes = Uint8Array.from(atob(encoded), (c) =>
              c.charCodeAt(0),
            );
            const data = new DataTransfer();
            data.items.add(
              new window.File([bytes], "continuation-reference.docx", {
                type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              }),
            );
            const input = document.querySelector(
              '[aria-label="选择 DOCX 模板文件"]',
            );
            input.files = data.files;
            input.dispatchEvent(new window.Event("change", { bubbles: true }));
          }, bytes.toString("base64"));
          await notice("已选择 DOCX 模板", "DOCX 模板选择失败");
        }
        await menu();
        await button("导出 DOCX（Pandoc）").then((b) => b.click());
        await notice("DOCX 已导出", "DOCX 导出失败");
        const bytes = await readFile(path.join(run, "docx-output.docx"));
        await writeFile(path.join(run, `continuation-${name}.docx`), bytes);
        const parts = readDocxParts(bytes),
          xml = parts.get("word/document.xml").toString("utf8");
        const svgs = [...parts.entries()].filter(([file]) =>
          /^word\/media\/.+\.svg$/u.test(file),
        );
        assert.ok(svgs.length > 1);
        const svgText = svgs
          .map(([, b]) => b.toString("utf8").replace(/<[^>]*>/gu, ""))
          .join("");
        for (let n = 1; n <= 12; n++)
          assert.equal(
            svgText.split(`步骤 ${String(n).padStart(2, "0")}`).length - 1,
            1,
          );
        assert.equal(svgText.split("TALL_LAST").length - 1, 1);
        const extents = [
          ...xml.matchAll(/<wp:extent\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/gu),
        ].map((m) => ({
          widthPoints: Number(m[1]) / 12700,
          heightPoints: Number(m[2]) / 12700,
        }));
        assert.equal(extents.length, svgs.length);
        const viewBox = /viewBox="([^"]+)"/u.exec(svgs[0][1].toString("utf8"));
        assert.ok(viewBox);
        const naturalWidth = Number(viewBox[1].trim().split(/\s+/u)[2]);
        assert.ok(Number.isFinite(naturalWidth) && naturalWidth > 0);
        for (const extent of extents) {
          assert.ok(
            extent.widthPoints / (naturalWidth * 0.75) >= 0.98,
            JSON.stringify(extent),
          );
          assert.ok(extent.heightPoints <= (name === "default" ? 624 : 444));
        }
        assert.ok(
          [...xml.matchAll(/<w:keepNext\s*\/>/gu)].length >= svgs.length,
        );
        assert.ok(!/<w:t[^>]*>未命名<\/w:t>/u.test(xml));
        for (const marker of ["CHART_BEFORE", "CHART_AFTER", "FINAL_MARKER"])
          assert.ok(xml.includes(marker));
        reports.push({
          name,
          sha256: sha(bytes),
          extents,
          svgParts: svgs.length,
        });
      }
      assert.equal(await source(editor), markdown);
      await writeFile(path.join(run, "continuation-source.md.txt"), markdown);
      await writeFile(
        path.join(run, "continuation-proof.json"),
        JSON.stringify(
          {
            sourceSha256: sha(markdown),
            sourcePreserved: true,
            pdfSha256: sha(pdfBytes),
            pages,
            docx: reports,
          },
          null,
          2,
        ) + "\n",
      );
    } finally {
      await menu();
      if (await continuation.isSelected()) await continuation.click();
    }
  });
  it("preserves every tall-chart node in one PDF page and bounded default/reference Word drawings", async function () {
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
    await menu();
    for (const [label, value] of [
      ["打印纸张", "A4"],
      ["打印方向", "portrait"],
      ["打印边距", "normal"],
    ]) {
      await browser.execute(
        (label, value) => {
          const element = document.querySelector(`[aria-label="${label}"]`);
          element.value = value;
          element.dispatchEvent(new window.Event("change", { bubbles: true }));
        },
        label,
        value,
      );
    }
    await button("导出 PDF").then((value) => value.click());
    await notice("PDF 已导出", "PDF 导出失败");
    const pdfBytes = await readFile(path.join(run, "pdf-output.pdf"));
    await writeFile(path.join(run, "figure-pagination.pdf"), pdfBytes);
    const loading = getDocument({
      data: new Uint8Array(pdfBytes),
      useSystemFonts: true,
    });
    const pdf = await loading.promise;
    const pdfPages = [];
    try {
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const items = (await page.getTextContent()).items.filter(
          (item) => "str" in item,
        );
        pdfPages.push({
          number,
          text: items
            .map((item) => item.str)
            .join("")
            .replace(/\s/gu, ""),
        });
        page.cleanup();
      }
    } finally {
      await loading.destroy();
    }
    const chartPages = pdfPages.filter((value) =>
      value.text.includes("步骤01"),
    );
    assert.equal(chartPages.length, 1);
    for (let index = 1; index <= 12; index++)
      assert.ok(
        chartPages[0].text.includes(`步骤${String(index).padStart(2, "0")}`),
      );
    assert.ok(chartPages[0].text.includes("TALL_LAST"));
    for (const marker of ["CHART_BEFORE", "CHART_AFTER", "FINAL_MARKER"])
      assert.equal(
        pdfPages
          .map((value) => value.text)
          .join("")
          .split(marker).length - 1,
        1,
      );

    await menu();
    const reset = await button("使用默认 DOCX 样式");
    if (await reset.isExisting()) {
      await reset.click();
      await notice("DOCX 已恢复默认样式", "DOCX 模板移除失败");
    }
    const docx = [];
    for (const name of ["default", "reference"]) {
      await menu();
      if (name === "reference") {
        const reference = await readFile(
          process.env.MDEDITOR_NATIVE_DOCX_REFERENCE_FILE,
        );
        await browser.execute((encoded) => {
          const bytes = Uint8Array.from(atob(encoded), (character) =>
            character.charCodeAt(0),
          );
          const data = new DataTransfer();
          data.items.add(
            new window.File([bytes], "figure-reference.docx", {
              type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            }),
          );
          const input = document.querySelector(
            '[aria-label="选择 DOCX 模板文件"]',
          );
          input.files = data.files;
          input.dispatchEvent(new window.Event("change", { bubbles: true }));
        }, reference.toString("base64"));
        await notice("已选择 DOCX 模板", "DOCX 模板选择失败");
      }
      await menu();
      await button("导出 DOCX（Pandoc）").then((value) => value.click());
      const message = await notice("DOCX 已导出", "DOCX 导出失败");
      assert.ok(message.includes("已等比缩小 1 张"), message);
      const bytes = await readFile(path.join(run, "docx-output.docx"));
      await copyFile(
        path.join(run, "docx-output.docx"),
        path.join(run, `figure-${name}.docx`),
      );
      const parts = readDocxParts(bytes);
      const xml = parts.get("word/document.xml").toString("utf8");
      const extents = [
        ...xml.matchAll(/<wp:extent\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/gu),
      ].map((match) => ({
        widthPoints: Number(match[1]) / 12700,
        heightPoints: Number(match[2]) / 12700,
      }));
      assert.equal(extents.length, 1);
      assert.ok(extents[0].heightPoints <= (name === "default" ? 624 : 444));
      const images = [...parts.entries()].filter(([file]) =>
        /^word\/media\/.+\.svg$/u.test(file),
      );
      assert.equal(images.length, 1);
      const svg = images[0][1].toString("utf8");
      const labels = svg.replace(/<[^>]*>/gu, "");
      for (let index = 1; index <= 12; index++)
        assert.ok(labels.includes(`步骤 ${String(index).padStart(2, "0")}`));
      assert.ok(labels.includes("TALL_LAST"));
      // Pandoc quantizes SVG dimensions to whole pixels before writing the
      // original drawing. Compare against an independent conversion of the
      // exact same media, rather than the SVG's fractional viewBox ratio.
      const original = await unscaledControl(run, name, images[0][1]);
      const scale = extents[0].heightPoints / original.heightPoints;
      assert.ok(scale < 1);
      assert.ok(
        Math.abs(extents[0].widthPoints - original.widthPoints * scale) <=
          1 / 12700 + 1e-10,
        "aspect ratio must stay within one drawing unit of the unscaled control",
      );
      if (name === "reference") {
        for (const kind of ["header", "footer"])
          assert.ok(
            [...parts.entries()].some(
              ([file, value]) =>
                file.startsWith(`word/${kind}`) &&
                file.endsWith(".xml") &&
                value
                  .toString("utf8")
                  .includes(`REFERENCE ${kind.toUpperCase()}`),
            ),
          );
      }
      docx.push({
        name,
        sha256: sha(bytes),
        extents,
        originalExtents: original,
        scale,
        svgSha256: sha(images[0][1]),
        allTwelveNodes: true,
      });
    }
    assert.equal(await source(editor), markdown);
    await writeFile(path.join(run, "figure-source.md.txt"), markdown);
    await writeFile(
      path.join(run, "figure-pagination-proof.json"),
      JSON.stringify(
        {
          sourcePreserved: true,
          sourceSha256: sha(markdown),
          pdfSha256: sha(pdfBytes),
          pdfPages,
          docx,
        },
        null,
        2,
      ) + "\n",
    );
  });
});
