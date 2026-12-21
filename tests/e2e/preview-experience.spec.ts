import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function loadMarkdown(page: Page, source: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(source);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  return editor;
}

async function sourceText(page: Page): Promise<string> {
  return page
    .getByRole("textbox", { name: "Markdown 源码编辑器" })
    .evaluate((element) =>
      [...element.querySelectorAll(".cm-line")]
        .map((line) => line.textContent)
        .join("\n"),
    );
}

async function paste(page: Page, plain: string, html = "") {
  await page.getByRole("textbox", { name: "Markdown 源码编辑器" }).evaluate(
    (element, data) => {
      const transfer = new DataTransfer();
      transfer.setData("text/plain", data.plain);
      if (data.html) transfer.setData("text/html", data.html);
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { plain, html },
  );
}

async function clickTextCharacter(
  page: Page,
  preview: Locator,
  text: string,
  offset: number,
) {
  const point = await preview.evaluate(
    (element, data) => {
      const walker = element.ownerDocument.createTreeWalker(
        element,
        NodeFilter.SHOW_TEXT,
      );
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.textContent !== data.text) continue;
        const range = element.ownerDocument.createRange();
        range.setStart(node, data.offset);
        range.setEnd(node, data.offset + 1);
        const rect = range.getBoundingClientRect();
        return { x: rect.left + 0.5, y: (rect.top + rect.bottom) / 2 };
      }
      throw new Error(`Preview text missing: ${data.text}`);
    },
    { text, offset },
  );
  await page.mouse.click(point.x, point.y);
}

test("clicking HTML preview places the source caret at the clicked text, ignoring repeated attributes", async ({
  page,
}) => {
  const source =
    '<div title="repeat">repeat <b>中文 repeat</b> &amp; 尾段🙂</div>\n\n结束';
  await loadMarkdown(page, source);
  await clickTextCharacter(
    page,
    page.locator(".cm-md-html-preview"),
    "中文 repeat",
    3,
  );
  await page.keyboard.insertText("X");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => sourceText(page))
    .toBe(source.replace("中文 repeat", "中文 Xrepeat"));
});

test("alert preview click follows nested formatting past repeated link destinations", async ({
  page,
}) => {
  const source = "> [!NOTE]\n> repeat [repeat](repeat) **repeat** 中文\n\n结束";
  await loadMarkdown(page, source);
  await clickTextCharacter(
    page,
    page.locator(".cm-md-extension-alert strong"),
    "repeat",
    2,
  );
  await page.keyboard.insertText("X");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => sourceText(page))
    .toBe(source.replace("**repeat**", "**reXpeat**"));
});

test("formula and diagram keyboard activation locates their editable body", async ({
  page,
}) => {
  const editor = await loadMarkdown(
    page,
    "$$\nx + y\n$$\n\n```mermaid\ngraph TD\nA-->B\n```\n\n结束",
  );
  await page
    .getByRole("button", { name: "编辑 KaTeX 数学源码", exact: true })
    .press("Enter");
  await page.keyboard.insertText("X");
  await expect(editor).toContainText("Xx + y");
  await editor.press("ControlOrMeta+End");
  await page
    .getByRole("button", { name: "编辑 Mermaid 图表源码", exact: true })
    .press("Enter");
  await page.keyboard.insertText("X");
  await expect(editor).toContainText("Xgraph TD");
});

