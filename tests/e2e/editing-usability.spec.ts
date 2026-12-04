import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  formattingActions,
  linkToolbarActions,
} from "../../packages/ui/src/editor-toolbar-model.js";

const sourceEditor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const source = async (page: Page) =>
  sourceEditor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const copy = line.cloneNode(true) as HTMLElement;
          copy
            .querySelectorAll(".cm-placeholder")
            .forEach((placeholder) => placeholder.remove());
          return copy.textContent ?? "";
        })
        .join("\n"),
    );
async function start(page: Page, text = "") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await sourceEditor(page).click();
  if (text) await page.keyboard.insertText(text);
}
async function format(page: Page, command: string) {
  const action = page.locator(
    `.editor-toolbar button[data-format-command="${command}"]`,
  );
  if (!(await action.isVisible())) {
    await page
      .locator(
        command === "paragraph" || command.startsWith("heading")
          ? ".paragraph-menu > summary"
          : ".format-menu > summary",
      )
      .click();
  }
  await action.click();
}

test("toolbar feedback follows nested headings, Setext and the nearest list item", async ({
  page,
}) => {
  await start(page);
  for (let level = 1; level <= 6; level++) {
    await sourceEditor(page).fill(`> - ${"#".repeat(level)} Nested`);
    await sourceEditor(page).press("End");
    await expect(page.locator(".paragraph-menu > summary")).toContainText(
      `标题 ${level}`,
    );
  }
  for (const [text, heading, task, bullet] of [
    ["> Nested\n> ===", 1, false, false],
    ["> Nested\n> ---", 2, false, false],
    ["> - [x] first\n>\n>   later", 0, true, false],
    ["- [x] outer\n  - inner", 0, false, true],
    ["> - [x] first\n>\n>   ```txt\n>   # literal\n>   ```", 0, false, false],
  ] as const) {
    await sourceEditor(page).fill(text);
    await sourceEditor(page).press("ControlOrMeta+End");
    if (text.includes("```")) await sourceEditor(page).press("ArrowUp");
    await expect(page.locator(".paragraph-menu > summary")).toContainText(
      heading ? `标题 ${heading}` : "正文",
    );
    await expect(
      page.locator('[data-format-command="taskList"]'),
    ).toHaveAttribute("aria-pressed", String(task));
    await expect(
      page.locator('[data-format-command="bulletList"]'),
    ).toHaveAttribute("aria-pressed", String(bullet));
    expect(await source(page)).toBe(text);
  }
});

for (const [from, to, expected] of [
  [2, 4, "AB**CD**"],
  [3, 5, "**A**BC**D**"],
  [4, 6, "**AB**CD"],
] as const) {
  test(`partial bold removal at ${from}:${to} keeps the remaining text styled and supports undo`, async ({
    page,
  }) => {
    await start(page, "**ABCD**");
    await page.keyboard.press("Home");
    for (let at = 0; at < from; at++) await page.keyboard.press("ArrowRight");
    for (let at = from; at < to; at++)
      await page.keyboard.press("Shift+ArrowRight");
    await format(page, "bold");
    await expect.poll(() => source(page)).toBe(expected);
    await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(sourceEditor(page)).toBeFocused();
    await page.keyboard.insertText("中文");
    await expect
      .poll(() => source(page))
      .toBe(expected.replace("ABCD".slice(from - 2, to - 2), "中文"));
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe(expected);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe("**ABCD**");
  });
}

