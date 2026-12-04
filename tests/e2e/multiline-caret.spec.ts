import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(page: Page, text: string, caret: number) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < caret; id++) await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).focus();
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

test("caret-only multiline typing continues bold in a single retained link per paragraph", async ({
  page,
}, testInfo) => {
  const text = '[**ABCD**](one.md "title")';
  await start(page, text, text.indexOf("CD"));
  await page.keyboard.insertText("首*🙂\n末");
  await page.keyboard.insertText("继续");
  await expect(editor(page).locator(".cm-line").first()).toHaveText("AB首*🙂");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator('[data-format-command="link"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({
    path: testInfo.outputPath("caret-multiline-link.png"),
  });
  expect(await source(page)).toBe(
    '[**AB首\\*🙂**](one.md "title")\n\n[**末继续CD**](one.md "title")',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(
    '[**AB首\\*🙂**](one.md "title")\n\n[**末CD**](one.md "title")',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("caret-only multiline code preserves literal backticks, its link and later typing", async ({
  page,
}, testInfo) => {
  const text = '[`ABCD`](one.md "title")';
  await start(page, text, text.indexOf("CD"));
  await page.keyboard.insertText("首*🙂\n末`");
  await page.keyboard.insertText("继续");
  await expect(editor(page).locator(".cm-md-code").first()).toHaveText(
    "AB首*🙂",
  );
  await expect(
    page.locator('[data-format-command="inlineCode"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-format-command="link"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({
    path: testInfo.outputPath("caret-multiline-code.png"),
  });
  expect(await source(page)).toBe(
    '[`AB首*🙂`](one.md "title")\n\n[``末`继续CD``](one.md "title")',
  );
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("caret-only multiline shorthand references preserve their original shared definition", async ({
  page,
}) => {
  const text = '[ABCD][]\n\n[ABCD]: one.md "title"';
  await start(page, text, 3);
  await page.keyboard.insertText("X\nY");
  await page.keyboard.insertText("Z");
  expect(await source(page)).toBe(
    '[ABX][ABCD]\n\n[YZCD][ABCD]\n\n[ABCD]: one.md "title"',
  );
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("caret-only multiline task input keeps the checked item and starts unchecked items", async ({
  page,
}, testInfo) => {
  const text = "- [x] **ABCD**";
  await start(page, text, text.indexOf("CD"));
  await page.keyboard.insertText("首\n中\n末");
  const boxes = editor(page).locator('[data-md-task-checkbox="true"]');
  await expect(boxes).toHaveCount(3);
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(1)).not.toBeChecked();
  await expect(boxes.nth(2)).not.toBeChecked();
  await page.screenshot({
    path: testInfo.outputPath("caret-multiline-task.png"),
  });
  expect(await source(page)).toBe(
    "- [x] **AB首**\n- [ ] **中**\n- [ ] **末CD**",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("a caret-only trailing blank paragraph ends inherited style and link input", async ({
  page,
}) => {
  const text = '[**ABCD**](one.md "title")';
  await start(page, text, text.indexOf("CD"));
  await page.keyboard.insertText("首\n");
  await page.keyboard.insertText("Z");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(await source(page)).toBe(
    '[**AB首**](one.md "title")\n\nZ[**CD**](one.md "title")',
  );
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("caret-only multiline typing after a link remains outside its target", async ({
  page,
}) => {
  const text = '[ABCD](one.md "title")';
  await start(page, text, text.length);
  await page.keyboard.insertText("首\n末");
  await page.keyboard.insertText("继续");
  await expect(page.locator('[data-format-command="link"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(await source(page)).toBe('[ABCD](one.md "title")首\n\n末继续');
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
