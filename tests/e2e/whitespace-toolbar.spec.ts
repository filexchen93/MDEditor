import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const fixture = "第一行 中文🙂  \n下一行    正文\n\n```text\n\t缩进\n```\n";
const preserve = "第一行    中文\n第二行\n\n显式换行  \n尾段";
const whitespace = (page: Page) => page.locator(".writing-whitespace-menu");
const marker = (page: Page) => editor(page).locator(".cm-highlightSpace");
const text = async (page: Page) =>
  (await editor(page).locator(".cm-line").allTextContents()).join("\n");

async function begin(page: Page, value = fixture) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(value);
  await editor(page).press("ControlOrMeta+Home");
}

async function openWhitespace(page: Page) {
  await page.locator(".format-menu > summary").click();
  await whitespace(page).locator(":scope > summary").click();
}

async function action(page: Page, name: string) {
  await openWhitespace(page);
  await whitespace(page).getByRole("button", { name, exact: true }).click();
}

async function palette(page: Page, query: string, label: string) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill(query);
  await page.getByRole("option", { name: label, exact: true }).click();
}

test("whitespace marks distinguish spaces, tabs and line endings while preserving selection and undo", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await begin(page);
  await expect(marker(page)).toHaveCount(0);
  await editor(page).press("End");
  await editor(page).press("Shift+Home");
  const readSelection = () =>
    page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]);
  const originalSelection = ["第一行 中文🙂  ", "backward"];
  expect(await readSelection()).toEqual(originalSelection);

  await page.locator(".format-menu > summary").click();
  await whitespace(page).locator(":scope > summary").press("ArrowDown");
  const toggle = whitespace(page).getByRole("button", {
    name: "空白标记",
    exact: true,
  });
  await expect(toggle).toBeFocused();
  await page.screenshot({ path: info.outputPath("whitespace-toolbar.png") });
  await toggle.press("Enter");
  await expect(marker(page).first()).toBeVisible();
  await expect(editor(page).locator(".cm-highlightTab")).toHaveCount(1);
  await expect(editor(page).locator(".cm-trailingSpace").first()).toBeVisible();
  await expect(editor(page)).toBeFocused();
  expect(await readSelection()).toEqual(originalSelection);
  expect(await text(page)).toBe(fixture);
  await page.screenshot({ path: info.outputPath("whitespace-marks.png") });

  await page.keyboard.insertText("写入🙂");
  await editor(page).press("ControlOrMeta+z");
  expect(await text(page)).toBe(fixture);
  await palette(page, "隐藏空白标记", "视图：隐藏空白标记");
  await expect(marker(page)).toHaveCount(0);
  expect(await text(page)).toBe(fixture);
});

test("toolbar whitespace options update both preview and exported HTML without editing Markdown", async ({
  page,
}, info) => {
  await begin(page, preserve);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
  const paragraph = frame.locator("p").filter({ hasText: /^第一行/u });
  await expect(paragraph.locator("br")).toHaveCount(0);
  await action(page, "保留段内换行（预览和导出）");
  await expect(paragraph.locator("br")).toHaveCount(1);
  await palette(
    page,
    "开启保留连续空格",
    "视图：开启保留连续空格（预览和导出）",
  );
  await expect
    .poll(() =>
      paragraph.evaluate((element) => element.textContent.includes("\u00a0")),
    )
    .toBe(true);

  await action(page, "空白标记");
  await expect(marker(page).first()).toBeVisible();
  await expect(frame.locator(".cm-highlightSpace")).toHaveCount(0);
  expect(await text(page)).toBe(preserve);
  await page.locator(".export-menu > summary").click();
  const completed = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "导出无样式 HTML", exact: true })
    .click();
  const file = info.outputPath("whitespace-export.html");
  await (await completed).saveAs(file);
  const html = await readFile(file, "utf8");
  expect(html).toMatch(/第一行[^<]*中文<br\s*\/?\s*>/u);
  expect(html).toMatch(/第一行(?:[ \u00a0]|&nbsp;){4}中文/u);
  expect(html).not.toContain("cm-highlightSpace");
});

test("whitespace marks persist across reload and a cached editor gets the current setting", async ({
  page,
}) => {
  await begin(page);
  await palette(page, "显示空白标记", "视图：显示空白标记");
  await expect(marker(page).first()).toBeVisible();
  await begin(page);
  await expect(marker(page).first()).toBeVisible();
  await page.locator(".file-menu > summary").click();
  await page.locator('[data-shortcut-action="newDocument"]').click();
  await editor(page).fill("另一页    文本");
  await expect(marker(page).first()).toBeVisible();
  await action(page, "空白标记");
  await expect(marker(page)).toHaveCount(0);
  await page.getByRole("tab").first().click();
  expect(await text(page)).toBe(fixture);
  await expect(marker(page)).toHaveCount(0);
});
