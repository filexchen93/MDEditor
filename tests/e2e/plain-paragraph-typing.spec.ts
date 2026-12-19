import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return editor(page).evaluate((el) => {
    const data = new DataTransfer();
    el.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
}
for (const mib of [1, 10])
  for (const layout of ["源码", "混合", "双栏"])
    test(`large plain paragraph ${mib} MiB ${layout} preserves replacement, formatting and independent undo`, async ({
      page,
    }) => {
      const text = "中文🙂 " + "a".repeat(mib * 1024 * 1024);
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(text);
      await editor(page).press("ControlOrMeta+End");
      await page.getByRole("radio", { name: layout, exact: true }).click();
      await editor(page).press("Shift+ArrowLeft");
      expect(
        await editor(page).evaluate((el) =>
          el.ownerDocument.getSelection()?.toString(),
        ),
      ).toBe("a");
      await page.keyboard.insertText("b");
      const typed = text.slice(0, -1) + "b";
      expect(await source(page)).toBe(typed);
      await editor(page).press("ControlOrMeta+End");
      await editor(page).press("Shift+ArrowLeft");
      await editor(page).press("ControlOrMeta+b");
      const formatted = text.slice(0, -1) + "**b**";
      expect(await source(page)).toBe(formatted);
      await page.getByRole("radio", { name: "双栏", exact: true }).click();
      const preview = page.locator('iframe[title="Markdown 实时预览"]');
      await preview.waitFor();
      const handle = await preview.elementHandle();
      const frame = await handle?.contentFrame();
      expect(frame).toBeTruthy();
      await frame!.waitForURL("about:srcdoc", { waitUntil: "load" });
      await expect(
        page
          .frameLocator('iframe[title="Markdown 实时预览"]')
          .locator("strong"),
      ).toHaveText("b");
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(typed);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });
