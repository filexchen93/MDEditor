import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(
  page: Page,
  text: string,
  selected: string,
  backward = false,
  hybrid = true,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  const from = text.indexOf(selected),
    to = from + selected.length;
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
async function copy(page: Page, cut = false) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await editor(page).press(cut ? "ControlOrMeta+x" : "ControlOrMeta+c");
  return page.evaluate(async () => {
    const items = await navigator.clipboard.read({
      unsanitized: ["text/html"],
    });
    const item = items[0]!;
    return {
      plain: await (await item.getType("text/plain")).text(),
      html: item.types.includes("text/html")
        ? await (await item.getType("text/html")).text()
        : "",
    };
  });
}
async function richPaste(page: Page, html: string) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  // Select through the editor binding before deletion. contenteditable.fill()
  // can leave the prior CodeMirror range pending while its DOM range is all.
  await editor(page).press("ControlOrMeta+a");
  await editor(page).press("Backspace");
  expect(await source(page)).toBe("");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).focus();
  await editor(page).evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData("text/html", value);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  }, html);
}

for (const [text, tag, expected] of [
  ["**ABCD**", "strong", "**BC**"],
  ["*ABCD*", "em", "*BC*"],
  ["~~ABCD~~", "del", "~~BC~~"],
  ["==ABCD==", "mark", "==BC=="],
  ["`ABCD`", "code", "`BC`"],
] as const) {
  test(`actual partial copy retains ${tag} and rich paste restores it`, async ({
    page,
  }) => {
    await start(page, text, "BC", true);
    const copied = await copy(page);
    expect(copied.plain).toBe("BC");
    expect(copied.html).toContain(`<${tag}>BC</${tag}>`);
    expect(await source(page)).toBe(text);
    await richPaste(page, copied.html);
    expect(await source(page)).toBe(expected);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("");
  });
}
test("actual partial rich link copy resolves shared target and title outside selection", async ({
  page,
}, testInfo) => {
  const text = '[**ABCD**][shared]\n\n[shared]: one.md "title"';
  await start(page, text, "BC", true);
  const copied = await copy(page);
  expect(copied.plain).toBe("BC");
  expect(copied.html).toContain("<strong>BC</strong>");
  expect(copied.html).toContain('href="one.md"');
  expect(copied.html).toContain('title="title"');
  expect(copied.html).not.toContain("[shared]");
  expect(await source(page)).toBe(text);
  await richPaste(page, copied.html);
  await expect(editor(page).locator(".cm-md-strong")).toHaveText("BC");
  await expect(editor(page).locator(".cm-md-strong")).toHaveCSS(
    "font-weight",
    "750",
  );
  await page.screenshot({
    path: testInfo.outputPath("selection-clipboard-link.png"),
  });
  expect(await source(page)).toBe('[**BC**](<one.md> "title")');
});
test("actual cross-table cut copies two balanced links and retains both source ends with undo", async ({
  page,
}) => {
  const text =
    '[**ABCD**](one.md "title")\n\n| H |\n| --- |\n| R |\n\n[*EFGH*](two.md "other")';
  const selected = text.slice(text.indexOf("CD"), text.indexOf("GH"));
  await start(page, text, selected, true);
  const copied = await copy(page, true);
  expect(copied.plain).toBe(selected);
  expect(copied.html).toContain("<strong>CD</strong>");
  expect(copied.html).toContain("<em>EF</em>");
  expect(copied.html).toContain('href="one.md"');
  expect(copied.html).toContain('href="two.md"');
  expect(copied.html).toContain("<table>");
  expect(await source(page)).toBe(
    '[**AB**](one.md "title")[*GH*](two.md "other")',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("partial fenced code copy retains its language and literal punctuation", async ({
  page,
}) => {
  const text = "```js\nAB<>&CD\n```";
  await start(page, text, "B<>&C");
  const copied = await copy(page);
  expect(copied.plain).toBe("B<>&C");
  expect(copied.html).toContain(
    '<code class="language-js">B&lt;&gt;&amp;C</code>',
  );
  expect(await source(page)).toBe(text);
  await richPaste(page, copied.html);
  expect(await source(page)).toBe("```js\nB<>&C\n```");
});
test("partial task copy retains its checked item and style", async ({
  page,
}) => {
  await start(page, "- [x] **ABCD**", "BC");
  const copied = await copy(page);
  expect(copied.plain).toBe("BC");
  expect(copied.html).toMatch(/<input[^>]*checked/u);
  expect(copied.html).toContain("<strong>BC</strong>");
  await richPaste(page, copied.html);
  await expect(page.locator('[data-md-task-checkbox="true"]')).toBeChecked();
  expect(await source(page)).toBe("- [x] **BC**");
});
test("partial cell copy retains table structure, alignment and style", async ({
  page,
}) => {
  const text = "| A |\n| :---: |\n| **ABCD** |";
  await start(page, text, "BC");
  const copied = await copy(page);
  expect(copied.plain).toBe("BC");
  expect(copied.html).toContain('<td align="center"><strong>BC</strong></td>');
  await richPaste(page, copied.html);
  expect(await source(page)).toBe("| **BC** |\n| :---: |");
});
test("own clipboard keeps exact Markdown while external rich copy retains nested styles", async ({
  page,
}) => {
  const text = "***ABCD***";
  await start(page, text, "BC", false, false);
  const copied = await editor(page).evaluate((element) => {
    const data = new DataTransfer();
    const event = new ClipboardEvent("copy", {
      bubbles: true,
      cancelable: true,
      clipboardData: data,
    });
    element.dispatchEvent(event);
    return {
      plain: data.getData("text/plain"),
      markdown: data.getData("application/x-mdeditor-markdown"),
      html: data.getData("text/html"),
      prevented: event.defaultPrevented,
    };
  });
  expect(copied).toMatchObject({
    plain: "BC",
    markdown: "BC",
    prevented: true,
  });
  expect(copied.html).toContain("<em><strong>BC</strong></em>");
  await editor(page).press("ControlOrMeta+End");
  await editor(page).evaluate((element, values) => {
    const data = new DataTransfer();
    for (const [type, value] of [
      ["text/plain", values.plain],
      ["application/x-mdeditor-markdown", values.markdown],
      ["text/html", values.html],
    ])
      data.setData(type!, value!);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  }, copied);
  expect(await source(page)).toBe(text + "BC");
});
test("rich copy removes unsafe URLs and HTML while preserving selected text", async ({
  page,
}) => {
  await start(page, "[**ABCD**](javascript:alert%281%29)", "BC");
  const copied = await copy(page);
  expect(copied.html).toContain("<strong>BC</strong>");
  expect(copied.html).not.toContain("javascript:");
  expect(copied.html).not.toContain("href=");
});

test("actual clipboard paste into a separate rich editor retains the selected style and shared link", async ({
  page,
  context,
}) => {
  await start(
    page,
    '[**ABCD**][shared]\n\n[shared]: one.md "title"',
    "BC",
    true,
  );
  await copy(page);
  const recipient = await context.newPage();
  await recipient.setContent(
    '<div contenteditable="true" role="textbox" aria-label="Rich recipient"></div>',
  );
  const input = recipient.getByRole("textbox", { name: "Rich recipient" });
  await input.focus();
  await input.press("ControlOrMeta+v");
  await expect(input).toHaveText("BC");
  await expect(input.locator("a")).toHaveAttribute("href", "one.md");
  await expect(input.locator("a")).toHaveAttribute("title", "title");
  expect(
    await input.evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const text = walker.nextNode();
      return text?.parentElement
        ? Number(getComputedStyle(text.parentElement).fontWeight)
        : 0;
    }),
  ).toBeGreaterThanOrEqual(700);
  await recipient.close();
});

for (const [text, expected] of [
  ["https://example.com/ABCD", 'href="https://example.com/ABCD"'],
  ["www.example.com/ABCD", 'href="http://www.example.com/ABCD"'],
  ["text <b>ABCD</b>", "<b>ABCD</b>"],
  ["- https://example.com/ABCD", 'href="https://example.com/ABCD"'],
] as const) {
  test(`complete paragraph copy preserves existing semantics: ${text}`, async ({
    page,
  }) => {
    const document = "before\n\n" + text + "\n\nafter";
    await start(page, document, text);
    const copied = await copy(page);
    expect(copied.plain).toBe(text);
    expect(copied.html).toContain(expected);
    expect(copied.html).not.toContain("before");
    expect(copied.html).not.toContain("after");
    expect(await source(page)).toBe(document);
  });
}