test("rich paste preserves structure and code whitespace, rejects active HTML and undoes once", async ({
  page,
}) => {
  const editor = await loadMarkdown(page, "原文");
  await editor.focus();
  await editor.press("ControlOrMeta+a");
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("clipboard.invalid"))
      requests.push(request.url());
  });
  const html =
    '<h2>资料 中文</h2><p>包含<strong>粗体</strong>和<a href="https://example.com/a">链接</a>。</p><ul><li>第一项</li><li>第二项</li></ul><pre><code class="language-js">a\n\n\nb\n</code></pre><script>alert(1)</script><img src="https://clipboard.invalid/test.png" onerror="alert(1)" alt="示例"><a href="javascript:alert(1)">危险链接</a>';
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor.press("ControlOrMeta+a");
  await paste(page, "资料", html);
  await expect.poll(() => sourceText(page)).toBe("资料");
  expect(requests).toEqual([]);
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => sourceText(page)).toBe("原文");
  // Hybrid previews intentionally load remote Markdown images. Isolate that
  // established rendering behavior from HTML conversion and active content.
  await page.route("https://clipboard.invalid/test.png", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: "" }),
  );
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor.focus();
  await editor.press("ControlOrMeta+a");
  await paste(page, "资料", html);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => sourceText(page)).toContain("## 资料 中文");
  const result = await sourceText(page);
  expect(result).toContain("**粗体**");
  expect(result).toContain("[链接](<https://example.com/a>)");
  expect(result).toContain("- 第一项\n- 第二项");
  expect(result).toContain("```js\na\n\n\nb\n```");
  expect(result).not.toContain("alert(1)");
  expect(result).not.toContain("onerror");
  await expect
    .poll(() => requests)
    .toEqual(["https://clipboard.invalid/test.png"]);
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => sourceText(page)).toBe("原文");
});

test("TSV and HTML tables paste as editable Markdown, while plain paste and code keep tabs", async ({
  page,
}) => {
  const editor = await loadMarkdown(page, "正文");
  await editor.focus();
  await editor.press("ControlOrMeta+a");
  await paste(page, "名称\t数量\r\n中文\t2\r\n");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => sourceText(page))
    .toBe("| 名称 | 数量 |\n| --- | --- |\n| 中文 | 2 |");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor.focus();
  await editor.press("ControlOrMeta+a");
  await paste(
    page,
    "名称\t数量\n中文\t2",
    "<table><tr><th>名称</th><th>数量</th></tr><tr><td><b>中文</b></td><td>2</td></tr></table>",
  );
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => sourceText(page))
    .toBe("| 名称 | 数量 |\n| --- | --- |\n| **中文** | 2 |");
  await editor.press("ControlOrMeta+a");
  // A real browser clipboard checks the user's plain-paste shortcut.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => navigator.clipboard.writeText("A\tB\n1\t2"));
  await editor.press("ControlOrMeta+Shift+v");
  await expect.poll(() => sourceText(page)).toBe("A\tB\n1\t2");
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText("```text\n\n```");
  await editor.press("ControlOrMeta+Home");
  await editor.press("ArrowDown");
  await editor.press("Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor.focus();
  await paste(page, "A\tB\n1\t2");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => sourceText(page)).toBe("```text\nA\tB\n1\t2\n```");
});

test("merged HTML tables with colspan and rowspan expand into aligned GFM tables with undo", async ({
  page,
}) => {
  const editor = await loadMarkdown(page, "正文");
  await editor.focus();
  await editor.press("ControlOrMeta+a");
  await paste(
    page,
    "分类\t指标\n中文组\tQ1\t100\nQ2\t200",
    '<table><thead><tr><th align="left">分类</th><th colspan="2" align="right">指标</th></tr></thead><tbody><tr><td rowspan="2"><strong>中文组</strong></td><td>Q1</td><td>100</td></tr><tr><td>Q2</td><td>200</td></tr></tbody></table>',
  );
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => sourceText(page))
    .toBe(
      [
        "| 分类 | 指标 |  |",
        "| :--- | ---: | ---: |",
        "| **中文组** | Q1 | 100 |",
        "|  | Q2 | 200 |",
      ].join("\n"),
    );
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => sourceText(page)).toBe("正文");
});

test("copy provides rich HTML and exact Markdown for a lossless editor round trip", async ({
  page,
}) => {
  const source = "## 中文\n\n**加粗** 和 [链接](https://example.com)";
  const editor = await loadMarkdown(page, source);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor.press("ControlOrMeta+a");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await editor.press("ControlOrMeta+c");
  const copied = await page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    const item = items[0]!;
    return {
      plain: await (await item.getType("text/plain")).text(),
      html: await (await item.getType("text/html")).text(),
    };
  });
  expect(copied.plain).toBe(source);
  expect(copied.html).toContain("<strong>加粗</strong>");
  await editor.press("ControlOrMeta+v");
  await expect.poll(() => sourceText(page)).toBe(source);
});

