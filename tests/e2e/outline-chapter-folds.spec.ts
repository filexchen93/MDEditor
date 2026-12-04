import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const outline = (page: Page) =>
  page.getByRole("navigation", { name: "文档大纲" });
const toggleOutline = (page: Page) =>
  page
    .locator(".editor-toolbar")
    .getByRole("button", { name: "大纲", exact: true });
const button = (page: Page, name: string) =>
  outline(page).getByRole("button", { name, exact: true });

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await toggleOutline(page).click();
}

async function source(page: Page) {
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}

test("moving duplicate chapters preserves their own parent and nested folds across undo and redo", async ({
  page,
}) => {
  const first = "# 同名\n\n## 起始子节\n\n### 深层子节\n\n原文一";
  const second = "# 同名\n\n## 后续子节\n\n原文二";
  const original = first + "\n\n" + second;
  const swapped = second + "\n\n" + first;
  await start(page, original);
  await button(page, "折叠：起始子节").click();
  await button(page, "折叠：同名").first().click();
  await button(page, "章节操作：同名").first().click();
  await outline(page)
    .getByRole("group", { name: "章节操作：同名" })
    .getByRole("button", { name: "下移章节" })
    .click();
  await expect.poll(() => source(page)).toBe(swapped);
  const folds = outline(page)
    .locator(".outline-toggle")
    .filter({ has: page.locator('span[aria-hidden="true"]') });
  const rootFolds = outline(page).locator(
    'button[aria-label$="：同名"].outline-toggle',
  );
  await expect(rootFolds.first()).toHaveAttribute("aria-expanded", "true");
  await expect(rootFolds.last()).toHaveAttribute("aria-expanded", "false");
  await expect(button(page, "后续子节")).toBeVisible();
  await expect(button(page, "起始子节")).toHaveCount(0);

  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
  await expect(rootFolds.first()).toHaveAttribute("aria-expanded", "false");
  await expect(rootFolds.last()).toHaveAttribute("aria-expanded", "true");
  await editor(page).press("ControlOrMeta+Shift+z");
  await expect.poll(() => source(page)).toBe(swapped);
  await expect(rootFolds.last()).toHaveAttribute("aria-expanded", "false");
  await button(page, "展开：同名").click();
  await expect(button(page, "展开：起始子节")).toBeEnabled();
  await expect(button(page, "深层子节")).toHaveCount(0);
  await expect(folds).toHaveCount(3);
});

test("chapter moves preserve folds while the outline is hidden and undo keeps later fold choices", async ({
  page,
}) => {
  const first = "# 前章\n\n## 前章子节\n\n甲";
  const second = "# 后章\n\n## 后章子节\n\n乙";
  const original = first + "\n\n" + second;
  await start(page, original);
  await button(page, "折叠：后章").click();
  await toggleOutline(page).click();
  await expect(outline(page)).toHaveCount(0);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("下移当前章节");
  await page
    .getByRole("option", { name: "编辑：下移当前章节", exact: true })
    .click();
  await expect.poll(() => source(page)).toBe(second + "\n\n" + first);
  await toggleOutline(page).click();
  await expect(button(page, "展开：后章")).toBeEnabled();
  await button(page, "展开：后章").click();
  await button(page, "折叠：前章").click();
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
  await expect(button(page, "展开：前章")).toBeEnabled();
  await expect(button(page, "折叠：后章")).toBeEnabled();
  await expect(button(page, "后章子节")).toBeVisible();
});
