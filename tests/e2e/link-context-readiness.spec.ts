import { expect, test, type Page } from "@playwright/test";
const word = "目标编辑🙂";
const prelude = "前段正文 English 中文\n\n".repeat(300);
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
  await editor(page).press("ControlOrMeta+End");
}
async function find(page: Page, text: string) {
  await editor(page).press("ControlOrMeta+f");
  const input = page.getByRole("textbox", { name: "查找", exact: true });
  await input.fill(text);
  await input.press("Enter");
  await input.press("Escape");
}
async function source(page: Page) {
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

test("clicking a hybrid link offers an edit button without taking the caret", async ({
  page,
}) => {
  const label = "说明资料";
  const original = `前文 [**${label}**](old.md "标题") 后文`;
  await start(page, original);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const link = editor(page)
    .locator(".cm-md-link")
    .filter({ hasText: label })
    .first();
  const edit = page.getByRole("button", { name: "编辑链接…", exact: true });
  const dialog = page.getByRole("dialog", { name: "编辑链接", exact: true });
  const address = dialog.getByRole("textbox", { name: "链接地址" });
  await link.click();
  await expect(edit).toBeVisible();
  await expect(editor(page)).toBeFocused();
  await expect(dialog).toHaveCount(0);
  await edit.click();
  await expect(address).toBeFocused();
  await expect(address).toHaveValue("old.md");
  await address.fill("discard.md");
  await address.press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect(edit).toHaveCount(0);

  await link.click();
  await edit.click();
  await expect(address).toHaveValue("old.md");
  await expect(dialog.getByRole("textbox", { name: "链接文字" })).toHaveValue(
    label,
  );
  await address.fill("new.md#章节");
  await address.press("Enter");
  await expect(editor(page)).toBeFocused();
  expect(await source(page)).toBe(original.replace("old.md", "new.md#章节"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(original);
});

test("the hybrid link edit button dismisses on escape, selection and navigation", async ({
  page,
}) => {
  const original = "[定位到章节](#target)\n\n普通正文\n\n# Target";
  await start(page, original);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const link = editor(page)
    .locator(".cm-md-link")
    .filter({ hasText: "定位到章节" })
    .first();
  const edit = page.getByRole("button", { name: "编辑链接…", exact: true });
  await link.click();
  await expect(edit).toBeVisible();
  await editor(page).press("Escape");
  await expect(edit).toHaveCount(0);
  await link.click();
  await expect(edit).toBeVisible();
  await editor(page).press("Shift+ArrowRight");
  await expect(edit).toHaveCount(0);
  await editor(page).getByText("普通正文", { exact: true }).click();
  await expect(edit).toHaveCount(0);
  await link.click({ modifiers: ["ControlOrMeta"] });
  await expect(editor(page).locator(".cm-activeLine")).toContainText("Target");
  await expect(edit).toHaveCount(0);
  expect(await source(page)).toBe(original);
});

for (const mode of ["源码", "混合", "双栏"]) {
  test(`whole interleaved heading in ${mode} keeps every container outside its link`, async ({
    page,
  }) => {
    const text = prelude + "> - > ## **" + word + "** ##";
    await start(page, text);
    await editor(page).press("Home");
    await editor(page).press("Shift+End");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await editor(page).press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog", { name: "插入链接", exact: true });
    await expect(dialog.getByRole("textbox", { name: "链接文字" })).toHaveValue(
      word,
    );
    await dialog.getByRole("textbox", { name: "链接地址" }).fill("new.md");
    await dialog.getByRole("button", { name: "插入链接", exact: true }).click();
    expect(await source(page)).toBe(
      text.replace("**" + word + "**", "[**" + word + "**](new.md)"),
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
  test(`rich link editing in ${mode} shows visible text and preserves raw formatting and history`, async ({
    page,
  }, info) => {
    const text = prelude + "> - [**" + word + '**](old.md "说明")';
    await start(page, text);
    await find(page, word);
    await editor(page).press("ArrowRight");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await editor(page).press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog", { name: "编辑链接", exact: true });
    await expect(dialog.getByRole("textbox", { name: "链接文字" })).toHaveValue(
      word,
    );
    await expect(dialog.getByRole("textbox", { name: "链接地址" })).toHaveValue(
      "old.md",
    );
    await dialog.getByRole("textbox", { name: "链接文字" }).fill("取消的草稿");
    await page.keyboard.press("Escape");
    await expect(editor(page)).toBeFocused();
    await editor(page).press("ControlOrMeta+k");
    await expect(dialog.getByRole("textbox", { name: "链接文字" })).toHaveValue(
      word,
    );
    await dialog.getByRole("textbox", { name: "链接地址" }).fill("new.md#目标");
    await dialog.getByRole("button", { name: "应用修改", exact: true }).click();
    await expect(editor(page)).toBeFocused();
    await page.screenshot({ path: info.outputPath("rich-link.png") });
    const changed = text.replace("old.md", "new.md#目标");
    expect(await source(page)).toBe(changed);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(changed);
  });
  test(`reference link editing in ${mode} leaves shared uses and rich text intact`, async ({
    page,
  }) => {
    const text =
      prelude + "[**" + word + '**][ref] [其他][ref]\n\n[ref]: old.md "说明"';
    await start(page, text);
    await find(page, word);
    await editor(page).press("ArrowRight");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await editor(page).press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog", { name: "编辑链接", exact: true });
    await expect(dialog.getByRole("textbox", { name: "链接文字" })).toHaveValue(
      word,
    );
    await dialog.getByRole("textbox", { name: "链接地址" }).fill("new.md");
    await dialog.getByRole("button", { name: "应用修改", exact: true }).click();
    const changed = text.replace(
      "[**" + word + "**][ref]",
      "[**" + word + '**](new.md "说明")',
    );
    expect(await source(page)).toBe(changed);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
  for (const fenced of [false, true])
    test(`literal ${fenced ? "fenced" : "inline"} code in ${mode} never opens a link dialog`, async ({
      page,
    }) => {
      const text =
        prelude + (fenced ? "```js\n" + word + "\n```" : "`" + word + "`");
      await start(page, text);
      await find(page, word);
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await editor(page).press("ControlOrMeta+k");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await source(page)).toBe(text);
    });
}
