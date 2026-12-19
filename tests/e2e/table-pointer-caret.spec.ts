import { expect, test, type Locator, type Page } from "@playwright/test";

interface PointerExample {
  name: string;
  raw: string;
  text: string;
  offset: number;
  source: number;
  occurrence?: number;
  after?: boolean;
  header?: boolean;
  prefix?: string;
  continuation?: string;
  fallback?: boolean;
}
const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const found: string[] = [];
  errors.set(page, found);
  page.on("pageerror", (error) => found.push(error.stack ?? String(error)));
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

async function clickCharacter(cell: Locator, example: PointerExample) {
  const point = await cell.evaluate((element, data) => {
    const document = element.ownerDocument;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let occurrence = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement?.closest("button")) continue;
      if (node.textContent !== data.text) continue;
      if (occurrence++ !== (data.occurrence ?? 0)) continue;
      const range = document.createRange();
      range.setStart(node, data.offset);
      range.setEnd(node, data.offset + 1);
      const rect = range.getBoundingClientRect();
      const inset = Math.min(2, rect.width * 0.25);
      return {
        x: data.after ? rect.right - inset : rect.left + inset,
        y: (rect.top + rect.bottom) / 2,
      };
    }
    throw new Error(`Missing table text: ${data.text}`);
  }, example);
  await cell.page().mouse.click(point.x, point.y);
}

