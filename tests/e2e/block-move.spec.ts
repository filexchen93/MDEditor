import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

async function start(page: Page, text: string, prefix: string, mode = "源码") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  const offset = Array.from(prefix).length;
  for (let index = 0; index < offset; index++)
    await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await editor(page).focus();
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

const duplicateLabel = "复制段落或块到下方";

test("the toolbar duplicates a complete paragraph and continues editing only in the copy", async ({
  page,
}) => {
  const paragraph = "第一行 中文🙂\n继续正文";
  const text = `前文\n\n${paragraph}\n\n后文`;
  await start(page, text, "前文\n\n第一行 中文🙂\n继续", "混合");
  await page.getByText("更多格式", { exact: true }).click();
  await page.getByRole("button", { name: duplicateLabel, exact: true }).click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("新");
  const copied = `前文\n\n${paragraph}\n\n${paragraph}\n\n后文`;
  expect(await source(page)).toBe(
    `前文\n\n${paragraph}\n\n第一行 中文🙂\n继续新正文\n\n后文`,
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(copied);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("the palette duplicates a list item together with its children", async ({
  page,
}) => {
  const text = "2. 原项\n   - 子项\n3. 末项";
  await start(page, text, "2. 原", "混合");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("复制列表项");
  await page
    .getByRole("option", { name: `编辑：${duplicateLabel}`, exact: true })
    .click();
  expect(await source(page)).toBe(
    "2. 原项\n   - 子项\n2. 原项\n   - 子项\n3. 末项",
  );
});

test("the selection menu duplicates the parent paragraph and keeps the selected text in the copy", async ({
  page,
}) => {
  const text = "前文 中文🙂 后文\n\n末段";
  await start(page, text, "前文 ");
  for (let i = 0; i < 3; i++) await editor(page).press("Shift+ArrowRight");
  await editor(page).press("Shift+F10");
  await page
    .getByRole("menuitem", { name: duplicateLabel, exact: true })
    .press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => document.getSelection()?.toString()))
    .toBe("中文🙂");
  await page.keyboard.insertText("改");
  expect(await source(page)).toBe("前文 中文🙂 后文\n\n前文 改 后文\n\n末段");
});

test("duplicate keeps the copied rendered table row active without reformatting the other rows", async ({
  page,
}) => {
  const header = "| A | B |\n| --- | ---: |\n";
  const row = "|first|  value  |";
  const text = `${header}${row}\n| next | keep |`;
  await start(page, text, "", "混合");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "value", exact: true }).click();
  const field = table.getByRole("textbox");
  await expect(field).toHaveValue("value");
  await page.getByText("更多格式", { exact: true }).click();
  await page.getByRole("button", { name: duplicateLabel, exact: true }).click();
  await expect(field).toBeFocused();
  await field.press("End");
  await page.keyboard.insertText("X");
  expect(await source(page)).toBe(
    `${header}${row}\n|first|  valueX  |\n| next | keep |`,
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(`${header}${row}\n${row}\n| next | keep |`);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

for (const mode of ["源码", "混合", "双栏"])
  test(`moves a complete multiline paragraph in ${mode} with caret and undo`, async ({
    page,
  }) => {
    const text = "Before.\n\nAlpha one\ncontinues here.\n\nAfter.";
    const moved = "Alpha one\ncontinues here.\n\nBefore.\n\nAfter.";
    await start(page, text, "Before.\n\nAlpha one\ncont", mode);
    await page.keyboard.press("Alt+ArrowUp");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("X");
    expect(await source(page)).toBe(moved.replace("cont", "contX"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(moved);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(moved);
  });

test("the toolbar moves a fenced code block without splitting its lines", async ({
  page,
}) => {
  const fence = "```js\nlet a = 1;\nlet b = 2;\n```";
  const text = "Before.\n\n" + fence + "\n\nAfter.";
  await start(page, text, "Before.\n\n```js\nlet a = 1;\nlet");
  await page.getByText("更多格式", { exact: true }).click();
  const item = page.getByRole("button", { name: "下移段落或块", exact: true });
  await expect(item).toBeVisible();
  await item.click();
  expect(await source(page)).toBe("Before.\n\nAfter.\n\n" + fence);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("the palette moves numbered items with their nested content", async ({
  page,
}) => {
  const text =
    "9. First\n   continued\n   - Child\n10. Second\n    text\n11. End";
  await start(page, text, "9. Fi", "混合");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("下移列表项");
  const item = page.getByRole("option", {
    name: "编辑：下移段落或块",
    exact: true,
  });
  await expect(item).toBeVisible();
  await item.click();
  expect(await source(page)).toBe(
    "9. Second\n   text\n10. First\n    continued\n    - Child\n11. End",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("Alt plus Down in a rendered table keeps the moved row and cell together", async ({
  page,
}) => {
  const header = "| A | B |\n| --- | --- |\n";
  const text = header + "| first | value |\n| next | keep |";
  await start(page, text, "", "混合");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "value", exact: true }).click();
  await expect(table.getByRole("textbox")).toHaveValue("value");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(table.getByRole("textbox")).toBeFocused();
  await expect(table.getByRole("textbox")).toHaveValue("value");
  expect(await source(page)).toBe(
    header + "| next | keep |\n| first | value |",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("the first paragraph boundary protects all lines of the block", async ({
  page,
}) => {
  const text = "First line.\nSecond line.\n\nNext.";
  await start(page, text, "First line.\nSec");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(page.locator(".document-notice")).toContainText(
    "没有可安全上移的相邻块",
  );
  expect(await source(page)).toBe(text);
});

test("composition and the search field keep ownership of Alt plus an arrow", async ({
  page,
}) => {
  const text = "First.\n\nOther.\n\nNext.";
  await start(page, text, "First.\n\nO");
  await editor(page).evaluate((element) =>
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowUp",
        code: "ArrowUp",
        altKey: true,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await page.keyboard.press("ControlOrMeta+f");
  const search = page.getByRole("textbox", { name: "查找", exact: true });
  await expect(search).toBeFocused();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(search).toBeFocused();
  await search.press("Escape");
  expect(await source(page)).toBe(text);
});
