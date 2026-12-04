import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const mode = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });
const dialog = (page: Page, name: string) =>
  page.getByRole("dialog", { name, exact: true });
const kind = (page: Page) =>
  page.getByRole("combobox", { name: "提示块类型", exact: true });
const alertAction = (page: Page) =>
  page.locator('.editor-toolbar [data-format-command="alert"]');

async function start(page: Page, text: string) {
  await page.goto("/");
  await mode(page, "源码").click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
}

test("the narrow formatting toolbar inserts a typed alert between existing paragraphs and updates split preview", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await start(page, "前文\n\n后文");
  await editor(page).press("End");
  await page.locator(".format-menu > summary").click();
  await alertAction(page).click();
  await expect(dialog(page, "插入提示块")).toBeVisible();
  await expect(kind(page)).toBeFocused();
  await expect(kind(page).getByRole("option")).toHaveText([
    "说明（NOTE）",
    "技巧（TIP）",
    "重要（IMPORTANT）",
    "警告（WARNING）",
    "注意（CAUTION）",
  ]);
  await kind(page).selectOption("tip");
  await page.screenshot({ path: info.outputPath("alert-type-picker.png") });
  await dialog(page, "插入提示块")
    .getByRole("button", { name: "插入提示块", exact: true })
    .press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("保留 **Markdown** 格式");
  const expected = [
    "前文",
    "",
    "> [!TIP]",
    "> 保留 **Markdown** 格式",
    "",
    "后文",
  ];
  await expect(editor(page).locator(".cm-line")).toHaveText(expected);
  await page.setViewportSize({ width: 1080, height: 760 });
  await mode(page, "双栏").click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator(".md-alert-tip strong")).toHaveText("Markdown");
  await page.locator(".export-menu > summary").click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  const html = await readFile(await (await download).path(), "utf8");
  expect(html).toContain('<blockquote class="md-alert md-alert-tip">');
  expect(html).toContain("<strong>Markdown</strong>");
  await mode(page, "源码").click();
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "前文",
    "",
    "后文",
  ]);
});

test("the palette wraps selected paragraphs in one alert and undoes the complete transformation", async ({
  page,
}) => {
  const original = "初稿 **重点**\n\n第二段";
  await start(page, original);
  await editor(page).press("ControlOrMeta+a");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox", { name: "搜索命令" }).fill("callout");
  await palette
    .getByRole("option", { name: "格式：提示块", exact: true })
    .click();
  await expect(dialog(page, "转换为提示块")).toBeVisible();
  await kind(page).selectOption("important");
  await dialog(page, "转换为提示块")
    .getByRole("button", { name: "转换为提示块", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "> [!IMPORTANT]",
    "> 初稿 **重点**",
    ">",
    "> 第二段",
  ]);
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("an active hybrid alert has a single pinned or contextual entry and changes only its type", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: ["alert"] }),
    ),
  );
  await page.setViewportSize({ width: 980, height: 750 });
  const original = "前文\n\n> [!NOTE]\n> **原内容**\n>\n> 第二段\n\n后文";
  await start(page, original);
  await expect(alertAction(page)).toHaveAttribute(
    "aria-label",
    "插入或编辑提示块",
  );
  await mode(page, "混合").click();
  await page
    .getByRole("button", { name: "编辑提示块源码", exact: true })
    .locator("strong")
    .click();
  const contextual = page.getByRole("button", {
    name: "编辑提示块",
    exact: true,
  });
  await expect(contextual).toBeVisible();
  await expect(alertAction(page)).toHaveCount(1);
  await contextual.press("Enter");
  await expect(kind(page)).toHaveValue("note");
  await kind(page).selectOption("warning");
  await dialog(page, "修改提示块类型")
    .getByRole("button", { name: "应用修改" })
    .press("Enter");
  await expect(editor(page)).toBeFocused();
  await editor(page).press("ControlOrMeta+End");
  await expect(
    page.locator(".cm-md-extension-alert .md-alert-warning"),
  ).toContainText("原内容");
  await mode(page, "源码").click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.replace("NOTE", "WARNING").split("\n"),
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});
