import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const frame = (page: Page) => page.locator('iframe[title="Markdown 实时预览"]');
const preview = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect
    .poll(() =>
      frame(page).evaluate((element: HTMLIFrameElement) =>
        element.contentDocument?.readyState === "complete"
          ? element.contentDocument.URL
          : null,
      ),
    )
    .toBe("about:srcdoc");
}

const previewTop = (page: Page) =>
  preview(page)
    .locator("body")
    .evaluate((element) => element.ownerDocument.scrollingElement!.scrollTop);

test("F6 moves between both split panes, preserving a reverse selection and independent scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 720 });
  const first = "首行 中文🙂";
  await start(
    page,
    [
      first,
      ...Array.from({ length: 70 }, (_, index) => `第 ${index + 1} 段正文`),
    ].join("\n\n"),
  );
  await page.getByRole("checkbox", { name: "同步滚动" }).uncheck();
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("End");
  await editor(page).press("Shift+Home");
  await preview(page)
    .locator("body")
    .evaluate((element) => {
      element.ownerDocument.scrollingElement!.scrollTop = 440;
    });
  await expect.poll(() => previewTop(page)).toBe(440);

  await editor(page).press("F6");
  await expect(frame(page)).toBeFocused();
  await expect.poll(() => previewTop(page)).toBe(440);
  await page.keyboard.press("End");
  const end = await preview(page)
    .locator("body")
    .evaluate((element) => {
      const scroller = element.ownerDocument.scrollingElement!;
      return scroller.scrollHeight - scroller.clientHeight;
    });
  expect(end).toBeGreaterThan(440);
  await expect.poll(() => previewTop(page)).toBe(end);
  await page.keyboard.press("F6");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => previewTop(page)).toBe(end);
  expect(
    await page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]),
  ).toEqual([first, "backward"]);
  await page.keyboard.insertText("替换");
  await expect(editor(page).locator(".cm-line").first()).toHaveText("替换");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line").first()).toHaveText(first);
});

test("toolbar, preview header and command palette switch focus in a narrow window", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await start(page, "# 第二章\n\n[本章](#第二章)");
  await expect(preview(page).getByRole("link", { name: "本章" })).toBeVisible();
  await page.locator(".format-menu > summary").click();
  const focusPreview = page.getByRole("button", { name: /^聚焦预览/ });
  await expect(focusPreview).toHaveAttribute("aria-keyshortcuts", "F6");
  await focusPreview.click();
  await expect(frame(page)).toBeFocused();
  const back = page.getByRole("button", { name: "回到编辑", exact: true });
  await expect(back).toBeInViewport();
  await back.click();
  await expect(editor(page)).toBeFocused();
  await editor(page).press("F6");
  await expect(frame(page)).toBeFocused();
  await expect(page.locator(".split-preview-heading")).toHaveCSS(
    "box-shadow",
    /inset/u,
  );
  await page.screenshot({ path: info.outputPath("split-focus-narrow.png") });

  await page.getByRole("button", { name: "命令", exact: true }).click();
  const query = page.getByRole("combobox", { name: "搜索命令" });
  await query.fill("聚焦双栏预览");
  await query.press("F6");
  await expect(query).toBeFocused();
  await page.getByRole("option", { name: "视图：聚焦双栏预览" }).click();
  await expect(frame(page)).toBeFocused();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await query.fill("从预览回到编辑");
  await page.getByRole("option", { name: "视图：从预览回到编辑" }).click();
  await expect(editor(page)).toBeFocused();
});

test("F6 works with an empty preview and respects composition", async ({
  page,
}) => {
  await start(page, "");
  await editor(page).focus();
  await editor(page).evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "F6",
        bubbles: true,
        cancelable: true,
        isComposing: true,
      }),
    );
  });
  await expect(editor(page)).toBeFocused();
  await editor(page).press("F6");
  await expect(frame(page)).toBeFocused();
  await page.keyboard.press("F6");
  await expect(editor(page)).toBeFocused();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(frame(page)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "回到编辑", exact: true }),
  ).toHaveCount(0);
});
