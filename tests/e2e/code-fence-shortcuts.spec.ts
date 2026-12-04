import { expect, test, type Page } from "@playwright/test";

const original = "中文🙂 value";
const fenced = "```\n中文🙂 value\n```";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(page: Page, mode = "混合") {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      value: "MacIntel",
    }),
  );
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  await editor(page).press("Meta+End");
  for (let i = 0; i < 5; i++) await editor(page).press("Shift+ArrowLeft");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await expect(editor(page)).toBeFocused();
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("Meta+a");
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
async function codeChord(page: Page, legacy = false) {
  return editor(page).evaluate((element, old) => {
    const event = new KeyboardEvent("keydown", {
      key: old ? "K" : "ç",
      code: old ? "KeyK" : "KeyC",
      metaKey: true,
      altKey: !old,
      shiftKey: old,
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, legacy);
}
for (const mode of ["源码", "混合", "双栏"])
  for (const legacy of [false, true])
    test(`Mac ${mode} ${legacy ? "legacy" : "Option-C"} code fence preserves selection and independent history`, async ({
      page,
    }) => {
      await start(page, mode);
      expect(
        await editor(page).evaluate((element) =>
          element.ownerDocument.getSelection()?.toString(),
        ),
      ).toBe("value");
      expect(await codeChord(page, legacy)).toBe(true);
      await expect(editor(page)).toBeFocused();
      await page.keyboard.insertText("替换🙂");
      expect(await source(page)).toBe("```\n替换🙂\n```");
      await editor(page).press("Meta+z");
      expect(await source(page)).toBe(fenced);
      await editor(page).press("Meta+z");
      expect(await source(page)).toBe(original);
      await editor(page).press("Meta+Shift+z");
      expect(await source(page)).toBe(fenced);
    });

async function bindOutline(page: Page, chord: string) {
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "快捷键", exact: true }).click();
  await page
    .getByRole("combobox", { name: "切换大纲快捷键" })
    .selectOption(chord);
  await page.getByText("设置", { exact: true }).click();
}
async function searchChord(page: Page, query: string, label: string) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  const input = palette.getByRole("combobox", { name: "搜索命令" });
  await input.fill(query);
  await expect(palette.getByRole("option")).toHaveCount(1);
  await expect(palette.getByRole("option")).toHaveAccessibleName(label);
  return input;
}
for (const width of [1280, 420])
  test(`Mac code-fence hints and custom application reservation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page);
    const control = page.locator('[data-format-command="codeBlock"]');
    await expect(control).toHaveAttribute("title", "代码块（⌘ Alt C）");
    await (
      await searchChord(page, "Cmd Shift K", "格式：代码块")
    ).press("Enter");
    expect(await source(page)).toBe(fenced);
    await editor(page).press("Meta+z");
    await (
      await searchChord(page, "Cmd Option C", "格式：代码块")
    ).press("Enter");
    expect(await source(page)).toBe(fenced);
    await editor(page).press("Meta+z");
    expect(await source(page)).toBe(original);
    await bindOutline(page, "Mod-Alt-c");
    await expect(control).toHaveAttribute("title", "代码块（⌘ Shift K）");
    await (
      await searchChord(page, "Cmd Alt C", "视图：切换大纲")
    ).press("Escape");
    await (
      await searchChord(page, "Cmd Shift K", "格式：代码块")
    ).press("Escape");
    await editor(page).focus();
    expect(await codeChord(page)).toBe(true);
    await expect(
      page.getByRole("navigation", { name: "文档大纲" }),
    ).toBeVisible();
    expect(await source(page)).toBe(original);
    expect(await codeChord(page, true)).toBe(true);
    expect(await source(page)).toBe(fenced);
    await editor(page).press("Meta+z");
    await bindOutline(page, "Mod-Shift-o");
    await expect(control).toHaveAttribute("title", "代码块（⌘ Alt C）");
    await editor(page).focus();
    expect(await codeChord(page)).toBe(true);
    expect(await source(page)).toBe(fenced);
  });

test("Mac reserved code-fence chord retains its application binding after reload", async ({
  page,
}) => {
  await start(page);
  await bindOutline(page, "Mod-Alt-c");
  await page.reload();
  await expect(
    page.locator('[data-format-command="codeBlock"]'),
  ).toHaveAttribute("title", "代码块（⌘ Shift K）");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  expect(await codeChord(page)).toBe(true);
  await expect(
    page.getByRole("navigation", { name: "文档大纲" }),
  ).toBeVisible();
  expect(await source(page)).toBe(original);
});
for (const state of ["composing", "boundary229", "repeat"])
  test(`Mac Option-C preserves ${state} input`, async ({ page }) => {
    await start(page);
    const prevented = await editor(page).evaluate((element, kind) => {
      const event = new KeyboardEvent("keydown", {
        key: "ç",
        code: "KeyC",
        metaKey: true,
        altKey: true,
        isComposing: kind === "composing",
        keyCode: kind === "boundary229" ? 229 : 67,
        repeat: kind === "repeat",
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    }, state);
    expect(prevented).toBe(state === "repeat");
    expect(await source(page)).toBe(original);
  });
test("Mac Option-C leaves command-search input unchanged", async ({ page }) => {
  await start(page);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  const input = palette.getByRole("combobox", { name: "搜索命令" });
  await input.fill("输入草稿");
  await input.press("Meta+Alt+c");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("输入草稿");
  await input.press("Escape");
  expect(await source(page)).toBe(original);
});
