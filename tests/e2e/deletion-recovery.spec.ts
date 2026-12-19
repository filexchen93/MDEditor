import { expect, test, type Page } from "@playwright/test";

const original =
  '[Before ](old.md "old")ABCD after\n\nBefore **EFGH** after\n\n尾段🙂\n';
const deleted =
  '[Before ](old.md "old") after\n\nBefore **E**<!---->**H** after\n\n尾段🙂\n';
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}
async function select(page: Page, mode: string) {
  await editor(page).press("ControlOrMeta+Home");
  for (let n = 0; n < original.indexOf("ABCD"); n++)
    await editor(page).press("ArrowRight");
  for (let n = 0; n < 4; n++) await editor(page).press("Shift+ArrowRight");
  const point = async (offset: number) =>
    editor(page)
      .locator(".cm-line")
      .nth(2)
      .evaluate((line, offset) => {
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        let node: Node | null,
          remaining = offset;
        while ((node = walker.nextNode())) {
          const size = node.textContent?.length ?? 0;
          if (remaining <= size) {
            const range = document.createRange();
            range.setStart(node, remaining);
            range.collapse(true);
            const rect = range.getBoundingClientRect();
            return { x: rect.x, y: rect.y + rect.height / 2 };
          }
          remaining -= size;
        }
        throw new Error("Missing rendered source position");
      }, offset);
  const from = await point("Before **E".length),
    to = await point("Before **EFG".length);
  const multiModifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.down(multiModifier);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up(multiModifier);
  await expect(page.locator(".cm-selectionBackground")).toHaveCount(2);
  await page.getByRole("radio", { name: mode, exact: true }).click();
}
async function preview(page: Page) {
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(frame.locator("p").nth(0)).toHaveText("Before 中文🙂 after");
  await expect(frame.locator("p").nth(0).locator("a")).toHaveText("Before");
  await expect(frame.locator("p").nth(1)).toHaveText("Before E中文🙂H after");
  await expect
    .poll(() =>
      frame
        .locator("p")
        .nth(1)
        .locator("strong")
        .evaluateAll((nodes) => nodes.map((node) => node.textContent).join("")),
    )
    .toBe("E中文🙂H");
  await expect(frame.locator("p").nth(2)).toHaveText("尾段🙂");
}
for (const mode of ["源码", "混合", "双栏"])
  for (const key of ["Backspace", "Delete"]) {
    test(`${key} mixed ranges keep carets, styles and distinct undo groups in ${mode}`, async ({
      page,
    }, info) => {
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(original);
      await select(page, mode);
      await editor(page).press(key);
      // Source and the split layout's source pane use literal deletion.
      const removed =
        mode === "混合"
          ? deleted
          : original.replace("ABCD", "").replace("FG", "");
      expect(await source(page)).toBe(removed);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(removed);
      await editor(page).focus();
      await page.keyboard.insertText("中文🙂");
      const typed = await source(page);
      await preview(page);
      if (mode === "混合" && key === "Backspace")
        await page.screenshot({
          path: info.outputPath("mixed-typing-preview.png"),
        });
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(removed);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(removed);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(typed);
    });
  }
