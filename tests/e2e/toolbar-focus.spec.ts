import { expect, test, type Page } from "@playwright/test";

const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const more = (page: Page) => toolbar(page).locator(".format-menu > summary");
async function copiedSelection(page: Page) {
  return editor(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
    return clipboardData.getData("text/plain");
  });
}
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

test("F10 reaches a usable toolbar control after a pinned task command becomes disabled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: ["taskComplete", "taskIncomplete"] }),
    ),
  );
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const input = editor(page);
  await input.fill("- [ ] 任务");
  const complete = toolbar(page).getByRole("button", {
    name: "标记任务完成",
    exact: true,
  });
  const incomplete = toolbar(page).getByRole("button", {
    name: "标记任务未完成",
    exact: true,
  });
  await expect(complete).toBeEnabled();
  await complete.press("Enter");
  await expect(input).toBeFocused();
  await expect(complete).toBeDisabled();
  await expect(incomplete).toBeEnabled();
  const tabStop = toolbar(page).locator('[data-toolbar-index][tabindex="0"]');
  await expect(tabStop).toBeEnabled();
  await input.press("F10");
  await expect(tabStop).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await expect(incomplete).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(input).toBeFocused();
  await expect(incomplete).toBeDisabled();
  await input.press("F10");
  await expect(tabStop).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(input).toBeFocused();
  await expect.poll(() => rawSource(page)).toBe("- [ ] 任务");
});

test("F10 and Escape keep the code selection when a remembered prose command is disabled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: ["hardBreak"] }),
    ),
  );
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const input = editor(page);
  const text = "正文\n\n~~~text\ncode();\n~~~";
  await input.fill(text);
  await input.press("ControlOrMeta+Home");
  const hardBreak = toolbar(page).getByRole("button", {
    name: "硬换行",
  });
  await expect(hardBreak).toBeEnabled();
  await hardBreak.focus();
  await page.keyboard.press("Escape");
  await expect(input).toBeFocused();
  await input.locator(".cm-line").filter({ hasText: "code();" }).click();
  await input.press("End");
  await input.press("Shift+Home");
  await expect(hardBreak).toBeDisabled();
  const tabStop = toolbar(page).locator('[data-toolbar-index][tabindex="0"]');
  await input.press("F10");
  await expect(tabStop).toBeFocused();
  await expect(tabStop).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(input).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.direction)).toBe("backward");
  await expect.poll(() => copiedSelection(page)).toBe("code();");
  await expect.poll(() => rawSource(page)).toBe(text);
});

test("F10 enters the toolbar and Escape resumes a reverse selection in a narrow window", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const original = "首行 中文🙂\n\n第二段";
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("End");
  await editor(page).press("Shift+Home");

  const tabStop = toolbar(page).locator('[data-toolbar-index][tabindex="0"]');
  await editor(page).press("F10");
  await expect(tabStop).toBeFocused();
  await page.keyboard.press("End");
  await expect(more(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(toolbar(page).locator(".format-menu")).toHaveAttribute(
    "open",
    "",
  );
  await page.screenshot({
    path: info.outputPath("keyboard-toolbar-narrow.png"),
  });
  await page.keyboard.press("Escape");
  await expect(more(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.direction)).toBe("backward");
  await expect.poll(() => copiedSelection(page)).toBe("首行 中文🙂");
  await page.keyboard.insertText("替换");
  await expect.poll(() => rawSource(page)).toBe("替换\n\n第二段");
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => rawSource(page)).toBe(original);
});

test("the palette can focus the toolbar while F10 leaves modal and composing input alone", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("正文");
  await editor(page).evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "F10",
        bubbles: true,
        cancelable: true,
        isComposing: true,
      }),
    );
  });
  await expect(editor(page)).toBeFocused();
  await more(page).focus();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const query = page.getByRole("combobox", { name: "搜索命令" });
  await query.fill("聚焦格式工具栏");
  await query.press("F10");
  await expect(query).toBeFocused();
  await page.getByRole("option", { name: "视图：聚焦格式工具栏" }).click();
  await expect(more(page)).toBeFocused();
});