test("caret styles arm without placeholders, continue Unicode typing, and stop only future input", async ({
  page,
}, testInfo) => {
  await start(page);
  await format(page, "bold");
  await expect.poll(() => source(page)).toBe("");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(sourceEditor(page)).toBeFocused();
  await page.keyboard.insertText("中");
  await page.keyboard.insertText("文🙂");
  await expect.poll(() => source(page)).toBe("**中文🙂**");
  await format(page, "bold");
  await expect.poll(() => source(page)).toBe("**中文🙂**");
  await page.keyboard.insertText("AB");
  await expect.poll(() => source(page)).toBe("**中文🙂**<!---->AB");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("**中文🙂**");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("");
  await format(page, "inlineCode");
  await page.keyboard.insertText("代码");
  await page.keyboard.insertText("X");
  await expect.poll(() => source(page)).toBe("`代码X`");
  await format(page, "inlineCode");
  await page.keyboard.insertText("继续");
  await expect.poll(() => source(page)).toBe("`代码X`继续");
  await expect(
    page.locator('[data-format-command="inlineCode"]'),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    /，7 字符，/u,
  );
  await page.screenshot({
    path: testInfo.outputPath("caret-typing-styles.png"),
  });
});

test("partial code removal preserves literal punctuation, remaining code and undo", async ({
  page,
}) => {
  await start(page, "`AB**CD**EF`");
  await page.keyboard.press("Home");
  for (let at = 0; at < 3; at++) await page.keyboard.press("ArrowRight");
  for (let at = 0; at < 6; at++) await page.keyboard.press("Shift+ArrowRight");
  await format(page, "inlineCode");
  await expect.poll(() => source(page)).toBe("`AB`\\*\\*CD\\*\\*`EF`");
  await expect(
    page.locator('[data-format-command="inlineCode"]'),
  ).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("`AB**CD**EF`");
});

test("explicit typing styles retain spaces and Markdown punctuation through ordinary key input", async ({
  page,
}) => {
  await start(page);
  await format(page, "bold");
  await page.keyboard.type("AB *[C");
  await expect.poll(() => source(page)).toBe("**AB** **\\*\\[C**");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await sourceEditor(page).press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await format(page, "inlineCode");
  await page.keyboard.type("` *");
  await expect.poll(() => source(page)).toBe("`` ` * ``");
});

test("caret styles defer contenteditable composition until the commit event", async ({
  page,
}) => {
  await start(page);
  await format(page, "bold");
  await sourceEditor(page).evaluate((element) =>
    element.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    ),
  );
  await page.keyboard.insertText("中文🙂");
  await expect.poll(() => source(page)).toBe("中文🙂");
  await sourceEditor(page).evaluate((element) =>
    element.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中文🙂" }),
    ),
  );
  await expect.poll(() => source(page)).toBe("**中文🙂**");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("");
});

test("preview cell caret styles affect only new text and keep the same input through composition", async ({
  page,
}, testInfo) => {
  await start(page, "| 列 |\n| --- |\n| ABCD |");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.locator("td").first().dblclick();
  const cell = table.getByRole("textbox");
  await cell.press("Home");
  await cell.press("ArrowRight");
  await cell.press("ArrowRight");
  await format(page, "bold");
  await expect(cell).toHaveValue("ABCD");
  await cell.press("X");
  await cell.press("Y");
  await expect(cell).toHaveValue("AB**XY**CD");
  await format(page, "bold");
  await page.keyboard.insertText("Z");
  await expect(cell).toHaveValue("AB**XY**ZCD");
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("AB**XY**CD");
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("ABCD");
  await cell.press("End");
  await format(page, "italic");
  await cell.evaluate((element) => {
    const input = element as HTMLTextAreaElement;
    input.dataset.compositionIdentity = "caret-stable";
    const prefix = input.value;
    input.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    for (const text of ["zhong", "中文🙂"]) {
      input.value = prefix + text;
      input.setSelectionRange(input.value.length, input.value.length);
      input.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertCompositionText",
          data: text,
          isComposing: true,
        }),
      );
      if (!input.isConnected || input.value !== prefix + text)
        throw new Error("composition text or input DOM changed before commit");
    }
    input.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中文🙂" }),
    );
  });
  await expect(cell).toHaveAttribute(
    "data-composition-identity",
    "caret-stable",
  );
  await expect(cell).toHaveValue("ABCD*中文🙂*");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| 列 |\n| --- |\n| ABCD*中文🙂* |",
  );
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    /，25 字符，/u,
  );
  await page.screenshot({
    path: testInfo.outputPath("cell-typing-styles.png"),
  });
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("ABCD");
});

