import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function source(page: Page) {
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
async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}
async function open(page: Page, existing = false) {
  await page.locator(".format-menu > summary").click();
  await page.locator('[data-format-command="footnote"]').click();
  return page.getByRole("dialog", {
    name: existing ? "编辑脚注" : "插入脚注",
    exact: true,
  });
}

for (const mode of ["源码", "混合"])
  test(`formatting prose keeps footnote pairing, toolbar state and history in ${mode}`, async ({
    page,
  }, testInfo) => {
    const original = "正文[^来源]\n\n[^来源]: 注释内容";
    await start(page, original);
    await editor(page).press("ControlOrMeta+Home");
    await editor(page).press("Shift+End");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const bold = page.locator('[data-format-command="bold"]');
    await bold.click();
    await expect(editor(page)).toBeFocused();
    await expect(bold).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const changed = "**正文**[^来源]\n\n[^来源]: 注释内容";
    await expect.poll(() => source(page)).toBe(changed);
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe(original);
    await editor(page).press("ControlOrMeta+Shift+z");
    await expect.poll(() => source(page)).toBe(changed);
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
    await expect(preview.locator("p strong")).toHaveText("正文");
    await expect(preview.locator(".md-footnote-ref a")).toHaveText("1");
    await expect(preview.locator(".md-footnotes li")).toContainText("注释内容");
    await page.screenshot({
      path: testInfo.outputPath(`footnote-format-${mode}.png`),
    });
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).press("ControlOrMeta+Backslash");
    await expect.poll(() => source(page)).toBe(original);
  });

test("partially selected unresolved footnote labels stay intact and allow ordinary replacement", async ({
  page,
}) => {
  const original = "正文[^来源]";
  await start(page, original);
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
  await page.locator('[data-format-command="bold"]').click();
  await expect.poll(() => source(page)).toBe(original);
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.keyboard.insertText("据");
  await expect.poll(() => source(page)).toBe("正文[^来据]");
});

test("a footnote rejects ordinary link editing and uses modifier-enter for source navigation", async ({
  page,
}) => {
  const original = "正文[^来源](local.md)\n\n[^来源]: 内容";
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 5; i++) await editor(page).press("ArrowRight");
  await editor(page).press("ControlOrMeta+k");
  await expect(page.getByRole("dialog", { name: /链接/u })).toHaveCount(0);
  await editor(page).press("ControlOrMeta+Enter");
  await expect.poll(() => source(page)).toBe(original);
  await page.keyboard.insertText("新");
  await expect
    .poll(() => source(page))
    .toBe(original.replace(": 内容", ": 新内容"));
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
  const dialog = await open(page, true);
  await expect(dialog.getByRole("textbox")).toHaveValue("内容");
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect.poll(() => source(page)).toBe(original);
});

test("formatting a preview cell protects its footnote, neighboring columns and undo", async ({
  page,
}) => {
  const original =
    "| H | N |\n| --- | --- |\n| 中文[^1] | 保留 |\n\n[^1]: 说明";
  await start(page, original);
  await editor(page).press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.locator(".cm-md-table-preview td").first().dblclick();
  const cell = page.locator(".cm-md-cell-input");
  await cell.press("ControlOrMeta+a");
  await cell.press("ControlOrMeta+b");
  await expect(cell).toBeFocused();
  await expect(cell).toHaveValue("**中文**[^1]");
  await cell.press("Tab");
  await expect(cell).toHaveValue("保留");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => source(page))
    .toBe(original.replace("中文", "**中文**"));
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
});

for (const mode of ["源码", "混合"])
  test(`footnote inserts after selected prose and keeps typing, undo and preview in ${mode}`, async ({
    page,
  }) => {
    await start(page, "中文正文😀");
    await editor(page).press("ControlOrMeta+a");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const dialog = await open(page);
    await expect(
      dialog.getByRole("textbox", { name: "脚注内容" }),
    ).toBeFocused();
    await dialog
      .getByRole("textbox", { name: "脚注内容" })
      .fill("**参考来源**\n换行\n\n第二段");
    await dialog.getByRole("button", { name: "插入脚注", exact: true }).click();
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("，继续");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const expected =
      "中文正文😀[^1]，继续\n\n[^1]: **参考来源**\n    换行\n    \n    第二段";
    await expect.poll(() => source(page)).toBe(expected);
    await editor(page).press("ControlOrMeta+z");
    const inserted = expected.replace("，继续", "");
    await expect.poll(() => source(page)).toBe(inserted);
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe("中文正文😀");
    await editor(page).press("ControlOrMeta+Shift+z");
    await expect.poll(() => source(page)).toBe(inserted);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await editor(page).press("ControlOrMeta+Home");
    await expect(
      page.locator('[data-md-extension-preview="footnote-definition"]'),
    ).toContainText("第二段");
    await expect(
      page.locator('[data-md-extension-preview="footnote-definition"] strong'),
    ).toHaveText("参考来源");
  });

test("editing shared references updates only the definition, keeps paragraphs, and returns to prose", async ({
  page,
}) => {
  const original =
    "正文[^来源]，再次[^来源]。\n\n[^来源]: 原内容\n\n    第二段\n\n保留后文";
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 5; i++) await editor(page).press("ArrowRight");
  const dialog = await open(page, true);
  await expect(dialog.getByRole("textbox")).toHaveValue("原内容\n\n第二段");
  await expect(dialog).toContainText("所有同名脚注引用");
  await dialog.getByRole("textbox").fill("新的资料😀");
  await dialog.getByRole("button", { name: "保存脚注" }).click();
  await expect(editor(page)).toBeFocused();
  const changed = original.replace("原内容\n\n    第二段", "新的资料😀");
  await expect.poll(() => source(page)).toBe(changed);
  await page.keyboard.insertText("续写");
  await expect
    .poll(() => source(page))
    .toBe(changed.replace("正文[^来源]", "正文[^来源]续写"));
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
});

