import { expect, test, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { markdown } from "../fixtures/figure-pagination.mjs";
import { continuationCases } from "../fixtures/flowchart-continuation.mjs";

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

for (const [paper, orientation, margin, direction] of [
  ["A4", "portrait", "normal", "TB"],
  ["Letter", "landscape", "wide", "TB"],
  ["A4", "portrait", "normal", "BT"],
  ["A4", "portrait", "normal", "LR"],
  ["A4", "portrait", "normal", "RL"],
  ["A4", "portrait", "normal", "branch"],
] as const) {
  test(`readable ${direction} flowchart continues without losing nodes or shrinking labels on ${paper} ${orientation}`, async ({
    page,
  }, info) => {
    await page.goto("/");
    const fixture = continuationCases.find((value) => value.id === direction)!;
    const input = fixture.source,
      tokens = fixture.tokens;
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Markdown 源码编辑器" })
      .fill(input);
    await page.locator(".export-menu > summary").click();
    await page.getByRole("combobox", { name: "打印纸张" }).selectOption(paper);
    await page
      .getByRole("combobox", { name: "打印方向" })
      .selectOption(orientation);
    await page.getByRole("combobox", { name: "打印边距" }).selectOption(margin);
    await page.getByRole("checkbox", { name: "长流程清晰分页" }).check();
    const pending = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "导出带样式 HTML", exact: true })
      .click();
    const file = info.outputPath("continuation.html");
    await (await pending).saveAs(file);
    const output = await page.context().newPage();
    const proof = [];
    try {
      await output.setContent(await readFile(file, "utf8"));
      await output.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode()));
      });
      await expect(output.locator(".md-diagram-original")).toBeVisible();
      await expect(output.locator(".md-diagram-pages")).toBeHidden();
      const screen = await output.locator(".md-diagram-original").boundingBox();
      const parts = await output.locator(".md-diagram-part").count();
      expect(parts).toBeGreaterThan(1);
      await output.emulateMedia({ media: "print" });
      await expect(output.locator(".md-diagram-original")).toBeHidden();
      await expect(output.locator(".md-diagram-pages")).toBeVisible();
      const bytes = await output.pdf({
        path: info.outputPath("continuation.pdf"),
        preferCSSPageSize: true,
        printBackground: true,
      });
      const loading = getDocument({
        data: new Uint8Array(bytes),
        useSystemFonts: true,
      });
      const pdf = await loading.promise;
      try {
        for (let n = 1; n <= pdf.numPages; n++) {
          const p = await pdf.getPage(n),
            content = await p.getTextContent();
          const items = content.items.filter((i) => "str" in i);
          const labels = items.filter((i) => i.str.includes("步骤"));
          for (const i of labels)
            expect(
              Math.hypot(Number(i.transform[2]), Number(i.transform[3])),
            ).toBeGreaterThanOrEqual(11.5);
          proof.push({
            page: n,
            text: items
              .map((i) => i.str)
              .join("")
              .replace(/\s/gu, ""),
            labelSizes: labels.map((i) =>
              Math.hypot(Number(i.transform[2]), Number(i.transform[3])),
            ),
          });
        }
      } finally {
        await loading.destroy();
      }
      const text = proof.map((p) => p.text).join("");
      expect(proof.flatMap((p) => p.labelSizes).length).toBeGreaterThanOrEqual(
        12,
      );
      for (const token of tokens) expect(text.split(token).length - 1).toBe(1);
      if (direction === "TB") expect(proof.length).toBe(paper === "A4" ? 2 : 4);
      if (direction === "branch") {
        expect(text.split("条件通过").length - 1).toBe(1);
        expect(text.split("需要补件").length - 1).toBe(1);
      }
      for (const marker of [
        "CHART_BEFORE",
        "TALL_LAST",
        "CHART_AFTER",
        "FINAL_MARKER",
      ])
        expect(text.split(marker).length - 1).toBe(1);
      expect(
        proof.filter((p) => /步骤[A-B]?\d/u.test(p.text)).length,
      ).toBeGreaterThan(1);
      await output.emulateMedia({ media: "screen" });
      expect(
        await output.locator(".md-diagram-original").boundingBox(),
      ).toEqual(screen);
      await writeFile(
        info.outputPath("continuation-proof.json"),
        JSON.stringify({ parts, pages: proof }, null, 2),
      );
    } finally {
      await output.close();
    }
    expect(await source(page)).toBe(input);
  });
}

for (const [name, diagram, warning] of [
  [
    "indivisible",
    `flowchart TB\nnode["${"很长的中文内容 ".repeat(70)} NODE_LAST"]`,
    true,
  ],
  ["non-flow", 'pie title 中文占比\n"甲":40\n"乙":60', false],
] as const) {
  test(`flowchart continuation retains a complete ${name} diagram with accurate feedback`, async ({
    page,
  }, info) => {
    const input = "# 示例\n\n```mermaid\n" + diagram + "\n```\n";
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Markdown 源码编辑器" })
      .fill(input);
    await page.locator(".export-menu > summary").click();
    await page.getByRole("checkbox", { name: "长流程清晰分页" }).check();
    const pending = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "导出带样式 HTML", exact: true })
      .click();
    const file = info.outputPath("fallback.html");
    await (await pending).saveAs(file);
    const html = await readFile(file, "utf8");
    expect(html).not.toContain('class="md-diagram-pages"');
    if (warning)
      await expect(page.locator(".document-notice")).toContainText(
        "保留整图缩放",
      );
    else
      await expect(page.locator(".document-notice")).not.toContainText(
        "保留整图缩放",
      );
    expect(await source(page)).toBe(input);
    expect(
      await page.locator('iframe[title="测量流程图打印布局"]').count(),
    ).toBe(0);
  });
}

test("flowchart layout preset persists on a narrow export panel without editing history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Markdown 源码编辑器" })
    .fill(markdown);
  await page.locator(".export-menu > summary").click();
  const control = page.getByRole("checkbox", { name: "长流程清晰分页" });
  await control.focus();
  await page.keyboard.press("Space");
  await expect(control).toBeChecked();
  await page.getByRole("textbox", { name: "导出预设名称" }).fill("清晰流程");
  await page.getByRole("button", { name: "保存当前导出预设" }).click();
  await page
    .getByRole("combobox", { name: "导出预设" })
    .selectOption({ label: "标准文档" });
  await expect(control).not.toBeChecked();
  await page
    .getByRole("combobox", { name: "导出预设" })
    .selectOption({ label: "清晰流程" });
  await expect(control).toBeChecked();
  expect(await source(page)).toBe(markdown);
  await page
    .getByRole("textbox", { name: "Markdown 源码编辑器" })
    .press("ControlOrMeta+z");
  expect(await source(page)).toBe("");
  await page
    .getByRole("textbox", { name: "Markdown 源码编辑器" })
    .press("ControlOrMeta+Shift+z");
  expect(await source(page)).toBe(markdown);
  await page.reload();
  await page.locator(".export-menu > summary").click();
  await expect(control).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});