test("styled cell typing preserves pipes and line breaks in the rendered table", async ({
  page,
}) => {
  await start(page, "| 列 |\n| --- |\n| AB |");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.locator("td").first().dblclick();
  const cell = table.getByRole("textbox");
  await cell.press("End");
  await format(page, "bold");
  await expect(cell).toBeFocused();
  await page.keyboard.insertText("|");
  await expect(cell).toHaveValue("AB<!---->**\\|**");
  await page.keyboard.insertText("\nCD");
  await expect(cell).toHaveValue("AB<!---->**\\|<br>CD**");
  await cell.press("Escape");
  const rendered = table.locator("td").first();
  await expect
    .poll(() =>
      rendered.evaluate((element) => {
        const copy = element.cloneNode(true) as HTMLElement;
        copy.querySelectorAll("button").forEach((button) => button.remove());
        return copy.textContent;
      }),
    )
    .toBe("AB|CD");
  await expect(rendered.locator("strong")).toHaveText("|CD");
  await expect(rendered.locator("strong br")).toHaveCount(1);
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    "| 列 |\n| --- |\n| AB<!---->**\\|<br>CD** |",
  );
  await rendered.dblclick();
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("AB");
});

test("cell code toggles preserve escaped pipes, adjacent columns and undo", async ({
  page,
}, testInfo) => {
  const text = "| 列 | 邻列 |\n| --- | --- |\n| AB\\|CD | 保留 |";
  await start(page, text);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.locator("td").first().dblclick();
  const cell = table.getByRole("textbox");
  await cell.press("ControlOrMeta+a");
  await format(page, "inlineCode");
  await expect(cell).toHaveValue("`AB\\|CD`");
  await cell.press("Escape");
  await expect(table.locator("td code")).toHaveText("AB|CD");
  const codeText = text.replace("AB\\|CD", "`AB\\|CD`");
  const characters = [...codeText.replaceAll("\n", "")].length;
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    new RegExp(`，${characters} 字符，`, "u"),
  );
  await page.screenshot({ path: testInfo.outputPath("table-inline-code.png") });
  await expect(table.locator("td")).toHaveCount(2);
  await expect(table.locator("td").nth(1)).toHaveAttribute(
    "aria-label",
    "保留",
  );
  await table.locator("td").first().dblclick();
  await cell.press("ControlOrMeta+a");
  await format(page, "inlineCode");
  await expect(cell).toHaveValue("AB\\|CD");
  await cell.press("Escape");
  await expect(table.locator("td code")).toHaveCount(0);
  await expect(table.locator("td").first()).toHaveAttribute(
    "aria-label",
    "AB|CD",
  );
  await table.locator("td").first().dblclick();
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("`AB\\|CD`");
  await cell.press("ControlOrMeta+z");
  await expect(table).toHaveAttribute("data-md-source-block", text);
});

test("mixed formatting becomes uniform across heading, list and table content", async ({
  page,
}) => {
  const text =
    "# **标题**\n\n- 清单\n\n| **列** | 列二 |\n| --- | --- |\n| 值一 | **值二** |";
  await start(page, text);
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "mixed",
  );
  await format(page, "bold");
  await expect
    .poll(() => source(page))
    .toBe(
      "# **标题**\n\n- **清单**\n\n| **列** | **列二** |\n| --- | --- |\n| **值一** | **值二** |",
    );
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await format(page, "bold");
  await expect
    .poll(() => source(page))
    .toBe("# 标题\n\n- 清单\n\n| 列 | 列二 |\n| --- | --- |\n| 值一 | 值二 |");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toContain("**值一**");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(text);
});

