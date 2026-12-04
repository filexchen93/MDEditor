import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const table = (page: Page) =>
  page.getByRole("group", { name: "Markdown 表格" });
const asc = "按当前列升序";
const desc = "按当前列降序";

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}

async function positionAt(
  page: Page,
  text: string,
  needle: string,
  select = false,
) {
  await editor(page).press("ControlOrMeta+Home");
  const from = text.indexOf(needle);
  const end = from + (select ? needle.length : 0);
  await editor(page).evaluate(
    (node, lengths) => {
      const arrow = (key: string, shiftKey = false) =>
        node.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            code: key,
            shiftKey,
            bubbles: true,
            cancelable: true,
          }),
        );
      for (let index = 0; index < lengths.end; index++) arrow("ArrowRight");
      for (let index = 0; index < lengths.selection; index++)
        arrow("ArrowLeft", true);
    },
    {
      end: [...text.slice(0, end)].length,
      selection: select ? [...needle].length : 0,
    },
  );
}

async function readSource(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}

test("palette sorts visible numeric values while preserving the selected data row and one undo", async ({
  page,
}) => {
  const header = "前文\n\n| 项目 | 数量 |\n| :------ | -----: |\n";
  const rows = [
    "|新|  10 |  ",
    "| 中 | **2** |",
    "| 低 | -1.5 |",
    "| 同 | [2](https://example.test/99) |",
    "| 空 |",
  ];
  const tail = "\n\n后文";
  const original = header + rows.join("\n") + tail;
  await start(page, original);
  await positionAt(page, original, "10", true);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill(asc);
  await page.getByRole("option", { name: `表格：${asc}`, exact: true }).click();
  await expect(editor(page)).toBeFocused();
  expect(await readSource(page)).toBe(
    header + [rows[2], rows[1], rows[3], rows[0], rows[4]].join("\n") + tail,
  );
  expect(
    await editor(page).evaluate((node) =>
      node.ownerDocument.getSelection()?.toString(),
    ),
  ).toBe("10");
  await editor(page).press("ControlOrMeta+z");
  expect(await readSource(page)).toBe(original);
  await editor(page).press("ControlOrMeta+Shift+z");
  expect(await readSource(page)).toBe(
    header + [rows[2], rows[1], rows[3], rows[0], rows[4]].join("\n") + tail,
  );
});

test("in-table sorting preserves a missing cell's column and keeps blanks last", async ({
  page,
}) => {
  const original =
    "| 项目 | 数量 |\n| --- | --- |\n| 空 |\n| 二 | 2 |\n| 十 | 10 |";
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await table(page).getByRole("row").nth(1).getByRole("cell").nth(1).click();
  await table(page)
    .getByRole("combobox", { name: "表格行列操作" })
    .selectOption("sortColumnDescending");
  const active = table(page).getByRole("textbox");
  await expect(active).toBeFocused();
  await expect(active).toHaveValue("");
  for (const [index, name] of ["十", "二", "空"].entries()) {
    await expect(
      table(page)
        .getByRole("row")
        .nth(index + 1)
        .getByRole("cell")
        .first(),
    ).toHaveAccessibleName(name);
  }
  await page.keyboard.insertText("4");
  expect(await readSource(page)).toBe(
    "| 项目 | 数量 |\n| --- | --- |\n| 十 | 10 |\n| 二 | 2 |\n| 空 | 4 |",
  );
});

test("toolbar sorts a quoted table from its header and refreshes the split preview", async ({
  page,
}) => {
  const header = "> | ID | 标签 |\n> | --- | ---: |\n";
  const rows = ["> | a | 项目2 |", "> | b | 项目10 |", "> | c | 项目1 |"];
  const original = header + rows.join("\n");
  await start(page, original);
  await positionAt(page, original, "标签");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await page.locator(".format-menu > summary").click();
  await page.getByText("表格结构操作", { exact: true }).click();
  const sort = page.getByRole("button", { name: desc, exact: true });
  await expect(sort).toBeEnabled();
  await sort.click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(
    preview.locator("blockquote table tbody td:nth-child(2)"),
  ).toHaveText(["项目10", "项目2", "项目1"]);
  expect(await readSource(page)).toBe(
    header + [rows[1], rows[0], rows[2]].join("\n"),
  );
});
