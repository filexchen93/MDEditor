import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const lines = (page: Page) => editor(page).locator(".cm-line");

async function configure(page: Page, language: string, typed = false) {
  const settings = page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u });
  await settings.click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await page
    .getByRole("combobox", { name: "默认代码块语言", exact: true })
    .selectOption(language);
  await page
    .getByRole("checkbox", { name: "手写围栏回车时应用默认语言", exact: true })
    .setChecked(typed);
  await settings.click();
}

async function useSource(page: Page, text: string) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+End");
}

test("the configured language is applied by both toolbar and shortcut while preserving the body selection", async ({
  page,
}) => {
  await page.goto("/");
  await configure(page, "python");
  await useSource(page, "值 = 1");
  await editor(page).press("ControlOrMeta+a");
  await page
    .locator('.editor-toolbar [data-format-command="codeBlock"]')
    .first()
    .click();
  await expect(lines(page)).toHaveText(["```python", "值 = 1", "```"]);
  expect(
    await editor(page).evaluate((node) =>
      node.ownerDocument.getSelection()?.toString(),
    ),
  ).toBe("值 = 1");
  await editor(page).press("ControlOrMeta+z");
  await expect(lines(page)).toHaveText(["值 = 1"]);
  await configure(page, "last-used");
  await editor(page).press("ControlOrMeta+Shift+k");
  await expect(lines(page)).toHaveText(["```python", "值 = 1", "```"]);
  await editor(page).press("ControlOrMeta+Shift+k");
  await expect(lines(page)).toHaveText(["值 = 1"]);
});

test("handwritten fences use the optional default on Enter and keep an explicit language", async ({
  page,
}) => {
  await page.goto("/");
  await configure(page, "python");
  await useSource(page, "```");
  await editor(page).press("Enter");
  await expect(lines(page)).toHaveText(["```", ""]);

  await configure(page, "python", true);
  await useSource(page, "> - ~~~");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).evaluate((node) =>
    node.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        isComposing: true,
        keyCode: 229,
      }),
    ),
  );
  await editor(page).press("Enter");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(lines(page)).toHaveText(["> - ~~~python", ">   "]);
  await editor(page).press("ControlOrMeta+z");
  await expect(lines(page)).toHaveText(["> - ~~~"]);
  await useSource(page, '```typescript title="示例"');
  await editor(page).press("Enter");
  await expect(lines(page)).toHaveText(['```typescript title="示例"', ""]);
  const settings = page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u });
  await settings.click();
  await expect(
    page.getByRole("option", { name: "上次使用（typescript）", exact: true }),
  ).toHaveCount(1);
});

test("the last chosen language survives reload and never copies authored metadata", async ({
  page,
}) => {
  await page.goto("/");
  await configure(page, "last-used");
  await useSource(page, "```\nSELECT 1;\n```");
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("设置语言");
  await page
    .getByRole("option", { name: "代码块：设置语言", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "设置代码块语言" });
  await dialog
    .getByRole("textbox", { name: "代码语言和附加信息" })
    .fill('SQL title="只属于此处"');
  await dialog.getByRole("button", { name: "应用语言" }).click();
  await expect(lines(page)).toHaveText([
    '```SQL title="只属于此处"',
    "SELECT 1;",
    "```",
  ]);

  await page.reload();
  await useSource(page, "SELECT 2;");
  await editor(page).press("ControlOrMeta+Shift+k");
  await expect(lines(page)).toHaveText(["```sql", "SELECT 2;", "```"]);
});
