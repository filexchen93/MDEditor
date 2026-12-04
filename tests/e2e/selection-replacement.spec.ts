import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(
  page: Page,
  text: string,
  from: number,
  to: number,
  backward = true,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).click();
  await page.keyboard.insertText(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < (backward ? to : from); id++)
    await page.keyboard.press("ArrowRight");
  for (let id = from; id < to; id++)
    await page.keyboard.press(
      backward ? "Shift+ArrowLeft" : "Shift+ArrowRight",
    );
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
async function paste(page: Page, plain: string, html = "", markdown = "") {
  await editor(page).evaluate(
    (element, values) => {
      const data = new DataTransfer();
      data.setData("text/plain", values.plain);
      if (values.html) data.setData("text/html", values.html);
      if (values.markdown)
        data.setData("application/x-mdeditor-markdown", values.markdown);
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    },
    { plain, html, markdown },
  );
}

for (const text of [
  '[Before ](one.md "title")ABCD after',
  "`Before `ABCD after",
  "Before **ABCD** after",
  'Before [ABCD](one.md "title") after',
])
  for (const backward of [false, true])
    test(`inline boundary replacement preserves neighbouring content: ${text}, reverse=${backward}`, async ({
      page,
    }) => {
      const from = text.indexOf("ABCD");
      await start(page, text, from, from + 4, backward);
      await page.keyboard.insertText("中文🙂");
      expect((await source(page)).replaceAll(/<!---->/gu, "")).toBe(
        text.replace("ABCD", "中文🙂"),
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });

test("typing over a reverse cross-table selection inherits bold and preserves the right style", async ({
  page,
}) => {
  const text = "**ABCD**\n\n| A |\n| --- |\n| B |\n\n*EFGH*";
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await page.keyboard.insertText("甲*🙂");
  await expect(editor(page).locator(".cm-md-emphasis")).toHaveCSS(
    "font-style",
    "italic",
  );
  expect(await source(page)).toBe("**AB甲\\*🙂**<!---->*GH*");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("typing replaces an entire rich link label and continues inside its target", async ({
  page,
}, testInfo) => {
  const text = '[**ABCD**](one.md "title")';
  await start(page, text, text.indexOf("A"), text.indexOf("D") + 1);
  await page.keyboard.insertText("新🙂");
  await page.keyboard.insertText("继续");
  await expect(
    page.locator('.editor-toolbar > button[data-format-command="bold"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-format-command="link"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    /，26 字符，/,
  );
  await page.screenshot({ path: testInfo.outputPath("selection-typing.png") });
  expect(await source(page)).toBe('[**新🙂继续**](one.md "title")');
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

for (const values of [
  { plain: "Z", html: "<strong>Z</strong>", result: "**Z**" },
  {
    plain: "code",
    html: '<pre><code class="language-js">code</code></pre>',
    result: "```js\ncode\n```",
  },
  { plain: "C\tD\n1\t2", result: "| C | D |\n| --- | --- |\n| 1 | 2 |" },
  {
    plain: "[Z](new.md)",
    html: "<strong>ignored rich format</strong>",
    markdown: "[Z](new.md)",
    result: "[Z](new.md)",
  },
]) {
  test(`rich/Markdown paste keeps selected link ends around ${values.result}`, async ({
    page,
  }) => {
    const text = "[**ABCD**](one.md)\n\n[EFGH](two.md)";
    await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
    await paste(page, values.plain, values.html, values.markdown);
    const result = await source(page);
    expect(result).toContain("[**AB**](one.md)");
    expect(result).toContain("[GH](two.md)");
    expect(result).toContain(values.result);
    if (values.result.includes("\n"))
      expect(result).toBe(
        "[**AB**](one.md)\n\n" + values.result + "\n\n[GH](two.md)",
      );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}

test("actual clipboard paste inserts a heading and link between retained styles", async ({
  page,
  context,
}, testInfo) => {
  const text = "**ABCD**\n\n*EFGH*";
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await page.evaluate(() =>
    navigator.clipboard.writeText("## 新标题\n\n[Z](new.md)"),
  );
  await editor(page).press("ControlOrMeta+v");
  const expected = "**AB**\n\n## 新标题\n\n[Z](new.md)\n\n*GH*";
  expect(await source(page)).toBe(expected);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    /，27 字符，/,
  );
  await expect(editor(page).locator(".cm-md-emphasis")).toHaveCSS(
    "font-style",
    "italic",
  );
  await page.screenshot({ path: testInfo.outputPath("selection-paste.png") });
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("actual cut retains heading level, copies the original selection, and restores it with undo", async ({
  page,
  context,
}) => {
  const text = "**ABCD**\n---\n\n*EFGH*";
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await editor(page).press("ControlOrMeta+x");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    text.slice(text.indexOf("CD"), text.indexOf("GH")),
  );
  await page.keyboard.insertText("X");
  expect(await source(page)).toBe("## **ABX**<!---->*GH*");
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("typing over all task text retains its checked box and bold style", async ({
  page,
}) => {
  const text = "- [x] **ABCD**";
  await start(page, text, text.indexOf("A"), text.indexOf("D") + 1);
  await page.keyboard.insertText("新🙂");
  await expect(page.locator('[data-md-task-checkbox="true"]')).toBeChecked();
  expect(await source(page)).toBe("- [x] **新🙂**");
});

test("pasting a block across task items keeps both remaining checkboxes", async ({
  page,
}) => {
  const text = "- [x] **ABCD**\n- [ ] *EFGH*";
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await paste(page, "code", '<pre><code class="language-js">code</code></pre>');
  const boxes = page.locator('[data-md-task-checkbox="true"]');
  await expect(boxes).toHaveCount(2);
  await expect(boxes.first()).toBeChecked();
  await expect(boxes.nth(1)).not.toBeChecked();
  expect(await source(page)).toBe(
    "- [x] **AB**\n\n  ```js\n  code\n  ```\n\n- [ ] *GH*",
  );
});

test("multiline typing across a table retains link ends and continues the final line", async ({
  page,
}, testInfo) => {
  const text =
    '[**ABCD**](one.md "title")\n\n| A |\n| --- |\n| B |\n\n[EFGH](two.md)';
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await page.keyboard.insertText("首*🙂\n末");
  await page.keyboard.insertText("继续");
  const expected =
    '[**AB首\\*🙂**](one.md "title")\n\n[**末继续**](one.md "title")[GH](two.md)';
  await expect(
    page.locator('.editor-toolbar > button[data-format-command="bold"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-format-command="link"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const characters = [...expected.replaceAll("\n", "").normalize("NFC")].length;
  await expect(editor(page).locator(".cm-line").first()).toHaveText("AB首*🙂");
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    new RegExp(`，${characters} 字符，`, "u"),
  );
  await page.screenshot({
    path: testInfo.outputPath("multiline-link-input.png"),
  });
  expect(await source(page)).toBe(expected);
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("multiline whole-code replacement keeps punctuation literal on both lines", async ({
  page,
}) => {
  const text = "`ABCD`";
  await start(page, text, 1, 5);
  await page.keyboard.insertText("X*\nY`");
  expect(await source(page)).toBe("`X*`\n\n`` Y` ``");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("multiline task replacement creates unchecked continuation items", async ({
  page,
}, testInfo) => {
  const text = "- [x] **ABCD**\n- [ ] *EFGH*";
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await page.keyboard.insertText("首\n中\n末");
  const boxes = page.locator('[data-md-task-checkbox="true"]');
  await expect(boxes).toHaveCount(3);
  await expect(boxes.first()).toBeChecked();
  await expect(boxes.nth(1)).not.toBeChecked();
  await expect(boxes.nth(2)).not.toBeChecked();
  const expected = "- [x] **AB首**\n- [ ] **中**\n- [ ] **末**<!---->*GH*";
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    new RegExp(`，${[...expected.replaceAll("\n", "")].length} 字符，`, "u"),
  );
  await page.screenshot({
    path: testInfo.outputPath("multiline-task-input.png"),
  });
  expect(await source(page)).toBe(expected);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("a leading newline retains its heading and replaces with ordinary styled prose", async ({
  page,
}) => {
  const text = "## **ABCD**\n\n*EFGH*";
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await page.keyboard.insertText("\n末");
  await expect(page.locator(".paragraph-menu > summary")).toHaveText("正文");
  expect(await source(page)).toBe("## **AB**\n\n**末**<!---->*GH*");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("a trailing newline resumes plain input before the retained right link", async ({
  page,
}) => {
  const text = "[**ABCD**](one.md)\n\n[EFGH](two.md)";
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  await page.keyboard.insertText("首\n");
  await page.keyboard.insertText("Z");
  expect(await source(page)).toBe("[**AB首**](one.md)\n\nZ[GH](two.md)");
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

for (const text of ["## **ABCD**", "**ABCD**\n---"]) {
  test(`multiline replacement keeps the complete visible heading's level: ${text}`, async ({
    page,
  }) => {
    await start(page, text, text.indexOf("A"), text.indexOf("D") + 1);
    await page.keyboard.insertText("首\n末");
    await expect(page.locator(".paragraph-menu > summary")).toHaveText("正文");
    expect(await source(page)).toBe("## **首**\n\n**末**");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}
