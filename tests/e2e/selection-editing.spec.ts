import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(
  page: Page,
  text: string,
  from: number,
  to: number,
  backward = false,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).click();
  await page.keyboard.insertText(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < (backward ? to : from); i++)
    await page.keyboard.press("ArrowRight");
  for (let i = from; i < to; i++)
    await page.keyboard.press(
      backward ? "Shift+ArrowLeft" : "Shift+ArrowRight",
    );
  await page.getByRole("radio", { name: "混合", exact: true }).click();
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
  "```js\nselected code\n```",
  "| A |\n| --- |\n| B |",
  "$$\nx+y\n$$",
]) {
  test(`hybrid selected Enter keeps both styled ends across ${middle || "paragraphs"}`, async ({
    page,
  }) => {
    const text = "**ABCD**\n\n" + (middle ? middle + "\n\n" : "") + "*EFGH*";
    await start(page, text, text.indexOf("CD"), text.indexOf("GH"), true);
    await editor(page).press("Enter");
    await page.keyboard.insertText("正文");
    expect(await source(page)).toBe("**AB**\n\n正文*GH*");
    await editor(page).press("ControlOrMeta+z");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}

for (const key of ["Backspace", "Delete"]) {
  test(`hybrid ${key} retains link targets and resumes left-label typing`, async ({
    page,
  }, testInfo) => {
    const text = '[ABCD](one.md "title")\n\n## selected\n\n[EFGH](two.md)';
    await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
    await editor(page).press(key);
    await page.keyboard.insertText("X");
    await expect(page.locator(".document-statistics")).toHaveAttribute(
      "aria-label",
      /，33 字符，/,
    );
    if (key === "Delete")
      await page.screenshot({
        path: testInfo.outputPath("selection-links.png"),
      });
    expect(await source(page)).toBe('[ABX](one.md "title")[GH](two.md)');
    await editor(page).press("ControlOrMeta+z");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}

test("selected Enter resumes an ordered list and deletion retains its remaining inline styles", async ({
  page,
}) => {
  const text = "1. **ABCD**\n2. *EFGH*";
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await editor(page).press("Enter");
  expect(await source(page)).toBe("1. **AB**\n2. *GH*");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  await expect
    .poll(() =>
      editor(page).evaluate((element) => {
        const data = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          }),
        );
        return data.getData("text/plain");
      }),
    )
    .toBe(text.slice(text.indexOf("CD"), text.indexOf("GH")));
  await editor(page).press("Backspace");
  expect(await source(page)).toBe("1. **AB**<!---->*GH*");
});

test("deleting all visible styled text leaves a writable empty paragraph", async ({
  page,
}) => {
  await start(page, "**ABCD**", 2, 6);
  await editor(page).press("Backspace");
  await page.keyboard.insertText("新正文");
  expect(await source(page)).toBe("新正文");
});

test("selected Enter retains the first task and starts an unchecked task", async ({
  page,
}) => {
  const text = "- [x] **ABCD**\n- [ ] *EFGH*";
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await editor(page).press("Enter");
  const checkboxes = page.locator('[data-md-task-checkbox="true"]');
  await expect(checkboxes).toHaveCount(2);
  await expect(checkboxes.first()).toBeChecked();
  await expect(checkboxes.nth(1)).not.toBeChecked();
  expect(await source(page)).toBe("- [x] **AB**\n- [ ] *GH*");
});

test("clearing task text leaves the checkbox intact while continuing to write", async ({
  page,
}) => {
  const text = "- [x] **ABCD**";
  await start(page, text, text.indexOf("A"), text.indexOf("D") + 1);
  await editor(page).press("Backspace");
  await page.keyboard.insertText("新内容");
  await expect(page.locator('[data-md-task-checkbox="true"]')).toBeChecked();
  expect(await source(page)).toBe("- [x] 新内容");
});
