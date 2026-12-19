import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const original = '![原描述](assets/example.png "标题")\n\n尾段🙂\n';
async function start(
  page: Page,
  text: string,
  layout = "源码",
  from = 0,
  length = 0,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("Home");
  // fill leaves the caret at EOF, so use the editor's public document-start key.
  const apple = await page.evaluate(() =>
    /Mac|iPhone|iPad|iPod/u.test(navigator.platform),
  );
  await editor(page).press(apple ? "Meta+Home" : "Control+Home");
  for (let i = 0; i < from; i++) await editor(page).press("ArrowRight");
  for (let i = 0; i < length; i++) await editor(page).press("Shift+ArrowRight");
  await page.getByRole("radio", { name: layout, exact: true }).click();
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}
for (const layout of ["源码", "混合", "双栏"]) {
  test(`image shortcut inserts over the selection and keeps separate undo in ${layout}`, async ({
    page,
  }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        value: "Win32",
      }),
    );
    const text = "图文🙂\n\n尾段🙂\n";
    await start(page, text, layout, 0, 3);
    await editor(page).press("Control+Shift+i");
    await expect(editor(page)).toBeFocused();
    expect(
      await editor(page).evaluate((el) =>
        el.ownerDocument.getSelection()?.toString(),
      ),
    ).toBe("图片路径");
    await page.keyboard.insertText("assets/new.png");
    expect(await source(page)).toBe("![图文🙂](assets/new.png)\n\n尾段🙂\n");
    await editor(page).press("Control+z");
    expect(await source(page)).toBe("![图文🙂](图片路径)\n\n尾段🙂\n");
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(text);
  });
  test(`image shortcut edits the existing image and cancels back to its selection in ${layout}`, async ({
    page,
  }, info) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        value: "Win32",
      }),
    );
    await start(page, original, layout, 2, 3);
    await editor(page).press("Control+Shift+i");
    const dialog = page.getByRole("dialog", { name: "图片操作" });
    const alt = dialog.getByRole("textbox", { name: "图片描述" });
    await expect(alt).toHaveValue("原描述");
    await alt.fill("取消的描述");
    await alt.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    expect(
      await editor(page).evaluate((el) =>
        el.ownerDocument.getSelection()?.toString(),
      ),
    ).toBe("原描述");
    await editor(page).press("Control+Shift+i");
    await expect(alt).toHaveValue("原描述");
    await alt.fill("中文🙂架构图");
    await page.screenshot({
      path: info.outputPath("image-shortcut-dialog.png"),
    });
    await dialog.getByRole("button", { name: "应用修改" }).click();
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(original.replace("原描述", "中文🙂架构图"));
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(original);
    await editor(page).press("Control+Shift+z");
    expect(await source(page)).toBe(original.replace("原描述", "中文🙂架构图"));
  });
}
for (const platform of ["Win32", "MacIntel"])
  for (const width of [420, 1280]) {
    test(`${platform} image shortcut metadata and palette at ${width}px`, async ({
      page,
    }, info) => {
      await page.addInitScript(
        (platform) =>
          Object.defineProperty(navigator, "platform", {
            configurable: true,
            get: () => platform,
          }),
        platform,
      );
      await page.setViewportSize({ width, height: 800 });
      await start(page, original, "源码", 2);
      const label = platform === "MacIntel" ? "⌘ Ctrl I" : "Ctrl Shift I";
      const action = page.locator(
        '.editor-toolbar [data-format-command="image"]',
      );
      if (!(await action.isVisible()))
        await page.locator(".format-menu > summary").click();
      await expect(action).toHaveAttribute("title", `图片（${label}）`);
      if (await action.locator("kbd").count())
        await expect(action.locator("kbd")).toHaveText(label);
      await action.focus();
      await action.press(
        platform === "MacIntel" ? "Meta+Control+i" : "Control+Shift+i",
      );
      await expect(
        page.getByRole("dialog", { name: "图片操作" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "命令", exact: true }).click();
      const palette = page.getByRole("dialog", { name: "命令面板" });
      await palette.getByRole("combobox", { name: "搜索命令" }).fill(label);
      await expect(palette.getByRole("option")).toHaveCount(1);
      await expect(palette.getByRole("option")).toHaveAccessibleName(
        "格式：图片",
      );
      await page.screenshot({
        path: info.outputPath("image-shortcut-palette.png"),
      });
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("dialog", { name: "图片操作" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      expect(await source(page)).toBe(original);
    });
  }

test("image shortcut respects composition, repeat and dialog input boundaries", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      value: "Win32",
    }),
  );
  await start(page, original, "源码", 2, 3);
  const dialog = page.getByRole("dialog", { name: "图片操作" });
  for (const guards of [
    { isComposing: true },
    { keyCode: 229 },
    { repeat: true },
  ]) {
    await editor(page).evaluate(
      (element, guards) =>
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "I",
            code: "KeyI",
            ctrlKey: true,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
            ...guards,
          }),
        ),
      guards,
    );
    await expect(dialog).toHaveCount(0);
    expect(
      await editor(page).evaluate((el) =>
        el.ownerDocument.getSelection()?.toString(),
      ),
    ).toBe("原描述");
  }
  await editor(page).press("Control+Shift+i");
  const alt = dialog.getByRole("textbox", { name: "图片描述" });
  await expect(alt).toHaveValue("原描述");
  await alt.fill("保留草稿");
  await alt.press("Control+Shift+i");
  await expect(dialog).toHaveCount(1);
  await expect(alt).toHaveValue("保留草稿");
  await alt.press("Escape");
  expect(await source(page)).toBe(original);
});
