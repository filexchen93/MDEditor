import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const frame = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');
const filler = Array.from(
  { length: 70 },
  (_, line) => `正文 ${line + 1}\n\n`,
).join("");

async function open(page: Page, markdown: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(markdown);
  await editor(page).press("ControlOrMeta+Home");
}

test("returning from a source link restores the mapped selection and preserves undo", async ({
  page,
}) => {
  const markdown = "[跳转](#目标)\n\n" + filler + "# 目标\n\n结束";
  await open(page, markdown);
  await editor(page).press("ArrowRight");
  await editor(page).press("Shift+ArrowRight");
  await editor(page).press("Shift+ArrowRight");
  await editor(page).press("ControlOrMeta+Enter");
  await expect(page.locator(".document-notice")).toContainText(
    "已定位到当前文档标题",
  );
  await editor(page).press("ControlOrMeta+Home");
  await page.keyboard.insertText("新增行\n\n".repeat(55));
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("返回链接来源");
  await page.getByRole("option", { name: "导航：返回链接来源" }).click();
  await expect(editor(page)).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString()))
    .toBe("跳转");
  await expect(
    editor(page).getByText("[跳转](#目标)", { exact: true }),
  ).toBeInViewport();
  await page.getByText("更多格式", { exact: true }).click();
  await page
    .getByRole("button", { name: "前往链接目的地", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-activeLine")).toHaveText("# 目标");
  await expect(editor(page).locator(".cm-activeLine")).toBeInViewport();
  await editor(page).press("ControlOrMeta+Home");
  await expect(editor(page).locator(".cm-line").first()).toHaveText("新增行");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line").first()).toHaveText(
    "[跳转](#目标)",
  );
});

test("preview link returns unwind in order and restore the reading pane", async ({
  page,
}, info) => {
  const markdown = [
    "# 起点\n\n[到中间](#中间)",
    filler,
    "# 中间\n\n[到末尾](#末尾) [到另一处](#另一处)",
    filler,
    "# 末尾\n\n最终正文",
    filler,
    "# 另一处\n\n分支正文",
  ].join("\n\n");
  await open(page, markdown);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await page.getByRole("checkbox", { name: "同步滚动" }).uncheck();
  const preview = frame(page);
  await preview.getByRole("link", { name: "到中间" }).click();
  await expect(preview.getByRole("heading", { name: "中间" })).toBeFocused();
  await preview.getByRole("link", { name: "到末尾" }).click();
  await expect(preview.getByRole("heading", { name: "末尾" })).toBeFocused();
  const back = page.getByRole("button", { name: "返回链接来源", exact: true });
  const forward = page.getByRole("button", {
    name: "前往链接目的地",
    exact: true,
  });
  await page.screenshot({ path: info.outputPath("preview-link-return.png") });
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("返回链接来源");
  await page.getByRole("option", { name: "导航：返回链接来源" }).click();
  await expect(
    page.getByRole("radio", { name: "双栏", exact: true }),
  ).toBeChecked();
  await expect(preview.getByRole("link", { name: "到末尾" })).toBeInViewport({
    ratio: 1,
  });
  await expect(
    preview.getByRole("heading", { name: "末尾" }),
  ).not.toBeInViewport();
  await expect(page.locator('iframe[title="Markdown 实时预览"]')).toBeFocused();
  await back.click();
  await expect(preview.getByRole("link", { name: "到中间" })).toBeInViewport({
    ratio: 1,
  });
  await expect(back).toHaveCount(0);
  await forward.click();
  await expect(preview.getByRole("heading", { name: "中间" })).toBeInViewport();
  await forward.click();
  await expect(preview.getByRole("heading", { name: "末尾" })).toBeInViewport();
  await expect(forward).toHaveCount(0);
  await back.click();
  await preview.getByRole("link", { name: "到另一处" }).click();
  await expect(preview.getByRole("heading", { name: "另一处" })).toBeFocused();
  await expect(forward).toHaveCount(0);
  await back.click();
  await forward.click();
  await expect(
    preview.getByRole("heading", { name: "另一处" }),
  ).toBeInViewport();
});
