import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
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

for (const item of [
  {
    text: '[Before ](one.md "title")ABCD after',
    expected: '[Before ](one.md "title")中文🙂 after',
  },
  { text: "`Before `ABCD after", expected: "`Before `中文🙂 after" },
  { text: "Before **ABCD** after", expected: "Before **中文🙂** after" },
  {
    text: 'Before [ABCD](one.md "title") after',
    expected: "Before 中文🙂 after",
  },
])
  for (const key of ["Backspace", "Delete"])
    for (const reverse of [false, true])
      test(`selection ${key} retains inline context through undo and redo: ${item.text}, reverse=${reverse}`, async ({
        page,
      }) => {
        await page.goto("/");
        await source(page);
        await editor(page).fill(item.text);
        const from = item.text.indexOf("ABCD");
        await editor(page).press("ControlOrMeta+Home");
        for (let index = 0; index < (reverse ? from + 4 : from); index++)
          await editor(page).press("ArrowRight");
        for (let index = 0; index < 4; index++)
          await editor(page).press(
            reverse ? "Shift+ArrowLeft" : "Shift+ArrowRight",
          );
        await page.getByRole("radio", { name: "混合", exact: true }).click();
        await editor(page).press(key);
        await page.keyboard.insertText("中文🙂");
        expect((await source(page)).replaceAll(/<!---->/gu, "")).toBe(
          item.expected,
        );
        await editor(page).press("ControlOrMeta+z");
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(item.text);
        await editor(page).press(
          process.platform === "darwin" ? "Meta+Shift+z" : "Control+y",
        );
        await page.getByRole("radio", { name: "混合", exact: true }).click();
        await editor(page).focus();
        await page.keyboard.insertText("中文🙂");
        expect((await source(page)).replaceAll(/<!---->/gu, "")).toBe(
          item.expected,
        );
        await editor(page).press("ControlOrMeta+z");
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(item.text);
      });
