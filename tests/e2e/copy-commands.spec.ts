import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const fixture = "# 复制体验\n\n**中文ABCD** 与 [链接](https://example.com)\n";
async function start(
  page: Page,
  mode = "混合",
  text = fixture,
  selected = "BC",
) {
  await page.addInitScript(() => {
    let value = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          value = text;
          return Promise.resolve();
        },
        readText: () => Promise.resolve(value),
      },
    });
  });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < [...text.slice(0, text.indexOf(selected))].length; i++)
    await editor(page).press("ArrowRight");
  for (let i = 0; i < [...selected].length; i++) {
    await editor(page).press("Shift+ArrowRight");
  }
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await editor(page).focus();
}
for (const [format, expected] of [
  ["markdown", "**BC**"],
  ["html", "<p><strong>BC</strong></p>"],
  ["plain", "BC"],
])
  test(`More copies the retained semantic ${format} selection without adding undo`, async ({
    page,
  }) => {
    await start(page);
    await page.locator(".format-menu > summary").click();
    await page.locator(`[data-copy-format="${format}"]`).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(expected);
    await expect(editor(page)).toBeFocused();
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe("");
    await editor(page).press("ControlOrMeta+Shift+z");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor(page).locator(".cm-line")).toHaveText(
      fixture.split("\n"),
    );
  });

async function source(page: Page) {
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const copy = line.cloneNode(true) as HTMLElement;
          copy
            .querySelectorAll<HTMLElement>("[data-md-source-mark]")
            .forEach((mark) => {
              mark.textContent = mark.dataset.mdSourceMark ?? "";
            });
          copy
            .querySelectorAll(".cm-placeholder")
            .forEach((node) => node.remove());
          return copy.textContent ?? "";
        })
        .join("\n"),
    );
}
async function activate(page: Page, format: string) {
  await page.locator(".format-menu > summary").click();
  await page.locator(`[data-copy-format="${format}"]`).click();
}
for (const mode of ["源码", "混合"])
  test(`copy shortcut uses the ${mode} semantics and leaves subsequent typing independently undoable`, async ({
    page,
  }) => {
    await start(page, mode);
    await editor(page).press("ControlOrMeta+Shift+c");
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(mode === "源码" ? "BC" : "**BC**");
    await page.keyboard.insertText("新😀");
    await editor(page).press("ControlOrMeta+z");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect.poll(() => source(page)).toBe(fixture);
  });

test("palette aliases expose each copy format on the retained selection", async ({
  page,
}) => {
  await start(page);
  for (const [query, label, expected] of [
    ["复制为Markdown", "编辑：复制为 Markdown", "**BC**"],
    ["复制网页代码", "编辑：复制为 HTML 代码", "<p><strong>BC</strong></p>"],
    ["无格式复制", "编辑：复制为纯文本", "BC"],
  ]) {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "命令面板" });
    await palette.getByRole("combobox", { name: "搜索命令" }).fill(query!);
    await palette.getByRole("option", { name: label, exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(expected);
    await expect(editor(page)).toBeFocused();
  }
  await expect.poll(() => source(page)).toBe(fixture);
});

test("plain text copy preserves readable prose, hard breaks, image labels and literal code", async ({
  page,
}) => {
  const text = [
    "# **交接** &amp; 🧪",
    "",
    "[查看 *资料*](https://example.com) 与 ![流程图](flow.png)  ",
    "下一行",
    "普通软换行",
    "",
    "- [x] 完成",
    "- [ ] 待办",
    "",
    "```js",
    '  const literal = "**标记**";',
    "  <next>&",
    "```",
  ].join("\n");
  await start(page, "源码", text, "");
  await editor(page).press("ControlOrMeta+a");
  await activate(page, "plain");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(
      [
        "交接 & 🧪",
        "",
        "查看 资料 与 流程图",
        "下一行 普通软换行",
        "",
        "☑ 完成",
        "☐ 待办",
        "",
        '  const literal = "**标记**";',
        "  <next>&",
        "",
      ].join("\n"),
    );
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe(text);
});

test("plain text copy leaves the previous clipboard intact when only a delimiter is selected", async ({
  page,
}) => {
  await start(page, "源码", "标记 **正文**", "**");
  await page.evaluate(() => navigator.clipboard.writeText("之前的内容"));
  await activate(page, "plain");
  await expect(page.locator(".document-notice")).toContainText(
    "没有可复制的内容",
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "之前的内容",
  );
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("**");
});

test("copy failure preserves the clipboard, source and selected text for retry", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () =>
      Promise.reject(new DOMException("Denied", "NotAllowedError"));
  });
  await activate(page, "html");
  await expect(page.locator(".document-notice")).toContainText("复制失败");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe(fixture);
  await page.keyboard.insertText("新");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  // Hybrid replacement retains the existing inline-style boundary before D.
  await expect
    .poll(() => source(page))
    .toBe(fixture.replace("BC", "新**<!---->**"));
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(fixture);
});

