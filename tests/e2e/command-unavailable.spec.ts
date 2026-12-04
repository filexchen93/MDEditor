import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const original = "前文 中文🙂 后文";
async function readSource(editor: Locator) {
  await editor.focus();
  await editor.press("ControlOrMeta+a");
  return editor.evaluate((element) => {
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
async function start(page: Page, mode = "源码") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill(original);
  await editor.press("ControlOrMeta+Home");
  for (let i = 0; i < 3; i++) await editor.press("ArrowRight");
  for (let i = 0; i < 2; i++) await editor.press("Shift+ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  return editor;
}
async function open(page: Page) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  return {
    palette,
    search: palette.getByRole("combobox", { name: "搜索命令" }),
  };
}

for (const mode of ["源码", "混合"])
  test(`unavailable context commands explain how to enable them in ${mode}`, async ({
    page,
  }) => {
    const editor = await start(page, mode);
    const { palette, search } = await open(page);
    for (const [query, label, reason] of [
      ["代码语言", "代码块：设置语言", "先将光标放入围栏代码块"],
      ["子列表", "格式：增加缩进", "先将光标放入有前一同级项的列表正文"],
      // Keep the single-result reason case distinct from heading promotion.
      ["上一级", "格式：减少缩进", "先将光标放入嵌套列表正文"],
    ]) {
      await search.fill(query!);
      const command = palette.getByRole("option", {
        name: label!,
        exact: true,
      });
      await expect(command).toBeDisabled();
      await expect(command.locator("small")).toHaveText(reason!);
      await expect(command).toHaveAttribute(
        "aria-description",
        new RegExp(reason!),
      );
      await expect(palette.getByRole("status")).toHaveText(reason!);
      await page.keyboard.press("Enter");
      await expect(palette).toBeVisible();
      await expect(search).toBeFocused();
    }
    await page.keyboard.press("Escape");
    await expect(editor).toBeFocused();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor).toHaveText(original);
    expect(await page.evaluate(() => document.getSelection()?.toString())).toBe(
      "中文",
    );
  });

test("browser-only file commands explain the desktop requirement without executing", async ({
  page,
}) => {
  const editor = await start(page);
  const { palette, search } = await open(page);
  await search.fill("文件：保存");
  const command = palette.getByRole("option", {
    name: "文件：保存",
    exact: true,
  });
  await expect(command).toBeDisabled();
  await expect(command.locator("small")).toHaveText("请在桌面版使用此命令");
  await expect(palette.getByRole("status")).toHaveText("请在桌面版使用此命令");
  await page.keyboard.press("Enter");
  await expect(palette).toBeVisible();
  await search.fill("absent-command-query");
  await expect(palette.getByRole("status")).toHaveText("没有匹配的命令");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveText(original);
});

test("unavailable history explains its state and an available redo has no stale reason", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  let { palette, search } = await open(page);
  for (const [query, reason] of [
    ["编辑：撤销", "没有可撤销的操作"],
    ["编辑：重做", "没有可重做的操作"],
  ]) {
    await search.fill(query!);
    const command = palette.getByRole("option", { name: query!, exact: true });
    await expect(command).toBeDisabled();
    await expect(command.locator("small")).toHaveText(reason!);
  }
  await page.keyboard.press("Escape");
  await editor.fill("可恢复中文🙂");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readSource(editor)).toBe("");
  ({ palette, search } = await open(page));
  await search.fill("编辑：重做");
  const redo = palette.getByRole("option", { name: "编辑：重做", exact: true });
  await expect(redo).toBeEnabled();
  await expect(redo.locator("small")).toHaveCount(0);
  await expect(redo).toHaveAttribute(
    "aria-description",
    "快捷键：Ctrl/⌘ Shift Z",
  );
  await page.keyboard.press("Enter");
  await expect(editor).toHaveText("可恢复中文🙂");
});

test("an available code-language command has no disabled explanation and keeps its existing dialog", async ({
  page,
}) => {
  const editor = await start(page);
  const source = "```ts\n中文🙂\n```";
  await editor.fill(source);
  await editor.press("ControlOrMeta+Home");
  await editor.press("ArrowDown");
  const { palette, search } = await open(page);
  await search.fill("代码语言");
  const command = palette.getByRole("option", {
    name: "代码块：设置语言",
    exact: true,
  });
  await expect(command).toBeEnabled();
  await expect(command.locator("small")).toHaveCount(0);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: "设置代码块语言",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect.poll(() => readSource(editor)).toBe(source);
});

for (const theme of ["paper", "dark"])
  test(`disabled reasons remain readable and fit the narrow palette in ${theme}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 360, height: 700 });
    await start(page);
    const settings = page.locator(
      ".titlebar-actions > .settings-menu:not(.export-menu)",
    );
    await settings.locator(":scope > summary").click();
    await page
      .getByRole("combobox", { name: "主题", exact: true })
      .selectOption(theme);
    await settings.locator(":scope > summary").click();
    const { palette, search } = await open(page);
    await search.fill("文件");
    await expect(
      palette
        .getByRole("option", { name: "文件：保存", exact: true })
        .locator("small"),
    ).toHaveText("请在桌面版使用此命令");
    expect(await palette.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
      true,
    );
    expect(
      (await new AxeBuilder({ page }).include(".command-palette").analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: info.outputPath("unavailable-" + theme + ".png"),
    });
  });
