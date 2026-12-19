import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const original = "中文🙂 value";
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
async function start(page: Page, mode: string, text = original) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press((await primary(page)) + "+End");
  for (let i = 0; i < 5; i++) await editor(page).press("Shift+ArrowLeft");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await expect(editor(page)).toBeFocused();
}
async function mac(page: Page) {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      value: "MacIntel",
    }),
  );
}
async function win(page: Page) {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      value: "Win32",
    }),
  );
}
async function macKey(page: Page, command: boolean) {
  return editor(page).evaluate((element, meta) => {
    const event = new KeyboardEvent("keydown", {
      key: "~",
      code: "Backquote",
      ctrlKey: !meta,
      metaKey: meta,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, command);
}
for (const mode of ["源码", "混合", "双栏"]) {
  test(`${mode} Alt Shift 5 strikes the selection and preserves one undo`, async ({
    page,
  }) => {
    await win(page);
    await start(page, mode);
    await editor(page).press("Alt+Shift+5");
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe("中文🙂 ~~value~~");
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(original);
    await editor(page).press("Control+Shift+z");
    expect(await source(page)).toBe("中文🙂 ~~value~~");
  });
  test(`${mode} Mac Control strikes while Command keeps inline code`, async ({
    page,
  }) => {
    await mac(page);
    await start(page, mode);
    expect(await macKey(page, false)).toBe(true);
    expect(await source(page)).toBe("中文🙂 ~~value~~");
    await editor(page).press("Meta+z");
    expect(await source(page)).toBe(original);
    await editor(page).press("Meta+End");
    for (let i = 0; i < 5; i++) await editor(page).press("Shift+ArrowLeft");
    expect(await macKey(page, true)).toBe(true);
    expect(await source(page)).toBe("中文🙂 `value`");
    await editor(page).press("Meta+z");
    expect(await source(page)).toBe(original);
  });
}
for (const width of [1280, 420])
  for (const platform of ["Windows", "Mac"]) {
    test(`${platform} strike and code hints query the actual chord at ${width}px`, async ({
      page,
    }) => {
      if (platform === "Mac") await mac(page);
      else await win(page);
      await page.setViewportSize({ width, height: 800 });
      await start(page, "混合");
      await expect(
        page.locator('[data-format-command="strikethrough"]'),
      ).toHaveAttribute(
        "title",
        `删除线（${platform === "Mac" ? "Ctrl Shift `" : "Alt Shift 5"}）`,
      );
      await page.getByRole("button", { name: "命令", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "命令面板" });
      const input = dialog.getByRole("combobox", { name: "搜索命令" });
      for (const [query, label] of platform === "Mac"
        ? [
            ["Ctrl Shift `", "删除线"],
            ["Cmd Shift `", "行内代码"],
          ]
        : [
            ["Alt Shift 5", "删除线"],
            ["Ctrl Shift `", "行内代码"],
          ]) {
        await input.fill(query);
        await expect(dialog.getByRole("option")).toHaveCount(1);
        await expect(dialog.getByRole("option")).toHaveAccessibleName(
          "格式：" + label,
        );
      }
      await input.press("Escape");
      expect(await source(page)).toBe(original);
    });
  }
test("strike leaves a command dialog draft and its document untouched", async ({
  page,
}) => {
  await win(page);
  await start(page, "混合");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "命令面板" }),
    input = dialog.getByRole("combobox", { name: "搜索命令" });
  await input.fill("查询草稿");
  await input.press("Alt+Shift+5");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("查询草稿");
  await input.press("Escape");
  expect(await source(page)).toBe(original);
});
for (const kind of ["composing", "boundary229", "repeat"]) {
  test(`strike protects ${kind} input without changing source`, async ({
    page,
  }) => {
    await win(page);
    await start(page, "混合");
    const prevented = await editor(page).evaluate((element, state) => {
      const event = new KeyboardEvent("keydown", {
        key: "%",
        code: "Digit5",
        altKey: true,
        shiftKey: true,
        isComposing: state === "composing",
        keyCode: state === "boundary229" ? 229 : 53,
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
test("strike preserves a backward partial table-cell selection and its neighbor", async ({
  page,
}) => {
  await win(page);
  const text =
    "Before\n\n| H | N |\n| :--- | ---: |\n| 中文 value | kept |\n\nAfter";
  await start(page, "混合", text);
  await page.getByRole("cell", { name: "中文 value", exact: true }).click();
  const input = page.locator(
    ".editor-document-host:not([hidden]) .cm-md-cell-input",
  );
  await input.press(process.platform === "darwin" ? "Meta+ArrowDown" : "End");
  for (let i = 0; i < 3; i++) await input.press("Shift+ArrowLeft");
  await input.press("Alt+Shift+5");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("中文 va~~lue~~");
  await input.press("Escape");
  expect(await source(page)).toBe(text.replace("中文 value", "中文 va~~lue~~"));
  await editor(page).press("Control+z");
  expect(await source(page)).toBe(text);
});