test("nested partial styles hide boundary syntax in hybrid mode and keep italic feedback", async ({
  page,
}, testInfo) => {
  await start(page, "***ABCD***");
  await page.keyboard.press("Home");
  for (let at = 0; at < 4; at++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await format(page, "bold");
  const expected = "***A***<!---->*BC*<!---->***D***";
  await expect.poll(() => source(page)).toBe(expected);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(
    page.locator('.cm-md-hidden-syntax[data-md-source-mark="<!---->"]'),
  ).toHaveCount(2);
  await expect(sourceEditor(page)).not.toContainText("<!---->");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator('[data-format-command="italic"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({
    path: testInfo.outputPath("partial-nested-hybrid.png"),
  });
  await sourceEditor(page).press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.insertText("X");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const moved = await source(page);
  expect(moved.split("<!---->")).toHaveLength(3);
  expect(moved.replaceAll(/<!---->|\*/gu, "").replace("X", "")).toBe("ABCD");
  await sourceEditor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(expected);
  await sourceEditor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("***ABCD***");
});

test("image toolbar edits the image under the caret and resumes typing without inserting a duplicate", async ({
  page,
}, testInfo) => {
  const text = '![原描述](assets/example.png "标题")';
  await start(page, text);
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await format(page, "image");
  const dialog = page.getByRole("dialog", { name: "图片操作" });
  await expect(dialog.getByRole("textbox", { name: "图片描述" })).toHaveValue(
    "原描述",
  );
  await expect(dialog.getByRole("textbox", { name: "图片地址" })).toHaveValue(
    "assets/example.png",
  );
  await dialog.getByRole("textbox", { name: "图片描述" }).fill("中文🙂架构图");
  await page.screenshot({
    path: testInfo.outputPath("image-toolbar-editor.png"),
  });
  await dialog.getByRole("button", { name: "应用修改" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(sourceEditor(page)).toBeFocused();
  await expect
    .poll(() => source(page))
    .toBe('![中文🙂架构图](assets/example.png "标题")');
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(text);
  await format(page, "image");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(sourceEditor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe(text);
});

test("link dialog preserves a Unicode selection, validates addresses and resumes typing with one-step undo", async ({
  page,
}) => {
  await start(page, "中文🙂");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "插入链接" });
  await expect(dialog.getByRole("textbox", { name: "链接文字" })).toHaveValue(
    "中文🙂",
  );
  const address = dialog.getByRole("textbox", { name: "链接地址" });
  await expect(address).toBeFocused();
  await address.fill("javascript:alert(1)");
  await address.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("请使用网页");
  await expect.poll(() => source(page)).toBe("中文🙂");
  await address.fill("章节 one.md#标题");
  await address.press("Enter");
  await expect(dialog).not.toBeVisible();
  await expect(sourceEditor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe("[中文🙂](<章节 one.md#标题>)");
  await page.keyboard.insertText("继续");
  await expect
    .poll(() => source(page))
    .toBe("[中文🙂](<章节 one.md#标题>)继续");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("中文🙂");
});

test("editing and removing a link retain rich label formatting and the title", async ({
  page,
}) => {
  await start(page, '[**中文**](https://example.com/a_(b) "说明")');
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowRight");
  await format(page, "link");
  const dialog = page.getByRole("dialog", { name: "编辑链接" });
  await expect(dialog.getByRole("textbox", { name: "链接文字" })).toHaveValue(
    "中文",
  );
  await expect(dialog.getByRole("textbox", { name: "链接地址" })).toHaveValue(
    "https://example.com/a_(b)",
  );
  await dialog.getByRole("textbox", { name: "链接地址" }).fill("#新标题");
  await dialog.getByRole("button", { name: "应用修改" }).click();
  await expect.poll(() => source(page)).toBe('[**中文**](#新标题 "说明")');
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ControlOrMeta+k");
  await dialog.getByRole("button", { name: "移除链接" }).click();
  await expect.poll(() => source(page)).toBe("**中文**");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe('[**中文**](#新标题 "说明")');
});

test("linking a selected heading preserves its prefix and rich label", async ({
  page,
}) => {
  await start(page, "# **中文🙂**");
  await page.keyboard.press("ControlOrMeta+a");
  await format(page, "link");
  await expect(page.getByRole("textbox", { name: "链接文字" })).toHaveValue(
    "中文🙂",
  );
  await page.getByRole("textbox", { name: "链接地址" }).fill("#目标");
  await page.getByRole("button", { name: "插入链接", exact: true }).click();
  await expect.poll(() => source(page)).toBe("# [**中文🙂**](#目标)");
  await expect(page.locator(".paragraph-menu > summary")).toHaveText("标题 1");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("# **中文🙂**");
});

test("link cancellation restores the original selection and reference edits keep other uses intact", async ({
  page,
}) => {
  await start(page, "原文");
  await page.keyboard.press("ControlOrMeta+a");
  await format(page, "link");
  await page.getByRole("textbox", { name: "链接文字" }).fill("未应用");
  await page.keyboard.press("Escape");
  await expect(sourceEditor(page)).toBeFocused();
  await page.keyboard.insertText("替换");
  await expect.poll(() => source(page)).toBe("替换");
  await page.keyboard.press("ControlOrMeta+a");
  const initial = "[中文][ref] [其他][ref]\n\n[ref]: 旧.md";
  await page.keyboard.insertText(initial);
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(
    page.getByText("修改只作用于当前链接", { exact: false }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "链接地址" }).fill("新.md");
  await page.getByRole("button", { name: "应用修改" }).click();
  await expect
    .poll(() => source(page))
    .toBe("[中文](新.md) [其他][ref]\n\n[ref]: 旧.md");
});

test("Ctrl K uses the link editor inside a preview table cell", async ({
  page,
}) => {
  await start(page, "| 名称 |\n| --- |\n| 中文 |\n\n后文");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.locator(".cm-md-table-preview td").first().dblclick();
  const cell = page.locator(".cm-md-cell-input");
  await cell.press("ControlOrMeta+a");
  await cell.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "插入链接" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox", { name: "链接地址" }).fill("章节(一).md");
  await dialog.getByRole("button", { name: "插入链接", exact: true }).click();
  await expect(cell).toBeFocused();
  await expect(cell).toHaveValue("[中文](<章节(一).md>)");
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("中文");
});

test("table insertion chooses dimensions, preserves the paragraph and supports typing and undo", async ({
  page,
}) => {
  await start(page, "中文段落\n\n后文");
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowRight");
  await format(page, "table");
  const dialog = page.getByRole("dialog", { name: "插入表格" });
  await dialog.getByRole("spinbutton", { name: "表格列数" }).fill("0");
  await dialog.getByRole("button", { name: "插入表格", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("1–20 列");
  await dialog.getByRole("spinbutton", { name: "表格列数" }).fill("4");
  await dialog.getByRole("spinbutton", { name: "表格数据行数" }).fill("2");
  await dialog.getByRole("button", { name: "插入表格", exact: true }).click();
  await expect(sourceEditor(page)).toBeFocused();
  const inserted =
    "中文段落\n\n| 列 1 | 列 2 | 列 3 | 列 4 |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  |  |  |  |\n\n后文";
  await expect.poll(() => source(page)).toBe(inserted);
  await page.keyboard.insertText("中文🙂");
  await page.keyboard.press("Tab");
  await page.keyboard.insertText("第二列");
  await expect.poll(() => source(page)).toContain("| 中文🙂 | 第二列 |  |  |");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("中文段落\n\n后文");
});

test("insertion dialogs work through the command palette at narrow width with accessible themes", async ({
  page,
}, testInfo) => {
  await start(page, "写作");
  await page.setViewportSize({ width: 360, height: 800 });
  for (const theme of ["paper", "dark"]) {
    await page.locator("details.settings-menu > summary").first().click();
    await page.getByLabel("主题", { exact: true }).selectOption(theme);
    await page.locator("details.settings-menu > summary").first().click();
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.getByRole("combobox", { name: "搜索命令" }).fill("格式：表格");
    await page
      .getByRole("option", { name: "格式：表格", exact: false })
      .click();
    const dialog = page.getByRole("dialog", { name: "插入表格" });
    await dialog.getByRole("button", { name: "3 列 × 3 行" }).click();
    expect(
      (await new AxeBuilder({ page }).include(".writing-insertion").analyze())
        .violations,
    ).toEqual([]);
    expect(
      await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`table-insertion-${theme}.png`),
    });
    await page.keyboard.press("Escape");
    await sourceEditor(page).click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+k");
    await page
      .getByRole("textbox", { name: "链接地址" })
      .fill("https://example.com");
    expect(
      (await new AxeBuilder({ page }).include(".writing-insertion").analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`link-editor-${theme}.png`),
    });
    await page.keyboard.press("Escape");
  }
});

test("heading menu starts an empty paragraph and leaves the caret ready to write", async ({
  page,
}) => {
  await start(page);
  await format(page, "heading4");
  await expect(sourceEditor(page)).toBeFocused();
  await page.keyboard.insertText("中文标题🙂");
  await expect.poll(() => source(page)).toBe("#### 中文标题🙂");
  await expect(page.locator(".paragraph-menu > summary")).toHaveText("标题 4");
  await format(page, "paragraph");
  await page.keyboard.insertText("继续");
  await expect.poll(() => source(page)).toBe("中文标题🙂继续");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("#### 中文标题🙂");
});

test("whole-block text formatting preserves heading and list structure across nested styles", async ({
  page,
}) => {
  await start(page, "# 中文标题\n\n- 中文清单");
  await page.keyboard.press("ControlOrMeta+a");
  await format(page, "bold");
  await expect
    .poll(() => source(page))
    .toBe("# **中文标题**\n\n- **中文清单**");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await format(page, "strikethrough");
  await expect
    .poll(() => source(page))
    .toBe("# ~~**中文标题**~~\n\n- ~~**中文清单**~~");
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(() => source(page))
    .toBe("# **中文标题**\n\n- **中文清单**");
});

test("pointer formatting preserves nested Unicode selection and active style feedback", async ({
  page,
}) => {
  await start(page, "中文🙂内容");
  await page.keyboard.press("ControlOrMeta+a");
  await format(page, "bold");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await format(page, "italic");
  await expect.poll(() => source(page)).toBe("***中文🙂内容***");
  await expect(page.locator('[data-format-command="italic"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await format(page, "italic");
  await expect.poll(() => source(page)).toBe("**中文🙂内容**");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await format(page, "bold");
  await expect.poll(() => source(page)).toBe("**中文🙂内容**");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.keyboard.insertText("X");
  await expect.poll(() => source(page)).toBe("**中文🙂内**X**容**");
});

test("paragraph formatting preserves a partial selection instead of selecting the whole line", async ({
  page,
}) => {
  await start(page, "abcdef");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await format(page, "heading2");
  await page.keyboard.insertText("中文");
  await expect.poll(() => source(page)).toBe("## a中文def");
});

test("heading shortcuts cover six levels, body text, undo and mixed paragraph feedback", async ({
  page,
}) => {
  await start(page, "中文标题");
  for (let level = 1; level <= 6; level++) {
    await page.keyboard.press(`ControlOrMeta+${level}`);
    await expect.poll(() => source(page)).toBe(`${"#".repeat(level)} 中文标题`);
    await expect(page.locator(".paragraph-menu > summary")).toHaveText(
      `标题 ${level}`,
    );
  }
  await page.keyboard.press("ControlOrMeta+0");
  await expect.poll(() => source(page)).toBe("中文标题");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("###### 中文标题");
  await sourceEditor(page).fill("## 标题\n\n正文");
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.locator(".paragraph-menu > summary")).toHaveText(
    "混合段落",
  );
  await format(page, "heading1");
  await expect.poll(() => source(page)).toBe("# 标题\n\n# 正文");
});

test("format menus support keyboard navigation, escape and a single roving tab stop", async ({
  page,
}) => {
  await start(page, "键盘编辑");
  const paragraph = page.locator(".paragraph-menu > summary");
  await paragraph.focus();
  await paragraph.press("ArrowDown");
  await expect(page.locator('[data-format-command="paragraph"]')).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.locator('[data-format-command="heading6"]')).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(paragraph).toBeFocused();
  await paragraph.press("End");
  const more = page.locator(".format-menu > summary");
  await expect(more).toBeFocused();
  await more.press("ArrowRight");
  await expect(page.locator(".editor-toolbar > button").first()).toBeFocused();
  await expect(
    page.locator('.editor-toolbar [data-toolbar-index][tabindex="0"]'),
  ).toHaveCount(1);
  await more.focus();
  await more.press("ArrowDown");
  await expect(page.locator(".format-panel button").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
});

test("all formats remain reachable without overflow and without duplicate actions at narrow widths", async ({
  page,
}) => {
  await start(page);
  const expectedCommands = [...formattingActions, ...linkToolbarActions]
    .map((action) => action.command)
    .sort();
  for (const width of [1280, 540, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const toolbar = page.locator(".editor-toolbar");
    await expect(page.locator(".paragraph-menu > summary")).toBeInViewport();
    await expect(page.locator(".format-menu > summary")).toBeInViewport();
    const widths = await toolbar.evaluate((element) => ({
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client);
    const commands = await toolbar
      .locator("[data-format-command]")
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("data-format-command")),
      );
    expect(new Set(commands).size).toBe(commands.length);
    expect(commands.sort()).toEqual(expectedCommands);
    expect(commands).toContain("promoteHeading");
    expect(commands).toContain("demoteHeading");
    expect(commands).toContain("taskComplete");
    expect(commands).toContain("taskIncomplete");
    expect(commands).toContain("underline");
    expect(commands).toContain("documentInfo");
    expect(commands).toContain("hardBreak");
    expect(commands).toContain("clearStyles");
    expect(commands).toContain("diagram");
    expect(commands).toContain("footnote");
    expect(commands).toContain("footnoteNavigate");
    expect(commands).toContain("indentList");
    expect(commands).toContain("outdentList");
    await page.locator(".format-menu > summary").click();
    await expect(
      toolbar.getByRole("button", { name: "清除文字样式", exact: true }),
    ).toBeVisible();
    await expect(
      page.locator(".format-panel").getByRole("button", { name: "插入目录" }),
    ).toBeVisible();
    await page.locator(".statusbar").click();
    await expect(page.locator(".format-menu")).not.toHaveAttribute("open", "");
  }
  await page.locator(".paragraph-menu > summary").click();
  const results = await new AxeBuilder({ page })
    .include(".editor-toolbar")
    .analyze();
  expect(results.violations).toEqual([]);
});

test("format state follows table-cell editing and resets when switching documents", async ({
  page,
}) => {
  await start(page, "| 列 |\n| --- |\n| 内容 |\n\n结尾");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.locator(".cm-md-table-preview td").first().dblclick();
  const cell = page.locator(".cm-md-cell-input");
  await expect(cell).toBeVisible();
  await cell.press("ControlOrMeta+a");
  await format(page, "bold");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(cell).toBeFocused();
  await page.keyboard.press("ControlOrMeta+n");
  await expect(page.locator('[data-format-command="bold"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator(".paragraph-menu > summary")).toHaveText("正文");
});

test("active format labels and shortcut hints remain readable in both themes", async ({
  page,
}) => {
  await start(page, "中文正文");
  await page.keyboard.press("ControlOrMeta+a");
  await format(page, "bold");
  for (const theme of ["paper", "dark"]) {
    await page.locator("details.settings-menu > summary").first().click();
    await page.getByLabel("主题", { exact: true }).selectOption(theme);
    await page.locator(".statusbar").click();
    await page.locator(".paragraph-menu > summary").click();
    const results = await new AxeBuilder({ page })
      .include(".editor-toolbar")
      .analyze();
    expect(results.violations).toEqual([]);
    await page.keyboard.press("Escape");
    await page.locator(".statusbar").click();
  }
});
