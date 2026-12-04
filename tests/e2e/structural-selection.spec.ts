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
  const from = text.indexOf("CD"),
    to = text.indexOf("GH");
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < (backward ? to : from); id++)
    await editor(page).press("ArrowRight");
  for (let id = from; id < to; id++)
    await editor(page).press(backward ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  if (hybrid)
    await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  if (hybrid)
    await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  const copied = await editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
    return data.getData("text/plain");
  });
  expect(copied).toBe(text.slice(from, to));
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

for (const backward of [false, true]) {
  for (const key of ["Backspace", "Delete", "Enter", "Shift+Enter"]) {
    test(`raw code endpoint ${key}, reverse=${backward}, retains code and one undo`, async ({
      page,
    }) => {
      const text = "```js\nABCD\n```\n\n*EFGH*";
      await start(page, text, backward);
      await editor(page).press(key);
      const body = key.includes("Enter") ? "AB\n" : "AB";
      expect(await source(page)).toBe("```js\n" + body + "\n```\n\n*GH*");
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });
  }
}
for (const key of ["Delete", "Enter", "Shift+Enter"]) {
  test(`partial table endpoint ${key} preserves the header and cell formatting`, async ({
    page,
  }) => {
    const text =
      "| H | K |\n| :--- | ---: |\n| **ABCD** | selected |\n\n*EFGH*";
    await start(page, text, true);
    await editor(page).press(key);
    expect(await source(page)).toBe(
      "| H | K |\n| :--- | ---: |\n| **AB" +
        (key.includes("Enter") ? "<br>" : "") +
        "** |  |\n\n*GH*",
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}
test("typing in a retained linked table cell preserves its link, styles and later input", async ({
  page,
}, testInfo) => {
  const text =
    '| H | K |\n| :--- | ---: |\n| [**ABCD**](one.md "title") | selected |\n\n*EFGH*';
  await start(page, text, true);
  await page.keyboard.insertText("X|Z\nY");
  await page.keyboard.insertText("Q");
  const expected =
    '| H | K |\n| :--- | ---: |\n| [**ABX\\|Z<br>YQ**](one.md "title") |  |\n\n*GH*';
  expect(await source(page)).toBe(expected);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("ControlOrMeta+End");
  await page.locator(".statusbar").click();
  await expect(page.locator(".cm-md-table-preview td a")).toHaveText("ABX|ZYQ");
  await expect(page.locator(".cm-md-table-preview td a")).toHaveAttribute(
    "href",
    "one.md",
  );
  await expect(page.locator(".cm-md-table-preview td strong")).toHaveCSS(
    "font-weight",
    "700",
  );
  await page.screenshot({
    path: testInfo.outputPath("structural-table-input.png"),
  });
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(expected.replace("YQ", "Y"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("actual clipboard paste keeps a closing fence literal and later typing inside code", async ({
  page,
  context,
}, testInfo) => {
  const text = "```js\nABCD\n```\n\n*EFGH*";
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page, text, true);
  await page.evaluate(() => navigator.clipboard.writeText("\n```\n*X* | Y"));
  await editor(page).press("ControlOrMeta+v");
  await page.keyboard.insertText("Q");
  await expect(
    page.locator('[data-format-command="codeBlock"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-format-command="italic"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.screenshot({
    path: testInfo.outputPath("structural-code-paste.png"),
  });
  expect(await source(page)).toBe("````js\nAB\n```\n*X* | YQ\n````\n\n*GH*");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("````js\nAB\n```\n*X* | Y\n````\n\n*GH*");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("right-side partial code retains its language while typing continues in prose", async ({
  page,
}) => {
  const text = "**ABCD**\n\n```py\nEFGH\n```";
  await start(page, text);
  await page.keyboard.insertText("X");
  await page.keyboard.insertText("Y");
  expect(await source(page)).toBe("**ABXY**\n\n```py\nGH\n```");
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("Markdown paste stays in a retained cell and keeps its own link", async ({
  page,
}) => {
  const text =
    '| H | K |\n| :--- | ---: |\n| [**ABCD**](one.md "title") | selected |\n\n*EFGH*';
  await start(page, text, true);
  await editor(page).evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "[X|Z](two.md)\nY");
    data.setData("application/x-mdeditor-markdown", "[X|Z](two.md)\nY");
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  });
  expect(await source(page)).toBe(
    '| H | K |\n| :--- | ---: |\n| [**AB**](one.md "title")<!---->[X\\|Z](two.md)<br>Y |  |\n\n*GH*',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("Source mode keeps literal cross-code deletion", async ({ page }) => {
  const text = "```js\nABCD\n```\n\n*EFGH*";
  await start(page, text, false, false);
  await editor(page).press("Delete");
  expect(await source(page)).toBe("```js\nABGH*");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