test("collapsed copy uses the current line and blank lines do not overwrite previous content", async ({
  page,
}) => {
  await start(page, "源码", "first\n\n## 中文标题\nlast", "标题");
  await editor(page).press("ArrowRight");
  await activate(page, "markdown");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("## 中文标题");
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await activate(page, "markdown");
  await expect(page.locator(".document-notice")).toContainText(
    "没有可复制的内容",
  );
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("## 中文标题");
});

test("active cell copy returns its selected style or entire content, and rectangle copy keeps a table", async ({
  page,
}) => {
  const text =
    "| A | B |\n| --- | :---: |\n| first | **中文** |\n| last | next |\n\nafter";
  await start(page, "混合", text, "after");
  await page.locator(".cm-md-table-preview td").nth(1).dblclick();
  const input = page.locator(".cm-md-cell-input");
  await input.press("ControlOrMeta+a");
  await activate(page, "markdown");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("**中文**");
  await expect(input).toBeFocused();
  await activate(page, "html");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("<p><strong>中文</strong></p>");
  await input.press("ArrowRight");
  await activate(page, "markdown");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("**中文**");
  await input.press("Escape");
  const cells = page.locator(".cm-md-table-preview td");
  await cells.nth(0).click();
  await cells.nth(3).click({ modifiers: ["Shift"] });
  await activate(page, "markdown");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("| first | **中文** |\n| --- | :---: |\n| last | next |");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => source(page)).toBe(text);
});

test("plain text copy keeps table cell text and selected rectangles as quoted TSV", async ({
  page,
}) => {
  const text =
    '| A | B |\n| --- | --- |\n| **改期** | [查看](https://example.com) |\n| 多行<br>内容 | "" |\n\n文末';
  await start(page, "混合", text, "文末");
  const cells = page.locator(".cm-md-table-preview td");
  await cells.nth(0).dblclick();
  const field = page.locator(".cm-md-cell-input");
  await field.press("End");
  await activate(page, "plain");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("改期");
  await expect(field).toBeFocused();
  await field.press("Escape");
  await cells.nth(0).click();
  await cells.nth(3).click({ modifiers: ["Shift"] });
  await activate(page, "plain");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('改期\t查看\n"多行\n内容"\t""""""');
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => source(page)).toBe(text);
});

test("copy shortcut can be rebound and survives reload without taking over a search input", async ({
  page,
}) => {
  await start(page);
  await page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u })
    .click();
  await page.getByRole("tab", { name: "快捷键", exact: true }).click();
  await page
    .getByRole("combobox", { name: "复制为 Markdown快捷键", exact: true })
    .selectOption("Mod-Alt-c");
  await page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u })
    .click();
  await editor(page).press("ControlOrMeta+Alt+c");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("**BC**");
  await page.reload();
  await page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u })
    .click();
  await page.getByRole("tab", { name: "快捷键", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "复制为 Markdown快捷键", exact: true }),
  ).toHaveValue("Mod-Alt-c");
  await page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u })
    .click();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const search = page.getByRole("combobox", { name: "搜索命令" });
  await search.fill("复制");
  await page.evaluate(() => navigator.clipboard.writeText("unchanged"));
  await search.press("ControlOrMeta+Alt+c");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("unchanged");
  await expect(search).toBeFocused();
});

for (const width of [320, 360])
  test(`copy actions are visible and accessible in the narrow menu at ${width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page);
    await page.locator(".format-menu > summary").click();
    await expect(
      page.getByRole("button", { name: "复制为 Markdown", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "复制为 HTML 代码", exact: true }),
    ).toBeVisible();
    expect(
      await page.locator(".clipboard-section").evaluate((section) => {
        const bounds = section.getBoundingClientRect();
        return (
          bounds.left >= 0 &&
          bounds.right <= innerWidth &&
          section.scrollWidth <= section.clientWidth
        );
      }),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).include(".editor-toolbar").analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`copy-menu-${width}.png`),
    });
  });

test("HTML code copy sanitizes unsafe markup while Markdown source copy keeps literal source", async ({
  page,
}) => {
  const text =
    '<p onclick="bad()">中文 <strong>safe</strong><script>bad()</script></p>';
  await start(page, "源码", text, text);
  await activate(page, "html");
  const html = await page.evaluate(() => navigator.clipboard.readText());
  expect(html).toContain("<strong>safe</strong>");
  expect(html).not.toMatch(/<script|onclick/iu);
  await activate(page, "markdown");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(text);
});

test("a delayed clipboard result does not move focus or publish an old notice in another document", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const original = navigator.clipboard.writeText.bind(navigator.clipboard);
    const clipboard = navigator.clipboard as Clipboard & {
      finishWrite?: () => void;
    };
    clipboard.writeText = (text) =>
      new Promise<void>((resolve) => {
        clipboard.finishWrite = () => {
          void original(text).then(resolve);
        };
      });
  });
  await activate(page, "markdown");
  await editor(page).press("ControlOrMeta+n");
  await expect(page.getByRole("tab", { name: /未命名 2/u })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.evaluate(() => {
    (
      navigator.clipboard as Clipboard & { finishWrite: () => void }
    ).finishWrite();
  });
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("**BC**");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe("");
  await expect(page.locator(".document-notice")).not.toContainText("已复制为");
});
