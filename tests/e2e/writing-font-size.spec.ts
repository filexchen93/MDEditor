import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const more = (page: Page) => page.locator(".format-menu > summary");
const fontMenu = (page: Page) => page.locator(".writing-font-menu");
const fontSummary = (page: Page) => fontMenu(page).locator(":scope > summary");
const source = async (page: Page, text: string) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
};

test("font keys and palette adjust a selected Unicode range without changing text or undo", async ({
  page,
}) => {
  const text = "左边 中文🙂 右边";
  await source(page, text);
  await expect(editor(page)).toHaveCSS("font-size", "16px");
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("Shift+Home");
  const selection = () =>
    page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]);
  await editor(page).press("ControlOrMeta+Shift+Equal");
  await expect(editor(page)).toHaveCSS("font-size", "17px");
  expect(await selection()).toEqual([text, "backward"]);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("缩小字号");
  await page
    .getByRole("option", { name: "视图：缩小字号", exact: true })
    .click();
  await expect(editor(page)).toHaveCSS("font-size", "16px");
  expect(await selection()).toEqual([text, "backward"]);
  await page.keyboard.insertText("新内容😀");
  await expect(editor(page).locator(".cm-line")).toHaveText("新内容😀");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(text);
});

test("narrow toolbar supports repeated changes and saves the same size shown in settings", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await source(page, "# 编辑字号");
  await more(page).click();
  await fontSummary(page).press("ArrowDown");
  const smaller = fontMenu(page).getByRole("button", {
    name: "缩小字号",
    exact: true,
  });
  const larger = fontMenu(page).getByRole("button", {
    name: "放大字号",
    exact: true,
  });
  await expect(smaller).toBeFocused();
  await smaller.press("Enter");
  await expect(fontSummary(page)).toContainText("15 px");
  await larger.click();
  await larger.click();
  await expect(fontSummary(page)).toContainText("17 px");
  await expect(editor(page)).toHaveCSS("font-size", "17px");
  await page.screenshot({ path: info.outputPath("writing-font-size.png") });
  await page.reload();
  await expect(editor(page)).toHaveCSS("font-size", "17px");
  await page
    .locator(
      ".titlebar-actions > details.settings-menu:not(.export-menu) > summary",
    )
    .click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await expect(page.getByRole("slider", { name: /字号/u })).toHaveValue("17");
});

test("adjusting text size keeps the visible paragraph and a parked caret", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1010, height: 740 });
  const text = Array.from(
    { length: 104 },
    (_, index) =>
      `段落${String(index).padStart(3, "0")} ${"宽度变化和字号变化时继续阅读这一段中文内容。".repeat(13)}`,
  ).join("\n\n");
  await source(page, text);
  await editor(page).press("ControlOrMeta+Home");
  const scroll = page.getByRole("region", { name: "文档滚动区域" });
  await scroll.evaluate((node) => {
    node.scrollTop = node.scrollHeight * 0.53;
  });
  const paragraph = () =>
    scroll.evaluate((node) => {
      const top = node.getBoundingClientRect().top;
      const visible = Array.from(node.querySelectorAll(".cm-line")).find(
        (line) =>
          line.textContent?.startsWith("段落") &&
          line.getBoundingClientRect().bottom > top + 2,
      );
      return visible
        ? ([
            visible.textContent.slice(0, 5),
            visible.getBoundingClientRect().height,
          ] as const)
        : null;
    });
  await expect
    .poll(async () => (await paragraph())?.[0])
    .toMatch(/^段落0[3-8]\d$/u);
  const [marker, height] = (await paragraph())!;
  for (let i = 0; i < 3; i++)
    await page.keyboard.press("ControlOrMeta+Shift+Equal");
  await expect(editor(page)).toHaveCSS("font-size", "19px");
  await expect.poll(async () => (await paragraph())?.[0]).toBe(marker);
  await expect
    .poll(async () => (await paragraph())?.[1])
    .toBeGreaterThan(height);
  await page.getByRole("button", { name: "跳转到行", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "跳转到行" }).getByRole("textbox"),
  ).toHaveValue("1:1");
});

test("active hybrid table keeps its cell and heading keys remain independent", async ({
  page,
}) => {
  const text = "| 名称 | 内容 |\n| --- | --- |\n| 行一 | 表格🙂 |";
  await source(page, text);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "表格🙂", exact: true }).click();
  const cell = table.getByRole("textbox");
  await cell.press("End");
  await cell.press("ControlOrMeta+Shift+Equal");
  await expect(editor(page)).toHaveCSS("font-size", "17px");
  await expect(cell).toBeFocused();
  await cell.press("ControlOrMeta+Shift+Digit0");
  await expect(editor(page)).toHaveCSS("font-size", "16px");
  await expect(cell).toBeFocused();
  await page.keyboard.insertText("继续");
  await expect(cell).toHaveValue("表格🙂继续");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(text.split("\n"));
  await editor(page).fill("### 正文");
  await editor(page).press("ControlOrMeta+=");
  await expect(editor(page).locator(".cm-line")).toHaveText("## 正文");
  await editor(page).press("ControlOrMeta+0");
  await expect(editor(page).locator(".cm-line")).toHaveText("正文");
  await expect(editor(page)).toHaveCSS("font-size", "16px");
});