test("F10 reaches the toolbar from inside the rendered split preview", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("# 第二章\n\n[本章](#第二章)");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  const link = preview.getByRole("link", { name: "本章" });
  await link.focus();
  await link.press("F10");
  await expect(
    toolbar(page).locator('[data-toolbar-index][tabindex="0"]'),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect(
    page.getByRole("radio", { name: "双栏", exact: true }),
  ).toBeChecked();
  await expect(preview.getByRole("heading", { name: "第二章" })).toBeVisible();
});

test("more toolbar focus and its tab stop survive shrinking and growing", async ({
  page,
}) => {
  await page.goto("/");
  await more(page).focus();
  for (const width of [320, 1280, 360, 980]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(more(page)).toBeFocused();
    await expect(more(page)).toHaveAttribute("tabindex", "0");
    await expect(
      toolbar(page).locator('[data-toolbar-index][tabindex="0"]'),
    ).toHaveCount(1);
    await more(page).press("ArrowLeft");
    const enabled = toolbar(page).locator(
      '[data-toolbar-index]:not(:disabled):not([aria-disabled="true"])',
    );
    await expect(enabled.nth((await enabled.count()) - 2)).toBeFocused();
    await page.keyboard.press("End");
    await expect(more(page)).toBeFocused();
  }
});

test("a disappearing quick action transfers focus to more and stays there when widened", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const table = toolbar(page).locator(
    ':scope > button[data-format-command="table"]',
  );
  await expect(table).toBeVisible();
  await table.focus();
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(table).toHaveCount(0);
  await expect(more(page)).toBeFocused();
  await expect(more(page)).toHaveAttribute("tabindex", "0");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(table).toBeVisible();
  await expect(more(page)).toBeFocused();
  await expect(more(page)).toHaveAttribute("tabindex", "0");
});

for (const mode of ["源码", "混合"])
  for (const reverse of [false, true])
    test(`Escape resumes the original ${mode} selection, reverse=${reverse}`, async ({
      page,
    }) => {
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill("Before ABCD after");
      await editor(page).press("ControlOrMeta+Home");
      for (let i = 0; i < (reverse ? 11 : 7); i++)
        await page.keyboard.press("ArrowRight");
      for (let i = 0; i < 4; i++)
        await page.keyboard.press(
          reverse ? "Shift+ArrowLeft" : "Shift+ArrowRight",
        );
      await expect.poll(() => copiedSelection(page)).toBe("ABCD");
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await expect.poll(() => copiedSelection(page)).toBe("ABCD");
      await more(page).focus();
      await more(page).press("ArrowDown");
      await expect(toolbar(page).locator(".format-menu")).toHaveAttribute(
        "open",
        "",
      );
      await page.keyboard.press("Escape");
      await expect(more(page)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(editor(page)).toBeFocused();
      await expect.poll(() => copiedSelection(page)).toBe("ABCD");
      await page.keyboard.insertText("X");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await expect(editor(page)).toHaveText("Before X after");
      await page.keyboard.press("ControlOrMeta+z");
      await expect(editor(page)).toHaveText("Before ABCD after");
    });

test("Escape resumes the active preview cell and leaves other cells unchanged", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const source = "Before\n\n| A | B |\n| --- | --- |\n| one | two |\n\nAfter";
  await editor(page).fill(source);
  await editor(page).press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const cell = page
    .locator(
      '.editor-document-host:not([hidden]) [data-md-table-preview="true"]',
    )
    .getByRole("cell", { name: "two", exact: true });
  await cell.click();
  const tableSummary = toolbar(page).locator(".table-tools > summary");
  await expect(tableSummary).toHaveAttribute("aria-disabled", "false");
  await more(page).focus();
  await more(page).press("ArrowDown");
  await page.keyboard.press("End");
  await expect(tableSummary).toBeFocused();
  await tableSummary.press("Enter");
  await tableSummary.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(tableSummary).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(more(page)).toBeFocused();
  await page.keyboard.press("Escape");
  const input = page.locator(
    ".editor-document-host:not([hidden]) .cm-md-cell-input",
  );
  await expect(input).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("changed");
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => rawSource(page))
    .toBe(source.replace("two", "changed"));
  await editor(page).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => rawSource(page)).toBe(source);
});