for (const [layout, first, rest] of [
  ["root", "", ""],
  ["quote-list", "> - ", ">   "],
  ["list-quote", "- > ", "  > "],
] as const)
  test(`a note in a ${layout} preview cell keeps the input, next column and undo intact`, async ({
    page,
  }) => {
    const table = ["| 名称 | 状态 |", "| --- | --- |", "| 中文 | 保留 |"]
      .map((line, index) => (index === 0 ? first : rest) + line)
      .join("\n");
    const suffix = layout === "root" ? "" : "\n\n后文";
    const original = table + suffix;
    await start(page, original);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await editor(page).press("ControlOrMeta+End");
    await expect(page.locator(".cm-md-table-preview td")).toHaveCount(2);
    await page.locator(".cm-md-table-preview td").first().dblclick();
    const cell = page.locator(".cm-md-cell-input");
    await cell.press("End");
    const dialog = await open(page);
    await dialog.getByRole("textbox").fill("单元格说明\n\n多段内容");
    await dialog.getByRole("button", { name: "插入脚注", exact: true }).click();
    await expect(cell).toBeFocused();
    await expect(cell).toHaveValue("中文[^1]");
    await cell.press("A");
    await cell.press("Tab");
    await expect(cell).toHaveValue("保留");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect
      .poll(() => source(page))
      .toBe(
        table.replace("中文", "中文[^1]A") +
          "\n\n[^1]: 单元格说明\n    \n    多段内容" +
          suffix,
      );
    await editor(page).press("ControlOrMeta+z");
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe(original);
  });

test("validation and cancellation preserve a reverse selection without creating a note", async ({
  page,
}) => {
  await start(page, "保留原文");
  await editor(page).press("ControlOrMeta+End");
  for (let i = 0; i < 4; i++) await editor(page).press("Shift+ArrowLeft");
  const dialog = await open(page);
  await dialog.getByRole("button", { name: "插入脚注", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("请输入脚注内容");
  await expect(dialog.getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe("保留原文");
  await page.keyboard.insertText("选区保留");
  await expect.poll(() => source(page)).toBe("选区保留");
});

test("command discovery completes an unresolved note using its existing identifier", async ({
  page,
}) => {
  await start(page, "正文[^来源]与尾部");
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 5; i++) await editor(page).press("ArrowRight");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("footnote");
  await palette
    .getByRole("option", { name: "格式：脚注", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "编辑脚注" });
  await expect(dialog).toContainText("待补全定义");
  await dialog.getByRole("textbox").fill("补全说明");
  await dialog.getByRole("button", { name: "保存脚注" }).click();
  await expect
    .poll(() => source(page))
    .toBe("正文[^来源]与尾部\n\n[^来源]: 补全说明");
});

test("automatic identifiers skip existing notes and keep unrelated source untouched", async ({
  page,
}) => {
  const original = "正文\n\n[^1]: 原有\n\n未定义[^3]\n\n`[^4]`";
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("End");
  const dialog = await open(page);
  await expect(dialog).toContainText("脚注编号：2");
  await dialog.getByRole("textbox").fill("新增说明");
  await dialog.getByRole("button", { name: "插入脚注", exact: true }).click();
  await expect
    .poll(() => source(page))
    .toBe(original.replace("正文", "正文[^2]\n\n[^2]: 新增说明"));
});

test("editing a quote's multi-paragraph footnote keeps following root code", async ({
  page,
}) => {
  const original = "> [^a]: 首段\n>\n>     第二段\n\n    外部代码\n\n正文[^a]";
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 4; i++) await editor(page).press("ArrowRight");
  const dialog = await open(page, true);
  await expect(dialog.getByRole("textbox")).toHaveValue("首段\n\n第二段");
  await dialog.getByRole("textbox").fill("更新定义");
  await dialog.getByRole("button", { name: "保存脚注" }).click();
  await expect
    .poll(() => source(page))
    .toBe("> [^a]: 更新定义\n\n    外部代码\n\n正文[^a]");
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
});

test("protected code refuses insertion without changing source", async ({
  page,
}) => {
  const original = "```txt\n代码内容\n```";
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await editor(page).press("End");
  await open(page);
  await expect(
    page.getByRole("dialog", { name: "插入脚注" }),
  ).not.toBeVisible();
  await expect(page.locator(".document-notice")).toContainText(
    "正文或表格单元格",
  );
  await expect.poll(() => source(page)).toBe(original);
});

for (const width of [320, 1280])
  test(`footnote content fits and is accessible at ${width}px in both themes`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page, "中文写作");
    for (const theme of ["paper", "dark"]) {
      await page.locator("details.settings-menu > summary").first().click();
      await page.getByLabel("主题", { exact: true }).selectOption(theme);
      await page.locator("details.settings-menu > summary").first().click();
      const dialog = await open(page);
      await dialog
        .getByRole("textbox")
        .fill("**参考来源**\n\n这是支持分段的中文说明。😀");
      await expect(
        dialog.getByRole("button", { name: "插入脚注", exact: true }),
      ).toBeInViewport();
      expect(
        await dialog.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBe(0);
      expect(
        (await new AxeBuilder({ page }).include(".footnote-editor").analyze())
          .violations,
      ).toEqual([]);
      await page.screenshot({
        path: testInfo.outputPath(`footnote-${width}-${theme}.png`),
      });
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      await expect(editor(page)).toBeFocused();
      await expect.poll(() => source(page)).toBe("中文写作");
    }
  });