test("preview cells edit canonical Markdown, navigate, undo, and retain table layout", async ({
  page,
}, testInfo) => {
  const source =
    "前言\n\n| 名称 | 数量 |\n| --- | ---: |\n| 中文 | 2 |\n\n尾段";
  await loadMarkdown(page, source);
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "中文", exact: true }).click();
  const input = table.getByRole("textbox");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("中文");
  await input.press("ControlOrMeta+a");
  await page.keyboard.insertText("新的中文🙂");
  await expect(input).toHaveValue("新的中文🙂");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| 名称 | 数量 |\n| --- | ---: |\n| 新的中文🙂 | 2 |",
  );
  await input.press("ControlOrMeta+z");
  await expect(input).toHaveValue("中文");
  await input.press(
    process.platform === "darwin" ? "Meta+Shift+z" : "Control+y",
  );
  await expect(input).toHaveValue("新的中文🙂");
  await input.press("Tab");
  await expect(input).toHaveAttribute("aria-label", "表格第 2 行第 2 列");
  await input.press("ControlOrMeta+a");
  await page.keyboard.insertText("3");
  await input.press("Tab");
  await expect(input).toHaveAttribute("aria-label", "表格第 3 行第 1 列");
  await page.keyboard.insertText("下一行");
  await expect(table).toHaveAttribute("data-md-source-block", /下一行/u);
  await table.getByRole("button", { name: "当前列居中对齐" }).click();
  await expect(
    table.getByRole("columnheader", { name: "名称" }),
  ).toHaveAttribute("align", "center");
  await page.screenshot({
    path: testInfo.outputPath("table-cell-editing.png"),
    fullPage: true,
  });
  const accessibility = await new AxeBuilder({ page })
    .include(".cm-md-table-preview")
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await input.press("Escape");
  await expect(input).toHaveCount(0);
  await expect(table).toBeVisible();
  await table.getByRole("cell", { name: "3", exact: true }).click();
  await table.getByRole("button", { name: "编辑表格源码" }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await page.keyboard.insertText("X");
  await expect(editor).toContainText("X3");
});

test("empty and short-row cells preserve neighboring text, pipes and multiline input", async ({
  page,
}) => {
  await loadMarkdown(
    page,
    "| A | B | C |\n| --- | --- | --- |\n| 一 |\n\n结束",
  );
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell").nth(2).click();
  const input = table.getByRole("textbox");
  await expect(input).toHaveValue("");
  await page.keyboard.insertText("甲|乙\n丙");
  await expect(input).toHaveValue("甲\\|乙<br>丙");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B | C |\n| --- | --- | --- |\n| 一 |  | 甲\\|乙<br>丙 |",
  );
  await input.press("Escape");
  await expect(table.getByRole("cell").nth(2)).toHaveText("甲|乙丙");
});

test("Escape leaves a document-only table in preview and keyboard activation restores source", async ({
  page,
}) => {
  const source = "| A | B |\n| --- | --- |\n| 中文 | 二 |";
  await loadMarkdown(page, source);
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "中文", exact: true }).click();
  await table.getByRole("textbox").press("Escape");
  await expect(table.getByRole("textbox")).toHaveCount(0);
  await expect(table).toBeFocused();
  await table.press("F2");
  await page.keyboard.insertText("新");
  await expect(
    page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
  ).toContainText("新中文");
});

test("spreadsheet ranges paste into existing cells, expand the table and undo together", async ({
  page,
}) => {
  const source = "| A | B |\n| --- | --- |\n| keep | old |\n\n结束";
  await loadMarkdown(page, source);
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "old", exact: true }).click();
  await table.getByRole("textbox").evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "中文\t两列\n第二行\t🙂");
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B |  |\n| --- | --- | --- |\n| keep | 中文 | 两列 |\n|  | 第二行 | 🙂 |",
  );
  await expect(table.getByRole("textbox")).toBeFocused();
  await table.getByRole("textbox").press("ControlOrMeta+z");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    source.split("\n\n")[0]!,
  );
  await expect(table.getByRole("textbox")).toHaveValue("old");
});

