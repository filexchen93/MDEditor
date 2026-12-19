import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).click();
  await page.keyboard.insertText(text);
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
            .forEach((item) => item.remove());
          return copy.textContent ?? "";
        })
        .join("\n"),
    );
}

test("hybrid Enter starts a paragraph and Shift Enter retains a line break", async ({
  page,
}) => {
  await start(page, "甲");
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("乙");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.insertText("丙");
  expect(await source(page)).toBe("甲\n\n乙\n丙");
});

test("table formatting retains a backward selection", async ({ page }) => {
  await start(page, "| 列 |\n| --- |\n| ABCD |");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "ABCD", exact: true }).click();
  const input = table.getByRole("textbox");
  await input.evaluate((element) => {
    const cell = element as HTMLTextAreaElement;
    cell.setSelectionRange(1, 3, "backward");
    cell.dispatchEvent(new Event("select", { bubbles: true }));
  });
  await page.locator('.editor-toolbar [data-format-command="bold"]').click();
  await expect(input).toHaveValue("A**BC**D");
  expect(
    await input.evaluate(
      (element) => (element as HTMLTextAreaElement).selectionDirection,
    ),
  ).toBe("backward");
});

for (const [text, expected] of [
  ["## 标题", "## 标题\n\n正文"],
  ["- 清单", "- 清单\n- 正文"],
  ["```\n代码\n```", "```\n代码\n正文\n```"],
] as const) {
  test(`hybrid paragraph Enter preserves the existing structure of ${text}`, async ({
    page,
  }) => {
    await start(page, text);
    if (text.startsWith("```")) {
      await editor(page).press("ControlOrMeta+Home");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("End");
    } else await editor(page).press("ControlOrMeta+End");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("正文");
    expect(await source(page)).toBe(expected);
  });
}

test("hybrid paragraph breaks preserve both styled halves and undo independently", async ({
  page,
}) => {
  await start(page, "***ABCD***");
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  expect(await source(page)).toBe("***AB***\n\n***CD***");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("***ABCD***");
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("源码续行");
  expect(await source(page)).toBe("***ABCD***\n源码续行");
});

test("table Shift Enter inserts a cell line break and Ctrl Enter inserts a reversible row", async ({
  page,
}) => {
  const text = "| 列 | 邻列 |\n| --- | --- |\n| AB | 保留 |\n| EF | 原行 |";
  await start(page, text);
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "AB", exact: true }).click();
  const input = table.getByRole("textbox");
  await input.press("End");
  await input.press("Shift+Enter");
  await page.keyboard.insertText("CD");
  await expect(input).toHaveValue("AB<br>CD");
  await expect(input).toHaveAttribute("aria-label", "表格第 2 行第 1 列");
  const beforeRow = text.replace("AB", "AB<br>CD");
  await input.press("ControlOrMeta+Enter");
  await expect(input).toHaveAttribute("aria-label", "表格第 3 行第 1 列");
  await expect(input).toHaveValue("");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    beforeRow.replace("| EF", "|  |  |\n| EF"),
  );
  await input.press("ControlOrMeta+z");
  await expect(table).toHaveAttribute("data-md-source-block", beforeRow);
});

const tableOnly = "| 列 |\n| --- |\n| AB |";
for (const [direction, label] of [
  [-1, "表格前插入段落"],
  [1, "表格后插入段落"],
] as const) {
  test(`${label} creates a writing position and retains a reversible table`, async ({
    page,
  }, testInfo) => {
    await start(page, tableOnly);
    const table = page.getByRole("group", { name: "Markdown 表格" });
    await table.getByRole("button", { name: label, exact: true }).click();
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("新段");
    await expect(table).toBeVisible();
    await expect(table).toHaveAttribute("data-md-source-block", tableOnly);
    if (direction > 0)
      await expect(page.locator(".document-statistics")).toHaveAttribute(
        "aria-label",
        new RegExp(
          `，${[...tableOnly.replaceAll("\n", "")].length + 2} 字符，`,
        ),
      );
    if (direction > 0)
      await page.screenshot({
        path: testInfo.outputPath("table-adjacent-paragraph.png"),
      });
    expect(await source(page)).toBe(
      direction < 0 ? "新段\n\n" + tableOnly : tableOnly + "\n\n新段",
    );
    await editor(page).press("ControlOrMeta+z");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(tableOnly);
  });
}

