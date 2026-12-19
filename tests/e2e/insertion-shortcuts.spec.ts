import { expect, test, type Page } from "@playwright/test";
const original = "x^2\n\n中文🙂 尾段";
const editor = (p: Page) =>
  p.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(p: Page, layout = "混合", mac = false) {
  await p.addInitScript(
    (platform) =>
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        value: platform,
      }),
    mac ? "MacIntel" : "Win32",
  );
  await p.goto("/");
  await p.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(p).fill(original);
  await editor(p).press(mac ? "Meta+Home" : "Control+Home");
  for (let n = 0; n < 3; n++) await editor(p).press("Shift+ArrowRight");
  await p.getByRole("radio", { name: layout, exact: true }).click();
}
async function source(p: Page) {
  await p.getByRole("radio", { name: "源码", exact: true }).click();
  const apple = await p.evaluate(() =>
    /Mac|iPhone|iPad|iPod/u.test(navigator.platform),
  );
  await editor(p).press(apple ? "Meta+a" : "Control+a");
  return editor(p).evaluate((el) => {
    const data = new DataTransfer();
    el.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
}

async function inlineMathButton(page: Page) {
  const more = page.locator("details.format-menu");
  await more.locator(":scope > summary").click();
  return more.getByRole("button", { name: "插入行内公式", exact: true });
}

test("inline formula toolbar insertion previews the typed expression and undoes in two steps", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("公式：\n\n末段 中文🙂");
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await (await inlineMathButton(page)).click();
  await expect(editor(page)).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => document.getSelection()?.toString()))
    .toBe("x");
  await page.keyboard.insertText("y^2+1");
  await editor(page).press("ControlOrMeta+End");
  await expect(
    page.locator('.cm-md-complex-inline[data-md-render-state="ready"]'),
  ).toBeVisible();
  expect(await source(page)).toBe("公式：$y^2+1$\n\n末段 中文🙂");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("公式：$x$\n\n末段 中文🙂");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("公式：\n\n末段 中文🙂");
});

test("the palette wraps formula text and the toolbar selects the existing expression for editing", async ({
  page,
}) => {
  await start(page, "源码");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  const search = palette.getByRole("combobox", { name: "搜索命令" });
  await search.fill("行内公式");
  await palette
    .getByRole("option", { name: "格式：行内公式", exact: true })
    .click();
  await expect(editor(page).locator(".cm-line").first()).toHaveText("$x^2$");
  await (await inlineMathButton(page)).click();
  await expect(editor(page)).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => document.getSelection()?.toString()))
    .toBe("x^2");
  expect(await source(page)).toBe(`$x^2$${original.slice(3)}`);
});

test("inline formula insertion keeps a hybrid table cell focused and protects code", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(
    "| A | B |\n| --- | --- |\n| p^2 | 中文🙂 |\n\n`code`",
  );
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("ArrowLeft");
  const disabled = await inlineMathButton(page);
  await expect(disabled).toBeDisabled();
  await page.locator("details.format-menu > summary").press("Escape");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.locator(".cm-md-table-preview td").first().dblclick();
  const cell = page.locator(".cm-md-cell-input");
  await cell.press("ControlOrMeta+a");
  await (await inlineMathButton(page)).click();
  await expect(cell).toBeFocused();
  await expect(cell).toHaveValue("$p^2$");
  await expect
    .poll(() =>
      cell.evaluate((input: HTMLTextAreaElement) =>
        input.value.slice(input.selectionStart, input.selectionEnd),
      ),
    )
    .toBe("p^2");
  await page.keyboard.insertText("q^2");
  expect(await source(page)).toBe(
    "| A | B |\n| --- | --- |\n| $q^2$ | 中文🙂 |\n\n`code`",
  );
});