test("grid paste preserves authored Markdown outside the destination and undoes once", async ({
  page,
}) => {
  const original =
    "| A | B | C |\n|  :----- | ------: | :-------: |\n| a\\|b  | old   | third |\n| short  |\n| stay | wide   | exact |";
  await loadMarkdown(page, original + "\n\nAfter");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "old", exact: true }).click();
  const input = table.getByRole("textbox");
  await input.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "新值\t新列");
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    original.replace("old", "新值").replace("third", "新列"),
  );
  await expect(input).toBeFocused();
  await input.press("ControlOrMeta+z");
  await expect(table).toHaveAttribute("data-md-source-block", original);
  await expect(input).toHaveValue("old");
});

test("continuous cell typing preserves interior and edge spaces without accumulating padding", async ({
  page,
}) => {
  await loadMarkdown(page, "| A | B |\n| --- | --- |\n|  | 二 |\n\n结束");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell").first().click();
  const input = table.getByRole("textbox");
  await input.pressSequentially(" hello world ");
  await expect(input).toHaveValue(" hello world ");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B |\n| --- | --- |\n|  hello world  | 二 |",
  );
  await input.press("Home");
  await input.press("Delete");
  await expect(input).toHaveValue("hello world ");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B |\n| --- | --- |\n| hello world  | 二 |",
  );
});

test("cell formatting shortcuts and toolbar return focus and selection to the cell", async ({
  page,
}) => {
  await loadMarkdown(page, "| A | B |\n| --- | --- |\n| 中文 | 二 |\n\n结束");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "中文", exact: true }).click();
  const input = table.getByRole("textbox");
  await input.press("ControlOrMeta+a");
  await input.press("ControlOrMeta+b");
  await expect(input).toHaveValue("**中文**");
  await expect(input).toBeFocused();
  await page
    .getByRole("button", { name: "斜体（Ctrl/⌘ I）", exact: true })
    .click();
  await expect(input).toHaveValue("***中文***");
  await expect(input).toBeFocused();
  await page.keyboard.insertText("修改");
  await expect(input).toHaveValue("***修改***");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    /\| \*\*\*修改\*\*\* \| 二 \|/u,
  );
});

test("table rectangular selection copies spreadsheet cells and clears them in one undo", async ({
  page,
}) => {
  const source =
    "| A | B | C |\n| --- | --- | --- |\n| a1 | **b1** | c1 |\n| a2 | b2 | c2 |\n\n结束";
  await loadMarkdown(page, source);
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "a1", exact: true }).click();
  await table
    .getByRole("cell", { name: "b2", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(table.getByRole("status")).toHaveText("已选 2 行 × 2 列");
  await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.keyboard.press("ControlOrMeta+c");
  expect(
    (await page.evaluate(() => navigator.clipboard.readText())).replace(
      /\r\n?/gu,
      "\n",
    ),
  ).toBe("a1\tb1\na2\tb2");
  await table.getByRole("button", { name: "清空所选单元格" }).click();
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B | C |\n| --- | --- | --- |\n|  |  | c1 |\n|  |  | c2 |",
  );
  await table.getByRole("cell", { name: "c1", exact: true }).click();
  await table.getByRole("textbox").press("ControlOrMeta+z");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    source.split("\n\n")[0]!,
  );
  await expect(table).toBeFocused();
  await expect(table.getByRole("status")).toHaveText("已选 2 行 × 2 列");
  await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
  await table.getByRole("cell", { name: "a1", exact: true }).click();
  await table.getByRole("textbox").press("Escape");
  await table.getByRole("cell", { name: "a1", exact: true }).focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(table.getByRole("status")).toHaveText("已选 2 行 × 2 列");
  await table
    .locator('[data-selected="true"]')
    .last()
    .evaluate((element) => {
      const data = new DataTransfer();
      data.setData("text/plain", "替换");
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
  await expect(table.getByRole("status")).toHaveText("已选 2 行 × 2 列");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B | C |\n| --- | --- | --- |\n| 替换 | 替换 | c1 |\n| 替换 | 替换 | c2 |",
  );
});

