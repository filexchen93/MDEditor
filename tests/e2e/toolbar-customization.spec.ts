import { expect, test, type Page } from "@playwright/test";

const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const menu = (page: Page) => toolbar(page).locator(".format-menu");
const more = (page: Page) => menu(page).locator(":scope > summary");
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "自定义工具栏" });
const order = (page: Page) =>
  dialog(page).getByRole("listbox", { name: "已固定的格式" });
const commandSearch = (page: Page) =>
  dialog(page).getByRole("searchbox", { name: "搜索可固定的命令" });
const visibleCommands = (page: Page) =>
  toolbar(page).locator(":scope > button[data-format-command]");

async function customize(page: Page) {
  await more(page).click();
  await menu(page)
    .getByRole("button", { name: "自定义工具栏…", exact: true })
    .click();
  await expect(dialog(page)).toBeVisible();
}

test("a saved indentation pin adapts from list to code without a duplicate button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 650 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: ["indentList", "outdentList"] }),
    ),
  );
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const input = editor(page);
  const text = "- first\n- second\n\n- ~~~text\n  sample\n  ~~~";
  await input.fill(text);
  const button = visibleCommands(page).first();
  await input.locator(".cm-line").filter({ hasText: "- second" }).click();
  await expect(button).toHaveAccessibleName("增加列表缩进");
  await expect(button).toBeEnabled();
  await input.locator(".cm-line").filter({ hasText: "sample" }).click();
  await expect(button).toHaveAccessibleName("增加代码缩进");
  await expect(
    toolbar(page).locator('[data-format-command="indentList"]'),
  ).toHaveCount(1);
  await button.click();
  await expect(input).toBeFocused();
  await expect
    .poll(() => input.locator(".cm-line").allTextContents())
    .toEqual(text.replace("\n  sample", "\n      sample").split("\n"));
  const reduce = toolbar(page).getByRole("button", {
    name: "减少代码缩进",
    exact: true,
  });
  await reduce.press("Enter");
  await expect(input).toBeFocused();
  await expect(reduce).toBeDisabled();
  await expect(
    toolbar(page).locator('[data-toolbar-index][tabindex="0"]'),
  ).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 650 });
  await expect(visibleCommands(page)).toHaveCount(0);
  await more(page).click();
  await expect(
    menu(page).getByRole("button", { name: "增加代码缩进", exact: true }),
  ).toBeEnabled();
});

test("a personal toolbar order prioritizes the chosen format and preserves editing focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 650 });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("前文 中文🙂 后文");
  await editor(page).press("ControlOrMeta+Home");
  for (let index = 0; index < 3; index++)
    await editor(page).press("ArrowRight");
  for (let index = 0; index < 3; index++)
    await editor(page).press("Shift+ArrowRight");
  await customize(page);
  await expect(order(page)).toBeFocused();
  await order(page).selectOption("italic");
  await dialog(page).getByRole("button", { name: "置顶", exact: true }).click();
  await expect(order(page)).toBeFocused();
  await expect(order(page).getByRole("option").first()).toHaveText("斜体");
  await dialog(page).getByRole("button", { name: "应用", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await expect(visibleCommands(page).first()).toHaveAttribute(
    "data-format-command",
    "italic",
  );
  await visibleCommands(page).first().click();
  await expect(editor(page)).toHaveText("前文 *中文🙂* 后文");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page)).toHaveText("前文 中文🙂 后文");
});

test("adding, removing and reordering pins persists while a cancelled draft is discarded", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await customize(page);
  await dialog(page)
    .getByRole("combobox", { name: "可固定的格式" })
    .selectOption("mathBlock");
  await dialog(page)
    .getByRole("button", { name: "固定到首位", exact: true })
    .click();
  await expect(order(page)).toHaveValue("mathBlock");
  await dialog(page).getByRole("button", { name: "后移", exact: true }).click();
  await expect(order(page).getByRole("option").nth(1)).toHaveText("数学块");
  await dialog(page).getByRole("button", { name: "前移", exact: true }).click();
  await order(page).selectOption("bold");
  await dialog(page)
    .getByRole("button", { name: "取消固定", exact: true })
    .click();
  await dialog(page).getByRole("button", { name: "应用", exact: true }).click();
  await expect(visibleCommands(page).first()).toHaveAttribute(
    "data-format-command",
    "mathBlock",
  );
  await expect(
    toolbar(page).locator(':scope > button[data-format-command="bold"]'),
  ).toHaveCount(0);
  await expect(
    toolbar(page).locator('[data-format-command="bold"]'),
  ).toHaveCount(1);
  await expect(
    toolbar(page).locator('[data-format-command="mathBlock"]'),
  ).toHaveCount(1);
  await page.reload();
  await expect(visibleCommands(page).first()).toHaveAttribute(
    "data-format-command",
    "mathBlock",
  );
  await expect(
    toolbar(page).locator(':scope > button[data-format-command="bold"]'),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "命令", exact: true }).click();
  const input = page.getByRole("combobox", { name: "搜索命令" });
  await input.fill("自定义工具栏");
  await input.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await dialog(page)
    .getByRole("button", { name: "恢复默认", exact: true })
    .click();
  await order(page).press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(visibleCommands(page).first()).toHaveAttribute(
    "data-format-command",
    "mathBlock",
  );
});

test("an empty toolbar keeps grouped commands accessible and can restore the default pins", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 540 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: [] }),
    ),
  );
  await page.goto("/");
  await expect(visibleCommands(page)).toHaveCount(0);
  await more(page).click();
  await expect(
    menu(page).getByRole("region", { name: "常用格式", exact: true }),
  ).toHaveCount(0);
  await expect(
    menu(page).getByRole("button", { name: "粗体（Ctrl/⌘ B）", exact: true }),
  ).toBeEnabled();
  await menu(page)
    .getByRole("button", { name: "自定义工具栏…", exact: true })
    .click();
  await expect(order(page).getByRole("option").first()).toHaveText(
    "未固定任何格式",
  );
  await dialog(page)
    .getByRole("button", { name: "恢复默认", exact: true })
    .click();
  await dialog(page).getByRole("button", { name: "应用", exact: true }).click();
  await expect(visibleCommands(page).first()).toHaveAttribute(
    "data-format-command",
    "bold",
  );
  await more(page).click();
  await expect(
    menu(page).getByRole("region", { name: "常用格式", exact: true }),
  ).toBeVisible();
});

test("toolbar customization searches aliases and can pin several commands with the keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await customize(page);
  const search = commandSearch(page);
  const available = dialog(page).getByRole("combobox", {
    name: "可固定的格式",
  });
  await order(page).press("ControlOrMeta+f");
  await expect(search).toBeFocused();
  await search.fill("inline math");
  await expect(available.getByRole("option")).toHaveText(["行内公式"]);
  await search.press("Enter");
  await expect(order(page).getByRole("option").first()).toHaveText("行内公式");
  await expect(search).toBeFocused();
  await expect(dialog(page).getByRole("status")).toHaveText("没有匹配的命令");
  await page.keyboard.insertText("复制网址");
  await expect(available).toHaveValue("copyLink");
  await search.press("ArrowDown");
  await expect(available).toBeFocused();
  await dialog(page).getByRole("button", { name: "固定到首位" }).click();
  await expect(order(page).getByRole("option").first()).toHaveText(
    "复制链接地址",
  );
  await expect(search).toBeFocused();
  await dialog(page).getByRole("button", { name: "应用", exact: true }).click();
  await page.reload();
  await expect(visibleCommands(page).nth(0)).toHaveAttribute(
    "data-format-command",
    "copyLink",
  );
  await expect(visibleCommands(page).nth(1)).toHaveAttribute(
    "data-format-command",
    "inlineMath",
  );
});

test("toolbar customization keeps search typing separate from saving and canceling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 540 });
  await page.goto("/");
  await customize(page);
  const search = commandSearch(page);
  const results = dialog(page).getByRole("combobox", { name: "可固定的格式" });
  const pin = dialog(page).getByRole("button", { name: "固定到首位" });
  await search.fill("未匹配到的字母 qzxqy");
  await expect(results).toBeDisabled();
  await expect(pin).toBeDisabled();
  await search.press("Enter");
  await expect(dialog(page)).toBeVisible();
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(results.locator('optgroup[label="链接操作"]')).toHaveCount(1);
  await search.fill(process.platform === "darwin" ? "⌘ Alt B" : "Ctrl Shift M");
  await expect(results).toHaveValue("mathBlock");
  await search.dispatchEvent("keydown", {
    key: "Enter",
    isComposing: true,
    bubbles: true,
    cancelable: true,
  });
  await search.dispatchEvent("keydown", {
    key: "Enter",
    keyCode: 229,
    bubbles: true,
    cancelable: true,
  });
  await expect(dialog(page)).toBeVisible();
  await expect(order(page).getByRole("option").first()).toHaveText("粗体");
  await search.press("Enter");
  await expect(order(page).getByRole("option").first()).toHaveText("数学块");
  await search.press("Escape");
  await search.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(visibleCommands(page).first()).toHaveAttribute(
    "data-format-command",
    "bold",
  );
});

