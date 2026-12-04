import { expect, test, type Page, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const preference = (page: Page) =>
  page.getByRole("checkbox", {
    name: "复制时以 Markdown 作为纯文本",
    exact: true,
  });
const fixture = "# 复制偏好\n\n**中文ABCD** 与 [链接](https://example.com)\n";
async function setup(
  page: Page,
  mode = "混合",
  text = fixture,
  selected = "BC",
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (
    let index = 0;
    index < [...text.slice(0, text.indexOf(selected))].length;
    index++
  )
    await editor(page).press("ArrowRight");
  for (let index = 0; index < [...selected].length; index++)
    await editor(page).press("Shift+ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}
async function settings(page: Page, checked: boolean) {
  await page
    .locator(".settings-menu > summary")
    .filter({ hasText: /^设置$/ })
    .click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await preference(page).setChecked(checked);
  await page
    .locator(".settings-menu > summary")
    .filter({ hasText: /^设置$/ })
    .click();
}
async function copy(target: Locator, kind: "copy" | "cut" = "copy") {
  await target.focus();
  return target.evaluate((element, type) => {
    const data = new DataTransfer();
    const handled = !element.dispatchEvent(
      new ClipboardEvent(type, {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
    return {
      handled,
      plain: data.getData("text/plain"),
      html: data.getData("text/html"),
      markdown: data.getData("application/x-mdeditor-markdown"),
    };
  }, kind);
}
async function source(page: Page) {
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const clone = line.cloneNode(true) as HTMLElement;
          clone
            .querySelectorAll<HTMLElement>("[data-md-source-mark]")
            .forEach((mark) =>
              mark.replaceWith(
                document.createTextNode(mark.dataset.mdSourceMark ?? ""),
              ),
            );
          clone
            .querySelectorAll(".cm-placeholder")
            .forEach((node) => node.remove());
          return clone.textContent ?? "";
        })
        .join("\n"),
    );
}

test("default-copy preference preserves rich HTML, selection, source and history", async ({
  page,
}) => {
  await setup(page);
  const original = await copy(editor(page));
  expect(original.plain).toBe("BC");
  await settings(page, true);
  const enabled = await copy(editor(page));
  expect(enabled).toMatchObject({
    handled: true,
    plain: "**BC**",
    markdown: "**BC**",
    html: original.html,
  });
  expect(enabled.html).toBe("<p><strong>BC</strong></p>");
  expect(await source(page)).toBe(fixture);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("");
  await editor(page).press("ControlOrMeta+Shift+z");
  expect(await source(page)).toBe(fixture);
});

test("copy preference persists, toggles back and applies to cached documents", async ({
  page,
}) => {
  await setup(page);
  await settings(page, true);
  await page.locator("details.file-menu > summary").click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await editor(page).fill("Second");
  await page.locator('.document-tabs [role="tab"]').first().click();
  expect((await copy(editor(page))).plain).toBe("**BC**");
  await settings(page, false);
  expect((await copy(editor(page))).plain).toBe("BC");
  await settings(page, true);
  await page.reload();
  await page
    .locator(".settings-menu > summary")
    .filter({ hasText: /^设置$/ })
    .click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await expect(preference(page)).toBeChecked();
});

test("source copy remains exact while hybrid links keep their destination", async ({
  page,
}) => {
  const text = '[**ABCD**](https://example.com "标题")';
  await setup(page, "源码", text);
  await settings(page, true);
  expect((await copy(editor(page))).plain).toBe("BC");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const payload = await copy(editor(page));
  expect(payload.plain).toBe('[**BC**](<https://example.com> "标题")');
  expect(payload.html).toContain('href="https://example.com"');
  expect(await source(page)).toBe(text);
});

test("Markdown default copy can paste internally without losing its semantic styles", async ({
  page,
}) => {
  await setup(page);
  await settings(page, true);
  const payload = await copy(editor(page));
  await page.locator("details.file-menu > summary").click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await editor(page).focus();
  await editor(page).evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value.plain);
    data.setData("text/html", value.html);
    data.setData("application/x-mdeditor-markdown", value.markdown);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  }, payload);
  expect(await source(page)).toBe("**BC**");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("");
});

