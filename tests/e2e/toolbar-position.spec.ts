import { expect, test, type Locator, type Page } from "@playwright/test";

const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const more = (page: Page) => toolbar(page).locator(".format-menu > summary");

async function expectAboveEditor(toolbar: Locator, above: boolean) {
  await expect
    .poll(() =>
      toolbar.evaluate((element, shouldBeAbove) => {
        const body = element.parentElement!.querySelector(".workspace-body")!;
        const bar = element.getBoundingClientRect();
        const viewport = body.getBoundingClientRect();
        return shouldBeAbove
          ? bar.bottom <= viewport.top
          : bar.top >= viewport.bottom;
      }, above),
    )
    .toBe(true);
}

async function expectMenuFits(summary: Locator, panelClass: string) {
  await expect
    .poll(() =>
      summary.evaluate((element, selector) => {
        const panel = element.parentElement!.querySelector(selector)!;
        const bounds = panel.getBoundingClientRect();
        const workspace = element
          .closest(".workspace")!
          .getBoundingClientRect();
        const anchor = element.getBoundingClientRect();
        return {
          visible: panel.clientHeight > 0,
          noHorizontalOverflow: panel.scrollWidth <= panel.clientWidth,
          insideWorkspace:
            bounds.left >= workspace.left &&
            bounds.right <= workspace.right &&
            bounds.top >= workspace.top,
          aboveAnchor: bounds.bottom < anchor.top,
        };
      }, panelClass),
    )
    .toEqual({
      visible: true,
      noHorizontalOverflow: true,
      insideWorkspace: true,
      aboveAnchor: true,
    });
}

test("repositioning from More Formats preserves the mounted editor, selection and undo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1120, height: 740 });
  await page.goto("/");
  await expectAboveEditor(toolbar(page), true);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("已有段落");
  await editor(page).press("ControlOrMeta+a");
  const content = await editor(page).elementHandle();

  await more(page).click();
  await toolbar(page).getByRole("button", { name: "将工具栏移到底部" }).click();
  await expectAboveEditor(toolbar(page), false);
  await expect(more(page)).toBeFocused();
  expect(await content?.evaluate((node) => node.isConnected)).toBe(true);

  await toolbar(page)
    .locator(':scope > button[data-format-command="bold"]')
    .click();
  await expect(editor(page).locator(".cm-line")).toHaveText("**已有段落**");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText("已有段落");

  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("工具栏位置");
  await page.getByRole("option", { name: "视图：将工具栏移到顶部" }).click();
  await expectAboveEditor(toolbar(page), true);
});

test("the persisted bottom toolbar keeps heading and table menus inside a short narrow split workspace", async ({
  page,
}, info) => {
  await page.goto("/");
  await page
    .locator(
      ".titlebar-actions > details.settings-menu:not(.export-menu) > summary",
    )
    .click();
  await page.getByRole("tab", { name: "外观", exact: true }).click();
  await page.getByLabel("编辑工具栏位置").selectOption("bottom");
  await expectAboveEditor(toolbar(page), false);
  await page.reload();
  await expectAboveEditor(toolbar(page), false);

  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(
    "| 项目 | 数量 |\n| --- | --- |\n| 十 | 10 |\n| 二 | 2 |",
  );
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 420 });
  await expectAboveEditor(toolbar(page), false);

  const paragraph = toolbar(page).locator(".paragraph-menu > summary");
  await paragraph.press("ArrowDown");
  await expectMenuFits(paragraph, ".paragraph-panel");
  await expect(
    toolbar(page).getByRole("button", { name: "正文", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(paragraph).toBeFocused();

  await more(page).click();
  await expectMenuFits(more(page), ".format-panel");
  await toolbar(page).getByText("表格结构操作", { exact: true }).click();
  await expectMenuFits(more(page), ".format-panel");
  const sort = toolbar(page).getByRole("button", { name: "按当前列升序" });
  await expect(sort).toBeEnabled();
  await sort.scrollIntoViewIfNeeded();
  await expect(sort).toBeInViewport();
  await page.screenshot({ path: info.outputPath("bottom-toolbar-narrow.png") });
  await sort.click();
  await expect(
    page
      .frameLocator('iframe[title="Markdown 实时预览"]')
      .locator("tbody td:nth-child(1)"),
  ).toHaveText(["二", "十"]);
});
