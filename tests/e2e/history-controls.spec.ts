import { expect, test, type Page } from "@playwright/test";

const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const historyButton = (page: Page, name: string) =>
  toolbar(page).getByRole("button", { name, exact: true });

for (const key of ["z", "Z"])
  test(`Shift+${key} redoes text and never falls back to undo`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill("中文重做😀");
    await editor(page).press(`ControlOrMeta+Shift+${key}`);
    await expect(editor(page)).toHaveText("中文重做😀");
    await expect(historyButton(page, "重做")).toBeDisabled();
    await editor(page).press("ControlOrMeta+z");
    await expect(historyButton(page, "重做")).toBeEnabled();
    await editor(page).press(`ControlOrMeta+Shift+${key}`);
    await expect(editor(page)).toHaveText("中文重做😀");
    await expect(historyButton(page, "重做")).toBeDisabled();
  });
async function rawSource(page: Page) {
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const copy = line.cloneNode(true) as HTMLElement;
          copy
            .querySelectorAll(".cm-placeholder")
            .forEach((node) => node.remove());
          return copy.textContent ?? "";
        })
        .join("\n"),
    );
}

for (const mode of ["源码", "混合"])
  test(`visible history controls restore formatting and the selected text in ${mode}`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill("中文 ABCD 😀");
    await editor(page).press("ControlOrMeta+a");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await editor(page).press("ControlOrMeta+b");
    await historyButton(page, "撤销").click();
    await expect(editor(page)).toBeFocused();
    await expect(historyButton(page, "重做")).toBeEnabled();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor(page)).toHaveText("中文 ABCD 😀");
    await historyButton(page, "重做").click();
    await expect(editor(page)).toBeFocused();
    await expect(editor(page)).toHaveText("**中文 ABCD 😀**");
    await expect(historyButton(page, "重做")).toBeDisabled();
    await historyButton(page, "撤销").click();
    await page.keyboard.insertText("替换");
    await expect(editor(page)).toHaveText("替换");
    await expect(historyButton(page, "重做")).toBeDisabled();
  });

test("history availability follows keyboard edits and discards an abandoned redo branch", async ({
  page,
}) => {
  await page.goto("/");
  await expect(historyButton(page, "撤销")).toBeDisabled();
  await expect(historyButton(page, "重做")).toBeDisabled();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("第一步");
  await expect(historyButton(page, "撤销")).toBeEnabled();
  await editor(page).press("ControlOrMeta+z");
  await expect(historyButton(page, "撤销")).toBeDisabled();
  await expect(historyButton(page, "重做")).toBeEnabled();
  await historyButton(page, "重做").click();
  await expect(editor(page)).toHaveText("第一步");
  await historyButton(page, "撤销").click();
  await page.keyboard.insertText("新分支");
  await expect(editor(page)).toHaveText("新分支");
  await expect(historyButton(page, "重做")).toBeDisabled();
});

test("cached tabs keep independent undo and redo availability", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("第一份");
  await editor(page).press("ControlOrMeta+n");
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(historyButton(page, "撤销")).toBeDisabled();
  await editor(page).fill("第二份");
  await historyButton(page, "撤销").click();
  await expect(historyButton(page, "撤销")).toBeDisabled();
  await expect(historyButton(page, "重做")).toBeEnabled();
  await page.getByRole("tab").nth(0).click();
  await expect(editor(page)).toHaveText("第一份");
  await expect(historyButton(page, "撤销")).toBeEnabled();
  await expect(historyButton(page, "重做")).toBeDisabled();
  await page.getByRole("tab").nth(1).click();
  await expect(historyButton(page, "撤销")).toBeDisabled();
  await historyButton(page, "重做").click();
  await expect(editor(page)).toHaveText("第二份");
});

test("history commands are searchable and follow current availability", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("面板撤销");
  for (const [query, name, expected] of [
    ["undo", "编辑：撤销", ""],
    ["重做", "编辑：重做", "面板撤销"],
  ] as const) {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "命令面板" });
    await dialog.getByRole("combobox").fill(query);
    const command = dialog.getByRole("option", { name, exact: true });
    await expect(command).toBeEnabled();
    await command.click();
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => rawSource(page)).toBe(expected);
  }
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "命令面板" });
  await dialog.getByRole("combobox").fill("重做");
  await expect(
    dialog.getByRole("option", { name: "编辑：重做", exact: true }),
  ).toBeDisabled();
});

test("narrow history menu executes once and returns to the document", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("窄屏撤销");
  const more = toolbar(page).locator(".format-menu > summary");
  for (const name of ["撤销", "重做"]) {
    await more.click();
    await expect(historyButton(page, name)).toBeEnabled();
    await historyButton(page, name).click();
    await expect(editor(page)).toBeFocused();
    await expect(toolbar(page).locator(".format-menu")).not.toHaveAttribute(
      "open",
    );
    await expect
      .poll(() => rawSource(page))
      .toBe(name === "撤销" ? "" : "窄屏撤销");
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await historyButton(page, "撤销").focus();
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(more).toBeFocused();
  await expect(
    toolbar(page).locator('[data-toolbar-index][tabindex="0"]'),
  ).toHaveCount(1);
});

test("toolbar history restores a preview cell and its input focus", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const source = "Before\n\n| A | B |\n| --- | --- |\n| one | two |\n\nAfter";
  await editor(page).fill(source);
  await editor(page).press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page
    .locator(".editor-document-host:not([hidden])")
    .getByRole("cell", { name: "two", exact: true })
    .click();
  const input = page.locator(
    ".editor-document-host:not([hidden]) .cm-md-cell-input",
  );
  await input.fill("中文😀");
  await historyButton(page, "撤销").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("two");
  await historyButton(page, "重做").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("中文😀");
  await input.press("End");
  await page.keyboard.insertText("Q");
  await expect(input).toHaveValue("中文😀Q");
  await input.press("Escape");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => rawSource(page))
    .toBe(source.replace("two", "中文😀Q"));
});

test("toolbar arrow navigation skips unavailable history and returns with Escape", async ({
  page,
}) => {
  await page.goto("/");
  const outline = toolbar(page).getByRole("button", {
    name: "大纲",
    exact: true,
  });
  await outline.focus();
  await outline.press("Home");
  await expect(outline).toBeFocused();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("键盘历史");
  await outline.focus();
  await outline.press("Home");
  await expect(historyButton(page, "撤销")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(outline).toBeFocused();
  await outline.press("Home");
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await outline.focus();
  await outline.press("Home");
  await expect(historyButton(page, "重做")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect(
    toolbar(page).locator('[data-toolbar-index][tabindex="0"]'),
  ).toHaveCount(1);
});
