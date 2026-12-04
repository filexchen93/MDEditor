import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const preview = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');

async function openSource(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}

async function runCommand(page: Page, name: string) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill(name);
  await page
    .getByRole("option", { name: `编辑：${name}`, exact: true })
    .click();
}

async function source(page: Page) {
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}

test("the narrow toolbar moves a chapter with child sections and preserves the reverse selection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 680 });
  const first =
    "# 第一章\n\n中文🙂 正文\n\n## 小节\n\n```text\n# 字面标题\n```";
  const second = "# 第二章\n\n第二章正文";
  const original = first + "\n\n" + second;
  await openSource(page, original);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("End");
  await editor(page).press("Shift+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const toolbar = page.locator(".editor-toolbar");
  await toolbar.locator(".format-menu > summary").click();
  await toolbar
    .getByRole("button", { name: "下移当前章节", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  expect(
    await page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]),
  ).toEqual(["中文🙂 正文", "backward"]);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => source(page)).toBe(second + "\n\n" + first);
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
  expect(
    await page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]),
  ).toEqual(["中文🙂 正文", "backward"]);
});

test("moving a subsection updates the split preview and undo restores its sibling order", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 800 });
  const prefix = "# 文档\n\n";
  const first = "## 前节\n\n前节正文";
  const second = "## 后节\n\n后节正文\n\n### 子节\n\n子节内容";
  const suffix = "\n\n# 末章\n\n结束";
  const original = prefix + first + "\n\n" + second + suffix;
  await openSource(page, original);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(preview(page).locator("h2,h3")).toHaveText([
    "前节",
    "后节",
    "子节",
  ]);
  await page
    .locator(".editor-toolbar")
    .getByRole("button", { name: "大纲", exact: true })
    .click();
  await page
    .locator(".outline-list")
    .getByRole("button", { name: "后节", exact: true })
    .click();
  await expect(editor(page).locator(".cm-activeLine")).toHaveText("## 后节");
  await runCommand(page, "上移当前章节");
  await expect
    .poll(() => source(page))
    .toBe(prefix + second + "\n\n" + first + suffix);
  await expect(preview(page).locator("h2,h3")).toHaveText([
    "后节",
    "子节",
    "前节",
  ]);
  await editor(page).press("ControlOrMeta+z");
  await expect(preview(page).locator("h2,h3")).toHaveText([
    "前节",
    "后节",
    "子节",
  ]);
  await expect.poll(() => source(page)).toBe(original);
});

test("moving up refuses to cross a parent heading", async ({ page }) => {
  const text = "# 一\n\n## 一节\n\n内容一\n\n# 二\n\n## 二节\n\n内容二";
  await openSource(page, text);
  await editor(page).press("ControlOrMeta+End");
  await runCommand(page, "上移当前章节");
  await expect(page.locator(".document-notice")).toContainText("同级相邻章节");
  expect(await source(page)).toBe(text);
});
