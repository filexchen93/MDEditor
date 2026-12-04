import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(
  page: Page,
  text: string,
  backward = false,
  hybrid = true,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  const from = text.indexOf("CD");
  const to = text.indexOf("GH");
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < (backward ? to : from); id++)
    await editor(page).press("ArrowRight");
  for (let id = from; id < to; id++)
    await editor(page).press(backward ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  if (hybrid)
    await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).focus();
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
for (const middle of [
  "",
  "| A |\n| --- |\n| B |",
  "```js\nselected code\n```",
  "$$\nx+y\n$$",
]) {
  test(`selected Shift Enter retains styles across ${middle || "paragraphs"}`, async ({
    page,
  }) => {
    const text = "**ABCD**\n\n" + (middle ? middle + "\n\n" : "") + "*EFGH*";
    await start(page, text, true);
    await editor(page).press("Shift+Enter");
    await expect(page.locator(".selection-statistics")).toHaveCount(0);
    await page.keyboard.insertText("正文🙂");
    expect(await source(page)).toBe("**AB**\n正文🙂*GH*");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("**AB**\n*GH*");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}
test("selected Shift Enter retains both link targets and visible styles", async ({
  page,
}, testInfo) => {
  const text =
    '[**ABCD**](one.md "title")\n\n| A |\n| --- |\n| B |\n\n[*EFGH*](two.md "other")';
  await start(page, text, true);
  await editor(page).press("Shift+Enter");
  await page.keyboard.insertText("正文🙂");
  await expect(editor(page).locator(".cm-md-strong").first()).toHaveText("AB");
  await expect(editor(page).locator(".cm-md-strong").first()).toHaveCSS(
    "font-weight",
    "750",
  );
  await expect(editor(page).locator(".cm-md-emphasis").first()).toHaveText(
    "GH",
  );
  await expect(editor(page).locator(".cm-md-emphasis").first()).toHaveCSS(
    "font-style",
    "italic",
  );
  await page.screenshot({
    path: testInfo.outputPath("selection-line-links.png"),
  });
  expect(await source(page)).toBe(
    '[**AB**](one.md "title")\n正文🙂[*GH*](two.md "other")',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(
    '[**AB**](one.md "title")\n[*GH*](two.md "other")',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("selected Shift Enter continues one checked task rather than starting a second", async ({
  page,
}, testInfo) => {
  const text = "- [x] **ABCD**\n- [ ] *EFGH*";
  await start(page, text);
  await editor(page).press("Shift+Enter");
  await expect(
    editor(page).locator('[data-md-task-checkbox="true"]'),
  ).toHaveCount(1);
  await expect(
    editor(page).locator('[data-md-task-checkbox="true"]'),
  ).toBeChecked();
  await page.screenshot({
    path: testInfo.outputPath("selection-line-task.png"),
  });
  expect(await source(page)).toBe("- [x] **AB**\n  *GH*");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("selected Shift Enter preserves shorthand reference identity and shared definitions", async ({
  page,
}) => {
  const text =
    '[ABCD][]\n\nselected\n\n[EFGH][id]\n\n[ABCD]: one.md "title"\n[id]: two.md';
  await start(page, text);
  await editor(page).press("Shift+Enter");
  expect(await source(page)).toBe(
    '[AB][ABCD]\n[GH][id]\n\n[ABCD]: one.md "title"\n[id]: two.md',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("Source mode Shift Enter keeps the literal source command", async ({
  page,
}) => {
  const text = "**ABCD**\n\n*EFGH*";
  await start(page, text, false, false);
  await editor(page).press("Shift+Enter");
  expect(await source(page)).toBe("**AB\nGH*");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
