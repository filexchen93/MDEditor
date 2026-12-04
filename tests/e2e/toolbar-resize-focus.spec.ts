import { expect, test, type Page } from "@playwright/test";

const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const menu = (page: Page) => toolbar(page).locator(".format-menu");
const more = (page: Page) => menu(page).locator(":scope > summary");
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const original = "前文 中文 后文\n\n尾段";

async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return editor(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
    return clipboardData.getData("text/plain");
  });
}

async function resize(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

async function start(page: Page, width: number, mode = "源码") {
  await resize(page, width);
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+Home");
  for (let index = 0; index < 3; index++)
    await editor(page).press("ArrowRight");
  for (let index = 0; index < 2; index++)
    await editor(page).press("Shift+ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}

for (const mode of ["源码", "混合"])
  for (const { command, from, to } of [
    { command: "italic", from: 320, to: 1072 },
    { command: "table", from: 1072, to: 1280 },
  ])
    test(`moving ${command} out of More keeps keyboard access and Chinese selection in ${mode}`, async ({
      page,
    }) => {
      await start(page, from, mode);
      await more(page).click();
      const action = menu(page).locator(`[data-format-command="${command}"]`);
      await action.focus();
      await expect(action).toBeFocused();
      await resize(page, to);
      await expect(action).toHaveCount(0);
      await expect(more(page)).toBeFocused();
      await expect(more(page)).toHaveAttribute("tabindex", "0");
      await expect(menu(page)).toHaveAttribute("open", "");
      await expect(
        toolbar(page).locator('[data-toolbar-index][tabindex="0"]'),
      ).toHaveCount(1);
      await more(page).press("Escape");
      await more(page).press("Escape");
      await expect(editor(page)).toBeFocused();
      await page.keyboard.insertText("替换");
      expect(await source(page)).toBe(original.replace("中文", "替换"));
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
    });

for (const mode of ["源码", "混合"])
  for (const command of ["undo", "redo"] as const)
    test(`moving menu ${command} to the history toolbar keeps focus and executes in ${mode}`, async ({
      page,
    }) => {
      await start(page, 320);
      if (command === "redo") await editor(page).press("ControlOrMeta+z");
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await more(page).click();
      const action = menu(page).locator(`[data-history-command="${command}"]`);
      await expect(action).toBeEnabled();
      await action.focus();
      await resize(page, 540);
      await expect(action).toHaveCount(0);
      await expect(more(page)).toBeFocused();
      await expect(menu(page)).toHaveAttribute("open", "");
      await more(page).press("Home");
      const direct = toolbar(page).locator(
        `:scope > button[data-history-command="${command}"]`,
      );
      await expect(direct).toBeFocused();
      await expect(menu(page)).not.toHaveAttribute("open", "");
      await direct.press("Enter");
      await expect(editor(page)).toBeFocused();
      expect(await source(page)).toBe(command === "undo" ? "" : original);
      await editor(page).press(
        command === "undo" ? "ControlOrMeta+Shift+z" : "ControlOrMeta+z",
      );
      expect(await source(page)).toBe(command === "undo" ? original : "");
    });

for (const command of ["undo", "redo"] as const) {
  test(`menu ${command} keeps its focus when resizing within the narrow layout`, async ({
    page,
  }) => {
    await start(page, 320);
    if (command === "redo") await editor(page).press("ControlOrMeta+z");
    await more(page).click();
    const action = menu(page).locator(`[data-history-command="${command}"]`);
    await expect(action).toBeEnabled();
    await action.focus();
    await resize(page, 360);
    await expect(action).toBeFocused();
    await expect(menu(page)).toHaveAttribute("open", "");
    await action.press("Enter");
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(command === "undo" ? "" : original);
  });

  test(`direct ${command} still transfers focus to More when history folds`, async ({
    page,
  }) => {
    await start(page, 540);
    if (command === "redo") await editor(page).press("ControlOrMeta+z");
    const action = toolbar(page).locator(
      `:scope > button[data-history-command="${command}"]`,
    );
    await expect(action).toBeEnabled();
    await action.focus();
    await resize(page, 320);
    await expect(action).toHaveCount(0);
    await expect(more(page)).toBeFocused();
    await more(page).press("ArrowDown");
    await menu(page).locator(`[data-history-command="${command}"]`).click();
    expect(await source(page)).toBe(command === "undo" ? "" : original);
  });
}

for (const { from, to } of [
  { from: 1072, to: 980 },
  { from: 320, to: 540 },
])
  test(`a table action that stays in More retains focus from ${from} to ${to}`, async ({
    page,
  }) => {
    await start(page, from);
    await more(page).click();
    const action = menu(page).locator('[data-format-command="table"]');
    await action.focus();
    await resize(page, to);
    await expect(action).toBeFocused();
    await expect(menu(page)).toHaveAttribute("open", "");
    await action.press("Enter");
    const dialog = page.getByRole("dialog", { name: "插入表格", exact: true });
    await expect(
      dialog.getByRole("spinbutton", { name: "表格列数", exact: true }),
    ).toBeFocused();
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("替换");
    expect(await source(page)).toBe(original.replace("中文", "替换"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });
