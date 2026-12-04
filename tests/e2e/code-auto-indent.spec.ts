import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const indentItem = (page: Page) =>
  page
    .getByRole("menu")
    .getByRole("menuitem", { name: "自动缩进代码", exact: true });

async function start(page: Page, source: string, mode = "源码") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(source);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}

const original =
  '开头\n\n~~~js\nfunction a() {\nfirst();\nsecond();\n}\n~~~\n\n> ~~~~json\n> {\n> "name": "中文"\n> }\n> ~~~~\n\n尾段';

for (const mode of ["源码", "混合"]) {
  test(`auto indentation from the pointed block in ${mode} keeps the outer Markdown and undo`, async ({
    page,
  }, info) => {
    await start(page, original, mode);
    await editor(page)
      .locator(".cm-line")
      .filter({ hasText: '"name"' })
      .click({ button: "right" });
    await expect(indentItem(page)).toBeEnabled();
    await page.screenshot({
      path: info.outputPath("auto-indent-context-menu.png"),
    });
    await indentItem(page).click();
    await expect(editor(page)).toBeFocused();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor(page).locator(".cm-line")).toHaveText(
      original.replace('> "name"', '>   "name"').split("\n"),
    );
    await editor(page).press("ControlOrMeta+z");
    await expect(editor(page).locator(".cm-line")).toHaveText(
      original.split("\n"),
    );
  });
}

test("auto indentation from the keyboard menu limits edits to the selected lines", async ({
  page,
}) => {
  await start(page, original);
  const first = editor(page)
    .locator(".cm-line")
    .filter({ hasText: "first();" });
  await first.click();
  await editor(page).press("End");
  await editor(page).press("Shift+Home");
  await editor(page).press("Shift+F10");
  await indentItem(page).click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.replace("\nfirst();", "\n  first();").split("\n"),
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("auto indentation is available from the palette and Edit menu for supported fences", async ({
  page,
}) => {
  const text = original + "\n\n~~~text\n  no language rules\n~~~";
  await start(page, text);
  await editor(page)
    .locator(".cm-line")
    .filter({ hasText: "first();" })
    .click();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette
    .getByRole("combobox", { name: "搜索命令" })
    .fill("整理代码缩进");
  await palette
    .getByRole("option", { name: "编辑：自动缩进代码", exact: true })
    .click();
  const formatted = text.replace(
    "\nfirst();\nsecond();",
    "\n  first();\n  second();",
  );
  await expect(editor(page).locator(".cm-line")).toHaveText(
    formatted.split("\n"),
  );
  const edit = page.locator(".titlebar summary").filter({ hasText: /^编辑$/u });
  const indent = page
    .getByRole("group", { name: "编辑菜单" })
    .getByRole("button", { name: "自动缩进代码", exact: true });
  await edit.click();
  await indent.click();
  await expect(page.locator(".document-notice")).toContainText(
    "代码缩进已符合当前规则",
  );
  await editor(page)
    .locator(".cm-line")
    .filter({ hasText: "no language rules" })
    .click();
  await edit.click();
  await expect(indent).toBeDisabled();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    formatted.split("\n"),
  );
});

async function openIndentPreference(page: Page) {
  const settings = page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u });
  await settings.click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  return {
    settings,
    toggle: page.getByRole("checkbox", {
      name: "Shift+Tab 自动缩进所选代码",
      exact: true,
    }),
  };
}

async function selectCodeLine(page: Page, content: string) {
  const input = editor(page);
  await input.locator(".cm-line").filter({ hasText: content }).click();
  await input.press("End");
  for (let remaining = [...content].length; remaining > 0; remaining--)
    await input.press("Shift+ArrowLeft");
}

function lines(page: Page) {
  return editor(page).locator(".cm-line").allTextContents();
}