async function prepare(
  page: Page,
  raw: string,
  options: {
    header?: boolean;
    prefix?: string;
    continuation?: string;
    second?: string;
  } = {},
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const rows = [
    `| ${options.header ? raw : "H"} | K |`,
    "| --- | --- |",
    `| ${options.header ? "body" : raw} | ${options.second ?? "preserved"} |`,
  ];
  const original =
    rows
      .map(
        (line, index) =>
          (index === 0
            ? (options.prefix ?? "")
            : (options.continuation ?? options.prefix ?? "")) + line,
      )
      .join("\n") + "\n\n尾段";
  await editor.fill(original);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格", exact: true });
  const cell = table.locator(
    `[data-row="${options.header ? 0 : 1}"][data-column="0"]`,
  );
  await expect(cell).toBeVisible();
  const source = () =>
    editor
      .locator(".cm-line")
      .evaluateAll((lines) =>
        lines.map((line) => line.textContent ?? "").join("\n"),
      );
  return { editor, table, cell, original, source };
}
const examples: PointerExample[] = [
  {
    name: "Chinese",
    raw: "甲乙丙丁",
    text: "甲乙丙丁",
    offset: 1,
    source: 1,
  },
  {
    name: "bold",
    raw: "前 **中文** 后",
    text: "中文",
    offset: 1,
    source: 5,
  },
  {
    name: "entity",
    raw: "甲 &amp; 乙",
    text: "甲 & 乙",
    offset: 2,
    source: 2,
  },
  {
    name: "start",
    raw: "甲乙丙丁",
    text: "甲乙丙丁",
    offset: 0,
    source: 0,
  },
  {
    name: "last",
    raw: "甲乙丙丁",
    text: "甲乙丙丁",
    offset: 3,
    source: 3,
  },
  {
    name: "bold end",
    raw: "前 **中文** 后",
    text: "中文",
    offset: 1,
    source: 6,
    after: true,
  },
  {
    name: "link label",
    raw: "[中文](https://example.invalid/中文)",
    text: "中文",
    offset: 1,
    source: 2,
  },
  {
    name: "second repeated run",
    raw: "**同文** + **同文**",
    text: "同文",
    offset: 1,
    source: 12,
    occurrence: 1,
  },
  {
    name: "escaped pipe",
    raw: "甲 \\| 乙",
    text: "甲 | 乙",
    offset: 2,
    source: 2,
  },
  {
    name: "escaped stars",
    raw: "\\*中文\\*",
    text: "*中文*",
    offset: 1,
    source: 2,
  },
  {
    name: "escaped star boundary",
    raw: "\\*中文\\*",
    text: "*中文*",
    offset: 0,
    source: 0,
  },
  {
    name: "emoji entity end",
    raw: "前&#x1f642;后",
    text: "前🙂后",
    offset: 3,
    source: 10,
  },
  {
    name: "emoji",
    raw: "甲🙂乙",
    text: "甲🙂乙",
    offset: 3,
    source: 3,
  },
  {
    name: "literal inline code",
    raw: "`a &amp; b`",
    text: "a &amp; b",
    offset: 2,
    source: 3,
  },
  {
    name: "line break",
    raw: "前<br>后",
    text: "后",
    offset: 0,
    source: 5,
  },
  {
    name: "underline HTML",
    raw: "前 <u>中文</u> 后",
    text: "中文",
    offset: 1,
    source: 6,
  },
  {
    name: "strike",
    raw: "~~中文~~",
    text: "中文",
    offset: 1,
    source: 3,
  },
  {
    name: "bare URL",
    raw: "https://example.invalid/path",
    text: "https://example.invalid/path",
    offset: 8,
    source: 8,
  },
  {
    name: "angle URL",
    raw: "<https://example.invalid/path>",
    text: "https://example.invalid/path",
    offset: 8,
    source: 9,
  },
  {
    name: "bare URL fallback",
    raw: "https://example.invalid/path",
    text: "https://example.invalid/path",
    offset: 8,
    source: 8,
    fallback: true,
  },
  {
    name: "angle URL fallback",
    raw: "<https://example.invalid/path>",
    text: "https://example.invalid/path",
    offset: 8,
    source: 9,
    fallback: true,
  },
  {
    name: "literal backslash in autolink",
    raw: "<https://example.invalid/a\\*b>",
    text: "https://example.invalid/a\\*b",
    offset: "https://example.invalid/a\\*b".lastIndexOf("b"),
    source: "<https://example.invalid/a\\*b>".lastIndexOf("b"),
  },
  {
    name: "literal backslash in autolink fallback",
    raw: "<https://example.invalid/a\\*b>",
    text: "https://example.invalid/a\\*b",
    offset: "https://example.invalid/a\\*b".lastIndexOf("b"),
    source: "<https://example.invalid/a\\*b>".lastIndexOf("b"),
    fallback: true,
  },
  {
    name: "header",
    raw: "标题",
    text: "标题",
    offset: 1,
    source: 1,
    header: true,
  },
  {
    name: "quoted cell",
    raw: "引文光标",
    text: "引文光标",
    offset: 2,
    source: 2,
    prefix: "> ",
  },
  {
    name: "nested list cell",
    raw: "**中文**",
    text: "中文",
    offset: 1,
    source: 3,
    prefix: "> - ",
    continuation: ">   ",
  },
  {
    name: "Chinese fallback",
    raw: "甲乙丙丁",
    text: "甲乙丙丁",
    offset: 1,
    source: 1,
    fallback: true,
  },
  {
    name: "bold fallback",
    raw: "前 **中文** 后",
    text: "中文",
    offset: 1,
    source: 5,
    fallback: true,
  },
  {
    name: "entity fallback",
    raw: "甲 &amp; 乙",
    text: "甲 & 乙",
    offset: 2,
    source: 2,
    fallback: true,
  },
];
for (const example of examples) {
  test(`table preview click ${example.name} edits at the clicked character and keeps undo`, async ({
    page,
  }) => {
    if (example.fallback)
      await page.addInitScript(() =>
        Object.defineProperty(document, "caretPositionFromPoint", {
          configurable: true,
          value: undefined,
        }),
      );
    const { editor, cell, original, source } = await prepare(
      page,
      example.raw,
      example,
    );
    await clickCharacter(cell, example);
    const input = cell.getByRole("textbox");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(example.raw);
    await expect
      .poll(() =>
        input.evaluate((element) => {
          const field = element as HTMLTextAreaElement;
          return [field.selectionStart, field.selectionEnd];
        }),
      )
      .toEqual([example.source, example.source]);
    await page.keyboard.insertText("新");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const replacement =
      example.raw.slice(0, example.source) +
      "新" +
      example.raw.slice(example.source);
    await expect.poll(source).toBe(original.replace(example.raw, replacement));
    await editor.press("ControlOrMeta+z");
    await expect.poll(source).toBe(original);
    await editor.press("ControlOrMeta+Shift+z");
    await expect.poll(source).toBe(original.replace(example.raw, replacement));
  });
}
for (const activation of ["padding", "keyboard", "programmatic"] as const) {
  test(`table ${activation} activation keeps the existing end-of-cell behavior`, async ({
    page,
  }) => {
    const raw = "**中文**";
    const { table, original, editor, source } = await prepare(page, "first", {
      second: raw,
    });
    // The second column has no drag control, so its far-right padding is empty.
    const cell = table.locator('td[data-row="1"][data-column="1"]');
    if (activation === "padding") {
      const point = await cell.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.right - 4, y: (rect.top + rect.bottom) / 2 };
      });
      await page.mouse.click(point.x, point.y);
    } else if (activation === "programmatic")
      await cell.evaluate((element) => (element as HTMLElement).click());
    else {
      await cell.focus();
      await cell.press("Enter");
    }
    const input = cell.getByRole("textbox");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(raw);
    expect(
      await input.evaluate(
        (element) => (element as HTMLTextAreaElement).selectionStart,
      ),
    ).toBe(raw.length);
    await page.keyboard.insertText("新");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect.poll(source).toBe(original.replace(raw, raw + "新"));
    await editor.press("ControlOrMeta+z");
    await expect.poll(source).toBe(original);
  });
}
test("Shift clicking still selects a rectangular table range", async ({
  page,
}) => {
  const { table, cell, editor, original, source } = await prepare(page, "甲乙");
  await clickCharacter(cell, {
    name: "rectangle origin",
    raw: "甲乙",
    text: "甲乙",
    offset: 1,
    source: 1,
  });
  await table
    .locator('td[data-row="1"][data-column="1"]')
    .click({ modifiers: ["Shift"] });
  await expect(table.getByRole("status")).toHaveText("已选 1 行 × 2 列");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor).toBeVisible();
  await expect.poll(source).toBe(original);
});
