import { expect, test, type Page } from "@playwright/test";

const original = "中文段落\n\n后文";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

async function start(page: Page, mode: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}

async function openTable(page: Page, command = false) {
  if (command) {
    await page.keyboard.press("ControlOrMeta+Shift+p");
    const search = page.getByRole("combobox", { name: "搜索命令" });
    await search.fill("格式：表格");
    await search.press("Enter");
  } else {
    await page.getByRole("button", { name: "插入表格", exact: true }).click();
  }
  const dialog = page.getByRole("dialog", { name: "插入表格" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).focus();
  await editor(page).press("ControlOrMeta+a");
  return editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
    return data.getData("text/plain");
  });
}

const inserted =
  "中文段落\n\n| 列 1 | 列 2 | 列 3 | 列 4 |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  |  |  |  |\n\n后文";

for (const mode of ["源码", "混合"])
  for (const width of [320, 1280])
    test(`table dialog starts at its selected column count and supports keyboard insertion in ${mode} at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await start(page, mode);
      const dialog = await openTable(page, width === 320);
      const columns = dialog.getByRole("spinbutton", { name: "表格列数" });
      const rows = dialog.getByRole("spinbutton", { name: "表格数据行数" });
      await expect(columns).toBeFocused();
      await page.keyboard.insertText("4");
      await expect(columns).toHaveValue("4");
      await columns.press("Tab");
      await expect(rows).toBeFocused();
      await rows.press("ControlOrMeta+a");
      await page.keyboard.insertText("2");
      await rows.press("Enter");
      await expect(dialog).toHaveCount(0);
      await expect(editor(page)).toBeFocused();
      await page.keyboard.insertText("中文🙂");
      await page.keyboard.press("Tab");
      await page.keyboard.insertText("第二列");
      expect(await source(page)).toBe(
        inserted.replace("|  |  |  |  |", "| 中文🙂 | 第二列 |  |  |"),
      );
      for (let n = 0; n < 3; n++) await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
    });

for (const scenario of [
  { columns: "0", rows: "2", invalidColumns: true, invalidRows: false },
  { columns: "3", rows: "0", invalidColumns: false, invalidRows: true },
  { columns: "1.5", rows: "101", invalidColumns: true, invalidRows: true },
  { columns: "", rows: "", invalidColumns: true, invalidRows: true },
])
  test(`invalid table size ${scenario.columns || "empty"} by ${scenario.rows || "empty"} identifies and focuses the first invalid field`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 900 });
    await start(page, "源码");
    const dialog = await openTable(page, true);
    const columns = dialog.getByRole("spinbutton", { name: "表格列数" });
    const rows = dialog.getByRole("spinbutton", { name: "表格数据行数" });
    await columns.fill(scenario.columns);
    await rows.fill(scenario.rows);
    await dialog.getByRole("button", { name: "插入表格", exact: true }).click();
    await expect(scenario.invalidColumns ? columns : rows).toBeFocused();
    await expect(columns).toHaveAttribute(
      "aria-invalid",
      String(scenario.invalidColumns),
    );
    await expect(rows).toHaveAttribute(
      "aria-invalid",
      String(scenario.invalidRows),
    );
    await expect(
      scenario.invalidColumns ? columns : rows,
    ).toHaveAccessibleDescription(/请输入 1–20 列、1–100 行的整数/u);
    await columns.fill("4");
    await expect(columns).toHaveAttribute("aria-invalid", "false");
    if (scenario.invalidRows) {
      await expect(rows).toHaveAttribute("aria-invalid", "true");
      await expect(dialog.getByRole("alert")).toContainText("1–20 列");
    }
    await rows.fill("2");
    await expect(rows).toHaveAttribute("aria-invalid", "false");
    await expect(dialog.getByRole("alert")).toBeEmpty();
    await rows.press("Enter");
    await expect(dialog).toHaveCount(0);
    expect(await source(page)).toBe(inserted);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });

for (const mode of ["源码", "混合"]) {
  test(`cancelling an invalid table dialog restores the ${mode} selection without an edit`, async ({
    page,
  }) => {
    await start(page, mode);
    await editor(page).focus();
    await editor(page).press("ControlOrMeta+Home");
    await editor(page).press("Shift+ArrowRight");
    await editor(page).press("Shift+ArrowRight");
    const dialog = await openTable(page);
    await dialog.getByRole("spinbutton", { name: "表格列数" }).fill("0");
    await dialog.getByRole("button", { name: "插入表格", exact: true }).click();
    await dialog.press("Escape");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("替换");
    expect(await source(page)).toBe("替换段落\n\n后文");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });

  test(`link validation identifies its text and address fields separately in ${mode}`, async ({
    page,
  }) => {
    await start(page, mode);
    await editor(page).focus();
    await editor(page).press("ControlOrMeta+Home");
    await editor(page).press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog", { name: "插入链接" });
    const label = dialog.getByRole("textbox", { name: "链接文字" });
    const address = dialog.getByRole("textbox", { name: "链接地址" });
    await label.fill("");
    await address.fill("javascript:alert(1)");
    await dialog.getByRole("button", { name: "插入链接", exact: true }).click();
    await expect(label).toBeFocused();
    await expect(label).toHaveAttribute("aria-invalid", "true");
    await expect(address).toHaveAttribute("aria-invalid", "false");
    await expect(label).toHaveAccessibleDescription(/请输入链接文字/u);
    await label.fill("资料");
    await label.press("Enter");
    await expect(address).toBeFocused();
    await expect(label).toHaveAttribute("aria-invalid", "false");
    await expect(address).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByRole("alert")).not.toBeEmpty();
    await address.fill("#目标");
    await expect(address).toHaveAttribute("aria-invalid", "false");
    await address.press("Enter");
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe("[资料](#目标)" + original);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });
}
