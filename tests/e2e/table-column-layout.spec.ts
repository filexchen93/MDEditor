import { expect, test, type Page, type Locator } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { createUnbalancedTableMarkdown } from "../fixtures/table-columns.mjs";

async function geometry(cell: Locator) {
  return cell.evaluate((element) => {
    const rows = new Set<number>();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || node.parentElement?.closest("button"))
        continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) rows.add(Math.round(rect.y));
    }
    return {
      cellWidth: element.getBoundingClientRect().width,
      tableWidth: element.closest("table")!.getBoundingClientRect().width,
      lines: rows.size,
    };
  });
}

async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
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

for (const [width, theme] of [
  [1280, "paper"],
  [320, "dark"],
] as const) {
  test(`unbalanced table columns remain readable and editable at ${width} ${theme}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.getByText("设置", { exact: true }).click();
    await page
      .getByRole("combobox", { name: "主题", exact: true })
      .selectOption(theme);
    await page.getByText("设置", { exact: true }).click();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    const original = createUnbalancedTableMarkdown();
    await editor.fill(original);
    await editor.press("ControlOrMeta+Home");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const cell = page
      .getByRole("group", { name: "Markdown 表格", exact: true })
      .locator("tbody td")
      .first();
    await cell.scrollIntoViewIfNeeded();
    await expect(cell).toHaveAttribute("aria-label", "TALL_ROW");
    await page.screenshot({
      path: testInfo.outputPath(`hybrid-${width}-${theme}.png`),
    });
    const hybrid = await geometry(cell);
    expect(hybrid.cellWidth / hybrid.tableWidth).toBeGreaterThanOrEqual(0.15);
    expect(hybrid.cellWidth / hybrid.tableWidth).toBeLessThan(0.4);
    if (width === 1280) expect(hybrid.lines).toBe(1);

    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const reading = page
      .frameLocator('iframe[title="Markdown 实时预览"]')
      .locator("tbody td")
      .first();
    await expect(reading).toHaveText("TALL_ROW");
    const split = await geometry(reading);
    expect(split.cellWidth / split.tableWidth).toBeGreaterThanOrEqual(0.15);
    await page.screenshot({
      path: testInfo.outputPath(`split-${width}-${theme}.png`),
    });
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await cell.click();
    const input = page.locator(".cm-md-cell-input");
    await expect(input).toBeFocused();
    await input.fill("TALL_ROW改");
    expect(await source(page)).toBe(original.replace("TALL_ROW", "TALL_ROW改"));
    await editor.press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
    await editor.press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(original.replace("TALL_ROW", "TALL_ROW改"));
    const report = JSON.stringify(
      {
        status: "verified",
        width,
        theme,
        hybrid,
        split,
        sourcePreserved: true,
        undoRedo: true,
      },
      null,
      2,
    );
    await writeFile(testInfo.outputPath("geometry.json"), report);
    await testInfo.attach("geometry", {
      body: report,
      contentType: "application/json",
    });
  });
}
