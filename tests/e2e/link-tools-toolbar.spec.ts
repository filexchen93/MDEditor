import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const summary = (page: Page) =>
  toolbar(page).locator(".link-quick-tools > summary");
const tools = (page: Page) =>
  toolbar(page).getByRole("group", { name: "链接工具", exact: true });
const action = (page: Page, name: string) =>
  tools(page).getByRole("button", { name, exact: true });
const linkDialog = (page: Page) =>
  page.getByRole("dialog", { name: "编辑链接", exact: true });
const address = (page: Page) =>
  linkDialog(page).getByRole("textbox", { name: "链接地址" });

async function start(page: Page, source: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(source);
  await editor(page).press("ControlOrMeta+Home");
}

async function pointAt(page: Page, text: string, offset: number) {
  await editor(page).locator(".cm-line").filter({ hasText: text }).click();
  await editor(page).press("Home");
  for (let step = 0; step < offset; step++)
    await editor(page).press("ArrowRight");
}

test("the keyboard link toolbar edits a reference occurrence and preserves its shared definition", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const source =
    '前文\n\n[第一处][ref]\n\n[第二处][ref]\n\n[ref]: https://example.test/shared "共同标题"';
  await start(page, source);
  await expect(summary(page)).toBeHidden();
  await pointAt(page, "第一处", 2);
  await expect(summary(page)).toBeVisible();
  await editor(page).press("F10");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(summary(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(action(page, "编辑链接…")).toBeFocused();
  await expect(action(page, "复制链接地址")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("narrow-link-toolbar.png") });
  await page.keyboard.press("Enter");
  await expect(address(page)).toHaveValue("https://example.test/shared");
  await address(page).fill("https://example.test/updated");
  await address(page).press("Enter");
  await expect(linkDialog(page)).toBeHidden();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    source
      .replace(
        "[第一处][ref]",
        '[第一处](https://example.test/updated "共同标题")',
      )
      .split("\n"),
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(source.split("\n"));
});

test("the link toolbar copies, opens and removes the current link", async ({
  page,
}) => {
  const source = "前文\n\n[查看章节](#heading)\n\n# Heading";
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (text: string) => {
          document.body.dataset.linkClipboard = text;
          return Promise.resolve();
        },
      },
    });
  });
  await start(page, source);
  await pointAt(page, "查看章节", 2);
  await summary(page).click();
  await action(page, "复制链接地址").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-link-clipboard",
    "#heading",
  );
  await expect(editor(page)).toBeFocused();
  await summary(page).click();
  await action(page, "打开链接").click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-activeLine")).toHaveText("# Heading");
  await expect(summary(page)).toBeHidden();
  await pointAt(page, "查看章节", 2);
  await summary(page).click();
  await action(page, "移除链接").click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    source.replace("[查看章节](#heading)", "查看章节").split("\n"),
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(source.split("\n"));
});

test("editing a link from the toolbar returns focus to its hybrid table cell", async ({
  page,
}) => {
  const source = "| 文档 | 数量 |\n| --- | --- |\n| [参考](./说明.md) | 2 |";
  await start(page, source);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "参考", exact: true }).click();
  const cell = table.getByRole("textbox");
  await cell.press("Home");
  await cell.press("ArrowRight");
  await cell.press("ArrowRight");
  await summary(page).click();
  await action(page, "编辑链接…").click();
  await expect(address(page)).toHaveValue("./说明.md");
  await address(page).fill("./新说明.md");
  await address(page).press("Enter");
  await expect(cell).toBeFocused();
  await expect(cell).toHaveValue("[参考](./新说明.md)");
  await expect(
    table.getByRole("cell", { name: "2", exact: true }),
  ).toBeVisible();
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("[参考](./说明.md)");
  await table.getByRole("cell", { name: "2", exact: true }).click();
  await expect(summary(page)).toBeHidden();
  await expect(
    toolbar(page).locator(".table-quick-tools > summary"),
  ).toBeVisible();
});

test("the contextual menu skips link commands already pinned to the toolbar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: ["copyLink", "openLink"] }),
    );
  });
  await start(page, "前文\n\n[说明](https://example.test/)");
  await pointAt(page, "说明", 2);
  await summary(page).click();
  await expect(action(page, "编辑链接…")).toBeEnabled();
  await expect(action(page, "移除链接")).toBeEnabled();
  await expect(action(page, "复制链接地址")).toHaveCount(0);
  await expect(action(page, "打开链接")).toHaveCount(0);
  await expect(
    toolbar(page).locator(':scope > button[data-format-command="copyLink"]'),
  ).toBeEnabled();
  await expect(
    toolbar(page).locator(':scope > button[data-format-command="openLink"]'),
  ).toBeEnabled();
});

test("the palette edits an existing empty link and explains availability in prose", async ({
  page,
}) => {
  const source = "前文\n\n[待填写]()\n\n后文";
  await start(page, source);
  const openPalette = () =>
    page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板", exact: true });
  const search = palette.getByRole("combobox", { name: "搜索命令" });
  const edit = palette.getByRole("option", {
    name: "链接：编辑当前链接",
    exact: true,
  });
  await openPalette();
  await search.fill("编辑链接");
  await expect(edit).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await pointAt(page, "待填写", 2);
  await summary(page).click();
  await expect(action(page, "打开链接")).toBeDisabled();
  await expect(action(page, "复制链接地址")).toBeDisabled();
  await expect(action(page, "编辑链接…")).toBeEnabled();
  await summary(page).press("Escape");
  await openPalette();
  await search.fill("编辑链接");
  await edit.click();
  await expect(address(page)).toHaveValue("");
  await address(page).fill("https://example.test/ready");
  await address(page).press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    source.replace("()", "(https://example.test/ready)").split("\n"),
  );
});