test("table arrows retain columns and enter the neighbouring prose at visual boundaries", async ({
  page,
}) => {
  const text = "前言\n\n| A | B |\n| --- | --- |\n| AB | CD |\n\n尾段";
  await start(page, text);
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "CD", exact: true }).click();
  const input = table.getByRole("textbox");
  await input.press("Home");
  await input.press("ArrowRight");
  await input.press("ArrowUp");
  await expect(input).toHaveValue("B");
  expect(
    await input.evaluate(
      (element) => (element as HTMLTextAreaElement).selectionStart,
    ),
  ).toBe(1);
  await input.press("ArrowUp");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("X");
  await table.getByRole("cell", { name: "CD", exact: true }).click();
  await input.press("End");
  await input.press("ArrowDown");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("Y");
  expect(await source(page)).toBe(
    text.replace("前言", "前言X").replace("尾段", "Y尾段"),
  );
});

test("a split collapsed link retains its shared destination and permits ordinary body typing", async ({
  page,
}) => {
  const text = "[ABCD][]\n\n[ABCD]: target.md";
  await start(page, text);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("正文");
  expect(await source(page)).toBe(
    "[AB][ABCD]\n\n正文[CD][ABCD]\n\n[ABCD]: target.md",
  );
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("a split styled Setext title remains a heading and starts ordinary prose", async ({
  page,
}, testInfo) => {
  await start(page, "**写作体验**\n---");
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("继续");
  const expected = "**写作**\n---\n\n继续**体验**";
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    /，17 字符，/,
  );
  await page.screenshot({
    path: testInfo.outputPath("styled-heading-paragraph.png"),
  });
  expect(await source(page)).toBe(expected);
});

test("cell selection and composition keep their native keys without navigating away", async ({
  page,
}) => {
  await start(page, tableOnly);
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "AB", exact: true }).click();
  const input = table.getByRole("textbox");
  await expect(input).toHaveAttribute("aria-description", /Shift\+Enter.*Ctrl/);
  await input.press("End");
  await input.press("Shift+ArrowUp");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("AB");
  await input.evaluate((element) => {
    element.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    for (const key of ["ArrowDown", "Enter"])
      element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
          ctrlKey: key === "Enter",
          isComposing: true,
        }),
      );
  });
  await expect(input).toBeFocused();
  await expect(table).toHaveAttribute("data-md-source-block", tableOnly);
  await input.evaluate((element) =>
    element.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "" }),
    ),
  );
  const result = await new AxeBuilder({ page })
    .include(".cm-md-table-preview")
    .analyze();
  expect(result.violations).toEqual([]);
  expect(await source(page)).toBe(tableOnly);
});

test("wrapped cell arrows move within visual lines before leaving at the final line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 540, height: 800 });
  const value = "连续中文".repeat(45);
  await start(page, `| 列 |\n| --- |\n| ${value} |`);
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell").click();
  const input = table.getByRole("textbox");
  await input.press("Home");
  await input.press(
    process.platform === "darwin" ? "Meta+ArrowUp" : "Control+Home",
  );
  await input.press("ArrowDown");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(value);
  expect(
    await input.evaluate(
      (element) => (element as HTMLTextAreaElement).selectionStart,
    ),
  ).toBeGreaterThan(0);
  await input.press(
    process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End",
  );
  await input.press("ArrowDown");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("后段");
  expect(await source(page)).toBe(`| 列 |\n| --- |\n| ${value} |\n\n后段`);
});

test("boundary arrows move directly between consecutive table cells", async ({
  page,
}) => {
  await start(page, tableOnly + "\n\n| 后表 |\n| --- |\n| CD |");
  const tables = page.getByRole("group", { name: "Markdown 表格" });
  await tables.first().getByRole("cell", { name: "AB", exact: true }).click();
  await tables.first().getByRole("textbox").press("ArrowDown");
  await expect(tables.nth(1).getByRole("textbox")).toBeFocused();
  await expect(tables.nth(1).getByRole("textbox")).toHaveValue("后表");
  await tables.nth(1).getByRole("textbox").press("ArrowUp");
  await expect(tables.first().getByRole("textbox")).toHaveValue("AB");
  await expect(tables.first().getByRole("textbox")).toBeFocused();
});

test("a focused formula preview navigates into adjacent writing without changing its source", async ({
  page,
}) => {
  const text = "前段\n\n$$\nx+y\n$$\n\n后段";
  await start(page, text);
  const preview = page.getByRole("button", { name: "编辑 KaTeX 数学源码" });
  await preview.focus();
  await preview.press("ArrowDown");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("新");
  expect(await source(page)).toBe(text.replace("后段", "新后段"));
});
