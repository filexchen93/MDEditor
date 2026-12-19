import { expect, test, type Page } from "@playwright/test";
const original = "中文🙂 one\nsecond";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function primary(page: Page) {
  return page.evaluate(() =>
    /Mac|iPhone|iPad|iPod/u.test(navigator.platform) ? "Meta" : "Control",
  );
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press((await primary(page)) + "+a");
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
async function start(page: Page, mode: string, mac = false) {
  await page.addInitScript(
    (platform) =>
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        value: platform,
      }),
    mac ? "MacIntel" : "Win32",
  );
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  await editor(page).press((await primary(page)) + "+a");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await expect(editor(page)).toBeFocused();
}
async function macList(page: Page, ordered = true) {
  return editor(page).evaluate((element, order) => {
    const event = new KeyboardEvent("keydown", {
      key: order ? "ø" : "Dead",
      code: order ? "KeyO" : "KeyU",
      metaKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, ordered);
}
const actions = [
  {
    ordered: true,
    key: "[",
    command: "orderedList",
    text: "1. 中文🙂 one\n2. second",
  },
  {
    ordered: false,
    key: "]",
    command: "bulletList",
    text: "- 中文🙂 one\n- second",
  },
] as const;
for (const mode of ["源码", "混合", "双栏"])
  for (const mac of [false, true])
    for (const action of actions) {
      test(`${mac ? "Mac" : "Windows"} ${mode} ${action.command} toggle preserves source and independent undo`, async ({
        page,
      }) => {
        await start(page, mode, mac);
        if (mac) expect(await macList(page, action.ordered)).toBe(true);
        else await editor(page).press("Control+Shift+" + action.key);
        expect(await source(page)).toBe(action.text);
        await editor(page).press((await primary(page)) + "+z");
        expect(await source(page)).toBe(original);
        await editor(page).press((await primary(page)) + "+Shift+z");
        expect(await source(page)).toBe(action.text);
        if (mac) await macList(page, action.ordered);
        else await editor(page).press("Control+Shift+" + action.key);
        expect(await source(page)).toBe(original);
        await editor(page).press((await primary(page)) + "+z");
        expect(await source(page)).toBe(action.text);
      });
    }
async function setOutlineKey(page: Page, value: string) {
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "快捷键", exact: true }).click();
  await page
    .getByRole("combobox", { name: "切换大纲快捷键" })
    .selectOption(value);
  await page.getByText("设置", { exact: true }).click();
}
for (const width of [1280, 420]) {
  test(`Mac custom chord reserves and releases list routing and hints at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page, "混合", true);
    const ordered = page.locator('[data-format-command="orderedList"]');
    await expect(ordered).toHaveAttribute("title", "编号列表（⌘ Alt O）");
    await setOutlineKey(page, "Mod-Alt-o");
    await expect(ordered).toHaveAttribute("title", "有序列表");
    await page.getByRole("button", { name: "命令", exact: true }).click();
    let palette = page.getByRole("dialog", { name: "命令面板" }),
      input = palette.getByRole("combobox", { name: "搜索命令" });
    await input.fill("Cmd Alt O");
    await expect(palette.getByRole("option")).toHaveCount(1);
    await expect(palette.getByRole("option")).toHaveAccessibleName(
      "视图：切换大纲",
    );
    await input.press("Escape");
    await editor(page).focus();
    expect(await macList(page)).toBe(true);
    await expect(
      page.getByRole("navigation", { name: "文档大纲" }),
    ).toBeVisible();
    expect(await source(page)).toBe(original);
    await setOutlineKey(page, "Mod-Shift-o");
    await expect(ordered).toHaveAttribute("title", "编号列表（⌘ Alt O）");
    await page.getByRole("button", { name: "命令", exact: true }).click();
    palette = page.getByRole("dialog", { name: "命令面板" });
    input = palette.getByRole("combobox", { name: "搜索命令" });
    await input.fill("Cmd Alt O");
    await expect(palette.getByRole("option")).toHaveCount(1);
    await expect(palette.getByRole("option")).toHaveAccessibleName(
      "格式：编号列表",
    );
    await input.press("Escape");
    await editor(page).focus();
    expect(await macList(page)).toBe(true);
    expect(await source(page)).toBe(actions[0].text);
  });
}
test("Mac reserved application chord persists after reload without a misleading list hint", async ({
  page,
}) => {
  await start(page, "源码", true);
  await setOutlineKey(page, "Mod-Alt-o");
  await page.reload();
  await expect(
    page.locator('[data-format-command="orderedList"]'),
  ).toHaveAttribute("title", "有序列表");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "快捷键", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "切换大纲快捷键" }),
  ).toHaveValue("Mod-Alt-o");
});
for (const kind of ["composing", "boundary229", "repeat"]) {
  test(`list shortcut preserves ${kind} input`, async ({ page }) => {
    await start(page, "混合");
    const prevented = await editor(page).evaluate((element, state) => {
      const event = new KeyboardEvent("keydown", {
        key: "{",
        code: "BracketLeft",
        ctrlKey: true,
        shiftKey: true,
        isComposing: state === "composing",
        keyCode: state === "boundary229" ? 229 : 219,
        repeat: state === "repeat",
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    }, kind);
    expect(prevented).toBe(kind === "repeat");
    expect(await source(page)).toBe(original);
  });
}
test("list shortcut leaves command-search text and source unchanged", async ({
  page,
}) => {
  await start(page, "混合");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" }),
    input = palette.getByRole("combobox", { name: "搜索命令" });
  await input.fill("输入草稿");
  await input.press("Control+Shift+[");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("输入草稿");
  await input.press("Escape");
  expect(await source(page)).toBe(original);
});
