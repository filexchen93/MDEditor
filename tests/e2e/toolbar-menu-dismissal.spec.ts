import { expect, test } from "@playwright/test";

test("paragraph menu closes when toolbar arrows leave its summary", async ({
  page,
}) => {
  await page.goto("/");
  const menu = page.locator(".editor-toolbar .paragraph-menu");
  const summary = menu.locator(":scope > summary");
  await summary.focus();
  await summary.press("Enter");
  await expect(menu).toHaveAttribute("open", "");
  await summary.press("ArrowRight");
  await expect(
    page.locator('.editor-toolbar > button[data-format-command="bold"]'),
  ).toBeFocused();
  await expect(menu).not.toHaveAttribute("open", "");
});

test("paragraph menu stays open while tabbing within it and closes on exit", async ({
  page,
}) => {
  await page.goto("/");
  const menu = page.locator(".editor-toolbar .paragraph-menu");
  const summary = menu.locator(":scope > summary");
  await summary.focus();
  await summary.press("ArrowDown");
  await expect(
    menu.getByRole("button", { name: "正文", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    menu.getByRole("button", { name: "一级标题", exact: true }),
  ).toBeFocused();
  await expect(menu).toHaveAttribute("open", "");
  await page.keyboard.press("End");
  await expect(
    menu.getByRole("button", { name: "六级标题", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menu).not.toHaveAttribute("open", "");
  await expect
    .poll(() =>
      menu.evaluate((element) => element.contains(document.activeElement)),
    )
    .toBe(false);
});

test("more menu closes on keyboard exit without changing the document", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill("Before ABCD after");
  await editor.press("ControlOrMeta+Home");
  const menu = page.locator(".editor-toolbar .format-menu");
  const summary = menu.locator(":scope > summary");
  await summary.focus();
  await summary.press("ArrowUp");
  await expect(
    menu.getByRole("button", { name: "代码块行号", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menu).not.toHaveAttribute("open", "");
  await expect(editor).toHaveText("Before ABCD after");
});

test("leaving nested table tools closes only that menu", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill("| A | B |\n| --- | --- |\n| one | two |");
  await editor.press("ControlOrMeta+Home");
  await editor.press("ArrowRight");
  const more = page.locator(".editor-toolbar .format-menu");
  await more.locator(":scope > summary").click();
  const table = more.locator(".table-tools");
  const summary = table.locator(":scope > summary");
  await expect(summary).toHaveAttribute("aria-disabled", "false");
  await summary.focus();
  await summary.press("ArrowDown");
  await expect(table).toHaveAttribute("open", "");
  await page.keyboard.press("Shift+Tab");
  await expect(summary).toBeFocused();
  await expect(table).toHaveAttribute("open", "");
  await page.keyboard.press("Shift+Tab");
  await expect(
    more.getByRole("button", { name: "代码块行号", exact: true }),
  ).toBeFocused();
  await expect(table).not.toHaveAttribute("open", "");
  await expect(more).toHaveAttribute("open", "");
});