test("table row and column drag preserve values, alignment and undo", async ({
  page,
}) => {
  const source = "| A | B |\n| :--- | ---: |\n| 一 | 1 |\n| 二 | 2 |\n\n结束";
  await loadMarkdown(page, source);
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table
    .getByRole("button", { name: "拖动第 1 行", exact: true })
    .dragTo(table.getByRole("cell", { name: "二", exact: true }));
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B |\n| :--- | ---: |\n| 二 | 2 |\n| 一 | 1 |",
  );
  await table.getByRole("textbox").press("Escape");
  await table
    .getByRole("button", { name: "拖动第 1 列", exact: true })
    .dragTo(table.getByRole("columnheader", { name: "B", exact: true }));
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| B | A |\n| ---: | :--- |\n| 2 | 二 |\n| 1 | 一 |",
  );
  await table.getByRole("textbox").press("ControlOrMeta+z");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B |\n| :--- | ---: |\n| 二 | 2 |\n| 一 | 1 |",
  );
});

async function holdTableDrag(page: Page, handle: Locator, target: Locator) {
  const start = (await handle.boundingBox())!;
  const end = (await target.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {
    steps: 12,
  });
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
}

test("a row can be dragged from its active first cell and previews the whole destination row", async ({
  page,
}) => {
  const source =
    "| A | B |\n| :--- | ---: |\n| 一 | 1 |\n| 二 | 2 |\n| 三 | 3 |";
  await loadMarkdown(page, source + "\n\n结束");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  const handle = table.getByRole("button", {
    name: "拖动第 1 行",
    exact: true,
  });
  await table.getByRole("cell", { name: "一", exact: true }).click();
  await expect(table.getByRole("textbox")).toBeFocused();
  await expect(handle).toBeVisible();
  await holdTableDrag(
    page,
    handle,
    table.getByRole("columnheader", { name: "A", exact: true }),
  );
  await expect(table.locator("[data-table-reorder-target]")).toHaveCount(0);
  await page.mouse.up();
  await expect(table).toHaveAttribute("data-md-source-block", source);

  await holdTableDrag(
    page,
    handle,
    table.getByRole("cell", { name: "三", exact: true }),
  );
  const highlighted = table.locator('tr[data-table-reorder-target="row"]');
  await expect(highlighted).toHaveCount(1);
  await expect(
    highlighted.getByRole("cell", { name: "三", exact: true }),
  ).toBeVisible();
  await expect(
    highlighted.getByRole("cell", { name: "3", exact: true }),
  ).toBeVisible();
  await expect(table).toHaveAttribute("data-md-source-block", source);
  await page.mouse.up();
  await expect(highlighted).toHaveCount(0);
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B |\n| :--- | ---: |\n| 二 | 2 |\n| 三 | 3 |\n| 一 | 1 |",
  );
  const moved = table.getByRole("textbox", { name: "表格第 4 行第 1 列" });
  await expect(moved).toHaveValue("一");
  await expect(moved).toBeFocused();
  await moved.press("ControlOrMeta+z");
  await expect(table).toHaveAttribute("data-md-source-block", source);
});

test("column dragging highlights the whole destination and escape clears the preview", async ({
  page,
}) => {
  const source =
    "| A | B | C |\n| :--- | ---: | :---: |\n| 一 | 1 | 3 |\n| 二 | 2 | 4 |";
  await loadMarkdown(page, source + "\n\n结束");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  const handle = table.getByRole("button", {
    name: "拖动第 1 列",
    exact: true,
  });
  await holdTableDrag(
    page,
    handle,
    table.getByRole("cell", { name: "3", exact: true }),
  );
  const highlighted = table.locator('[data-table-reorder-target="column"]');
  await expect(highlighted).toHaveCount(3);
  await expect(highlighted.first()).toHaveAttribute("aria-label", "C");
  await expect(highlighted.last()).toHaveAttribute("aria-label", "4");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(highlighted).toHaveCount(0);
  await expect(table).toHaveAttribute("data-md-source-block", source);

  await table.getByRole("columnheader", { name: "A", exact: true }).click();
  await expect(table.getByRole("textbox")).toBeFocused();
  await expect(handle).toBeVisible();
  await handle.dragTo(
    table.getByRole("columnheader", { name: "C", exact: true }),
  );
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| B | C | A |\n| ---: | :---: | :--- |\n| 1 | 3 | 一 |\n| 2 | 4 | 二 |",
  );
  await expect(
    table.getByRole("textbox", { name: "表格第 1 行第 3 列" }),
  ).toBeFocused();
});

