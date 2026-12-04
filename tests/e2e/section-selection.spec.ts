import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const toolbar = (page: Page) => page.locator(".editor-toolbar");
const outline = (page: Page) =>
  page.getByRole("navigation", { name: "文档大纲" });

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}
const selected = (page: Page) =>
  page.evaluate(() => window.getSelection()?.toString());
const source = async (page: Page) =>
  (await editor(page).locator(".cm-line").allTextContents()).join("\n");

test("toolbar chapter selection cuts complete raw Markdown and undo restores the document", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 720 });
  const prefix = "引言\n\n";
  const first =
    "# 第一章\n\n中文🙂 **原样**\n\n## 子节\n\n```text\n# 代码里的标题\n```\n\n";
  const second = "# 第二章\n\n结语";
  const original = prefix + first + second;
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await toolbar(page).locator(".format-menu > summary").click();
  await toolbar(page)
    .getByRole("button", { name: "选择当前章节", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => selected(page)).toBe(first);
  expect(await source(page)).toBe(original);
  const cut = await editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("cut", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
    return data.getData("text/plain");
  });
  expect(cut).toBe(first);
  await expect.poll(() => source(page)).toBe(prefix + second);
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
});

test("the filtered outline selects a chapter even when it has no sibling", async ({
  page,
}) => {
  const chapter = "# 唯一章节\n\n正文\n\n## 子节\n\n结束";
  const text = "独立引言\n\n" + chapter;
  await start(page, text);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await toolbar(page)
    .getByRole("button", { name: "大纲", exact: true })
    .click();
  await outline(page)
    .getByRole("searchbox", { name: "筛选大纲" })
    .fill("唯一章节");
  const trigger = outline(page).getByRole("button", {
    name: "章节操作：唯一章节",
    exact: true,
  });
  await trigger.press("Enter");
  await page.keyboard.press("Tab");
  await expect(
    outline(page).getByRole("button", { name: "选中整章", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => selected(page)).toBe(chapter);
  expect(await source(page)).toBe(text);
});

test("the palette selects the innermost section and reports a caret in the preface", async ({
  page,
}) => {
  const subsection = "## 附录\n\n原始内容";
  const text = "引言\n\n# 正章\n\n内容\n\n" + subsection;
  await start(page, text);
  const run = async () => {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill("选择当前章节");
    await page
      .getByRole("option", { name: "编辑：选择当前章节", exact: true })
      .click();
  };
  await editor(page).press("ControlOrMeta+Home");
  await run();
  await expect(page.locator(".document-notice")).toContainText(
    "光标放在正文标题或其章节内",
  );
  expect(await selected(page)).toBe("");
  await editor(page).press("ControlOrMeta+End");
  await run();
  await expect.poll(() => selected(page)).toBe(subsection);
  expect(await source(page)).toBe(text);
});