test("toolbar link actions follow the caret and navigate from the grouped menu", async ({
  page,
}) => {
  const original = "正文\n\n[说明](#heading)\n\n# Heading";
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+Home");
  await more(page).click();
  const group = menu(page).getByRole("region", { name: "链接操作" });
  const open = group.getByRole("button", { name: "打开链接", exact: true });
  const copy = group.getByRole("button", { name: "复制链接地址", exact: true });
  const remove = group.getByRole("button", { name: "移除链接", exact: true });
  await expect(open).toBeDisabled();
  await expect(copy).toBeDisabled();
  await expect(remove).toBeDisabled();
  await expect(open).toHaveAccessibleDescription("请先将光标放在链接内");
  await more(page).press("Escape");
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  await more(page).click();
  await expect(copy).toBeEnabled();
  await expect(remove).toBeEnabled();
  await open.click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-activeLine")).toHaveText("# Heading");
  await expect
    .poll(() => editor(page).locator(".cm-line").allTextContents())
    .toEqual(original.split("\n"));
  await more(page).click();
  await expect(open).toBeDisabled();
});

test("a pinned remove link command works within a hybrid table cell and can be undone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await customize(page);
  await dialog(page)
    .getByRole("combobox", { name: "可固定的格式" })
    .selectOption("removeLink");
  await dialog(page).getByRole("button", { name: "固定到首位" }).click();
  await dialog(page).getByRole("button", { name: "应用", exact: true }).click();
  await page.reload();
  await expect(visibleCommands(page).first()).toHaveAttribute(
    "data-format-command",
    "removeLink",
  );
  const remove = toolbar(page).getByRole("button", {
    name: "移除链接",
    exact: true,
  });
  await expect(remove).toBeDisabled();

  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(
    "| 名称 | 数量 |\n| --- | --- |\n| [**参考**](./说明.md) | 2 |",
  );
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "参考", exact: true }).click();
  const cell = table.getByRole("textbox");
  await cell.press("Home");
  await cell.press("ArrowRight");
  await expect(remove).toBeEnabled();
  await remove.click();
  await expect(cell).toHaveValue("**参考**");
  await expect(cell).toBeFocused();
  await expect(
    table.getByRole("cell", { name: "2", exact: true }),
  ).toBeVisible();
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("[**参考**](./说明.md)");
});

test("pinned link actions persist, copy a reference destination, and move to overflow on resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    let copied = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          copied = text;
          return Promise.resolve();
        },
        readText: () => Promise.resolve(copied),
      },
    });
  });
  await page.goto("/");
  await customize(page);
  const available = dialog(page).getByRole("combobox", {
    name: "可固定的格式",
  });
  const pin = dialog(page).getByRole("button", { name: "固定到首位" });
  for (const command of ["openLink", "copyLink"]) {
    await available.selectOption(command);
    await pin.click();
  }
  await dialog(page).getByRole("button", { name: "应用", exact: true }).click();
  await page.reload();
  await expect(visibleCommands(page).nth(0)).toHaveAttribute(
    "data-format-command",
    "copyLink",
  );
  await expect(visibleCommands(page).nth(1)).toHaveAttribute(
    "data-format-command",
    "openLink",
  );
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(
    "[说明][ref]\n\n[ref]: <https://example.com/docs?a=1&amp;b=2>",
  );
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  await page.evaluate(() => {
    document.addEventListener(
      "click",
      (event) => {
        if (!(event.target instanceof Element)) return;
        const button = event.target.closest<HTMLButtonElement>(
          'button[data-format-command="copyLink"]',
        );
        // WebView2 can focus a button after its click handler runs.
        if (button) queueMicrotask(() => button.focus());
      },
      { once: true },
    );
  });
  await visibleCommands(page).nth(0).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("https://example.com/docs?a=1&b=2");
  await expect(editor(page)).toBeFocused();
  await page.setViewportSize({ width: 320, height: 600 });
  await more(page).click();
  const common = menu(page).getByRole("region", { name: "常用格式" });
  await expect(
    common.getByRole("button", { name: "打开链接", exact: true }),
  ).toBeEnabled();
  for (const command of ["openLink", "copyLink"])
    await expect(
      toolbar(page).locator(`[data-format-command="${command}"]`),
    ).toHaveCount(1);
});
