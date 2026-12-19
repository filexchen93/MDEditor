import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const groups = (page: Page) =>
  page.getByRole("group", { name: "Markdown 表格" });
const failures = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  failures.set(page, errors);
  page.on("pageerror", (error) => errors.push(String(error)));
});
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus)
    await page.screenshot({ path: info.outputPath("failure.png") });
  expect(failures.get(page)).toEqual([]);
});
function fixture(rows: number, prefix = "") {
  const continuation = prefix.replace("- ", "  ");
  return (
    "Before 中文🙂\n\n" +
    [
      prefix + "| H | N | C |",
      continuation + "| --- | --- | --- |",
      ...Array.from(
        { length: rows },
        (_, i) => `${continuation}| r${i + 1} | v${i + 1} | c${i + 1} |`,
      ),
    ].join("\n") +
    "\n\nAfter"
  );
}
async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
}
async function canonical(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return editor(page).evaluate((element) => {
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
}

for (const [rows, prefix] of [
  [60, ""],
  [1000, ""],
  [120, "> "],
  [120, "> - "],
] as const)
  test(`${rows} row ${prefix || "root"} table previews completely and edits first, middle and last cells`, async ({
    page,
  }, info) => {
    const original = fixture(rows, prefix);
    await start(page, original);
    const table = groups(page);
    await expect(table).toHaveCount(1);
    await expect(table.locator("tbody tr")).toHaveCount(rows);
    const owned = (await table.getAttribute("data-md-source-block"))!;
    expect(owned).toContain(`r${rows}`);
    for (const row of [1, Math.ceil(rows / 2), rows]) {
      await table.locator(`td[data-row="${row}"][data-column="1"]`).click();
      const input = table.getByRole("textbox");
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(`v${row}`);
      await input.fill("修改🙂");
      await expect(table).toHaveAttribute(
        "data-md-source-block",
        owned.replace(`| v${row} |`, "| 修改🙂 |"),
      );
      await page.keyboard.press("ControlOrMeta+z");
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(`v${row}`);
      await expect(input).toHaveAttribute("data-row", String(row));
      await expect(input).toBeInViewport({ ratio: 1 });
      await expect(table).toHaveAttribute("data-md-source-block", owned);
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expect(input).toHaveValue("修改🙂");
      await page.keyboard.press("ControlOrMeta+z");
      await expect(input).toHaveValue(`v${row}`);
    }
    await page.screenshot({ path: info.outputPath("last-row-restored.png") });
    await editor(page).press("ControlOrMeta+End");
    const after = editor(page)
      .locator(".cm-line")
      .filter({ hasText: /^After$/u });
    await expect(after).toBeInViewport({ ratio: 1 });
    await expect(table).toHaveCount(1);
    const gap =
      (await after.boundingBox())!.y -
      ((await table.boundingBox())!.y + (await table.boundingBox())!.height);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(80);
    await page.screenshot({ path: info.outputPath("table-ending.png") });
    expect(await canonical(page)).toBe(original);
    await editor(page).press("ControlOrMeta+Home");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await expect(groups(page)).toHaveCount(1);
    await expect(groups(page).locator("tbody tr")).toHaveCount(rows);
  });

for (const rectangle of [false, true])
  test(`offscreen long table restores visible ${rectangle ? "row selection" : "cell"} after undo from another table`, async ({
    page,
  }, info) => {
    const original =
      fixture(180) +
      "\n\n" +
      "Gap\n\n".repeat(80) +
      "| Later | R | C |\n| --- | --- | --- |\n" +
      Array.from(
        { length: 120 },
        (_, i) => `| destination${i + 1} | b${i + 1} | d${i + 1} |`,
      ).join("\n") +
      "\n\nEnd";
    await start(page, original);
    const first = groups(page).filter({
      has: page.getByRole("columnheader", { name: "H", exact: true }),
    });
    const last = groups(page).filter({
      has: page.getByRole("columnheader", { name: "Later", exact: true }),
    });
    await expect(first).toHaveCount(1);
    await first.locator('td[data-row="90"][data-column="1"]').click();
    if (rectangle) {
      await page.keyboard.press("ControlOrMeta+l");
      await first.getByRole("button", { name: "清空所选单元格" }).click();
    } else await first.getByRole("textbox").fill("修改🙂");
    await editor(page).press("ControlOrMeta+End");
    await last.getByRole("cell", { name: "destination1", exact: true }).click();
    await expect(last.getByRole("textbox")).toBeFocused();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(
      first.locator('td[data-row="90"][data-column="1"]'),
    ).toBeInViewport({ ratio: 1 });
    if (rectangle) {
      await expect(first).toBeFocused();
      await expect(first.getByRole("status")).toHaveText("已选 1 行 × 3 列");
      const copy = await first.evaluate((element) => {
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
      expect(copy).toBe("r90\tv90\tc90");
    } else {
      await expect(first.getByRole("textbox")).toBeFocused();
      await expect(first.getByRole("textbox")).toHaveValue("v90");
    }
    await page.screenshot({ path: info.outputPath("offscreen-undo.png") });
    expect(await canonical(page)).toBe(original);
  });
