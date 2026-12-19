import { expect, test, type Page } from "@playwright/test";
const tableText =
  "| A | B | C |\n| --- | --- | --- |\n| top-a | top-b | top-c |\n| mid-a | mid-b | mid-c |\n| end-a | end-b | end-c |";
const original = "Before 中文🙂\n\n" + tableText + "\n\nAfter";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const table = (page: Page) =>
  page.getByRole("group", { name: "Markdown 表格" });
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on("pageerror", (error) => list.push(error.stack ?? String(error)));
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      value: "Win32",
    }),
  );
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));
async function start(page: Page, mode: string, text = original) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("Control+Home");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  if (mode === "混合")
    await table(page).getByRole("cell", { name: "mid-b", exact: true }).click();
  else {
    for (let i = 0; i < 5; i++) await editor(page).press("ArrowDown");
    await editor(page).press("Home");
    for (let i = 0; i < 12; i++) await editor(page).press("ArrowRight");
  }
}
async function palette(page: Page, query: string) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "命令面板" });
  await dialog.getByRole("combobox", { name: "搜索命令" }).fill(query);
  return dialog;
}
async function execute(page: Page, label: string) {
  const dialog = await palette(page, label);
  await expect(
    dialog.getByRole("option", { name: `表格：${label}`, exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}
const tableMenu = (page: Page) =>
  page.getByRole("menu", { name: "表格操作", exact: true });

test("table context menu inserts beside the clicked cell and undoes to the previous cell", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1000, height: 750 });
  await start(page, "混合");
  const preview = table(page);
  const hit = preview.getByRole("cell", { name: "end-c", exact: true });
  await hit.click({ button: "right" });
  const menu = tableMenu(page);
  await expect(
    menu.getByRole("menuitem", { name: "上方插入行", exact: true }),
  ).toBeFocused();
  await expect(hit).toHaveAttribute("data-table-menu-target", "true");
  const cellRect = await hit.boundingBox();
  const menuRect = await menu.boundingBox();
  expect(menuRect!.x + menuRect!.width).toBeLessThan(cellRect!.x);
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
  await page.screenshot({ path: info.outputPath("table-context-menu.png") });
  await menu.getByRole("menuitem", { name: "右侧插入列", exact: true }).click();
  await expect(preview.locator("[data-table-menu-target]")).toHaveCount(0);
  const changed = tableText
    .split("\n")
    .map((line, index) => line + (index === 1 ? " --- |" : "  |"))
    .join("\n");
  await expect(preview).toHaveAttribute("data-md-source-block", changed);
  const field = preview.getByRole("textbox");
  await expect(field).toBeFocused();
  await expect(field.locator("..")).toHaveAttribute("data-row", "3");
  await field.press("Control+z");
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
  await expect(field).toHaveValue("mid-b");
  await expect(field).toBeFocused();
});

test("table context menu source editing uses the clicked column and retains neighbouring Markdown", async ({
  page,
}) => {
  const padded = original.replace("| top-c", "|     top-c");
  await start(page, "源码", padded);
  const row = editor(page).locator(".cm-line").filter({ hasText: "top-c" });
  const point = await row.evaluate((line) => {
    const nodes = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let index = line.textContent.indexOf("top-c") - 3;
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      const length = node.textContent!.length;
      if (index >= length) {
        index -= length;
        continue;
      }
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      const rect = range.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }
    throw new Error("Expected to find top-c on the source line");
  });
  await page.mouse.click(point.x, point.y, { button: "right" });
  await tableMenu(page)
    .getByRole("menuitem", { name: "删除列", exact: true })
    .click();
  const changed = tableText
    .split("\n")
    .map((line) => line.slice(0, line.lastIndexOf("|", line.length - 2) + 1))
    .join("\n");
  expect(await source(page)).toBe(original.replace(tableText, changed));
  await editor(page).press("Control+z");
  expect(await source(page)).toBe(padded);
});

