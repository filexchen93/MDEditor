import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const settingsSummary = (page: Page) =>
  page.locator(".settings-menu > summary").filter({ hasText: /^设置$/ });

async function openSource(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}

async function chooseSettings(
  page: Page,
  values: { readonly line?: string; readonly paragraph?: string },
) {
  await settingsSummary(page).click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  if (values.line)
    await page
      .getByRole("combobox", { name: "行距", exact: true })
      .selectOption(values.line);
  if (values.paragraph)
    await page
      .getByRole("combobox", { name: "段间距", exact: true })
      .selectOption(values.paragraph);
  await settingsSummary(page).click();
}

test("narrow toolbar and command palette adjust line spacing while preserving selection and undo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 650 });
  await openSource(page, "中文🙂 text");
  await editor(page).press("End");
  await page.keyboard.insertText("!");
  await editor(page).press("Shift+Home");
  const line = editor(page).locator(".cm-line");
  await expect(line).toHaveCSS("line-height", "28px");
  await page.locator(".format-menu > summary").click();
  const spacing = page.locator(".writing-spacing-menu");
  await spacing.locator(":scope > summary").press("ArrowDown");
  const lines = spacing.getByRole("group", { name: "行距", exact: true });
  const compact = lines.getByRole("button", { name: "紧凑", exact: true });
  await expect(compact).toBeFocused();
  await compact.press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(line).toHaveCSS("line-height", "22.4px");
  expect(
    await page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]),
  ).toEqual(["中文🙂 text!", "backward"]);

  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("行距 宽松");
  await page
    .getByRole("option", { name: "视图：行距（宽松）", exact: true })
    .click();
  await expect(line).toHaveCSS("line-height", "33.6px");
  await editor(page).press("ControlOrMeta+z");
  await expect(line).toHaveText("中文🙂 text");
});

test("paragraph spacing changes only prose gaps in hybrid editing", async ({
  page,
}) => {
  const text = "前言\n\n正文\n\n```text\na\n\nb\n```\n\n尾段";
  await openSource(page, text);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const gap = editor(page).locator(".cm-md-paragraph-gap");
  await expect(gap).toHaveCount(1);
  await expect(gap).toHaveCSS("line-height", "27.2px");
  const prose = editor(page).locator(".cm-line").filter({ hasText: "前言" });
  const code = editor(page).locator(".cm-line").filter({ hasText: /^a$/u });
  const codeHeight = await code.evaluate(
    (el) => getComputedStyle(el).lineHeight,
  );
  await chooseSettings(page, { paragraph: "compact" });
  await expect(gap).toHaveCSS("line-height", "16px");
  await expect(prose).toHaveCSS("line-height", "27.2px");
  await expect(code).toHaveCSS("line-height", codeHeight);
  await chooseSettings(page, { paragraph: "relaxed", line: "relaxed" });
  await expect(gap).toHaveCSS("line-height", "44.8px");
  await expect(prose).toHaveCSS("line-height", "33.6px");
  await chooseSettings(page, { line: "standard" });
  await expect(prose).toHaveCSS("line-height", "27.2px");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  expect(
    (await editor(page).locator(".cm-line").allTextContents()).join("\n"),
  ).toBe(text);
});

test("changing split preview spacing keeps its document and independent reading position", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: 800 });
  await openSource(
    page,
    Array.from({ length: 95 }, (_, i) => `第 ${i + 1} 段正文。`).join("\n\n"),
  );
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await page.getByRole("checkbox", { name: "同步滚动", exact: true }).uncheck();
  const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
  const paragraph = frame.getByText("第 43 段正文。", { exact: true });
  const top = () => paragraph.evaluate((el) => el.getBoundingClientRect().top);
  const gap = () =>
    paragraph.evaluate(
      (el) =>
        el
          .parentElement!.nextElementSibling!.querySelector("p")!
          .getBoundingClientRect().top - el.getBoundingClientRect().bottom,
    );
  await paragraph.evaluate((el) => {
    el.ownerDocument.documentElement.dataset.spacingTest = "original";
    el.scrollIntoView({ block: "start" });
  });
  await expect.poll(async () => Math.abs(await top())).toBeLessThan(2);
  const originalGap = await gap();
  await chooseSettings(page, { line: "relaxed", paragraph: "compact" });
  await expect(paragraph).toHaveCSS("line-height", "33.6px");
  await expect.poll(gap).toBeLessThan(originalGap - 4);
  // Margins and line heights can land on fractional CSS pixels after reflow.
  await expect.poll(async () => Math.abs(await top())).toBeLessThan(6);
  expect(
    await paragraph.evaluate(
      (el) => el.ownerDocument.documentElement.dataset.spacingTest,
    ),
  ).toBe("original");
});