test("Shift+Tab opt-in formats the selected line, preserves undo and survives reload", async ({
  page,
}) => {
  const authored = original.replace("\nfirst();", "\n    first();");
  await start(page, authored);
  const { settings, toggle } = await openIndentPreference(page);
  await expect(toggle).not.toBeChecked();
  await settings.click();
  await selectCodeLine(page, "first();");
  await editor(page).press("Shift+Tab");
  await expect
    .poll(() => lines(page))
    .toEqual(authored.replace("\n    first();", "\nfirst();").split("\n"));
  await editor(page).press("ControlOrMeta+z");

  const preference = await openIndentPreference(page);
  await preference.toggle.check();
  await preference.settings.click();
  await selectCodeLine(page, "second();");
  const before = await lines(page);
  const selection = () =>
    editor(page).evaluate((node) =>
      node.ownerDocument.getSelection()?.toString(),
    );
  await expect.poll(selection).toBe("second();");
  await editor(page).press("Shift+Tab");
  await expect
    .poll(() => lines(page))
    .toEqual(authored.replace("\nsecond();", "\n  second();").split("\n"));
  await expect.poll(selection).toBe("second();");
  await editor(page).press("Shift+Tab");
  await expect
    .poll(() => lines(page))
    .toEqual(authored.replace("\nsecond();", "\n  second();").split("\n"));
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => lines(page)).toEqual(before);

  await page.reload();
  const persisted = await openIndentPreference(page);
  await expect(persisted.toggle).toBeChecked();
  await persisted.settings.click();
});

test("Shift+Tab in hybrid code protects quote prefixes and ignores IME keystrokes", async ({
  page,
}) => {
  await start(page, original);
  const preference = await openIndentPreference(page);
  await preference.toggle.check();
  await preference.settings.click();
  await editor(page).locator(".cm-line").filter({ hasText: '"name"' }).click();
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const content = '"name": "中文"';
  await selectCodeLine(page, content);
  await expect
    .poll(() =>
      editor(page).evaluate((node) =>
        node.ownerDocument.getSelection()?.toString(),
      ),
    )
    .toBe(content);
  await editor(page).evaluate((node) => {
    for (const options of [{ isComposing: true }, { keyCode: 229 }])
      node.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
          ...options,
        }),
      );
  });
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => lines(page)).toEqual(original.split("\n"));
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await selectCodeLine(page, content);
  await editor(page).press("Shift+Tab");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => lines(page))
    .toEqual(original.replace('> "name"', '>   "name"').split("\n"));
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => lines(page)).toEqual(original.split("\n"));
});

test("Shift+Tab opt-in preserves table and list navigation and unlabelled code dedent", async ({
  page,
}) => {
  const source =
    "- first\n  - child\n\n| left | right |\n| --- | --- |\n| one | two |\n\n~~~\n  plain code\n~~~";
  await start(page, source);
  const preference = await openIndentPreference(page);
  await preference.toggle.check();
  await preference.settings.click();
  await editor(page).locator(".cm-line").filter({ hasText: "child" }).click();
  await editor(page).press("End");
  await editor(page).press("Shift+Tab");
  const outdented = source.replace("  - child", "- child");
  await expect.poll(() => lines(page)).toEqual(outdented.split("\n"));

  const input = editor(page);
  const tableRow = input
    .locator(".cm-line")
    .filter({ hasText: "| one | two |" });
  await tableRow.click();
  await input.press("End");
  for (let step = 0; step < 3; step++) await input.press("ArrowLeft");
  await input.press("Shift+Tab");
  await page.keyboard.insertText("!");
  await expect
    .poll(() => lines(page))
    .toEqual(outdented.replace("| one |", "| !one |").split("\n"));
  await input.press("ControlOrMeta+z");

  await selectCodeLine(page, "plain code");
  await input.press("Shift+Tab");
  await expect
    .poll(() => lines(page))
    .toEqual(outdented.replace("\n  plain code", "\nplain code").split("\n"));
});

