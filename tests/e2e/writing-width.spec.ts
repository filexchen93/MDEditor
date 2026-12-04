import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const scroller = (page: Page) =>
  page.getByRole("region", { name: "文档滚动区域" });
const details = (page: Page) => page.locator(".writing-width-menu");
const summary = (page: Page) => details(page).locator(":scope > summary");

async function expectWidth(page: Page, width: number) {
  await expect
    .poll(() => editor(page).evaluate((node) => node.clientWidth))
    .toBe(width);
}

async function chooseFromToolbar(page: Page, preset: string) {
  await page.locator(".format-menu > summary").click();
  await summary(page).click();
  await details(page)
    .getByRole("button", { name: preset, exact: true })
    .click();
}

async function chooseFromPalette(page: Page, preset: string) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page
    .getByRole("combobox", { name: "搜索命令" })
    .fill(`写作区宽度 ${preset}`);
  await page
    .getByRole("option", { name: `视图：写作区宽度（${preset}）`, exact: true })
    .click();
}

async function setSource(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}

test("writing width from toolbar and palette keeps a reverse Unicode selection and edit history", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1640, height: 760 });
  const original = "前文 中文🙂 后文";
  await setSource(page, original);
  await expectWidth(page, 820);
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("Shift+Home");
  const selection = () =>
    page.evaluate(() => ({
      text: getSelection()?.toString(),
      direction: getSelection()?.direction,
    }));
  expect(await selection()).toEqual({ text: original, direction: "backward" });

  await page.locator(".format-menu > summary").click();
  await summary(page).press("ArrowDown");
  const narrow = details(page).getByRole("button", {
    name: "窄栏",
    exact: true,
  });
  await expect(narrow).toBeFocused();
  await expect(
    details(page).getByRole("button", { name: "标准", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: info.outputPath("writing-width-toolbar.png") });
  await narrow.press("Enter");
  await expectWidth(page, 640);
  await expect(editor(page)).toBeFocused();
  expect(await selection()).toEqual({ text: original, direction: "backward" });

  await chooseFromPalette(page, "宽栏");
  await expectWidth(page, 1120);
  expect(await selection()).toEqual({ text: original, direction: "backward" });
  await page.keyboard.insertText("续写😀");
  await expect(editor(page).locator(".cm-line")).toHaveText("续写😀");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(original);
});

test("writing width preserves a long document's reading location while the caret is parked", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1640, height: 740 });
  const fixture = Array.from(
    { length: 112 },
    (_value, index) =>
      `段落-${String(index).padStart(3, "0")} ${"这段内容用于检查修改页面宽度后的换行和阅读位置。".repeat(10)}`,
  ).join("\n\n");
  await setSource(page, fixture);
  await editor(page).press("ControlOrMeta+Home");
  await scroller(page).evaluate((node) => {
    node.scrollTop = node.scrollHeight * 0.48;
  });
  const topParagraph = () =>
    scroller(page).evaluate((node) => {
      const top = node.getBoundingClientRect().top;
      const line = Array.from(node.querySelectorAll(".cm-line")).find(
        (line) =>
          line.textContent?.startsWith("段落-") &&
          line.getBoundingClientRect().bottom > top + 2,
      );
      return line
        ? {
            marker: line.textContent?.slice(0, 6),
            height: line.getBoundingClientRect().height,
          }
        : null;
    });
  await expect
    .poll(async () => (await topParagraph())?.marker)
    .toMatch(/^段落-0[3-8]\d$/u);
  const anchor = await topParagraph();
  await chooseFromToolbar(page, "窄栏");
  await expectWidth(page, 640);
  await expect
    .poll(async () => (await topParagraph())?.marker)
    .toBe(anchor!.marker);
  await expect
    .poll(async () => (await topParagraph())?.height)
    .toBeGreaterThan(anchor!.height);
  await expect(editor(page)).toBeFocused();
  await page.getByRole("button", { name: "跳转到行", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "跳转到行" }).getByRole("textbox"),
  ).toHaveValue("1:1");
});

test("writing width persists and stays inside source and split panes without rebuilding the preview", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1740, height: 760 });
  const fixture = "# 预览\n\n内容持续可见。";
  await setSource(page, fixture);
  await page
    .locator(
      ".titlebar-actions > details.settings-menu:not(.export-menu) > summary",
    )
    .click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await page
    .getByRole("combobox", { name: "写作区宽度", exact: true })
    .selectOption("narrow");
  await expectWidth(page, 640);
  await page.reload();
  await expectWidth(page, 640);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(fixture);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(frame.getByRole("heading", { name: "预览" })).toBeVisible();
  await expectWidth(page, 640);
  await frame.locator("body").evaluate((body) => {
    body.dataset.widthProbe = "original";
  });
  await chooseFromToolbar(page, "撑满");
  await expect
    .poll(() => editor(page).evaluate((node) => node.clientWidth))
    .toBeGreaterThan(640);
  await expect(frame.locator("body")).toHaveAttribute(
    "data-width-probe",
    "original",
  );

  await page.setViewportSize({ width: 390, height: 700 });
  await expect
    .poll(() =>
      editor(page).evaluate((node) => {
        const viewport = node.closest(".cm-scroller")!;
        return node.clientWidth > 0 && node.clientWidth <= viewport.clientWidth;
      }),
    )
    .toBe(true);
  await expect(frame.getByText("内容持续可见。")).toBeVisible();
});

test("writing width keeps the active hybrid table cell ready to continue editing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1580, height: 740 });
  const fixture =
    "| 名称 | 内容 |\n| --- | --- |\n| 行一 | 中文🙂 |\n| 行二 | 保留 |";
  await setSource(page, fixture);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
  const cell = table.getByRole("textbox");
  await expect(cell).toBeFocused();
  await cell.press("End");
  await chooseFromToolbar(page, "撑满");
  await expect
    .poll(() => editor(page).evaluate((node) => node.clientWidth))
    .toBeGreaterThan(1300);
  await expect(cell).toBeFocused();
  await expect(cell).toHaveValue("中文🙂");
  await page.keyboard.insertText("继续");
  await expect(cell).toHaveValue("中文🙂继续");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    fixture.split("\n"),
  );
});
