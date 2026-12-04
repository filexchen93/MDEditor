import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const menu = (page: Page) => page.getByRole("menu", { name: "代码块操作" });
const copy = (page: Page) =>
  menu(page).getByRole("menuitem", { name: "复制代码块内容", exact: true });
const original =
  "开头\n\n```js\nfirst();\n```\n\n> ~~~~python\n> 中文 = 1\n>\n> print(中文)\n> ~~~~\n\n末尾";

async function start(page: Page, text = original) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (value: string) => {
          document.body.dataset.codeClipboard = value;
          return Promise.resolve();
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
}

const pointAtCode = (page: Page) =>
  editor(page).locator(".cm-line").filter({ hasText: "print(中文)" });

for (const mode of ["源码", "混合"]) {
  test(`code context actions copy the pointed fenced body in ${mode}`, async ({
    page,
  }, info) => {
    await start(page);
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await pointAtCode(page).click({ button: "right" });
    await expect(copy(page)).toBeFocused();
    await page.screenshot({ path: info.outputPath("code-context-menu.png") });
    await copy(page).click();
    await expect(page.locator("body")).toHaveAttribute(
      "data-code-clipboard",
      "中文 = 1\n\nprint(中文)",
    );
    await expect(editor(page)).toBeFocused();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor(page).locator(".cm-line")).toHaveText(
      original.split("\n"),
    );
  });
}

test("code context actions change the pointed fence language and undo independently", async ({
  page,
}) => {
  await start(page);
  await pointAtCode(page).click({ button: "right" });
  await menu(page)
    .getByRole("menuitem", { name: "设置代码块语言…", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "设置代码块语言",
    exact: true,
  });
  const input = dialog.getByRole("textbox", { name: "代码语言和附加信息" });
  await expect(input).toHaveValue("python");
  await input.fill("text linenos");
  await input.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.replace("~~~~python", "~~~~text linenos").split("\n"),
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("code context actions use the same indented code in the keyboard menu and command palette", async ({
  page,
}) => {
  const text = "前言\n\n    alpha\n\n      beta\n\n后记";
  await start(page, text);
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("End");
  await editor(page).press("Shift+F10");
  await expect(copy(page)).toBeFocused();
  await expect(
    menu(page).getByRole("menuitem", { name: "设置代码块语言…" }),
  ).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute(
    "data-code-clipboard",
    "alpha\n\n  beta",
  );
  await page.locator("body").evaluate((body) => {
    delete body.dataset.codeClipboard;
  });
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette
    .getByRole("combobox", { name: "搜索命令" })
    .fill("复制代码正文");
  await palette
    .getByRole("option", { name: "编辑：复制代码块内容", exact: true })
    .click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-code-clipboard",
    "alpha\n\n  beta",
  );
  await expect(editor(page)).toBeFocused();

  const edit = page.locator(".titlebar summary").filter({ hasText: /^编辑$/u });
  const copyFromEdit = page
    .getByRole("group", { name: "编辑菜单" })
    .getByRole("button", { name: "复制代码块内容", exact: true });
  await page.locator("body").evaluate((body) => {
    delete body.dataset.codeClipboard;
  });
  await edit.click();
  await copyFromEdit.click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-code-clipboard",
    "alpha\n\n  beta",
  );
  await editor(page).press("ControlOrMeta+Home");
  await edit.click();
  await expect(copyFromEdit).toBeDisabled();
});
