import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const trigger = (page: Page) =>
  page.locator(".titlebar summary").filter({ hasText: /^编辑$/u });
const menu = (page: Page) => page.getByRole("group", { name: "编辑菜单" });
const action = (page: Page, name: string) =>
  menu(page).getByRole("button", { name, exact: true });

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
}

async function run(page: Page, name: string) {
  await trigger(page).click();
  await action(page, name).click();
  await expect(menu(page)).toBeHidden();
}

async function selectedMarkdown(page: Page) {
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

test("document menu selects all source from a table rectangle and preserves the original on undo", async ({
  page,
}) => {
  const original =
    "# 起始\n\n| A | B |\n| --- | --- |\n| one | **two** |\n\n结尾";
  await start(page, original);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "one", exact: true }).click();
  await table
    .getByRole("cell", { name: "two", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(table.getByRole("status")).toHaveText("已选 1 行 × 2 列");
  await run(page, "全选文档");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => selectedMarkdown(page)).toBe(original);
  await page.keyboard.insertText("全文替换");
  await expect(editor(page).locator(".cm-line")).toHaveText("全文替换");
  await run(page, "撤销");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("document menu selects a word and the palette adds its next occurrence", async ({
  page,
}) => {
  await start(page, "target target\n\nuntouched");
  await editor(page).press("ArrowRight");
  await run(page, "选择单词或下一处匹配");
  await expect.poll(() => selectedMarkdown(page)).toBe("target");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette
    .getByRole("combobox", { name: "搜索命令" })
    .fill("选择当前单词");
  await palette
    .getByRole("option", { name: "编辑：选择单词或下一处匹配", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("替换");
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "替换 替换",
    "",
    "untouched",
  ]);
  await run(page, "撤销");
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "target target",
    "",
    "untouched",
  ]);
});

test("document menu selects the word in the active table cell", async ({
  page,
}) => {
  const source = "| A | B |\n| --- | --- |\n| target left | target right |";
  await start(page, "始\n\n" + source + "\n\n尾");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "target left", exact: true }).click();
  const cell = table.locator("textarea.cm-md-cell-input");
  await cell.press("Home");
  await cell.press("ArrowRight");
  await run(page, "选择单词或下一处匹配");
  await expect(cell).toBeFocused();
  expect(
    await cell.evaluate((input: HTMLTextAreaElement) =>
      input.value.slice(input.selectionStart, input.selectionEnd),
    ),
  ).toBe("target");
  await page.keyboard.insertText("局部");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    source.replace("target left", "局部 left"),
  );
});

test("document menu reaches the beginning, end, and a precise source coordinate in split view", async ({
  page,
}) => {
  const first = "开头";
  const last = "结尾";
  await start(
    page,
    [
      first,
      ...Array.from({ length: 140 }, (_, index) => `正文第 ${index + 1} 行`),
      last,
    ].join("\n"),
  );
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const scroll = page.getByRole("region", {
    name: "文档滚动区域",
    exact: true,
  });
  await run(page, "跳到文末");
  await expect(editor(page)).toBeFocused();
  await expect
    .poll(() => scroll.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(500);
  await page.keyboard.insertText("已定位");
  await expect(
    editor(page).locator(".cm-line").getByText("结尾已定位", { exact: true }),
  ).toBeVisible();
  await run(page, "跳到文首");
  await expect(editor(page).getByText(first, { exact: true })).toBeInViewport({
    ratio: 1,
  });
  await page.keyboard.insertText("已定位");
  await expect(
    editor(page).locator(".cm-line").getByText("已定位开头", { exact: true }),
  ).toBeVisible();
  await run(page, "跳转到行");
  const dialog = page.getByRole("dialog", { name: "跳转到行" });
  const coordinate = dialog.getByRole("textbox", { name: "行或行:列" });
  await expect(coordinate).toBeFocused();
  await coordinate.fill("3:1");
  await coordinate.press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("第3行 ");
  await expect(
    editor(page)
      .locator(".cm-line")
      .getByText("第3行 正文第 2 行", { exact: true }),
  ).toBeVisible();
});

test("document menu shows the Mac document-boundary shortcuts", async ({
  page,
}, info) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      value: "MacIntel",
      configurable: true,
    }),
  );
  await start(page, "一行正文");
  await trigger(page).click();
  await expect(action(page, "跳到文首").locator("kbd")).toHaveText("⌘ ↑");
  await expect(action(page, "跳到文末").locator("kbd")).toHaveText("⌘ ↓");
  await page.screenshot({
    path: info.outputPath("document-navigation-menu.png"),
  });
});

