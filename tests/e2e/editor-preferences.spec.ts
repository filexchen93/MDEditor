import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function themeClasses(page: Page) {
  await editor(page).evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  return editor(page).evaluate((element) =>
    [...element.closest(".cm-editor")!.classList]
      .filter((name) => name !== "cm-focused")
      .sort()
      .join(" "),
  );
}
async function setup(page: Page) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("Alpha\n\nTail");
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 5; i++) await editor(page).press("Shift+ArrowRight");
  const original = await themeClasses(page);
  await page.locator("details.file-menu > summary").click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await editor(page).fill("Second");
  return original;
}
test("switching cached documents retains editor theme, selection and undo when settings are unchanged", async ({
  page,
}) => {
  const original = await setup(page);
  const tabs = page.locator('.document-tabs [role="tab"]');
  for (let i = 0; i < 4; i++) {
    await tabs.nth(0).click();
    await expect(editor(page)).toContainText("Alpha");
    expect(await themeClasses(page)).toBe(original);
    await tabs.nth(1).click();
    await expect(editor(page)).toContainText("Second");
  }
  await tabs.nth(0).click();
  await editor(page).focus();
  const selected = await editor(page).evaluate((element) => {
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
  expect(selected).toBe("Alpha");
  await page.keyboard.insertText("中文🙂");
  await expect(editor(page)).toHaveText("中文🙂Tail");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page)).toHaveText("AlphaTail");
});
test("cached documents apply changed font and wrapping once, then retain the new configuration", async ({
  page,
}) => {
  await setup(page);
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await page.getByRole("slider", { name: "字号" }).fill("20");
  await page.getByRole("checkbox", { name: "自动换行", exact: true }).check();
  await page.getByText("设置", { exact: true }).click();
  const tabs = page.locator('.document-tabs [role="tab"]');
  await tabs.nth(0).click();
  await expect(editor(page).locator("..")).toHaveCSS("font-size", "20px");
  await expect(editor(page)).toHaveClass(/cm-lineWrapping/u);
  const changed = await themeClasses(page);
  await tabs.nth(1).click();
  await tabs.nth(0).click();
  expect(await themeClasses(page)).toBe(changed);
  await expect(editor(page)).toContainText("Alpha");
});
