import { expect, test, type Page } from "@playwright/test";

const source =
  '前文\n\n> ~~~json\n> {\n> "name": "中文"\n> }\n> ~~~\n\n    plain()\n\n尾文';
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const summary = (page: Page) => toolbar(page).locator(".code-tools > summary");
const panel = (page: Page) =>
  toolbar(page).getByRole("group", { name: "代码工具" });
const action = (page: Page, name: string) =>
  panel(page).getByRole("button", { name, exact: true });

async function start(page: Page, mode = "源码") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(source);
  await editor(page).press("ControlOrMeta+Home");
  if (mode !== "源码")
    await page.getByRole("radio", { name: mode, exact: true }).click();
}

async function pointAt(page: Page, text: string) {
  await editor(page).locator(".cm-line").filter({ hasText: text }).click();
  await editor(page).press("End");
}

test("code tools follow the caret and select the current code using the toolbar keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await start(page, "混合");
  await expect(summary(page)).toBeHidden();
  await pointAt(page, '"name"');
  await expect(summary(page)).toBeVisible();
  await editor(page).press("F10");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(summary(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(action(page, "选择代码正文")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(panel(page)).toBeHidden();
  const selected = await editor(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
    return clipboardData.getData("text/plain");
  });
  expect(selected).toBe('{\n"name": "中文"\n}');
  await pointAt(page, "尾文");
  await expect(summary(page)).toBeHidden();
  await editor(page).press("F10");
  await expect(
    toolbar(page).locator('[data-toolbar-index][tabindex="0"]'),
  ).toBeFocused();
});

test("copy and auto indent act on the current quoted code from the toolbar", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (text: string) => {
          document.body.dataset.codeClipboard = text;
          return Promise.resolve();
        },
      },
    });
  });
  await start(page);
  await pointAt(page, '"name"');
  await summary(page).click();
  await action(page, "复制代码块内容").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-code-clipboard",
    '{\n"name": "中文"\n}',
  );
  await expect(editor(page)).toBeFocused();
  await summary(page).click();
  await action(page, "自动缩进代码").click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    source.replace('> "name"', '>   "name"').split("\n"),
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(source.split("\n"));
});

test("code tools offer language editing for fences and manual indentation for indented code", async ({
  page,
}) => {
  await start(page);
  await pointAt(page, '"name"');
  await summary(page).click();
  await action(page, "设置代码块语言…").click();
  const dialog = page.getByRole("dialog", {
    name: "设置代码块语言",
    exact: true,
  });
  const language = dialog.getByRole("textbox", { name: "代码语言和附加信息" });
  await expect(language).toHaveValue("json");
  await language.fill("text");
  await language.press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    source.replace("~~~json", "~~~text").split("\n"),
  );
  await pointAt(page, "plain()");
  await summary(page).click();
  await expect(action(page, "自动缩进代码")).toBeDisabled();
  await expect(action(page, "设置代码块语言…")).toBeDisabled();
  await action(page, "增加代码缩进").click();
  await expect(editor(page)).toBeFocused();
  await expect(
    editor(page).locator(".cm-line").filter({ hasText: "plain()" }),
  ).toHaveText(/^ {4}[ \t]+plain\(\)$/u);
});

test("the Edit menu exposes code body selection alongside other selection commands", async ({
  page,
}) => {
  await start(page);
  const edit = page.locator(".edit-menu > summary");
  const selectBody = page
    .getByRole("group", { name: "编辑菜单" })
    .getByRole("region", { name: "选区", exact: true })
    .getByRole("button", { name: "选择代码正文", exact: true });
  await edit.click();
  await expect(selectBody).toBeDisabled();
  await page.keyboard.press("Escape");
  await pointAt(page, "plain()");
  await expect(summary(page)).toBeVisible();
  await edit.click();
  await selectBody.click();
  await expect(editor(page)).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("plain()");
});

for (const position of ["top", "bottom"]) {
  test(`the ${position} code menu fits a narrow editor and yields to More Formats`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 320, height: 520 });
    await page.addInitScript((toolbarPosition) => {
      localStorage.setItem(
        "mdeditor.settings.v2",
        JSON.stringify({ toolbarPosition }),
      );
    }, position);
    await start(page);
    await pointAt(page, '"name"');
    await expect(summary(page)).toBeVisible();
    await summary(page).press("ArrowDown");
    await expect(action(page, "选择代码正文")).toBeFocused();
    await expect
      .poll(() =>
        panel(page).evaluate((element, atBottom) => {
          const bounds = element.getBoundingClientRect();
          const workspace = element
            .closest(".workspace")!
            .getBoundingClientRect();
          const anchor = element.parentElement!.getBoundingClientRect();
          return (
            bounds.left >= workspace.left &&
            bounds.right <= workspace.right &&
            bounds.top >= workspace.top &&
            bounds.bottom <= workspace.bottom &&
            (atBottom
              ? bounds.bottom < anchor.top
              : bounds.top > anchor.bottom) &&
            element.scrollWidth <= element.clientWidth
          );
        }, position === "bottom"),
      )
      .toBe(true);
    await page.screenshot({
      path: info.outputPath(`code-tools-${position}.png`),
    });
    await page.keyboard.press("Escape");
    await expect(summary(page)).toBeFocused();
    const more = toolbar(page).locator(".format-menu > summary");
    await more.click();
    await expect(
      toolbar(page).getByRole("group", { name: "更多格式命令" }),
    ).toBeVisible();
    await summary(page).click();
    await expect(
      toolbar(page).getByRole("group", { name: "更多格式命令" }),
    ).toBeHidden();
  });
}