test("standard clipboard cuts and pastes a selected Markdown fragment with rich text and undo", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const lines = ["始", "**重点**", "尾"];
  await start(page, lines.join("\n"));
  await editor(page).press("ArrowDown");
  await editor(page).press("Shift+End");
  await run(page, "复制");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("**重点**");
  const html = await page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    const rich = items.find((item) => item.types.includes("text/html"));
    return rich && (await rich.getType("text/html")).text();
  });
  expect(html).toContain("<strong>重点</strong>");
  await expect(editor(page).locator(".cm-line")).toHaveText(lines);
  await run(page, "剪切");
  await expect(editor(page).locator(".cm-line")).toHaveText(["始", "", "尾"]);
  await run(page, "粘贴");
  await expect(editor(page).locator(".cm-line")).toHaveText(lines);
  await expect(editor(page)).toBeFocused();
  await run(page, "撤销");
  await expect(editor(page).locator(".cm-line")).toHaveText(["始", "", "尾"]);
  await run(page, "撤销");
  await expect(editor(page).locator(".cm-line")).toHaveText(lines);
});

test("standard clipboard uses the current line with a collapsed document caret and protects a denied cut", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (value: string) => {
          document.body.dataset.clipboardText = value;
          return document.body.dataset.denyClipboard === "true"
            ? Promise.reject(new Error("Denied"))
            : Promise.resolve();
        },
      },
    });
  });
  const lines = ["第一行", "光标行", "最后一行"];
  await start(page, lines.join("\n"));
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowRight");
  await run(page, "复制");
  await expect(page.locator("body")).toHaveAttribute(
    "data-clipboard-text",
    "光标行",
  );
  await page.locator("body").evaluate((body) => {
    body.dataset.denyClipboard = "true";
  });
  await run(page, "剪切");
  await expect(page.locator(".document-notice")).toContainText(
    "无法访问剪贴板",
  );
  await expect(editor(page).locator(".cm-line")).toHaveText(lines);
  await page.locator("body").evaluate((body) => {
    delete body.dataset.denyClipboard;
  });
  await run(page, "剪切");
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "第一行",
    "最后一行",
  ]);
  await run(page, "撤销");
  await expect(editor(page).locator(".cm-line")).toHaveText(lines);
});

test("standard clipboard works with a rectangular table selection and an active cell", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const source =
    "| A | B | C |\n| --- | --- | --- |\n| retain | one | two |\n| keep | three | four |";
  await start(page, "始\n\n" + source + "\n\n尾");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "four", exact: true }).click();
  await table
    .getByRole("cell", { name: "one", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(table.getByRole("status")).toHaveText("已选 2 行 × 2 列");
  await run(page, "剪切");
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await navigator.clipboard.readText()).replace(/\r\n/gu, "\n"),
      ),
    )
    .toBe("one\ttwo\nthree\tfour");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    source
      .replace("one", "")
      .replace("two", "")
      .replace("three", "")
      .replace("four", ""),
  );
  await run(page, "粘贴");
  await expect(table).toHaveAttribute("data-md-source-block", source);
  await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
  await table.getByRole("cell", { name: "retain", exact: true }).click();
  const cell = table.locator("textarea.cm-md-cell-input");
  await cell.press("Home");
  await cell.press("Shift+End");
  await page.evaluate(() => navigator.clipboard.writeText("A|B"));
  await run(page, "粘贴");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    source.replace("retain", "A\\|B"),
  );
  await expect(cell).toBeFocused();
  await run(page, "撤销");
  await expect(table).toHaveAttribute("data-md-source-block", source);
});

