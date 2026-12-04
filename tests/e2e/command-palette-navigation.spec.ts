import { expect, test, type Locator, type Page } from "@playwright/test";

const original = "前文 中文🙂 后文";
async function start(page: Page, mode: string, theme?: string) {
  await page.goto("/");
  if (theme) {
    const settings = page.locator(
      ".titlebar-actions > .settings-menu:not(.export-menu)",
    );
    await settings.locator(":scope > summary").click();
    await page
      .getByRole("combobox", { name: "主题", exact: true })
      .selectOption(theme);
    await settings.locator(":scope > summary").click();
    await expect(page.locator(".app-shell")).toHaveAttribute(
      "data-theme",
      theme,
    );
  }
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill(original);
  await editor.press("ControlOrMeta+Home");
  for (let i = 0; i < 3; i++) await editor.press("ArrowRight");
  for (let i = 0; i < 2; i++) await editor.press("Shift+ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  // Keep the same selector in the before/after control; roles change separately.
  const input = palette.locator('input[aria-label="搜索命令"]');
  return { editor, palette, input };
}
async function activeLabel(input: Locator) {
  return input.evaluate((element) => {
    const id = element.getAttribute("aria-activedescendant");
    return id ? document.getElementById(id)?.getAttribute("aria-label") : null;
  });
}

test("ranked search opens document find ahead of the quick-open alias", async ({
  page,
}) => {
  const { input, palette } = await start(page, "源码");
  await input.fill("查找");
  await expect(
    palette.getByRole("option", { name: "文件：快速打开", exact: true }),
  ).toBeEnabled();
  await expect.poll(() => activeLabel(input)).toBe("查找 / 替换");
  await input.press("Enter");
  await expect(palette).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: "查找", exact: true }),
  ).toBeFocused();
});

test("ranked search puts source mode ahead of clipboard aliases", async ({
  page,
}) => {
  const { input, palette, editor } = await start(page, "混合");
  await input.fill("源码");
  await expect(
    palette.getByRole("option", { name: "编辑：复制为 Markdown", exact: true }),
  ).toBeEnabled();
  await expect(palette.getByRole("option").first()).toHaveAccessibleName(
    "视图：源码",
  );
  await expect.poll(() => activeLabel(input)).toBe("视图：源码");
  await input.press("Enter");
  await expect(palette).toHaveCount(0);
  await expect(
    page.getByRole("radio", { name: "源码", exact: true }),
  ).toBeChecked();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveText(original);
});

test("ranked search accepts a typed half-width colon and applies the chosen format", async ({
  page,
}) => {
  const { input, palette, editor } = await start(page, "源码");
  await input.fill("格式: 粗体");
  await expect.poll(() => activeLabel(input)).toBe("格式：粗体");
  await input.press("Enter");
  await expect(palette).toHaveCount(0);
  await expect(editor).toHaveText(original.replace("中文", "**中文**"));
  await editor.press("ControlOrMeta+z");
  await expect(editor).toHaveText(original);
});

for (const mode of ["源码", "混合"]) {
  test(`palette keeps query editable after navigating and preserves selection in ${mode}`, async ({
    page,
  }, info) => {
    const { input, palette, editor } = await start(page, mode);
    await input.fill("格式");
    await page.keyboard.press("ArrowDown");
    await page.screenshot({ path: info.outputPath("after-arrow.png") });
    await expect(input).toBeFocused();
    await page.keyboard.type(" 粗体");
    await expect(input).toHaveValue("格式 粗体");
    await expect.poll(() => activeLabel(input)).toBe("格式：粗体");
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect(editor).toBeFocused();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor).toHaveText(original.replace("中文", "**中文**"));
    await editor.press("ControlOrMeta+z");
    await expect(editor).toHaveText(original);
  });

  test(`palette arrows select the executed result and skip disabled commands in ${mode}`, async ({
    page,
  }) => {
    const { input, palette, editor } = await start(page, mode);
    await input.fill("列表");
    await expect(
      palette.getByRole("option", {
        name: "编辑：复制段落或块到下方",
        exact: true,
      }),
    ).toBeEnabled();
    for (const label of [
      "增加缩进",
      "减少缩进",
      "标记任务完成",
      "标记任务未完成",
    ])
      await expect(
        palette.getByRole("option", { name: `格式：${label}`, exact: true }),
      ).toHaveAttribute("aria-disabled", "true");
    await expect.poll(() => activeLabel(input)).toBe("格式：项目列表");
    await page.keyboard.press("ArrowUp");
    await expect
      .poll(() => activeLabel(input))
      .toBe("编辑：复制段落或块到下方");
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => activeLabel(input)).toBe("格式：引用");
    await page.keyboard.press("ArrowDown");
    await expect
      .poll(() => activeLabel(input))
      .toBe("编辑：复制段落或块到下方");
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => activeLabel(input)).toBe("格式：项目列表");
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => activeLabel(input)).toBe("格式：编号列表");
    await expect(input).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor).toHaveText("1. " + original);
    await editor.press("ControlOrMeta+z");
    await expect(editor).toHaveText(original);
  });

  test(`palette empty and unavailable results cannot execute in ${mode}`, async ({
    page,
  }) => {
    const { input, palette, editor } = await start(page, mode);
    await input.fill("代码语言");
    await expect(
      palette.locator(".command-results button:disabled"),
    ).toHaveCount(1);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(palette).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).not.toHaveAttribute("aria-activedescendant");
    await input.fill("command-with-no-matches");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(palette.getByRole("status")).toHaveText("没有匹配的命令");
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(editor).toBeFocused();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor).toHaveText(original);
  });
}

for (const state of [
  { isComposing: true, keyCode: 0 },
  { isComposing: false, keyCode: 229 },
])
  for (const key of ["Enter", "ArrowDown", "Escape"])
    test(`palette active result survives IME ${key} composing=${state.isComposing}`, async ({
      page,
    }) => {
      const { input, palette, editor } = await start(page, "源码");
      await input.fill("格式");
      await page.keyboard.press("ArrowDown");
      await expect.poll(() => activeLabel(input)).toBe("格式：斜体");
      const prevented = await input.evaluate(
        (element, init) => {
          const event = new KeyboardEvent("keydown", {
            ...init,
            bubbles: true,
            cancelable: true,
          });
          element.dispatchEvent(event);
          return event.defaultPrevented;
        },
        { key, ...state },
      );
      expect(prevented).toBe(false);
      await expect(palette).toBeVisible();
      await expect(input).toBeFocused();
      await expect.poll(() => activeLabel(input)).toBe("格式：斜体");
      await page.keyboard.press("Enter");
      await expect(palette).toHaveCount(0);
      await expect(editor).toHaveText(original.replace("中文", "*中文*"));
      await editor.press("ControlOrMeta+z");
      await expect(editor).toHaveText(original);
    });

for (const theme of ["paper", "dark"])
  test(`palette active command stays visible at narrow width in ${theme}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const { input, palette } = await start(page, "源码", theme);
    await expect(input).toHaveAttribute("role", "combobox");
    await expect(input).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("ArrowUp");
    await expect(input).toBeFocused();
    const selected = palette.locator('[role="option"][aria-selected="true"]');
    await expect(selected).toHaveCount(1);
    await expect
      .poll(() =>
        selected.evaluate((element) => {
          const rect = element.getBoundingClientRect(),
            list = element.closest("ul")!.getBoundingClientRect();
          return rect.top >= list.top && rect.bottom <= list.bottom + 1;
        }),
      )
      .toBe(true);
    await expect(palette).toBeInViewport();
    await page.screenshot({
      path: info.outputPath("palette-" + theme + ".png"),
    });
  });
