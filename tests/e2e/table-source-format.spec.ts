import { expect, test, type Page } from "@playwright/test";

const rawTable =
  "|城市|项目|数量|\n|---|:---:|---:|\n|北京|铅笔盒|15|\n|沪|A|2|";
const formattedTable =
  "| 城市 | 项目   | 数量 |\n| ---- | :----: | ---: |\n| 北京 | 铅笔盒 | 15   |\n| 沪   | A      | 2    |";
const original = "前文\n\n" + rawTable + "\n\n尾文";
const formatted = original.replace(rawTable, formattedTable);
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const bodyLine = (page: Page, text: string) =>
  editor(page).locator(".cm-line").filter({ hasText: text });
const summary = (page: Page) =>
  page.locator(".editor-toolbar .table-quick-tools > summary");
const action = (page: Page) =>
  page
    .locator(".editor-toolbar")
    .getByRole("group", { name: "表格工具", exact: true })
    .getByRole("button", { name: "整理表格源码", exact: true });

async function start(page: Page, mode: "源码" | "双栏" | "混合") {
  await page.goto("/");
  const layout = (name: string) =>
    page.getByRole("radio", { name, exact: true });
  await layout("源码").click();
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+Home");
  if (mode !== "源码") await layout(mode).click();
}

test("formats source from the narrow table toolbar and retains a backward selection and undo", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await start(page, "源码");
  await bodyLine(page, "铅笔盒").click();
  await editor(page).press("Home");
  for (let column = 0; column < 7; column++)
    await editor(page).press("ArrowRight");
  await editor(page).press("Shift+ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
  const selectedText = () =>
    page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]);
  await expect.poll(selectedText).toEqual(["笔盒", "backward"]);
  await summary(page).click();
  await expect(action(page)).toBeInViewport({ ratio: 1 });
  await action(page).click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    formatted.split("\n"),
  );
  await expect.poll(selectedText).toEqual(["笔盒", "backward"]);
  await page.screenshot({ path: info.outputPath("formatted-source-320.png") });
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
  await expect.poll(selectedText).toEqual(["笔盒", "backward"]);
  await editor(page).press("ControlOrMeta+Shift+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    formatted.split("\n"),
  );
});

test("formats through command search without changing the split-view table markup", async ({
  page,
}) => {
  await start(page, "双栏");
  const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
  const preview = frame.getByRole("table");
  await expect(preview.getByRole("cell", { name: "铅笔盒" })).toBeVisible();
  const before = await preview.evaluate((element) => element.outerHTML);
  await bodyLine(page, "铅笔盒").click();
  await editor(page).press("Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const command = page.getByRole("dialog", { name: "命令面板" });
  await command.getByRole("combobox").fill("对齐管道线");
  await command
    .getByRole("option", { name: "表格：整理表格源码", exact: true })
    .click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    formatted.split("\n"),
  );
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.insertText("已核对");
  await expect(frame.getByText("尾文已核对", { exact: true })).toBeVisible();
  await expect
    .poll(() => preview.evaluate((element) => element.outerHTML))
    .toBe(before);
});

test("formats the current mixed-mode table and preserves a rectangle through undo and redo", async ({
  page,
}) => {
  await start(page, "混合");
  const preview = page.getByRole("group", { name: "Markdown 表格" });
  await preview.getByRole("cell", { name: "15", exact: true }).click();
  await preview
    .getByRole("cell", { name: "铅笔盒", exact: true })
    .click({ modifiers: ["Shift"] });
  const selected = preview.locator('[data-selected="true"]');
  await expect(selected).toHaveCount(2);
  await summary(page).click();
  await action(page).click();
  await expect(preview).toHaveAttribute("data-md-source-block", formattedTable);
  await expect(selected).toHaveCount(2);
  await expect(preview).toBeFocused();
  await preview.press("ControlOrMeta+z");
  await expect(preview).toHaveAttribute("data-md-source-block", rawTable);
  await expect(selected).toHaveCount(2);
  await preview.press("ControlOrMeta+Shift+z");
  await expect(preview).toHaveAttribute("data-md-source-block", formattedTable);
  await expect(selected).toHaveCount(2);
});