test("cell composition keeps the same input DOM and commits Chinese once", async ({
  page,
}) => {
  await loadMarkdown(page, "| A | B |\n| --- | --- |\n|  | 二 |\n\n结束");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell").first().click();
  const input = table.getByRole("textbox");
  await input.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement;
    textarea.dataset.compositionIdentity = "stable";
    textarea.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    for (const value of ["zhong", "中文"]) {
      textarea.value = value;
      textarea.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertCompositionText",
          data: value,
          isComposing: true,
        }),
      );
      if (!textarea.isConnected)
        throw new Error("composition input was detached");
    }
    textarea.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中文" }),
    );
  });
  await expect(input).toHaveAttribute("data-composition-identity", "stable");
  await expect(input).toHaveValue("中文");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| A | B |\n| --- | --- |\n| 中文 | 二 |",
  );
  await input.press("ControlOrMeta+z");
  await expect(input).toHaveValue("");
});

test("consecutive previews collapse only their own source lines and preserve real blank paragraphs", async ({
  page,
}) => {
  const block = "| A | B |\n| --- | --- |\n| 一 | 二 |";
  const source = `${block}\n\n\n${block}\n\n结束`;
  const editor = await loadMarkdown(page, source);
  await expect(page.locator(".cm-md-table-preview")).toHaveCount(2);
  const spacing = () =>
    page.locator(".cm-md-table-preview").evaluateAll((elements) => {
      const first = elements[0]!.parentElement!,
        second = elements[1]!.parentElement!;
      return {
        gap:
          second.getBoundingClientRect().top -
          first.getBoundingClientRect().bottom,
        lineHeight: parseFloat(getComputedStyle(first).lineHeight),
      };
    });
  const initial = await spacing();
  expect(Math.abs(initial.gap - 2 * initial.lineHeight)).toBeLessThan(0.75);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => sourceText(page)).toBe(source);
  await editor.press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-md-table-preview")).toHaveCount(2);
  const returned = await spacing();
  expect(Math.abs(returned.gap - 2 * returned.lineHeight)).toBeLessThan(0.75);
});

test("split preview keeps normal table-to-paragraph spacing and has no editing controls", async ({
  page,
}) => {
  await loadMarkdown(page, "| A | B |\n| --- | --- |\n| 一 | 二 |\n\n表格之后");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(frame.locator("table")).toBeVisible();
  await expect(frame.locator(".cm-md-table-tools")).toHaveCount(0);
  const gap = await frame.locator("table").evaluate((table) => {
    const paragraph = [...table.ownerDocument.querySelectorAll("p")].find(
      (item) => item.textContent === "表格之后",
    );
    if (!paragraph) throw new Error("Following paragraph missing");
    return (
      paragraph.getBoundingClientRect().top -
      table.getBoundingClientRect().bottom
    );
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(80);
});

for (const rows of [2, 20]) {
  test(`table preview does not reserve ${rows} hidden source lines below the table`, async ({
    page,
  }, testInfo) => {
    const source = [
      "表格之前",
      "",
      "| 名称 | 数量 |",
      "| --- | ---: |",
      ...Array.from({ length: rows }, (_, i) => `| 项目 ${i + 1} | ${i + 1} |`),
      "",
      "表格之后",
    ].join("\n");
    const editor = await loadMarkdown(page, source);
    const table = page.locator(".cm-md-table-preview");
    await expect(table).toHaveCount(1);
    const gap = () =>
      page.evaluate(() => {
        const preview = document.querySelector(".cm-md-table-preview");
        const following = [...document.querySelectorAll(".cm-line")].find(
          (line) => line.textContent === "表格之后",
        );
        if (!preview || !following) return null;
        return (
          following.getBoundingClientRect().top -
          preview.getBoundingClientRect().bottom
        );
      });
    await page.screenshot({
      path: testInfo.outputPath("table-spacing.png"),
      fullPage: true,
    });
    await expect.poll(gap).not.toBeNull();
    await expect.poll(gap).toBeLessThan(80);
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect
      .poll(() =>
        editor.evaluate((element) =>
          [...element.querySelectorAll(".cm-line")]
            .map((line) => line.textContent)
            .join("\n"),
        ),
      )
      .toBe(source);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await expect.poll(gap).toBeLessThan(80);
  });
}
