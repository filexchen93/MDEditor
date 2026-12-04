import { expect, test, type Page } from "@playwright/test";

const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const menu = (page: Page) => toolbar(page).locator(".format-menu");
const more = (page: Page) => menu(page).locator(":scope > summary");
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const commonCommands = [
  "bold",
  "italic",
  "underline",
  "link",
  "inlineCode",
  "strikethrough",
  "bulletList",
  "orderedList",
  "taskList",
  "blockquote",
  "codeBlock",
  "image",
  "table",
];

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

for (const { width, height } of [
  { width: 320, height: 800 },
  { width: 540, height: 672 },
  { width: 1072, height: 672 },
])
  test(`collapsed common actions appear first without scrolling at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await more(page).click();
    const common = menu(page).getByRole("region", {
      name: "常用格式",
      exact: true,
    });
    await expect(common).toBeVisible();
    const visible = await toolbar(page)
      .locator(":scope > button[data-format-command]")
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("data-format-command")),
      );
    const hidden = commonCommands.filter(
      (command) => !visible.includes(command),
    );
    expect(hidden).toContain("table");
    expect(
      await common
        .locator("button")
        .evaluateAll((buttons) =>
          buttons.map((button) => button.getAttribute("data-format-command")),
        ),
    ).toEqual(hidden);
    await expect(menu(page).getByRole("region").first()).toHaveAccessibleName(
      "常用格式",
    );
    for (const command of commonCommands)
      await expect(
        toolbar(page).locator(`[data-format-command="${command}"]`),
      ).toHaveCount(1);
    expect(
      await common.evaluate((element) => {
        const panel = element.closest(".format-panel")!;
        const bounds = panel.getBoundingClientRect();
        const table = element.querySelector('[data-format-command="table"]')!;
        const button = table.getBoundingClientRect();
        return {
          scrollTop: panel.scrollTop,
          tableFullyVisible:
            button.top >= bounds.top && button.bottom <= bounds.bottom,
          horizontalFit: panel.scrollWidth <= panel.clientWidth,
        };
      }),
    ).toEqual({ scrollTop: 0, tableFullyVisible: true, horizontalFit: true });
    await expect(
      menu(page).getByRole("button", { name: "复制为 Markdown", exact: true }),
    ).toBeDisabled();
    await expect(
      menu(page).getByRole("button", { name: "跳转脚注或返回正文引用" }),
    ).toBeEnabled();
    await expect(
      menu(page).getByRole("button", { name: "增加列表缩进", exact: true }),
    ).toBeDisabled();
  });

test("wide toolbar keeps all common commands and omits an empty common section", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(
    toolbar(page).locator(':scope > button[data-format-command="table"]'),
  ).toBeVisible();
  await more(page).click();
  await expect(
    menu(page).getByRole("region", { name: "常用格式", exact: true }),
  ).toHaveCount(0);
  for (const command of commonCommands) {
    await expect(
      toolbar(page).locator(`[data-format-command="${command}"]`),
    ).toHaveCount(1);
    await expect(
      menu(page).locator(`[data-format-command="${command}"]`),
    ).toHaveCount(0);
  }
});

for (const { menuClass, panelClass, last } of [
  {
    menuClass: ".format-menu",
    panelClass: ".format-panel",
    last: "代码块行号",
  },
  {
    menuClass: ".paragraph-menu",
    panelClass: ".paragraph-panel",
    last: "六级标题",
  },
]) {
  test(`short-window ${menuClass} keeps keyboard navigation inside the popup`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 380 });
    await page.goto("/");
    const details = toolbar(page).locator(menuClass);
    const summary = details.locator(":scope > summary");
    const panel = details.locator(panelClass);
    const fits = () =>
      panel.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return (
          bounds.top >= 8 &&
          bounds.bottom <= innerHeight - 8 &&
          bounds.left >= 0 &&
          bounds.right <= innerWidth
        );
      });
    await summary.focus();
    await summary.press("ArrowDown");
    await expect.poll(fits).toBe(true);
    const scroll = await page.evaluate(() => window.scrollY);
    await page.keyboard.press("End");
    const option = panel.getByRole("button", { name: last, exact: true });
    const optionFits = () =>
      option.evaluate((element) => {
        const panel = element.closest(".format-panel, .paragraph-panel")!;
        const visible = panel.getBoundingClientRect();
        const bounds = element.getBoundingClientRect();
        return bounds.top >= visible.top && bounds.bottom <= visible.bottom;
      });
    await expect(option).toBeFocused();
    await expect.poll(optionFits).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
    const shortHeight = await summary.evaluate((element) => {
      const anchor = element.getBoundingClientRect();
      return Math.floor(anchor.top + anchor.bottom - 32);
    });
    await page.setViewportSize({ width: 360, height: shortHeight });
    await expect.poll(fits).toBe(true);
    await expect
      .poll(() =>
        panel.evaluate((element) => {
          const menu = element.closest("details")!;
          const anchor = menu.getBoundingClientRect();
          return element.getBoundingClientRect().bottom < anchor.top;
        }),
      )
      .toBe(true);
    await expect(option).toBeFocused();
    await expect.poll(optionFits).toBe(true);
    expect(
      await panel.evaluate((element) => element.scrollTop),
    ).toBeGreaterThan(0);
    await page.keyboard.press("Home");
    await expect.poll(fits).toBe(true);
    await page.keyboard.press("Escape");
    await expect(details).not.toHaveAttribute("open", "");
    await expect(summary).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(editor(page)).toBeFocused();
  });
}

test("short-window format popup leaves room for a reserved scrollbar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 380 });
  await page.goto("/");
  await page.addStyleTag({ content: "body { margin-right: 16px; }" });
  await more(page).click();
  const panel = menu(page).locator(".format-panel");
  await expect
    .poll(() =>
      panel.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.left >= 8 && bounds.right <= innerWidth - 16;
      }),
    )
    .toBe(true);
  await expect(
    menu(page).getByRole("region", { name: "常用格式", exact: true }),
  ).toBeVisible();
});

for (const mode of ["源码", "混合"])
  test(`narrow common formatting preserves Chinese selection, state and undo in ${mode}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const original = "前文 中文 后文\n\n尾段";
    await editor(page).fill(original);
    await editor(page).press("ControlOrMeta+Home");
    for (let index = 0; index < 3; index++)
      await editor(page).press("ArrowRight");
    for (let index = 0; index < 2; index++)
      await editor(page).press("Shift+ArrowRight");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const italic = menu(page).getByRole("button", {
      name: "斜体（Ctrl/⌘ I）",
      exact: true,
    });
    await more(page).focus();
    await more(page).press("ArrowDown");
    await expect(italic).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(
      menu(page).getByRole("button", { name: "下划线", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(
      menu(page).getByRole("button", { name: "链接（Ctrl/⌘ K）", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("End");
    await expect(
      menu(page).getByRole("button", { name: "代码块行号", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Home");
    await expect(italic).toBeFocused();
    if (mode === "源码") await italic.press("Enter");
    else await italic.click();
    await expect(menu(page)).not.toHaveAttribute("open", "");
    await expect(editor(page)).toBeFocused();
    await more(page).click();
    await expect(italic).toHaveAttribute("aria-pressed", "true");
    await more(page).press("Escape");
    await more(page).press("Escape");
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe("前文 *中文* 后文\n\n尾段");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });

for (const mode of ["源码", "混合"])
  test(`collapsed table action opens its dialog and restores editing in ${mode}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1072, height: 672 });
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const original = "中文段落\n\n后文";
    await editor(page).fill(original);
    await editor(page).press("ControlOrMeta+Home");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await more(page).focus();
    await more(page).press("ArrowDown");
    const table = menu(page).getByRole("button", {
      name: "插入表格",
      exact: true,
    });
    await expect(
      menu(page).getByRole("button", { name: "插入图片", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(table).toBeFocused();
    await table.press("Enter");
    await expect(menu(page)).not.toHaveAttribute("open", "");
    const dialog = page.getByRole("dialog", { name: "插入表格", exact: true });
    await expect(
      dialog.getByRole("spinbutton", { name: "表格列数", exact: true }),
    ).toBeFocused();
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(original);
  });

test("resizing an open menu moves common actions without duplicates or losing its summary", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await more(page).click();
  for (const width of [320, 1072, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(more(page)).toBeFocused();
    await expect(more(page)).toHaveAttribute("tabindex", "0");
    await expect(menu(page)).toHaveAttribute("open", "");
    await expect(
      menu(page).getByRole("region", { name: "常用格式", exact: true }),
    ).toHaveCount(width === 1280 ? 0 : 1);
    for (const command of commonCommands)
      await expect(
        toolbar(page).locator(`[data-format-command="${command}"]`),
      ).toHaveCount(1);
  }
});
