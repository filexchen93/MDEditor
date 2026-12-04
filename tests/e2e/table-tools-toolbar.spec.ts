import { expect, test, type Page } from "@playwright/test";

const original =
  "前文\n\n| 项目 | 数量 |\n| ---- | ---: |\n| 十 | 10 |\n| 二 | 2 |\n\n尾文";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const summary = (page: Page) =>
  toolbar(page).locator(".table-quick-tools > summary");
const quickTools = (page: Page) =>
  toolbar(page).getByRole("group", { name: "表格工具", exact: true });
const table = (page: Page) =>
  page.getByRole("group", { name: "Markdown 表格" });

async function start(page: Page, mode = "源码", text = original) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  if (mode !== "源码")
    await page.getByRole("radio", { name: mode, exact: true }).click();
}

const selectedSource = original.replace("| 十 | 10 |", "| 铅笔盒 | 10 |");
const selectedAligned = selectedSource.replace(
  "| ---- | ---: |",
  "| :----: | ---: |",
);

async function selectCellText(page: Page) {
  await focusSourceCell(page, "铅笔盒", 5);
  await editor(page).press("Shift+ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
}

function browserSelection(page: Page) {
  return page.evaluate(() => {
    const selection = document.getSelection();
    return { text: selection?.toString(), direction: selection?.direction };
  });
}

for (const mode of ["源码", "双栏"]) {
  test(`single-cell text stays selected through toolbar alignment and undo in ${mode}`, async ({
    page,
  }) => {
    await start(page, mode, selectedSource);
    await selectCellText(page);
    const selected = { text: "笔盒", direction: "backward" };
    await expect.poll(() => browserSelection(page)).toEqual(selected);
    await summary(page).click();
    await expect(
      quickTools(page).getByRole("button", { name: "默认对齐", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      quickTools(page).getByRole("button", { name: "下方插入行", exact: true }),
    ).toBeDisabled();
    await quickTools(page)
      .getByRole("button", { name: "居中对齐", exact: true })
      .click();
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => browserSelection(page)).toEqual(selected);
    await expect(editor(page).locator(".cm-line")).toHaveText(
      selectedAligned.split("\n"),
    );
    if (mode === "双栏")
      await expect(
        page
          .frameLocator('iframe[title="Markdown 实时预览"]')
          .locator("th")
          .first(),
      ).toHaveAttribute("align", "center");
    await page.keyboard.insertText("替换");
    await expect(editor(page).locator(".cm-line")).toHaveText(
      selectedAligned.replace("铅笔盒", "铅替换").split("\n"),
    );
    await editor(page).press("ControlOrMeta+z");
    await expect(editor(page).locator(".cm-line")).toHaveText(
      selectedAligned.split("\n"),
    );
    await editor(page).press("ControlOrMeta+z");
    await expect(editor(page).locator(".cm-line")).toHaveText(
      selectedSource.split("\n"),
    );
    await expect.poll(() => browserSelection(page)).toEqual(selected);
  });
}

test("the palette aligns selected source text and a pointed menu keeps the same selection", async ({
  page,
}) => {
  await start(page, "源码", selectedSource);
  await selectCellText(page);
  const selected = { text: "笔盒", direction: "backward" };
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板", exact: true });
  await palette.getByRole("combobox", { name: "搜索命令" }).fill("居中对齐");
  await palette
    .getByRole("option", { name: "表格：居中对齐", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => browserSelection(page)).toEqual(selected);
  const point = await page.evaluate(() => {
    const rect = document.getSelection()!.getRangeAt(0).getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  await page.mouse.click(point.x, point.y, { button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "左对齐", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => browserSelection(page)).toEqual(selected);
  await expect(editor(page).locator(".cm-line")).toHaveText(
    selectedSource.replace("| ---- | ---: |", "| :---- | ---: |").split("\n"),
  );
});

test("the source table menu cannot align a raw selection crossing a column separator", async ({
  page,
}) => {
  await start(page, "源码", selectedSource);
  await focusSourceCell(page, "铅笔盒", 9);
  for (let step = 0; step < 6; step++)
    await editor(page).press("Shift+ArrowLeft");
  expect((await browserSelection(page)).text).toContain("|");
  await editor(page).press("Shift+F10");
  await expect(
    page
      .getByRole("menu")
      .getByRole("menuitem", { name: "居中对齐", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    selectedSource.split("\n"),
  );
});

async function focusSourceCell(page: Page, row: string, offset = 3) {
  await editor(page).locator(".cm-line").filter({ hasText: row }).click();
  await editor(page).press("Home");
  for (let index = 0; index < offset; index++)
    await editor(page).press("ArrowRight");
  await expect(summary(page)).toBeVisible();
}

for (const mode of ["源码", "双栏"]) {
  test(`table toolbar follows column alignment and undo in ${mode}`, async ({
    page,
  }) => {
    await start(page, mode);
    await focusSourceCell(page, "项目");
    await summary(page).click();
    const alignment = quickTools(page).getByRole("group", {
      name: "当前列对齐",
      exact: true,
    });
    const defaultAlign = alignment.getByRole("button", {
      name: "默认对齐",
      pressed: true,
    });
    await expect(defaultAlign).toBeVisible();
    await alignment
      .getByRole("button", { name: "居中对齐", exact: true })
      .click();
    await summary(page).click();
    await expect(
      alignment.getByRole("button", { name: "居中对齐", pressed: true }),
    ).toBeVisible();
    await expect(
      alignment.getByRole("button", { name: "默认对齐", pressed: false }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await focusSourceCell(page, "数量", 9);
    await summary(page).click();
    await expect(
      alignment.getByRole("button", { name: "右对齐", pressed: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await editor(page).press("ControlOrMeta+z");
    await focusSourceCell(page, "项目");
    await summary(page).click();
    await expect(defaultAlign).toBeVisible();
  });
}

test("table toolbar shows mixed alignment and keeps the rectangle after changing it", async ({
  page,
}) => {
  await start(page, "混合");
  const preview = table(page);
  await preview.getByRole("cell", { name: "10", exact: true }).click();
  await preview
    .getByRole("cell", { name: "十", exact: true })
    .click({ modifiers: ["Shift"] });
  const cells = preview.locator('[data-selected="true"]');
  await expect(cells).toHaveCount(2);
  await summary(page).click();
  const alignment = quickTools(page).getByRole("group", {
    name: "所选列对齐",
    exact: true,
  });
  const button = (name: string) =>
    alignment.getByRole("button", { name, exact: true });
  await expect(button("默认对齐")).toHaveAttribute("aria-pressed", "mixed");
  await expect(button("右对齐")).toHaveAttribute("aria-pressed", "mixed");
  await expect(button("居中对齐")).toHaveAttribute("aria-pressed", "false");
  await button("居中对齐").click();
  await expect(cells).toHaveCount(2);
  await expect(preview).toBeFocused();
  await summary(page).click();
  await expect(button("居中对齐")).toHaveAttribute("aria-pressed", "true");
  await expect(button("右对齐")).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Escape");
  await preview.press("ControlOrMeta+z");
  await expect(cells).toHaveCount(2);
  await summary(page).click();
  await expect(button("默认对齐")).toHaveAttribute("aria-pressed", "mixed");
  await expect(button("右对齐")).toHaveAttribute("aria-pressed", "mixed");
});

test("table tools follow the active cell and add a row by keyboard in hybrid mode", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 750 });
  await start(page, "混合");
  await expect(summary(page)).toBeHidden();
  await table(page).getByRole("cell", { name: "十", exact: true }).click();
  await expect(summary(page)).toBeVisible();
  await page.keyboard.press("F10");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(summary(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    quickTools(page).getByRole("button", { name: "调整行列尺寸…" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    quickTools(page).getByRole("button", { name: "下方插入行" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(table(page).getByRole("row")).toHaveCount(4);
  const input = table(page).getByRole("textbox");
  await expect(input).toBeFocused();
  await expect(quickTools(page)).toBeHidden();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(table(page).getByRole("row")).toHaveCount(3);
  await editor(page).locator(".cm-line").filter({ hasText: "尾文" }).click();
  await expect(summary(page)).toBeHidden();
});

test("table tools align only the current source column and add the adjacent column", async ({
  page,
}) => {
  await start(page);
  await focusSourceCell(page, "项目");
  await summary(page).click();
  await quickTools(page)
    .getByRole("button", { name: "居中对齐", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line").nth(3)).toHaveText(
    "| :----: | ---: |",
  );
  await summary(page).click();
  await quickTools(page)
    .getByRole("button", { name: "右侧插入列", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line").nth(2)).toHaveText(
    /项目\s*\|\s*\|\s*数量/u,
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line").nth(3)).toHaveText(
    "| :----: | ---: |",
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("a bottom table menu fits a 320-pixel split window and opens the current resize dialog", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 520 });
  await page.addInitScript(() => {
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarPosition: "bottom" }),
    );
  });
  await start(page, "双栏");
  await focusSourceCell(page, "项目");
  await summary(page).press("ArrowDown");
  const resize = quickTools(page).getByRole("button", {
    name: "调整行列尺寸…",
  });
  await expect(resize).toBeFocused();
  await page.screenshot({ path: info.outputPath("bottom-table-tools.png") });
  await expect
    .poll(() =>
      quickTools(page).evaluate((panel) => {
        const bounds = panel.getBoundingClientRect();
        const workspace = panel.closest(".workspace")!.getBoundingClientRect();
        const anchor = panel.parentElement!.getBoundingClientRect();
        return {
          insideWorkspace:
            bounds.left >= workspace.left &&
            bounds.right <= workspace.right &&
            bounds.top >= workspace.top,
          aboveAnchor: bounds.bottom < anchor.top,
          horizontalOverflow: panel.scrollWidth - panel.clientWidth,
        };
      }),
    )
    .toEqual({
      insideWorkspace: true,
      aboveAnchor: true,
      horizontalOverflow: 0,
    });
  const more = quickTools(page).getByRole("button", { name: "更多表格操作" });
  await expect(more).toBeInViewport({ ratio: 1 });
  await expect(
    quickTools(page).getByRole("button", { name: "整理表格源码", exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("End");
  await expect(more).toBeFocused();
  await expect(more).toBeInViewport();
  await page.keyboard.press("Home");
  await expect(resize).toBeFocused();
  await resize.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: "调整表格尺寸",
    exact: true,
  });
  const columns = dialog.getByRole("spinbutton", { name: "调整表格列数" });
  const rows = dialog.getByRole("spinbutton", { name: "调整表格数据行数" });
  await expect(columns).toHaveValue("2");
  await expect(rows).toHaveValue("2");
  await rows.fill("3");
  await rows.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toBeFocused();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator("tbody tr")).toHaveCount(3);
});

test("the pinned Insert Table command has its own keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await page.addInitScript(() => {
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: ["table"] }),
    );
  });
  await start(page);
  const insert = toolbar(page).locator(
    ':scope > button[data-format-command="table"]',
  );
  await insert.focus();
  await expect(insert).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("F10");
  await expect(insert).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "插入表格", exact: true }),
  ).toBeVisible();
});

test("More Table Actions opens the existing full list and keeps the current column for sorting", async ({
  page,
}) => {
  await start(page);
  await focusSourceCell(page, "数量", 9);
  await summary(page).click();
  await quickTools(page)
    .getByRole("button", { name: "更多表格操作", exact: true })
    .click();
  const full = toolbar(page).getByRole("group", {
    name: "表格结构操作",
    exact: true,
  });
  await expect(quickTools(page)).toBeHidden();
  await expect(full).toBeVisible();
  await expect(toolbar(page).locator(".table-tools > summary")).toBeFocused();
  await expect(
    full.getByRole("button", { name: "右对齐", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await full.getByRole("button", { name: "按当前列升序", exact: true }).click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line").nth(4)).toHaveText(
    "| 二 | 2 |",
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});