test("standard clipboard cancels a pending paste when the document changes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        readText: () =>
          new Promise<string>((resolve) => {
            document.body.dataset.clipboardPending = "true";
            document.addEventListener(
              "finish-test-clipboard",
              () => resolve("过期内容"),
              { once: true },
            );
          }),
      },
    });
  });
  await start(page, "原文");
  await run(page, "粘贴");
  await expect(page.locator("body")).toHaveAttribute(
    "data-clipboard-pending",
    "true",
  );
  await editor(page).press("End");
  await page.keyboard.insertText("新内容");
  await page.evaluate(() =>
    document.dispatchEvent(new Event("finish-test-clipboard")),
  );
  await expect(editor(page).locator(".cm-line")).toHaveText("原文新内容");
});

test("standard clipboard cancels a pending cut when a new tab takes focus", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            document.body.dataset.clipboardPending = "true";
            document.addEventListener(
              "finish-test-clipboard",
              () => resolve(),
              { once: true },
            );
          }),
      },
    });
  });
  await start(page, "保留原文");
  await editor(page).press("Shift+End");
  await run(page, "剪切");
  await expect(page.locator("body")).toHaveAttribute(
    "data-clipboard-pending",
    "true",
  );
  await editor(page).press("ControlOrMeta+n");
  const second = page.getByRole("tab", { name: /^未命名 2/u });
  await expect(second).toHaveAttribute("aria-selected", "true");
  await editor(page).fill("新文档");
  await page.evaluate(() =>
    document.dispatchEvent(new Event("finish-test-clipboard")),
  );
  await expect(editor(page).locator(".cm-line")).toHaveText("新文档");
  await page.getByRole("tab", { name: /^未命名 1/u }).click();
  await expect(editor(page).locator(".cm-line")).toHaveText("保留原文");
});

test("Edit menu copies the Markdown selection and shares undo and redo with paragraph edits", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const original = "起始\n\n文字 **要点** 说明\n\n结尾";
  await start(page, original);
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("Shift+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await run(page, "复制为 Markdown");
  await expect(editor(page)).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("文字 **要点** 说明");

  await run(page, "复制段落或块到下方");
  await expect(editor(page)).toBeFocused();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const source = () => editor(page).locator(".cm-line").allTextContents();
  const duplicated = "起始\n\n文字 **要点** 说明\n\n文字 **要点** 说明\n\n结尾";
  await expect.poll(async () => (await source()).join("\n")).toBe(duplicated);
  await run(page, "撤销");
  await expect.poll(async () => (await source()).join("\n")).toBe(original);
  await run(page, "重做");
  await expect.poll(async () => (await source()).join("\n")).toBe(duplicated);
});

test("Edit menu opens Replace with the current selection and supports batch editing", async ({
  page,
}) => {
  await start(page, "查找项 后面还有查找项");
  for (let index = 0; index < 3; index++)
    await editor(page).press("Shift+ArrowRight");
  await run(page, "替换文本");
  const find = page.getByRole("textbox", { name: "查找", exact: true });
  const replace = page.getByRole("textbox", { name: "替换", exact: true });
  await expect(find).toHaveValue("查找项");
  await expect(replace).toBeFocused();
  await run(page, "选中全部匹配");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("新词");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "新词 后面还有新词",
  );
  await run(page, "撤销");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "查找项 后面还有查找项",
  );
});

test("Edit menu fits narrow windows and supports keyboard focus and dismissal", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await start(page, "第一行\n第二行");
  await trigger(page).focus();
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeVisible();
  const bounds = await menu(page).boundingBox();
  expect(bounds?.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(600);
  await expect(action(page, "重做")).toBeDisabled();
  await page.keyboard.press("Tab");
  await expect(action(page, "撤销")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(trigger(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await page
    .locator(".titlebar summary")
    .filter({ hasText: /^文件$/u })
    .click();
  await expect(menu(page)).toBeHidden();
  await expect(page.getByRole("group", { name: "文件操作" })).toBeVisible();

  await trigger(page).click();
  await expect(menu(page)).toBeVisible();
  await page.screenshot({ path: info.outputPath("narrow-edit-menu.png") });
  await action(page, "选择当前行").focus();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("修改\n");
  await expect(editor(page).locator(".cm-line")).toHaveText(["修改", "第二行"]);
});