test("table context menu keyboard navigation protects the header and sole column", async ({
  page,
}) => {
  await page.setViewportSize({ width: 400, height: 390 });
  await page.goto("/");
  const text = "| A |\n| --- |\n| B |";
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("Control+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const preview = table(page);
  await preview.getByRole("columnheader", { name: "A", exact: true }).click();
  const field = preview.getByRole("textbox");
  await field.press("Shift+F10");
  const menu = tableMenu(page);
  await expect(
    menu.getByRole("menuitem", { name: "删除行", exact: true }),
  ).toBeDisabled();
  await expect(
    menu.getByRole("menuitem", { name: "删除列", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("End");
  await expect(
    menu.getByRole("menuitem", { name: "右对齐", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(field).toBeFocused();
  expect(await source(page)).toBe(text);
});

test("table context menu alignment respects the selected columns and keeps the rectangle", async ({
  page,
}) => {
  await start(page, "混合");
  const preview = table(page);
  await preview
    .getByRole("cell", { name: "top-c", exact: true })
    .click({ modifiers: ["Shift"] });
  const selection = preview.locator('[data-selected="true"]');
  await expect(selection).toHaveCount(4);
  await preview
    .getByRole("cell", { name: "top-b", exact: true })
    .click({ button: "right" });
  await tableMenu(page)
    .getByRole("menuitem", { name: "居中对齐", exact: true })
    .click();
  await expect(preview).toHaveAttribute(
    "data-md-source-block",
    tableText.replace("| --- | --- | --- |", "| --- | :---: | :---: |"),
  );
  await expect(selection).toHaveCount(4);
  await expect(preview).toBeFocused();
});
test("table context menu opens from the keyboard on a rendered table before cell editing", async ({
  page,
}) => {
  await start(page, "双栏");
  await editor(page).press("Control+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const preview = table(page);
  await preview.focus();
  await preview.press("Shift+F10");
  const menu = tableMenu(page);
  await expect(
    menu.getByRole("menuitem", { name: "上方插入行", exact: true }),
  ).toBeFocused();
  await expect(
    preview.getByRole("columnheader", { name: "A", exact: true }),
  ).toHaveAttribute("data-table-menu-target", "true");
  await page.keyboard.press("Escape");
  await expect(preview).toBeFocused();
  await expect(preview.locator("[data-table-menu-target]")).toHaveCount(0);
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
});

test("table context menu preserves native context operations on selected cell text", async ({
  page,
}) => {
  await start(page, "混合");
  const field = table(page).getByRole("textbox");
  await field.press("ControlOrMeta+a");
  const allowed = await field.evaluate((element) =>
    element.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    ),
  );
  expect(allowed).toBe(true);
  await expect(tableMenu(page)).toHaveCount(0);
  await expect(field).toBeFocused();
  expect(
    await field.evaluate((input: HTMLTextAreaElement) =>
      input.value.slice(input.selectionStart, input.selectionEnd),
    ),
  ).toBe("mid-b");
});

test("batch table deletion removes selected data rows from the palette and restores the whole rectangle on undo", async ({
  page,
}) => {
  await start(page, "混合");
  const preview = table(page);
  await preview
    .getByRole("cell", { name: "top-a", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(preview.getByRole("status")).toHaveText("已选 2 行 × 2 列");
  await execute(page, "删除所选行");
  const changed = tableText
    .split("\n")
    .filter((_line, index) => index !== 2 && index !== 3)
    .join("\n");
  await expect(preview).toHaveAttribute("data-md-source-block", changed);
  const field = preview.getByRole("textbox");
  await expect(field).toHaveValue("end-a");
  await expect(field).toBeFocused();
  await field.press("Control+z");
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
  await expect(preview.locator('[data-selected="true"]')).toHaveCount(4);
  await expect(preview).toBeFocused();
  await preview.press("Control+Shift+z");
  await expect(preview).toHaveAttribute("data-md-source-block", changed);
  await expect(field).toHaveValue("end-a");
});

test("batch table deletion right-clicks inside the range and deletes the selected columns across the whole table", async ({
  page,
}, info) => {
  await start(page, "混合");
  const preview = table(page);
  await preview
    .getByRole("cell", { name: "top-c", exact: true })
    .click({ modifiers: ["Shift"] });
  await preview
    .getByRole("cell", { name: "top-a", exact: true })
    .click({ button: "right" });
  await expect(
    tableMenu(page).getByRole("menuitem", { name: "删除所选列", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await preview
    .getByRole("cell", { name: "top-b", exact: true })
    .click({ button: "right" });
  await expect(
    tableMenu(page).getByRole("menuitem", { name: "删除所选列", exact: true }),
  ).toBeEnabled();
  await page.screenshot({ path: info.outputPath("batch-table-deletion.png") });
  await tableMenu(page)
    .getByRole("menuitem", { name: "删除所选列", exact: true })
    .click();
  await expect(preview).toHaveAttribute(
    "data-md-source-block",
    "| A |\n| --- |\n| top-a |\n| mid-a |\n| end-a |",
  );
  const field = preview.getByRole("textbox");
  await expect(field).toHaveValue("top-a");
  await expect(field).toBeFocused();
  await field.press("Control+z");
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
  await expect(preview.locator('[data-selected="true"]')).toHaveCount(4);
});

test("batch table deletion keeps header and full-width ranges guarded", async ({
  page,
}) => {
  await start(page, "混合");
  const preview = table(page);
  await preview.getByRole("columnheader", { name: "A", exact: true }).click();
  await preview
    .getByRole("cell", { name: "end-c", exact: true })
    .click({ modifiers: ["Shift"] });
  await preview
    .getByRole("cell", { name: "mid-b", exact: true })
    .click({ button: "right" });
  const menu = tableMenu(page);
  await expect(
    menu.getByRole("menuitem", { name: "删除所选行", exact: true }),
  ).toBeDisabled();
  await expect(
    menu.getByRole("menuitem", { name: "删除所选列", exact: true }),
  ).toBeDisabled();
  await menu.press("Escape");
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
  await expect(preview.locator('[data-selected="true"]')).toHaveCount(12);
});

for (const control of ["in-table menu", "main toolbar"]) {
  test(`batch table deletion uses the selection in the ${control}`, async ({
    page,
  }) => {
    await start(page, "混合");
    const preview = table(page);
    await preview
      .getByRole("cell", { name: "end-b", exact: true })
      .click({ modifiers: ["Shift"] });
    await expect(preview.getByRole("status")).toHaveText("已选 2 行 × 1 列");
    if (control === "in-table menu") {
      await preview
        .getByRole("combobox", { name: "表格行列操作" })
        .selectOption({ label: "删除所选行" });
    } else {
      const more = page.locator(".editor-toolbar .format-menu");
      await more.locator(":scope > summary").click();
      const tools = more.locator("details.table-tools");
      await tools.locator(":scope > summary").click();
      await tools
        .getByRole("button", { name: "删除所选行", exact: true })
        .click();
    }
    const changed = tableText.split("\n").slice(0, 3).join("\n");
    await expect(preview).toHaveAttribute("data-md-source-block", changed);
    await expect(preview.getByRole("textbox")).toHaveValue("top-b");
  });
}

test("table axis selection clicks a column handle and extends across whole columns", async ({
  page,
}, info) => {
  await start(page, "混合");
  const preview = table(page);
  await preview
    .getByRole("button", { name: "拖动第 2 列", exact: true })
    .click();
  await expect(preview.getByRole("status")).toHaveText("已选 4 行 × 1 列");
  await preview
    .getByRole("button", { name: "拖动第 3 列", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(preview.getByRole("status")).toHaveText("已选 4 行 × 2 列");
  await expect(preview.locator('[data-selected="true"]')).toHaveCount(8);
  await expect(preview).toBeFocused();
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
  const plain = await preview.evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
  expect(plain).toBe("B\tC\ntop-b\ttop-c\nmid-b\tmid-c\nend-b\tend-c");
  await page.screenshot({
    path: info.outputPath("whole-column-selection.png"),
  });
  await preview
    .getByRole("button", { name: "所选列右对齐", exact: true })
    .click();
  await expect(preview).toHaveAttribute(
    "data-md-source-block",
    tableText.replace("| --- | --- | --- |", "| --- | ---: | ---: |"),
  );
  await preview.press("Control+z");
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
  await expect(preview.locator('[data-selected="true"]')).toHaveCount(8);
});

test("table axis selection extends rows backward from the original handle", async ({
  page,
}) => {
  await start(page, "混合");
  const preview = table(page);
  await preview
    .getByRole("button", { name: "拖动第 3 行", exact: true })
    .click();
  await preview
    .getByRole("button", { name: "拖动第 1 行", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(preview.getByRole("status")).toHaveText("已选 3 行 × 3 列");
  await expect(preview.locator('th[data-selected="true"]')).toHaveCount(0);
  await preview
    .getByRole("button", { name: "拖动第 2 行", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(preview.getByRole("status")).toHaveText("已选 2 行 × 3 列");
  await expect(
    preview.locator('td[data-row="1"][data-selected="true"]'),
  ).toHaveCount(0);
  await expect(
    preview.locator('td[data-row="3"][data-selected="true"]'),
  ).toHaveCount(3);
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
});

test("table axis selection is available from the keyboard menu and the table controls", async ({
  page,
}) => {
  await start(page, "混合");
  const preview = table(page);
  await preview.getByRole("textbox").press("Shift+F10");
  await tableMenu(page)
    .getByRole("menuitem", { name: "选中整列", exact: true })
    .press("Enter");
  await expect(preview.getByRole("status")).toHaveText("已选 4 行 × 1 列");
  await expect(
    preview.locator('[data-column="1"][data-selected="true"]'),
  ).toHaveCount(4);
  await preview
    .getByRole("cell", { name: "end-c", exact: true })
    .click({ button: "right" });
  await tableMenu(page)
    .getByRole("menuitem", { name: "选中整行", exact: true })
    .click();
  await expect(preview.getByRole("status")).toHaveText("已选 1 行 × 3 列");
  await expect(
    preview.locator('[data-row="3"][data-selected="true"]'),
  ).toHaveCount(3);
  await preview
    .getByRole("combobox", { name: "表格行列操作" })
    .selectOption({ label: "选中当前列" });
  await expect(
    preview.locator('[data-column="0"][data-selected="true"]'),
  ).toHaveCount(4);
  await expect(preview).toBeFocused();
  await expect(preview).toHaveAttribute("data-md-source-block", tableText);
});

const cases = [
  ["上方插入行", tableText.replace("| mid-a |", "|  |  |  |\n| mid-a |")],
  ["下方插入行", tableText.replace("| end-a |", "|  |  |  |\n| end-a |")],
  ["删除行", tableText.replace("| mid-a | mid-b | mid-c |\n", "")],
  [
    "上移行",
    "| A | B | C |\n| --- | --- | --- |\n| mid-a | mid-b | mid-c |\n| top-a | top-b | top-c |\n| end-a | end-b | end-c |",
  ],
  [
    "下移行",
    "| A | B | C |\n| --- | --- | --- |\n| top-a | top-b | top-c |\n| end-a | end-b | end-c |\n| mid-a | mid-b | mid-c |",
  ],
  [
    "左侧插入列",
    "| A |  | B | C |\n| --- | --- | --- | --- |\n| top-a |  | top-b | top-c |\n| mid-a |  | mid-b | mid-c |\n| end-a |  | end-b | end-c |",
  ],
  [
    "右侧插入列",
    "| A | B |  | C |\n| --- | --- | --- | --- |\n| top-a | top-b |  | top-c |\n| mid-a | mid-b |  | mid-c |\n| end-a | end-b |  | end-c |",
  ],
  [
    "删除列",
    "| A | C |\n| --- | --- |\n| top-a | top-c |\n| mid-a | mid-c |\n| end-a | end-c |",
  ],
  [
    "左移列",
    "| B | A | C |\n| --- | --- | --- |\n| top-b | top-a | top-c |\n| mid-b | mid-a | mid-c |\n| end-b | end-a | end-c |",
  ],
  [
    "右移列",
    "| A | C | B |\n| --- | --- | --- |\n| top-a | top-c | top-b |\n| mid-a | mid-c | mid-b |\n| end-a | end-c | end-b |",
  ],
  ["左对齐", tableText.replace("| --- | --- | --- |", "| --- | :--- | --- |")],
  [
    "居中对齐",
    tableText.replace("| --- | --- | --- |", "| --- | :---: | --- |"),
  ],
  ["右对齐", tableText.replace("| --- | --- | --- |", "| --- | ---: | --- |")],
] as const;
for (const mode of ["源码", "混合", "双栏"]) {
  for (const [label, changedTable] of cases)
    test(`${mode} command search ${label} preserves canonical content and history`, async ({
      page,
    }) => {
      await start(page, mode);
      await execute(page, label);
      if (mode === "混合")
        await expect(table(page).getByRole("textbox")).toBeFocused();
      else await expect(editor(page)).toBeFocused();
      const changed = original.replace(tableText, changedTable);
      expect(await source(page)).toBe(changed);
      await editor(page).press("Control+z");
      await expect
        .poll(() => editor(page).locator(".cm-line").allTextContents())
        .toEqual(original.split("\n"));
      await editor(page).press("Control+Shift+z");
      await expect
        .poll(() => editor(page).locator(".cm-line").allTextContents())
        .toEqual(changed.split("\n"));
    });
  test(`${mode} default alignment is searchable and separately undoable`, async ({
    page,
  }) => {
    const aligned = original.replace(
      "| --- | --- | --- |",
      "| --- | :---: | --- |",
    );
    await start(page, mode, aligned);
    await execute(page, "默认对齐");
    expect(await source(page)).toBe(original);
    await editor(page).press("Control+z");
    await expect
      .poll(() => editor(page).locator(".cm-line").allTextContents())
      .toEqual(aligned.split("\n"));
  });
}
test("omitted preview cell shares correct column across palette, toolbar and in-table controls", async ({
  page,
}, info) => {
  const short =
    "Before 中文🙂\n\n| A | B | C |\n| --- | --- | --- |\n| short |\n\nAfter";
  await start(page, "源码", short);
  await editor(page).press("Control+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await table(page).getByRole("row").nth(1).getByRole("cell").nth(2).click();
  await execute(page, "居中对齐");
  await expect(table(page).getByRole("textbox")).toHaveValue("");
  await page.screenshot({ path: info.outputPath("omitted-cell.png") });
  expect(await source(page)).toBe(
    short.replace("| --- | --- | --- |", "| --- | --- | :---: |"),
  );
  await editor(page).press("Control+z");
  await editor(page).press("Control+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await table(page).getByRole("row").nth(1).getByRole("cell").nth(2).click();
  await table(page)
    .getByRole("combobox", { name: "表格行列操作" })
    .selectOption("moveColumnLeft");
  expect(await source(page)).toBe(
    "Before 中文🙂\n\n| A | C | B |\n| --- | --- | --- |\n| short |  |  |\n\nAfter",
  );
});
test("preview selected text survives palette cancellation and alignment, and remains editable after a structural move", async ({
  page,
}) => {
  await start(page, "混合");
  const input = table(page).getByRole("textbox");
  await input.press("ControlOrMeta+a");
  await palette(page, "左移列");
  await page.keyboard.press("Escape");
  await expect(input).toBeFocused();
  expect(
    await input.evaluate((el) => {
      const field = el as HTMLTextAreaElement;
      return field.value.slice(field.selectionStart, field.selectionEnd);
    }),
  ).toBe("mid-b");
  await execute(page, "右对齐");
  expect(
    await input.evaluate((el) => {
      const field = el as HTMLTextAreaElement;
      return field.value.slice(field.selectionStart, field.selectionEnd);
    }),
  ).toBe("mid-b");
  await execute(page, "左移列");
  await expect(input).toHaveValue("mid-b");
  await input.fill("changed🙂");
  expect(await source(page)).toContain("| changed🙂 | mid-a | mid-c |");
});
test("outside tables and at protected boundaries disabled results explain why and Enter preserves the document", async ({
  page,
}, info) => {
  await start(page, "源码");
  await editor(page).press("Control+Home");
  let dialog = await palette(page, "表格：");
  await expect(dialog.getByRole("option")).toHaveCount(19);
  await expect(
    dialog.getByRole("option", { name: "表格：整理表格源码", exact: true }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    dialog.getByRole("option", { name: "表格：按当前列升序", exact: true }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    dialog.getByRole("option", { name: "表格：复制数据行到下方", exact: true }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    dialog.getByText("先将光标放入表格单元格").first(),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  for (let i = 0; i < 2; i++) await editor(page).press("ArrowDown");
  await editor(page).press("Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  dialog = await palette(page, "删除行");
  await expect(dialog.getByRole("option")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(
    dialog.getByText("请选择表格正文行，表头不可删除").first(),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("header-protection.png") });
  await page.keyboard.press("Escape");
  dialog = await palette(page, "复制数据行到下方");
  await expect(
    dialog.getByRole("option", { name: "表格：复制数据行到下方", exact: true }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(dialog.getByText("请选择表格数据行").first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await source(page)).toBe(original);
});

test("palette and in-table alignment preserve row selection for subsequent copy", async ({
  page,
}) => {
  await start(page, "混合");
  await page.keyboard.press("Control+l");
  await expect(table(page).getByRole("status")).toHaveText("已选 1 行 × 3 列");
  await execute(page, "居中对齐");
  await expect(table(page).getByRole("status")).toHaveText("已选 1 行 × 3 列");
  await table(page)
    .getByRole("button", { name: "所选列右对齐", exact: true })
    .click();
  await expect(table(page).getByRole("status")).toHaveText("已选 1 行 × 3 列");
  await expect(table(page)).toHaveAttribute(
    "data-md-source-block",
    tableText.replace("| --- | --- | --- |", "| ---: | ---: | ---: |"),
  );
  const copied = await table(page).evaluate((el) => {
    const data = new DataTransfer();
    el.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
  expect(copied).toBe("mid-a\tmid-b\tmid-c");
});

test("in-table alignment changes every column covered by a reverse selection in one undo", async ({
  page,
}) => {
  const authored = tableText.replace(
    "| --- | --- | --- |",
    "|  :---- | -----  |  ------: |",
  );
  await page.setViewportSize({ width: 740, height: 720 });
  await start(page, "混合", "Before\n\n" + authored + "\n\nAfter");
  const active = table(page);
  await active.getByRole("cell", { name: "mid-c", exact: true }).click();
  await active
    .getByRole("cell", { name: "top-b", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(active.getByRole("status")).toHaveText("已选 2 行 × 2 列");
  const group = active.getByRole("group", { name: "所选列对齐", exact: true });
  await expect(
    group.getByRole("button", { name: "所选列右对齐", exact: true }),
  ).toHaveAttribute("aria-pressed", "mixed");
  const center = group.getByRole("button", {
    name: "所选列居中对齐",
    exact: true,
  });
  await center.click();
  await expect(active).toHaveAttribute(
    "data-md-source-block",
    authored.replace(
      "|  :---- | -----  |  ------: |",
      "|  :---- | :-----:  |  :------: |",
    ),
  );
  await expect(center).toHaveAttribute("aria-pressed", "true");
  await expect(active.locator('[data-selected="true"]')).toHaveCount(4);
  await expect(active).toBeFocused();
  await active.press("Control+z");
  await expect(active).toHaveAttribute("data-md-source-block", authored);
  await expect(active.locator('[data-selected="true"]')).toHaveCount(4);
});

test("the main table toolbar uses the same selected columns as the palette", async ({
  page,
}) => {
  await start(page, "混合");
  const active = table(page);
  await active
    .getByRole("cell", { name: "end-c", exact: true })
    .click({ modifiers: ["Shift"] });
  const more = page.locator(".editor-toolbar .format-menu");
  await more.locator(":scope > summary").click();
  const tools = more.locator("details.table-tools");
  await tools.locator(":scope > summary").click();
  await tools.getByRole("button", { name: "居中对齐", exact: true }).click();
  await expect(active).toHaveAttribute(
    "data-md-source-block",
    tableText.replace("| --- | --- | --- |", "| --- | :---: | :---: |"),
  );
  await expect(active.locator('[data-selected="true"]')).toHaveCount(4);
  await execute(page, "默认对齐");
  await expect(active).toHaveAttribute("data-md-source-block", tableText);
  await expect(active.locator('[data-selected="true"]')).toHaveCount(4);
});

test("toolbar edits the omitted current column and keeps the cell focused", async ({
  page,
}) => {
  const short =
    "Before 中文🙂\n\n| A | B | C |\n| --- | --- | --- |\n| short |\n\nAfter";
  await start(page, "源码", short);
  await editor(page).press("Control+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await table(page).getByRole("row").nth(1).getByRole("cell").nth(2).click();
  const more = page
    .locator(".editor-toolbar details")
    .filter({ has: page.locator("summary", { hasText: "更多格式" }) });
  await more.locator(":scope > summary").click();
  const tools = more.locator("details.table-tools");
  await tools.locator(":scope > summary").click();
  await tools.getByRole("button", { name: "左移列", exact: true }).click();
  await expect(table(page).getByRole("textbox")).toBeFocused();
  await expect(table(page).getByRole("textbox")).toHaveAttribute(
    "data-column",
    "1",
  );
  expect(await source(page)).toBe(
    "Before 中文🙂\n\n| A | C | B |\n| --- | --- | --- |\n| short |  |  |\n\nAfter",
  );
});

for (const mode of ["源码", "混合"])
  test(`${mode} palette command precedes an immediately following undo`, async ({
    page,
  }) => {
    await start(page, mode);
    const dialog = await palette(page, "居中对齐");
    const option = dialog.getByRole("option", {
      name: "表格：居中对齐",
      exact: true,
    });
    await expect(option).toBeEnabled();
    await option.evaluate((element) => {
      (element as HTMLButtonElement).click();
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "z",
          code: "KeyZ",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(await source(page)).toBe(original);
    await editor(page).press("Control+Shift+z");
    await expect
      .poll(() => editor(page).locator(".cm-line").allTextContents())
      .toEqual(
        original
          .replace("| --- | --- | --- |", "| --- | :---: | --- |")
          .split("\n"),
      );
  });