for (const mode of ["源码", "混合"])
  test(`manual code indent preserves quoted list Markdown and undo in ${mode}`, async ({
    page,
  }) => {
    const source =
      "> - item\n>\n>   ~~~text\n>       first();\n>   second();\n>   ~~~\n\n尾段";
    await start(page, source);
    const input = editor(page);
    await selectCodeLine(page, "first();");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await input.press("Shift+Tab");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect
      .poll(() => lines(page))
      .toEqual(source.replace(">       first", ">   first").split("\n"));
    const selected = () =>
      input.evaluate((node) => node.ownerDocument.getSelection()?.toString());
    await input.focus();
    await expect.poll(selected).toBe("first();");
    await input.press("ControlOrMeta+z");
    await expect.poll(() => lines(page)).toEqual(source.split("\n"));
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await input.press("Tab");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect
      .poll(() => lines(page))
      .toEqual(
        source.replace(">       first", ">           first").split("\n"),
      );
    await input.press("ControlOrMeta+z");
    await expect.poll(() => lines(page)).toEqual(source.split("\n"));
  });

test("Tab in an empty list code row leaves the caret after its indentation", async ({
  page,
}) => {
  await start(page, "- ~~~text\n\n  ~~~\n\n尾段");
  const input = editor(page);
  await input.locator(".cm-line").nth(1).click();
  await input.press("Tab");
  await page.keyboard.insertText("中文");
  await expect
    .poll(() => lines(page))
    .toEqual(["- ~~~text", "      中文", "  ~~~", "", "尾段"]);
});

for (const mode of ["源码", "混合"])
  test(`toolbar indentation shifts the code line and restores editing focus in ${mode}`, async ({
    page,
  }) => {
    const original =
      "> - ~~~text\n>       first();\n>   second();\n>   ~~~\n\n尾段";
    const flat = original.replace(">       first", ">   first");
    await start(page, original);
    const input = editor(page);
    await input.locator(".cm-line").filter({ hasText: "first();" }).click();
    await input.press("End");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const menu = page.locator(".editor-toolbar .format-menu");
    const more = menu.locator(":scope > summary");
    await more.click();
    const reduce = menu.getByRole("button", {
      name: "减少代码缩进",
      exact: true,
    });
    await reduce.click();
    await expect(input).toBeFocused();
    await more.click();
    await expect(reduce).toBeDisabled();
    await expect(reduce).toHaveAttribute(
      "aria-description",
      "所选代码行已无可减少的缩进",
    );
    const increase = menu.getByRole("button", {
      name: "增加代码缩进",
      exact: true,
    });
    await increase.click();
    await expect(input).toBeFocused();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect.poll(() => lines(page)).toEqual(original.split("\n"));
    await input.press("ControlOrMeta+z");
    await expect.poll(() => lines(page)).toEqual(flat.split("\n"));
    await input.press("ControlOrMeta+z");
    await expect.poll(() => lines(page)).toEqual(original.split("\n"));
  });

test("the palette exposes manual code indentation with automatic Shift+Tab enabled", async ({
  page,
}) => {
  const text = "~~~js\nfunction f() {\n        first();\nsecond();\n}\n~~~";
  await start(page, text);
  const preference = await openIndentPreference(page);
  await preference.toggle.check();
  await preference.settings.click();
  await selectCodeLine(page, "first();");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette
    .getByRole("combobox", { name: "搜索命令" })
    .fill("减少代码缩进");
  await palette
    .getByRole("option", { name: "格式：减少代码缩进", exact: true })
    .click();
  const input = editor(page);
  await expect(input).toBeFocused();
  await expect
    .poll(() => lines(page))
    .toEqual(text.replace("\n        first", "\n\tfirst").split("\n"));
  expect(
    await input.evaluate((node) =>
      node.ownerDocument.getSelection()?.toString(),
    ),
  ).toBe("first();");
  await input.press("ControlOrMeta+z");
  await expect.poll(() => lines(page)).toEqual(text.split("\n"));
});

