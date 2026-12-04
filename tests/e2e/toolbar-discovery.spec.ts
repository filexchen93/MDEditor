import { expect, test } from "@playwright/test";

test("Chinese format names and heading aliases execute on the preserved selection", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill("中文正文");
  await editor.press("ControlOrMeta+a");
  for (const [query, label, expected] of [
    ["无序列表", "格式：项目列表", "- 中文正文"],
    ["标题3", "格式：三级标题", "### 中文正文"],
  ]) {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "命令面板" });
    const search = palette.getByRole("combobox", { name: "搜索命令" });
    await search.fill(query);
    const command = palette.getByRole("option", { name: label, exact: true });
    await expect(command).toBeVisible();
    if (query === "标题3") {
      await expect(command.locator("kbd")).toHaveText("Ctrl/⌘ 3");
      await expect(command).toHaveAttribute(
        "aria-description",
        "快捷键：Ctrl/⌘ 3",
      );
    }
    await search.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect(editor).toHaveText(expected);
    await editor.press("ControlOrMeta+z");
    await expect(editor).toHaveText("中文正文");
    await editor.press("ControlOrMeta+a");
  }
});

test("More keeps one line and the toolbar fits after narrow resizing", async ({
  page,
}) => {
  await page.goto("/");
  for (const width of [1280, 360, 320, 540]) {
    await page.setViewportSize({ width, height: 800 });
    const summary = page.locator(".editor-toolbar .format-menu > summary");
    await expect(summary).toHaveCSS("white-space", "nowrap");
    await expect(page.locator(".editor-toolbar .format-menu")).toHaveCSS(
      "flex-shrink",
      "0",
    );
    await expect
      .poll(() =>
        page.locator(".editor-toolbar").evaluate((toolbar) => {
          const more = toolbar.querySelector(".format-menu > summary")!;
          return {
            height: more.getBoundingClientRect().height,
            fits: toolbar.scrollWidth <= toolbar.clientWidth,
          };
        }),
      )
      .toEqual({ height: 32, fits: true });
  }
});