for (const layout of ["源码", "混合", "双栏"]) {
  test(`math shortcut in ${layout} preserves selection, typing and separate undo`, async ({
    page,
  }) => {
    await start(page, layout);
    await editor(page).press("Control+Shift+m");
    await expect(editor(page)).toBeFocused();
    expect(
      await editor(page).evaluate((el) =>
        el.ownerDocument.getSelection()?.toString(),
      ),
    ).toBe("x^2");
    await page.keyboard.insertText("y+1");
    expect(await source(page)).toBe("```katex\ny+1\n```\n\n中文🙂 尾段");
    await editor(page).press("Control+z");
    expect(await source(page)).toBe("```katex\nx^2\n```\n\n中文🙂 尾段");
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(original);
  });
  test(`table shortcut in ${layout} cancels and inserts through the existing dialog`, async ({
    page,
  }) => {
    await start(page, layout);
    await editor(page).press("Control+t");
    const dialog = page.getByRole("dialog", { name: "插入表格" }),
      columns = dialog.getByRole("spinbutton", { name: "表格列数" });
    await expect(columns).toBeFocused();
    await columns.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    expect(
      await editor(page).evaluate((el) =>
        el.ownerDocument.getSelection()?.toString(),
      ),
    ).toBe("x^2");
    await editor(page).press("Control+t");
    await columns.fill("2");
    await dialog.getByRole("spinbutton", { name: "表格数据行数" }).fill("1");
    await dialog.getByRole("button", { name: "插入表格", exact: true }).click();
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("新🙂");
    expect(await source(page)).toBe(
      "x^2\n\n| 列 1 | 列 2 |\n| --- | --- |\n| 新🙂 |  |\n\n中文🙂 尾段",
    );
    await editor(page).press("Control+z");
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(original);
  });
}
for (const width of [420, 1280])
  test(`insertion shortcut hints and palette at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page);
    for (const [query, label] of [
      ["Ctrl T", "格式：表格"],
      ["Ctrl Shift M", "格式：数学块"],
    ]) {
      await page.getByRole("button", { name: "命令", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "命令面板" }),
        search = dialog.getByRole("combobox", { name: "搜索命令" });
      await search.fill(query!);
      await expect(dialog.getByRole("option")).toHaveCount(1);
      await expect(dialog.getByRole("option")).toHaveAccessibleName(label!);
      await expect(dialog.getByRole("option").locator("kbd")).toHaveText(
        query!,
      );
      await search.press("Escape");
    }
    const more = page.locator("details.format-menu");
    await more.locator(":scope > summary").click();
    await expect(
      more.locator('[data-format-command="mathBlock"] kbd'),
    ).toHaveText("Ctrl Shift M");
  });
test("default mode shortcut is independent of the new math shortcut", async ({
  page,
}) => {
  await start(page, "源码");
  await editor(page).press("Control+/");
  await expect(
    page.getByRole("radio", { name: "混合", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  expect(await source(page)).toBe(original);
});
test("saved legacy mode binding wins and releases math metadata when changed", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ shortcuts: { toggleMode: "Mod-Shift-m" } }),
    ),
  );
  await start(page, "源码");
  await editor(page).press("Control+Shift+m");
  await expect(
    page.getByRole("radio", { name: "混合", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  expect(await source(page)).toBe(original);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "命令面板" });
  await dialog.getByRole("combobox", { name: "搜索命令" }).fill("数学块");
  await expect(dialog.getByRole("option").locator("kbd")).toHaveCount(0);
  await dialog.getByRole("combobox").press("Escape");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "快捷键", exact: true }).click();
  await page
    .getByRole("combobox", { name: "切换模式快捷键" })
    .selectOption("Mod-/");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await dialog.getByRole("combobox", { name: "搜索命令" }).fill("Ctrl Shift M");
  await expect(dialog.getByRole("option")).toHaveAccessibleName("格式：数学块");
});
for (const kind of ["composing", "boundary229", "repeat"])
  test(`insertion shortcut preserves ${kind}`, async ({ page }) => {
    await start(page);
    const state = await editor(page).evaluate((el, kind) => {
      const e = new KeyboardEvent("keydown", {
        key: "m",
        code: "KeyM",
        ctrlKey: true,
        shiftKey: true,
        isComposing: kind === "composing",
        keyCode: kind === "boundary229" ? 229 : 77,
        repeat: kind === "repeat",
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    }, kind);
    expect(state).toBe(kind === "repeat");
    expect(await source(page)).toBe(original);
  });
for (const [key, code, command] of [
  ["†", "KeyT", "table"],
  ["∫", "KeyB", "mathBlock"],
])
  test(`Mac Option ${command} platform simulation`, async ({ page }) => {
    await start(page, "混合", true);
    await editor(page).evaluate(
      (el, { key, code }) =>
        el.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            code,
            metaKey: true,
            altKey: true,
            bubbles: true,
            cancelable: true,
          }),
        ),
      { key: key!, code: code! },
    );
    if (command === "table")
      await expect(
        page.getByRole("dialog", { name: "插入表格" }),
      ).toBeVisible();
    else expect(await source(page)).toBe("```katex\nx^2\n```\n\n中文🙂 尾段");
  });
