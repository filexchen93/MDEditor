import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
const original = "中文🙂 value\n\n尾段";
const editor = (p: Page) =>
  p.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(p: Page, layout = "混合") {
  await p.goto("/");
  await p.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(p).fill(original);
  await editor(p).press("ControlOrMeta+Home");
  for (let n = 0; n < 4; n++) await editor(p).press("ArrowRight");
  for (let n = 0; n < 5; n++) await editor(p).press("Shift+ArrowRight");
  await p.getByRole("radio", { name: layout, exact: true }).click();
}
async function source(p: Page) {
  await p.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(p).press("ControlOrMeta+a");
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
for (const layout of ["源码", "混合", "双栏"])
  test(`underline shortcut ${layout} preserves selection, input and undo`, async ({
    page,
  }) => {
    await start(page, layout);
    await editor(page).press("ControlOrMeta+u");
    await expect(editor(page)).toBeFocused();
    expect(
      await editor(page).evaluate((el) =>
        el.ownerDocument.getSelection()?.toString(),
      ),
    ).toBe("value");
    await page.keyboard.insertText("新🙂");
    expect(await source(page)).toBe("中文🙂 <u>新🙂</u>\n\n尾段");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("中文🙂 <u>value</u>\n\n尾段");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });
for (const width of [420, 1280])
  test(`underline menu and command search at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page);
    const toolbar = page.locator(".editor-toolbar");
    const more = toolbar.locator("details.format-menu");
    const button = toolbar.getByRole("button", { name: "下划线", exact: true });
    if ((await button.count()) === 0)
      await more.locator(":scope > summary").click();
    await expect(button).toHaveCount(1);
    await expect(button).toHaveAttribute("title", "下划线（Ctrl/⌘ U）");
    await button.click();
    await expect(editor(page)).toBeFocused();
    expect(
      await editor(page).evaluate((el) =>
        el.ownerDocument.getSelection()?.toString(),
      ),
    ).toBe("value");
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "命令面板" }),
      search = palette.getByRole("combobox", { name: "搜索命令" });
    await search.fill(process.platform === "darwin" ? "Cmd U" : "Ctrl U");
    await expect(palette.getByRole("option")).toHaveAccessibleName(
      "格式：下划线",
    );
    await search.press("Enter");
    expect(await source(page)).toBe(original);
  });
test("underline caret intent and clear formatting resume ordinary typing", async ({
  page,
}) => {
  await start(page);
  await editor(page).press("ArrowRight");
  await editor(page).press("ControlOrMeta+u");
  await page.keyboard.insertText("新🙂");
  await editor(page).press("ControlOrMeta+\\");
  await page.keyboard.insertText("尾");
  expect(await source(page)).toBe("中文🙂 value<u>新🙂</u>尾\n\n尾段");
});
test("underline in an active cell preserves a backward partial selection", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const text =
    "Before\n\n| H | N |\n| :--- | ---: |\n| 中文 value | kept |\n\nAfter";
  await editor(page).fill(text);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.getByRole("cell", { name: "中文 value", exact: true }).click();
  const input = page.locator(".cm-md-cell-input");
  await input.press(
    process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End",
  );
  for (let n = 0; n < 3; n++) await input.press("Shift+ArrowLeft");
  await input.press("ControlOrMeta+u");
  await expect(input).toBeFocused();
  await page.keyboard.insertText("新🙂");
  await input.press("Escape");
  expect(await source(page)).toBe(
    text.replace("中文 value", "中文 va<u>新🙂</u>"),
  );
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
for (const kind of ["composing", "boundary229", "repeat"])
  test(`underline preserves ${kind}`, async ({ page }) => {
    await start(page);
    const prevented = await editor(page).evaluate((el, kind) => {
      const apple = /Mac|iPhone|iPad|iPod/u.test(navigator.platform);
      const e = new KeyboardEvent("keydown", {
        key: "u",
        code: "KeyU",
        ctrlKey: !apple,
        metaKey: apple,
        isComposing: kind === "composing",
        keyCode: kind === "boundary229" ? 229 : 85,
        repeat: kind === "repeat",
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    }, kind);
    expect(prevented).toBe(kind === "repeat");
    expect(await source(page)).toBe(original);
  });
test("underline renders in preview and safe HTML while active attributes are removed", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(
    '<u>中文 **strong**</u> <u onclick="alert(1)">safe</u>',
  );
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator("u")).toHaveCount(2);
  await expect(preview.locator("u").first().locator("strong")).toHaveText(
    "strong",
  );
  await expect(preview.locator("[onclick]")).toHaveCount(0);
});

for (const [label, suffix] of [
  ["导出带样式 HTML", "styled"],
  ["导出无样式 HTML", "unstyled"],
])
  test(`underline survives the actual ${suffix} HTML download`, async ({
    page,
  }, info) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const original = '<u>中文🙂 **strong**</u> <u onclick="alert(1)">safe</u>';
    await editor(page).fill(original);
    await page.locator("details.export-menu > summary").click();
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: label, exact: true }).click();
    const download = await pending;
    const file = info.outputPath(`underline-${suffix}.html`);
    await download.saveAs(file);
    const html = await readFile(file, "utf8");
    const output = await page.context().newPage();
    await output.setContent(html);
    await expect(output.locator("u")).toHaveCount(2);
    await expect(output.locator("u strong")).toHaveText("strong");
    await expect(output.locator("[onclick], script")).toHaveCount(0);
    expect(
      await output
        .locator("u")
        .first()
        .evaluate((el) => getComputedStyle(el).textDecorationLine),
    ).toContain("underline");
    await output.close();
    expect(await source(page)).toBe(original);
  });
