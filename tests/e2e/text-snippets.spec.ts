import { expect, test, type Page } from "@playwright/test";

const source = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "文本片段" });
const picker = (page: Page) =>
  dialog(page).getByRole("combobox", { name: "已保存的片段" });
const nameField = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "片段名称" });
const textField = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "Markdown 内容" });

async function openToolbar(page: Page) {
  await page.locator(".format-menu > summary").click();
  await page
    .locator(".format-menu")
    .getByRole("button", { name: "文本片段", exact: true })
    .click();
}

async function searchCommands(page: Page, query: string) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const search = page.getByRole("combobox", { name: "搜索命令" });
  await search.fill(query);
  return search;
}

async function startSource(page: Page, text: string) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await source(page).fill(text);
}

test("save selected Markdown from the toolbar and insert it after reload with one undo", async ({
  page,
}) => {
  const original = "## 会议记录\n\n- [ ] 跟进🙂";
  await page.goto("/");
  await startSource(page, original);
  await source(page).press("ControlOrMeta+a");
  await openToolbar(page);
  await expect(textField(page)).toHaveValue(original);
  await nameField(page).fill("会议模板");
  await dialog(page).getByRole("button", { name: "保存片段" }).click();
  await expect(dialog(page).getByRole("status")).toHaveText("片段已保存。");
  await dialog(page).getByRole("button", { name: "关闭" }).click();
  await expect(source(page)).toBeFocused();

  await page.reload();
  await startSource(page, "待替换");
  await source(page).press("ControlOrMeta+a");
  const command = await searchCommands(page, "会议模板");
  await expect(
    page.getByRole("option", { name: "片段：会议模板", exact: true }),
  ).toBeVisible();
  await command.press("Enter");
  await expect(source(page)).toBeFocused();
  await expect(source(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
  await source(page).press("ControlOrMeta+z");
  await expect(source(page).locator(".cm-line")).toHaveText(["待替换"]);
});

test("manage a snippet from the command palette, insert the updated contents, and remove it", async ({
  page,
}) => {
  await page.goto("/");
  await startSource(page, "原文");
  await source(page).press("ControlOrMeta+End");
  await searchCommands(page, "文本片段");
  await page
    .getByRole("option", { name: "格式：文本片段", exact: true })
    .click();
  await nameField(page).fill("初版");
  await textField(page).fill("旧内容");
  await dialog(page).getByRole("button", { name: "保存片段" }).click();
  await expect(picker(page).locator("option:checked")).toHaveText("初版");
  await nameField(page).fill("新版");
  await textField(page).fill("\n\n**修订**");
  await dialog(page).getByRole("button", { name: "保存片段" }).click();
  await dialog(page).getByRole("button", { name: "插入片段" }).click();
  await expect(source(page).locator(".cm-line")).toHaveText([
    "原文",
    "",
    "**修订**",
  ]);

  await openToolbar(page);
  await expect(picker(page).locator("option:checked")).toHaveText("新版");
  await dialog(page).getByRole("button", { name: "删除片段" }).click();
  await dialog(page).getByRole("button", { name: "取消删除" }).click();
  await expect(picker(page).locator("option:checked")).toHaveText("新版");
  await dialog(page).getByRole("button", { name: "删除片段" }).click();
  await dialog(page).getByRole("button", { name: "确认删除" }).click();
  await expect(dialog(page).getByRole("status")).toHaveText("片段已删除。");
  await dialog(page).getByRole("button", { name: "关闭" }).click();
  await searchCommands(page, "新版");
  await expect(
    page.getByRole("option", { name: "片段：新版", exact: true }),
  ).toHaveCount(0);
});

test("insert into the active mixed-mode table cell through the same command", async ({
  page,
}) => {
  await page.goto("/");
  const tableText = "| A | B |\n| --- | --- |\n| 待办 | 保留 |";
  await startSource(page, tableText);
  await openToolbar(page);
  await nameField(page).fill("完成语");
  await textField(page).fill("改完🙂");
  await dialog(page).getByRole("button", { name: "保存片段" }).click();
  await dialog(page).getByRole("button", { name: "关闭" }).click();

  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "待办", exact: true }).click();
  await table.getByRole("textbox").press("ControlOrMeta+a");
  const command = await searchCommands(page, "完成语");
  await command.press("Enter");
  await expect(table.getByRole("textbox")).toHaveValue("改完🙂");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(source(page).locator(".cm-line")).toHaveText(
    tableText.replace("待办", "改完🙂").split("\n"),
  );
  await source(page).press("ControlOrMeta+z");
  await expect(source(page).locator(".cm-line")).toHaveText(
    tableText.split("\n"),
  );
});

test("IME confirmation keeps a new snippet draft until an ordinary save", async ({
  page,
}) => {
  await page.goto("/");
  await startSource(page, "文档正文");
  await openToolbar(page);
  await textField(page).fill("**团队约定**");
  await nameField(page).fill("团队说明");
  await nameField(page).evaluate((field) => {
    field.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    field.closest("form")!.requestSubmit();
  });
  await expect(picker(page).locator("option")).toHaveCount(1);
  await expect(nameField(page)).toHaveValue("团队说明");
  await expect(textField(page)).toHaveValue("**团队约定**");
  await nameField(page).evaluate((field) => {
    field.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true }),
    );
  });
  await dialog(page).getByRole("button", { name: "保存片段" }).click();
  await expect(picker(page).locator("option:checked")).toHaveText("团队说明");
});
