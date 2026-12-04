import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const collected: string[] = [];
  errors.set(page, collected);
  page.on("pageerror", (error) => collected.push(String(error)));
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));
async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
}
async function find(page: Page, text: string) {
  await editor(page).press("ControlOrMeta+f");
  const input = page.getByRole("textbox", { name: "查找", exact: true });
  await input.fill(text);
  await input.press("Enter");
  await input.press("Escape");
  await expect(editor(page)).toBeFocused();
}
async function source(page: Page) {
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
for (const [prefix, label] of [
  ["", "root"],
  ["> ", "quote"],
  ["- ", "list"],
  ["> - ", "nested"],
] as const) {
  const continuation = prefix.replace("- ", "  ");
  const text =
    "Before 中文🙂\n\n" +
    prefix +
    "| header-one | header-two |\n" +
    continuation +
    "| --- | --- |\n" +
    continuation +
    "| body-one | body-two |\n\nAfter";
  test(`source ${label} ${JSON.stringify(prefix)} table navigates real cells and skips container marks`, async ({
    page,
  }) => {
    await start(page, text);
    await find(page, "header-one");
    await editor(page).press("ArrowLeft");
    await editor(page).press("Shift+Tab");
    await editor(page).press("!");
    expect(await source(page)).toBe(text.replace("header-one", "!header-one"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await find(page, "header-two");
    await editor(page).press("ArrowRight");
    await editor(page).press("Tab");
    await editor(page).press("!");
    expect(await source(page)).toBe(text.replace("body-one", "!body-one"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
  test(`source ${label} ${JSON.stringify(prefix)} table appends exactly two cells with reversible input`, async ({
    page,
  }, info) => {
    await start(page, text);
    await find(page, "body-two");
    await editor(page).press("ArrowRight");
    await editor(page).press("Tab");
    await page.keyboard.insertText("新增🙂");
    const empty = text.replace(
      "| body-one | body-two |",
      "| body-one | body-two |\n" + continuation + "|  |  |",
    );
    const changed = empty.replace(
      continuation + "|  |  |",
      continuation + "| 新增🙂 |  |",
    );
    await expect(editor(page)).toBeFocused();
    await page.screenshot({ path: info.outputPath("source-table.png") });
    expect(await source(page)).toBe(changed);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(empty);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(empty);
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(changed);
  });
}
