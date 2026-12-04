import { expect, test, type Locator, type Page } from "@playwright/test";

const original = "前文 中文 后文\n\n尾段";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const imeCases = [
  { name: "composing", isComposing: true, keyCode: 0 },
  { name: "boundary229", isComposing: false, keyCode: 229 },
];

async function start(page: Page, mode = "源码") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+Home");
  for (let n = 0; n < 3; n++) await editor(page).press("ArrowRight");
  for (let n = 0; n < 2; n++) await editor(page).press("Shift+ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}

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

async function imeKey(
  input: Locator,
  key: string,
  state: (typeof imeCases)[number],
) {
  return input.evaluate(
    (element, event) => {
      const keydown = new KeyboardEvent("keydown", {
        key: event.key,
        bubbles: true,
        cancelable: true,
        isComposing: event.isComposing,
        keyCode: event.keyCode,
      });
      element.dispatchEvent(keydown);
      return {
        prevented: keydown.defaultPrevented,
        isComposing: keydown.isComposing,
        keyCode: keydown.keyCode,
      };
    },
    { key, ...state },
  );
}

for (const state of imeCases)
  for (const mode of ["源码", "混合"])
    for (const key of ["Enter", "ArrowDown"])
      test(`IME UI: palette ${key} ${state.name} preserves query and selection in ${mode}`, async ({
        page,
      }) => {
        await start(page, mode);
        await page.getByRole("button", { name: "命令", exact: true }).click();
        const palette = page.getByRole("dialog", { name: "命令面板" });
        const input = palette.getByRole("combobox", { name: "搜索命令" });
        await input.fill("粗体");
        const event = await imeKey(input, key, state);
        expect(event).toEqual({
          prevented: false,
          isComposing: state.isComposing,
          keyCode: state.keyCode,
        });
        await expect(palette).toBeVisible();
        await expect(input).toBeFocused();
        await expect(input).toHaveValue("粗体");
        await input.press("Enter");
        await expect(palette).toHaveCount(0);
        expect(await source(page)).toBe(original.replace("中文", "**中文**"));
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(original);
      });

for (const state of imeCases)
  for (const mode of ["源码", "混合"])
    for (const key of ["Enter", "Escape"])
      test(`IME UI: find ${key} ${state.name} keeps input active in ${mode}`, async ({
        page,
      }) => {
        await start(page, mode);
        await editor(page).press("ControlOrMeta+Home");
        await page
          .getByRole("button", { name: "查找 / 替换", exact: true })
          .click();
        const input = page.getByRole("textbox", { name: "查找", exact: true });
        await input.fill("中文");
        const event = await imeKey(input, key, state);
        expect(event.prevented).toBe(false);
        await expect(input).toBeVisible();
        await expect(input).toBeFocused();
        await expect(input).toHaveValue("中文");
        await input.press("Enter");
        await input.press("Escape");
        await expect(editor(page)).toBeFocused();
        await page.keyboard.insertText("替换");
        expect(await source(page)).toBe(original.replace("中文", "替换"));
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(original);
      });

for (const state of imeCases)
  test(`IME UI: dictionary ${state.name} defers adding until ordinary Enter`, async ({
    page,
  }) => {
    await page.goto("/");
    const settings = page.locator(
      ".titlebar-actions > .settings-menu:not(.export-menu)",
    );
    await settings.locator(":scope > summary").click();
    await page.getByRole("tab", { name: "编辑", exact: true }).click();
    await page.locator(".personal-dictionary > summary").click();
    const input = page.getByRole("textbox", { name: "个人词典词语" });
    await input.fill("quuxime");
    const event = await imeKey(input, "Enter", state);
    expect(event.prevented).toBe(false);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("quuxime");
    await expect(
      page.getByRole("button", { name: "移除词语 quuxime", exact: true }),
    ).toHaveCount(0);
    await input.press("Enter");
    await expect(input).toHaveValue("");
    await expect(
      page.getByRole("button", { name: "移除词语 quuxime", exact: true }),
    ).toHaveCount(1);
  });

for (const state of imeCases)
  for (const key of ["k", "p"])
    test(`IME UI: app shortcut ${key} ${state.name} does not open a dialog`, async ({
      page,
    }) => {
      await start(page);
      await editor(page).focus();
      if (state.isComposing) await page.clock.install();
      await editor(page).evaluate(
        (element, event) => {
          if (event.isComposing) {
            element.dispatchEvent(
              new CompositionEvent("compositionstart", { bubbles: true }),
            );
          }
          element.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: event.key,
              ctrlKey: event.ctrlKey,
              metaKey: event.metaKey,
              shiftKey: event.key === "p",
              bubbles: true,
              cancelable: true,
              isComposing: event.isComposing,
              keyCode: event.keyCode,
            }),
          );
        },
        {
          key,
          ...state,
          ctrlKey: process.platform !== "darwin",
          metaKey: process.platform === "darwin",
        },
      );
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(editor(page)).toBeFocused();
      if (state.isComposing) {
        await editor(page).evaluate((element) => {
          element.dispatchEvent(
            new CompositionEvent("compositionend", { bubbles: true, data: "" }),
          );
        });
        // The composition commit runs on a timer independently of animation frames.
        await page.clock.runFor(100);
      }
      await editor(page).press(
        key === "k" ? "ControlOrMeta+k" : "ControlOrMeta+Shift+p",
      );
      const dialog = page.getByRole("dialog", {
        name: key === "k" ? "插入链接" : "命令面板",
        exact: true,
      });
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      expect(await source(page)).toBe(original);
    });
