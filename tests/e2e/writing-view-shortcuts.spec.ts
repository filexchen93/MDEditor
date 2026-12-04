import { expect, test, type Page } from "@playwright/test";
const original = "中文🙂 value";
const actions = [
  {
    mode: "focusMode",
    flag: "data-focus-mode",
    label: "专注模式",
    button: "专注",
    key: "F8",
  },
  {
    mode: "typewriterMode",
    flag: "data-typewriter-mode",
    label: "打字机模式",
    button: "打字机",
    key: "F9",
  },
] as const;
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const shell = (page: Page) => page.locator(".app-shell");
async function start(page: Page, mode = "混合") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+End");
  for (let i = 0; i < 5; i++) await editor(page).press("Shift+ArrowLeft");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await expect(editor(page)).toBeFocused();
}
async function selected(page: Page) {
  return editor(page).evaluate((element) =>
    element.ownerDocument.getSelection()?.toString(),
  );
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
}
for (const mode of ["源码", "混合", "双栏"])
  for (const action of actions) {
    test(`${mode} ${action.key} preserves selection, typing and independent undo`, async ({
      page,
    }) => {
      await start(page, mode);
      expect(await selected(page)).toBe("value");
      await editor(page).press(action.key);
      await expect(shell(page)).toHaveAttribute(action.flag, "true");
      await expect(editor(page)).toBeFocused();
      expect(await selected(page)).toBe("value");
      await page.keyboard.insertText("新🙂");
      expect(await source(page)).toBe("中文🙂 新🙂");
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
      await expect(shell(page)).toHaveAttribute(action.flag, "true");
      await editor(page).press(action.key);
      await expect(shell(page)).toHaveAttribute(action.flag, "false");
      expect(await source(page)).toBe(original);
    });
  }
for (const width of [1280, 420])
  for (const action of actions) {
    test(`${action.label} menu toggle at ${width}px closes and resumes the original selection`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await start(page);
      const menu = page.locator("details.format-menu");
      await menu.locator(":scope > summary").click();
      const button = menu.getByRole("button", {
        name: action.button,
        exact: true,
        includeHidden: true,
      });
      await button.click();
      await expect(shell(page)).toHaveAttribute(action.flag, "true");
      await expect(menu).toHaveJSProperty("open", false);
      await expect(editor(page)).toBeFocused();
      expect(await selected(page)).toBe("value");
      await expect(button).toHaveAttribute(
        "title",
        `关闭${action.label}（${action.key}）`,
      );
      await expect(button.locator("kbd")).toHaveText(action.key);
      expect(await source(page)).toBe(original);
    });
  }
for (const width of [1280, 420]) {
  test(`function-key command search toggles both views at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page);
    for (const action of actions) {
      for (const enable of [true, false]) {
        await page.getByRole("button", { name: "命令", exact: true }).click();
        const palette = page.getByRole("dialog", { name: "命令面板" }),
          input = palette.getByRole("combobox", { name: "搜索命令" });
        await input.fill(action.key);
        await expect(palette.getByRole("option")).toHaveCount(1);
        await expect(palette.getByRole("option")).toHaveAccessibleName(
          `视图：${enable ? "开启" : "关闭"}${action.label}`,
        );
        await expect(palette.getByRole("option").locator("kbd")).toHaveText(
          action.key,
        );
        await input.press("Enter");
        await expect(palette).not.toBeVisible();
        await expect(shell(page)).toHaveAttribute(action.flag, String(enable));
        await expect(editor(page)).toBeFocused();
        expect(await selected(page)).toBe("value");
      }
    }
    expect(await source(page)).toBe(original);
  });
}
for (const kind of ["composing", "boundary229", "repeat"]) {
  test(`writing-view shortcut preserves ${kind} input`, async ({ page }) => {
    await start(page);
    const state = await editor(page).evaluate((element, kind) => {
      let bubbled = false;
      const listener = () => {
        bubbled = true;
      };
      const doc = element.ownerDocument;
      doc.addEventListener("keydown", listener);
      const event = new KeyboardEvent("keydown", {
        key: "F8",
        code: "F8",
        isComposing: kind === "composing",
        keyCode: kind === "boundary229" ? 229 : 119,
        repeat: kind === "repeat",
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      doc.removeEventListener("keydown", listener);
      return { prevented: event.defaultPrevented, bubbled };
    }, kind);
    expect(state).toEqual({ prevented: kind === "repeat", bubbled: false });
    await expect(shell(page)).toHaveAttribute("data-focus-mode", "false");
    expect(await source(page)).toBe(original);
  });
}
test("writing-view key does not change a command dialog draft", async ({
  page,
}) => {
  await start(page);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" }),
    input = palette.getByRole("combobox", { name: "搜索命令" });
  await input.fill("查询草稿");
  await input.press("F8");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("查询草稿");
  await expect(shell(page)).toHaveAttribute("data-focus-mode", "false");
  await input.press("Escape");
  expect(await source(page)).toBe(original);
});
test("F9 from a focused toolbar menu resumes editing", async ({ page }) => {
  await start(page);
  const menu = page.locator("details.format-menu");
  await menu.locator(":scope > summary").click();
  await menu.getByRole("button", { name: "专注", exact: true }).focus();
  await page.keyboard.press("F9");
  await expect(shell(page)).toHaveAttribute("data-typewriter-mode", "true");
  await expect(menu).toHaveJSProperty("open", false);
  await expect(editor(page)).toBeFocused();
  expect(await selected(page)).toBe("value");
  expect(await source(page)).toBe(original);
});
test("keyboard view toggles share settings and persist across reload", async ({
  page,
}) => {
  await start(page);
  await editor(page).press("F8");
  await expect(shell(page)).toHaveAttribute("data-focus-mode", "true");
  await editor(page).press("F9");
  await expect(shell(page)).toHaveAttribute("data-typewriter-mode", "true");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "专注模式", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "打字机模式", exact: true }),
  ).toBeChecked();
  await page.reload();
  await expect(shell(page)).toHaveAttribute("data-focus-mode", "true");
  await expect(shell(page)).toHaveAttribute("data-typewriter-mode", "true");
});