async function readWholeSource(page: Page) {
  const input = editor(page);
  await input.press("ControlOrMeta+a");
  return input.evaluate((node) => {
    const clipboardData = new DataTransfer();
    node.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
    return clipboardData.getData("text/plain");
  });
}

test("manual code outdent reaches the last selected row beyond the toolbar feedback limit", async ({
  page,
}) => {
  const text =
    "> - ~~~text\n" +
    Array.from({ length: 620 }, (_, index) => `>   item_${index};\n`).join("") +
    ">       final_item;\n>   ~~~";
  await start(page, text);
  const input = editor(page);
  expect(await readWholeSource(page)).toBe(text);
  const menu = page.locator(".editor-toolbar .format-menu");
  await menu.locator(":scope > summary").click();
  await menu.getByRole("button", { name: "减少代码缩进", exact: true }).click();
  await expect(input).toBeFocused();
  expect(await readWholeSource(page)).toBe(
    text.replace(">       final_item;", ">   final_item;"),
  );
  await input.press("ControlOrMeta+z");
  expect(await readWholeSource(page)).toBe(text);
});

test("automatic indentation remains available beyond the toolbar feedback limit", async ({
  page,
}) => {
  const text =
    "~~~js\nfunction run() {\n" +
    "  value();\n".repeat(520) +
    "final();\n}\n~~~";
  await start(page, text);
  expect(await readWholeSource(page)).toBe(text);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette
    .getByRole("combobox", { name: "搜索命令" })
    .fill("自动缩进代码");
  await palette
    .getByRole("option", { name: "编辑：自动缩进代码", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await expect(page.locator(".document-notice")).toContainText(
    "已整理代码缩进",
  );
  expect(await readWholeSource(page)).toBe(
    text.replace("\nfinal();", "\n  final();"),
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await readWholeSource(page)).toBe(text);
});

test("changing code width updates Tab and toolbar outdent in the open document", async ({
  page,
}) => {
  const text = "> - ~~~text\n>   value();\n>   ~~~\n\n- first\n- second";
  await start(page, text);
  const preference = await openIndentPreference(page);
  const width = page.getByRole("combobox", {
    name: "代码缩进宽度",
    exact: true,
  });
  await expect(width).toHaveValue("");
  await width.selectOption("2");
  await preference.settings.click();
  await selectCodeLine(page, "value();");
  const input = editor(page);
  const after = text.replace(">   value", ">     value");
  await input.press("Tab");
  await expect.poll(() => lines(page)).toEqual(after.split("\n"));

  const menu = page.locator(".editor-toolbar .format-menu");
  await menu.locator(":scope > summary").click();
  await menu.getByRole("button", { name: "减少代码缩进", exact: true }).click();
  await expect(input).toBeFocused();
  await expect.poll(() => lines(page)).toEqual(text.split("\n"));
  await input.press("ControlOrMeta+z");
  await expect.poll(() => lines(page)).toEqual(after.split("\n"));

  await input.locator(".cm-line").filter({ hasText: "- second" }).click();
  await input.press("End");
  await input.press("Tab");
  await expect
    .poll(() => lines(page))
    .toEqual(after.replace("\n- second", "\n  - second").split("\n"));
  await page.reload();
  await openIndentPreference(page);
  await expect(width).toHaveValue("2");
});

test("automatic Shift+Tab uses the configured width for JavaScript", async ({
  page,
}) => {
  const text = "~~~js\nfunction run() {\nvalue();\n}\n~~~";
  await start(page, text);
  const preference = await openIndentPreference(page);
  await page
    .getByRole("combobox", { name: "代码缩进宽度", exact: true })
    .selectOption("8");
  await preference.toggle.check();
  await preference.settings.click();
  await selectCodeLine(page, "value();");
  const input = editor(page);
  await input.press("Shift+Tab");
  await expect
    .poll(() => lines(page))
    .toEqual(text.replace("\nvalue", "\n        value").split("\n"));
  await input.press("ControlOrMeta+z");
  await expect.poll(() => lines(page)).toEqual(text.split("\n"));
});
