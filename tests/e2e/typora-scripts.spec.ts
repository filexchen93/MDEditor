import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const fixture = "X^2^ H~2~O X~long\\ text~ ~~删除~~\n\n尾行";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const preview = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');

async function mode(page: Page, name: string) {
  await page.getByRole("radio", { name, exact: true }).click();
}

async function settings(page: Page, enabled: boolean) {
  const summary = page
    .locator(".settings-menu > summary")
    .filter({ hasText: /^设置$/ });
  await summary.click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await page
    .getByRole("checkbox", {
      name: "识别 Typora 上标和下标语法",
      exact: true,
    })
    .setChecked(enabled);
  await summary.click();
}

test("Typora script preference updates split preview and export without changing source or undo", async ({
  page,
}, info) => {
  await page.goto("/");
  await mode(page, "源码");
  await editor(page).fill(fixture);
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.insertText("🙂");
  await editor(page).press("Shift+ArrowLeft");
  await mode(page, "双栏");
  await expect(preview(page).locator("p").first()).toContainText("X^2^");
  await expect(preview(page).locator("sup, sub")).toHaveCount(0);
  const revision = (await page.locator(".statusbar").textContent())?.match(
    /修订\s*\d+/u,
  )?.[0];
  await settings(page, true);
  await expect(preview(page).locator("sup")).toHaveText("2");
  await expect(preview(page).locator("sub")).toHaveText(["2", "long text"]);
  await expect(preview(page).locator("del")).toHaveText("删除");
  expect(
    (await page.locator(".statusbar").textContent())?.match(/修订\s*\d+/u)?.[0],
  ).toBe(revision);
  expect(
    (await editor(page).locator(".cm-line").allTextContents()).join("\n"),
  ).toBe(fixture + "🙂");

  await page.locator(".export-menu > summary").click();
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "导出无样式 HTML", exact: true })
    .click();
  const download = await pending;
  const output = info.outputPath("typora-scripts.html");
  await download.saveAs(output);
  expect(await readFile(output, "utf8")).toContain(
    "X<sup>2</sup> H<sub>2</sub>O X<sub>long text</sub>",
  );

  await settings(page, false);
  await expect(preview(page).locator("sup, sub")).toHaveCount(0);
  await editor(page).focus();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
    "🙂",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(
    (await editor(page).locator(".cm-line").allTextContents()).join("\n"),
  ).toBe(fixture);
});

test("new and cached tabs use the preference in hybrid mode", async ({
  page,
}) => {
  await page.goto("/");
  await mode(page, "源码");
  await editor(page).fill(fixture);
  await page.locator(".file-menu > summary").click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await editor(page).fill("Y^3^ N~4~\n\n另一页");
  await settings(page, true);
  await mode(page, "混合");
  await editor(page).press("ControlOrMeta+End");
  await expect(editor(page).locator("sup.cm-md-superscript")).toHaveText("3");
  await page.locator('.document-tabs [role="tab"]').first().click();
  await expect(editor(page).locator("sup.cm-md-superscript")).toHaveText("2");
  await expect(editor(page).locator("sub.cm-md-subscript")).toHaveText([
    "2",
    "long text",
  ]);
  await settings(page, false);
  await expect(editor(page).locator("sup, sub")).toHaveCount(0);
  await page.locator('.document-tabs [role="tab"]').last().click();
  await expect(editor(page).locator("sup, sub")).toHaveCount(0);
  await expect(editor(page)).toContainText("Y^3^ N~4~");
});
