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
async function position(page: Page, at: number) {
  await editor(page).press("ControlOrMeta+Home");
  for (let index = 0; index < at; index++)
    await editor(page).press("ArrowRight");
}
async function caret(page: Page) {
  return editor(page).evaluate((element) => {
    const selection = window.getSelection();
    const node = selection?.focusNode;
    const line = (
      node instanceof Element ? node : node?.parentElement
    )?.closest(".cm-line");
    if (!node || !line || !element.contains(line)) return null;
    const range = document.createRange();
    range.selectNodeContents(line);
    range.setEnd(node, selection.focusOffset);
    return { line: line.textContent, offset: range.toString().length };
  });
}
async function navigate(page: Page) {
  await page.locator(".format-menu > summary").click();
  await page.locator('[data-format-command="footnoteNavigate"]').click();
}
async function textContrast(page: Page, selector: string) {
  return page.locator(selector).evaluate((element) => {
    const rgb = (color: string) => (color.match(/[\d.]+/gu) ?? []).map(Number);
    const luminance = (color: number[]) =>
      color
        .slice(0, 3)
        .map((channel) => {
          const value = channel / 255;
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4;
        })
        .reduce(
          (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!,
          0,
        );
    const foreground = luminance(rgb(getComputedStyle(element).color));
    let ancestor: Element | null = element;
    let background = 1;
    while (ancestor) {
      const color = rgb(getComputedStyle(ancestor).backgroundColor);
      if (color.length === 3 || color[3] === 1) {
        background = luminance(color);
        break;
      }
      ancestor = ancestor.parentElement;
    }
    return (
      (Math.max(foreground, background) + 0.05) /
      (Math.min(foreground, background) + 0.05)
    );
  });
}

for (const mode of ["源码", "混合"])
  test(`footnote navigation returns to the actual shared reference with independent typing and history in ${mode}`, async ({
    page,
  }) => {
    const original = "第一处[^来源]，第二处[^来源]。\n\n[^来源]: 注释内容";
    await start(page, original);
    await position(page, original.indexOf("第二处") + 5);
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await editor(page).press("ControlOrMeta+Alt+Enter");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("新");
    await navigate(page);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("续写");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect
      .poll(() => source(page))
      .toBe(original.replace("。", "续写。").replace("注释内容", "新注释内容"));
    await editor(page).press("ControlOrMeta+z");
    await expect
      .poll(() => source(page))
      .toBe(original.replace("注释内容", "新注释内容"));
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe(original);
    await editor(page).press("ControlOrMeta+Shift+z");
    await editor(page).press("ControlOrMeta+Shift+z");
    await expect
      .poll(() => source(page))
      .toBe(original.replace("。", "续写。").replace("注释内容", "新注释内容"));
  });

test("modifier click follows an offscreen definition, previews its content on hover, and returns to the second reference", async ({
  page,
}) => {
  const original =
    "开始\n\n第一次[^来源]，第二次[^来源]。\n\n" +
    "这是长文中的独立段落。\n\n".repeat(160) +
    "[^来源]: **远处的注释内容**\n\n结束";
  await start(page, original);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("ControlOrMeta+Home");
  const ref = page
    .locator('[data-md-extension-preview="footnote-reference"]')
    .nth(1);
  await ref.hover();
  await expect(ref).toHaveAttribute("title", /远处的注释内容/u);
  await ref.click({ modifiers: ["ControlOrMeta"] });
  await expect(editor(page)).toBeFocused();
  await expect(
    editor(page)
      .locator(".cm-line")
      .filter({ hasText: "[^来源]: **远处的注释内容**" }),
  ).toBeInViewport();
  await navigate(page);
  await page.keyboard.insertText("续");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  await expect
    .poll(() =>
      editor(page).evaluate((element) => {
        const clipboardData = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
        return clipboardData.getData("text/plain");
      }),
    )
    .toBe(original.replace("第二次[^来源]。", "第二次[^来源]续。"));
});

for (const width of [320, 1280])
  for (const theme of ["paper", "dark"])
    test(`a definition preview has a keyboard-accessible return button and preserves plain click editing at ${width} in ${theme}`, async ({
      page,
    }, testInfo) => {
      const original =
        "正文[^来源]\n\n[^来源]: **注释内容**\n\n<table><tr><td>HTML 预览文字</td></tr></table>\n\n结束";
      await page.setViewportSize({ width, height: 800 });
      await start(page, original);
      await page.locator("details.settings-menu > summary").first().click();
      await page.getByLabel("主题", { exact: true }).selectOption(theme);
      await page.locator("details.settings-menu > summary").first().click();
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      await editor(page).press("ControlOrMeta+End");
      const back = page.getByRole("button", {
        name: "返回脚注 来源 的正文引用",
        exact: true,
      });
      await expect(back).toBeVisible();
      expect(
        await textContrast(page, ".cm-md-footnote-content strong"),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        await textContrast(page, ".cm-md-html-preview td"),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        (
          await new AxeBuilder({ page })
            .include('[data-md-extension-preview="footnote-definition"]')
            .analyze()
        ).violations,
      ).toEqual([]);
      await page.screenshot({
        path: testInfo.outputPath(
          `footnote-navigation-preview-${width}-${theme}.png`,
        ),
      });
      await back.focus();
      await back.press("Enter");
      await expect(editor(page)).toBeFocused();
      await page.keyboard.insertText("续");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await expect
        .poll(() => source(page))
        .toBe(original.replace("正文[^来源]", "正文[^来源]续"));
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      await editor(page).press("ControlOrMeta+End");
      await page
        .getByRole("button", { name: "编辑脚注定义源码", exact: true })
        .press("Enter");
      await page.keyboard.insertText("新");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await expect
        .poll(() => source(page))
        .toBe(
          original
            .replace("正文[^来源]", "正文[^来源]续")
            .replace(": **", ":新 **"),
        );
    });

for (const [layout, first, rest] of [
  ["root", "", ""],
  ["quote-list", "> - ", ">   "],
] as const)
  test(`footnote navigation restores the ${layout} preview cell, typing, Tab and undo`, async ({
    page,
  }) => {
    const table = ["| H | N |", "| --- | --- |", "| 中文[^a] | 保留 |"]
      .map((line, index) => (index ? rest : first) + line)
      .join("\n");
    const original = table + "\n\n[^a]: 说明\n\n后文";
    await start(page, original);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await editor(page).press("ControlOrMeta+End");
    await page.locator(".cm-md-table-preview td").first().dblclick();
    const cell = page.locator(".cm-md-cell-input");
    await cell.press("End");
    await cell.press("ControlOrMeta+Alt+Enter");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("新");
    await navigate(page);
    await expect(cell).toBeFocused();
    await expect(cell).toHaveValue("中文[^a]");
    await page.keyboard.insertText("续");
    await cell.press("Tab");
    await expect(cell).toHaveValue("保留");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect
      .poll(() => source(page))
      .toBe(
        original
          .replace("中文[^a]", "中文[^a]续")
          .replace(": 说明", ": 新说明"),
      );
    await editor(page).press("ControlOrMeta+z");
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe(original);
  });

test("missing targets give a useful message without adding source or undo steps", async ({
  page,
}) => {
  const original = "正文[^missing]";
  await start(page, original);
  await position(page, 5);
  await navigate(page);
  await expect(
    page.getByRole("status").filter({ hasText: "跳转需要配对" }),
  ).toBeVisible();
  await expect.poll(() => source(page)).toBe(original);
});

test("ordinary prose retains the default modifier-enter blank-line shortcut", async ({
  page,
}) => {
  await start(page, "普通正文");
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("ControlOrMeta+Enter");
  await expect.poll(() => source(page)).toBe("普通正文\n");
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("普通正文");
});

test("an orphaned definition preview explains why it cannot return without changing source", async ({
  page,
}) => {
  const original = "[^orphan]: 未引用的说明\n\n结束";
  await start(page, original);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("ControlOrMeta+End");
  await page
    .getByRole("button", { name: "返回脚注 orphan 的正文引用", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "脚注 orphan 未找到正文引用",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => source(page)).toBe(original);
});

for (const theme of ["paper", "dark"])
  test(`footnote navigation is searchable and usable at 320px in ${theme}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 800 });
    const original = "正文[^来源]\n\n[^来源]: 注释内容\n\n结束";
    await start(page, original);
    await page.locator("details.settings-menu > summary").first().click();
    await page.getByLabel("主题", { exact: true }).selectOption(theme);
    await page.locator("details.settings-menu > summary").first().click();
    await position(page, 5);
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "命令面板" });
    await dialog.getByRole("combobox").fill("footnote jump");
    await dialog
      .getByRole("option", { name: "定位：跳转脚注 / 返回正文", exact: true })
      .click();
    // Palette close restores focus before its command runs on the next frame.
    // Wait for the actual navigation, not merely a focused editor.
    await expect
      .poll(() => caret(page))
      .toEqual({
        line: "[^来源]: 注释内容",
        offset: "[^来源]: ".length,
      });
    await page.keyboard.insertText("新");
    await page.locator(".format-menu > summary").click();
    await expect(
      page.locator('[data-format-command="footnoteNavigate"]'),
    ).toBeInViewport();
    expect(
      (await new AxeBuilder({ page }).include(".editor-toolbar").analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`footnote-navigation-menu-320-${theme}.png`),
    });
    await page.locator('[data-format-command="footnoteNavigate"]').click();
    await expect(editor(page)).toBeFocused();
    await expect
      .poll(() => caret(page))
      .toEqual({
        line: "正文[^来源]",
        offset: "正文[^来源]".length,
      });
    await page.keyboard.insertText("续");
    await expect
      .poll(() => source(page))
      .toBe(
        original
          .replace("正文[^来源]", "正文[^来源]续")
          .replace(": 注释", ": 新注释"),
      );
  });
