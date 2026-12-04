import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const label = "选区转表格";

async function selectData(
  page: Page,
  before: string,
  data: string,
  after: string,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(before + data + after);
  await editor(page).press("ControlOrMeta+Home");
  const start = [...before].length;
  const length = [...data].length;
  for (let index = 0; index < start; index++)
    await editor(page).press("ArrowRight");
  for (let index = 0; index < length; index++)
    await editor(page).press("Shift+ArrowRight");
}

async function readSource(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}

test("the toolbar converts selected CSV in place and undoes in one step", async ({
  page,
}) => {
  const data = '名称,备注\n"甲,乙","上\n下"';
  await selectData(page, "前文\n\n", data, "\n\n后文");
  await page.locator(".format-menu > summary").click();
  const convert = page
    .locator(".format-menu")
    .getByRole("button", { name: label, exact: true });
  await expect(convert).toBeEnabled();
  await convert.click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-activeLine")).toHaveText(
    "| 甲,乙 | 上<br>下 |",
  );
  expect(await readSource(page)).toBe(
    "前文\n\n| 名称 | 备注 |\n| --- | --- |\n| 甲,乙 | 上<br>下 |\n\n后文",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await readSource(page)).toBe(`前文\n\n${data}\n\n后文`);
});

test("the palette finds TSV conversion and retains a blockquote", async ({
  page,
}) => {
  const data = "> 名称\t数量\n> 中文🙂\t2";
  await selectData(page, "", data, "\n>\n> 尾段");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const search = page.getByRole("combobox", { name: "搜索命令" });
  await search.fill("TSV");
  await page
    .getByRole("option", { name: `格式：${label}`, exact: true })
    .click();
  expect(await readSource(page)).toBe(
    "> | 名称 | 数量 |\n> | --- | --- |\n> | 中文🙂 | 2 |\n>\n> 尾段",
  );
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator("blockquote table td")).toHaveText([
    "中文🙂",
    "2",
  ]);
});

test("ragged selections keep the conversion disabled and preserve their text", async ({
  page,
}) => {
  const data = "A,B\n甲,乙,丙";
  await selectData(page, "", data, "");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const search = page.getByRole("combobox", { name: "搜索命令" });
  await search.fill(label);
  await expect(
    page.getByRole("option", { name: `格式：${label}`, exact: true }),
  ).toHaveAttribute("aria-disabled", "true");
  await search.press("Enter");
  await expect(search).toBeFocused();
  await search.press("Escape");
  expect(await readSource(page)).toBe(data);
});
