import { expect, test, type Page } from "@playwright/test";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(page: Page, text: string, position: number) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < position; id++) await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  await expect(page.locator(".selection-statistics")).toHaveCount(0);
}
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
for (const key of ["Backspace", "Delete"] as const) {
  for (const [left, right, expected] of [
    ["**AB**", "*CD*", "**AB**<!---->*CD*"],
    ["## **AB** ##", "*CD*", "## **AB**<!---->*CD*"],
    ["**AB**\n---", "*CD*", "## **AB**<!---->*CD*"],
    ["**AB**", "## *CD* ##", "**AB**<!---->*CD*"],
  ]) {
    test(`collapsed ${key} joins ${left} and ${right} with one undo`, async ({
      page,
    }) => {
      const text = left + "\n\n" + right;
      await start(
        page,
        text,
        key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2,
      );
      await editor(page).press(key);
      expect(await source(page)).toBe(expected);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });
  }
}
test("collapsed Backspace retains distinct link targets, visible styles, typing context and undo", async ({
  page,
}, testInfo) => {
  const text = '[**AB**](one.md "first")\n\n[*CD*](two.md "second")';
  await start(page, text, text.indexOf("CD"));
  await editor(page).press("Backspace");
  await page.keyboard.insertText("X");
  await expect(editor(page).locator(".cm-md-strong").first()).toHaveText(
    "**ABX**",
  );
  await expect(editor(page).locator(".cm-md-strong").first()).toHaveCSS(
    "font-weight",
    "750",
  );
  await expect(editor(page).locator(".cm-md-emphasis").first()).toHaveText(
    "CD",
  );
  await expect(editor(page).locator(".cm-md-emphasis").first()).toHaveCSS(
    "font-style",
    "italic",
  );
  await page.screenshot({ path: testInfo.outputPath("caret-block-links.png") });
  expect(await source(page)).toBe(
    '[**ABX**](one.md "first")[*CD*](two.md "second")',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(
    '[**AB**](one.md "first")[*CD*](two.md "second")',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("collapsed Backspace joins checked tasks and keeps the first checkbox", async ({
  page,
}) => {
  const text = "- [x] **AB**\n- [ ] *CD*";
  await start(page, text, text.indexOf("CD"));
  await editor(page).press("Backspace");
  await expect(
    editor(page).locator('[data-md-task-checkbox="true"]'),
  ).toHaveCount(1);
  await expect(
    editor(page).locator('[data-md-task-checkbox="true"]'),
  ).toBeChecked();
  expect(await source(page)).toBe("- [x] **AB**<!---->*CD*");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("collapsed Backspace removes a trailing empty paragraph without losing a link", async ({
  page,
}) => {
  const left = '[**AB**](one.md "first")';
  await start(page, left + "\n\n", left.length + 2);
  await editor(page).press("Backspace");
  await page.keyboard.insertText("X");
  expect(await source(page)).toBe('[**ABX**](one.md "first")');
});
test("collapsed Delete beside a code block preserves the whole source", async ({
  page,
}) => {
  const text = "**AB**\n\n```js\ncode\n```";
  await start(page, text, 4);
  await editor(page).press("Delete");
  expect(await source(page)).toBe(text);
});
