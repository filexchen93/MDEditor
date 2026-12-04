import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const mode = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "插入脚注", exact: true });
const filter = (page: Page) =>
  dialog(page).getByRole("searchbox", { name: "筛选已有脚注" });
const picker = (page: Page) =>
  dialog(page).getByRole("combobox", { name: "选择已有脚注" });
const insertReference = (page: Page) =>
  dialog(page).getByRole("button", { name: "插入引用", exact: true });

async function start(page: Page, text: string) {
  await page.goto("/");
  await mode(page, "源码").click();
  await editor(page).fill(text);
}

async function openFootnote(page: Page) {
  await page.locator(".format-menu > summary").click();
  await page
    .locator('.editor-toolbar [data-format-command="footnote"]')
    .click();
  await expect(dialog(page)).toBeVisible();
}

test("the narrow toolbar reuses a footnote by content while keeping the definition and selected prose", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const original =
    "第一处[^来源]\n\n要添加的正文\n\n[^来源]: 中文史料\n    第二行\n\n[^补记]: 其他说明";
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("End");
  await editor(page).press("Shift+Home");
  await openFootnote(page);
  await dialog(page)
    .getByRole("button", { name: "引用已有脚注", exact: true })
    .click();
  await expect(filter(page)).toBeFocused();
  await filter(page).fill("中文史料");
  await expect(picker(page).getByRole("option")).toHaveCount(1);
  await expect(picker(page)).toHaveValue("来源");
  await page.screenshot({
    path: info.outputPath("footnote-reference-picker.png"),
  });
  await insertReference(page).press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("，继续");
  const expected = original.replace(
    "要添加的正文",
    "要添加的正文[^来源]，继续",
  );
  await expect(editor(page).locator(".cm-line")).toHaveText(
    expected.split("\n"),
  );

  await page.setViewportSize({ width: 1060, height: 760 });
  await mode(page, "双栏").click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  const refs = preview.locator(".md-footnote-ref a");
  await expect(refs).toHaveCount(2);
  await expect(refs.last()).toHaveAttribute(
    "href",
    (await refs.first().getAttribute("href"))!,
  );
  await expect(
    preview.locator(".md-footnotes li").filter({ hasText: "中文史料" }),
  ).toHaveCount(1);
  await mode(page, "源码").click();
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("the palette directly reuses a footnote in a hybrid table cell", async ({
  page,
}) => {
  const original =
    "| H | N |\n| --- | --- |\n| 中文 | 保留 |\n\n[^来源]: 原有说明";
  await start(page, original);
  await mode(page, "混合").click();
  await page.locator(".cm-md-table-preview td").first().dblclick();
  const cell = page.locator(".cm-md-cell-input");
  await cell.press("End");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette
    .getByRole("combobox", { name: "搜索命令" })
    .fill("引用已有脚注");
  await palette
    .getByRole("option", { name: "插入：引用已有脚注", exact: true })
    .click();
  await expect(filter(page)).toBeFocused();
  await expect(picker(page)).toHaveValue("来源");
  await insertReference(page).click();
  await expect(cell).toBeFocused();
  await expect(cell).toHaveValue("中文[^来源]");
  await page.keyboard.insertText("继续");
  await expect(cell).toHaveValue("中文[^来源]继续");
  await cell.press("ControlOrMeta+z");
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("中文");
  await mode(page, "源码").click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("switching modes keeps the new footnote draft and an unmatched search cannot modify source", async ({
  page,
}) => {
  const original = "当前正文\n\n[^来源]: 原有说明";
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("End");
  await openFootnote(page);
  const draft = dialog(page).getByRole("textbox", { name: "脚注内容" });
  await draft.fill("未提交的草稿");
  await dialog(page)
    .getByRole("button", { name: "引用已有脚注", exact: true })
    .click();
  await filter(page).dispatchEvent("compositionstart", { data: "" });
  await filter(page).fill("来源");
  await expect(insertReference(page)).toBeEnabled();
  await dialog(page)
    .locator("form")
    .evaluate((form) => (form as HTMLFormElement).requestSubmit());
  await expect(dialog(page)).toBeVisible();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
  await filter(page).dispatchEvent("compositionend", { data: "来源" });
  await filter(page).fill("不存在的说明");
  await expect(insertReference(page)).toBeDisabled();
  await filter(page).press("Enter");
  await expect(dialog(page)).toBeVisible();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
  await dialog(page)
    .getByRole("button", { name: "新建脚注", exact: true })
    .click();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue("未提交的草稿");
  await draft.press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});