test("ordinary cut uses the preference and keeps one-step restoration", async ({
  page,
}) => {
  const text = "Before **中文** after";
  await setup(page, "混合", text, "中文");
  await settings(page, true);
  const payload = await copy(editor(page), "cut");
  expect(payload.plain).toBe("**中文**");
  expect(payload.html).toBe("<p><strong>中文</strong></p>");
  expect(await source(page)).toBe("Before  after");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("native preview-cell deletion retains its established style boundary and one undo", async ({
  page,
}) => {
  const text = "| H |\n| --- |\n| **ABCD** |\n\nafter";
  await setup(page, "混合", text, "after");
  await page.locator(".cm-md-table-preview td").dblclick();
  const input = page.locator(".cm-md-cell-input");
  await input.press("Home");
  for (let index = 0; index < 3; index++) await input.press("ArrowRight");
  await input.press("Shift+ArrowRight");
  await input.press("Shift+ArrowRight");
  await input.press("Backspace");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  expect(await source(page)).toBe(text.replace("ABCD", "A**<!---->**D"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("text selected inside a preview cell copies inline Markdown without turning into a table", async ({
  page,
}) => {
  const text = "| H |\n| --- |\n| **ABCD** |\n\nafter";
  await setup(page, "混合", text, "after");
  await page.locator(".cm-md-table-preview td").dblclick();
  const input = page.locator(".cm-md-cell-input");
  await expect(input).toHaveValue("**ABCD**");
  await input.press("Home");
  for (let index = 0; index < 3; index++) await input.press("ArrowRight");
  await input.press("Shift+ArrowRight");
  await input.press("Shift+ArrowRight");
  const original = await copy(input);
  expect(original.handled).toBe(false);
  expect(
    await input.evaluate((element) => {
      const textarea = element as HTMLTextAreaElement;
      return textarea.value.slice(
        textarea.selectionStart,
        textarea.selectionEnd,
      );
    }),
  ).toBe("BC");
  await settings(page, true);
  const payload = await copy(input);
  expect(payload.plain).toBe("**BC**");
  expect(payload.html).toBe("<p><strong>BC</strong></p>");
  expect((await copy(input, "cut")).plain).toBe("**BC**");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  expect(await source(page)).toBe(text.replace("ABCD", "A**<!---->**D"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("a rectangular table switches between TSV and aligned Markdown while retaining HTML", async ({
  page,
}) => {
  const text =
    "| H | K |\n| :--- | ---: |\n| first | **中文** |\n| last | next |\n\nafter";
  await setup(page, "混合", text, "after");
  const cells = page.locator(".cm-md-table-preview td");
  await cells.nth(0).click();
  await cells.nth(3).click({ modifiers: ["Shift"] });
  const original = await copy(cells.nth(3));
  expect(original.plain).toBe("first\t中文\nlast\tnext");
  await settings(page, true);
  const payload = await copy(cells.nth(3));
  expect(payload.plain).toBe(
    "| first | **中文** |\n| :--- | ---: |\n| last | next |",
  );
  expect(payload.markdown).toBe(payload.plain);
  expect(payload.html).toBe(original.html);
  expect(payload.html).toContain('align="right"');
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  expect(await source(page)).toBe(text);
});

for (const width of [320, 360, 1280])
  test(`copy setting and explanations fit a ${width}px panel`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await setup(page);
    await page
      .locator(".settings-menu > summary")
      .filter({ hasText: /^设置$/ })
      .click();
    await page.getByRole("tab", { name: "编辑", exact: true }).click();
    await preference(page).check();
    await expect(preference(page)).toBeChecked();
    const bounds = await page
      .locator(".settings-menu[open] > .settings-panel")
      .evaluate((panel) => ({
        width: panel.clientWidth,
        content: panel.scrollWidth,
      }));
    expect(bounds.content).toBeLessThanOrEqual(bounds.width + 1);
    const results = await new AxeBuilder({ page })
      .include(".settings-menu[open] > .settings-panel")
      .analyze();
    expect(results.violations).toEqual([]);
  });
