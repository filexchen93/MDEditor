import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const menu = (page: Page) => page.getByRole("menu", { name: "选区操作" });
const item = (page: Page, name: string) =>
  menu(page).getByRole("menuitem", { name, exact: true });
const links = (page: Page) => page.getByRole("menu", { name: "链接操作" });

async function start(
  page: Page,
  text = "before 中文🙂 after",
  selected = "中文🙂",
  mode = "源码",
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  const prefix = Array.from(text.slice(0, text.indexOf(selected)));
  for (let index = 0; index < prefix.length; index++)
    await page.keyboard.press("ArrowRight");
  const selection = Array.from(selected);
  for (let index = 0; index < selection.length; index++)
    await page.keyboard.press("Shift+ArrowRight");
  if (mode !== "源码") {
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await editor(page).focus();
  }
}

async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return editor(page)
    .locator(".cm-line")
    .allTextContents()
    .then((lines) => lines.join("\n"));
}

async function selectionPoint(page: Page) {
  return page.evaluate(() => {
    const selection = window.getSelection()!;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
}

async function mockClipboard(
  page: Page,
  mode: "immediate" | "late-write" | "late-read" | "reject" = "immediate",
  richHtml = "<strong>Paste</strong>",
) {
  await page.addInitScript(
    ({ mode, richHtml }) => {
      let plain = "Plain **literal**";
      let html = "";
      const next = () => [
        new ClipboardItem({
          "text/plain": new Blob(["Paste"], { type: "text/plain" }),
          "text/html": new Blob([richHtml], {
            type: "text/html",
          }),
        }),
      ];
      const pending = <T>(value: T) =>
        new Promise<T>((resolve) => {
          document.body.dataset.clipboardPending = "true";
          document.addEventListener(
            "finish-test-clipboard",
            () => resolve(value),
            { once: true },
          );
        });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          readText: () => Promise.resolve(plain),
          writeText: (text: string) => {
            plain = text;
            return Promise.resolve();
          },
          read: async () => (mode === "late-read" ? pending(next()) : next()),
          write: async ([entry]: ClipboardItem[]) => {
            if (mode === "reject")
              throw new DOMException("Denied", "NotAllowedError");
            plain = await (await entry.getType("text/plain")).text();
            html = entry.types.includes("text/html")
              ? await (await entry.getType("text/html")).text()
              : "";
            document.body.dataset.clipboardHtml = html;
            if (mode === "late-write") await pending(undefined);
          },
        },
      });
    },
    { mode, richHtml },
  );
}

const clipboardTable =
  "| A | B | C |\n| :---- | ---: | :-----: |\n| keep | **Alpha** | Beta |\n| stay | Gamma | Delta |";
const clearedTable = clipboardTable
  .replace("**Alpha**", "")
  .replace("Beta", "")
  .replace("Gamma", "")
  .replace("Delta", "");
const previewTable = (page: Page) =>
  page.getByRole("group", { name: "Markdown 表格" });
const tableItem = (page: Page, name: string) =>
  page
    .getByRole("menu", { name: "表格操作" })
    .getByRole("menuitem", { name, exact: true });

async function startTableClipboard(page: Page) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("Before\n\n" + clipboardTable + "\n\nAfter");
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = previewTable(page);
  await table.getByRole("cell", { name: "Delta", exact: true }).click();
  await table
    .getByRole("cell", { name: "Alpha", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(table.getByRole("status")).toHaveText("已选 2 行 × 2 列");
  return table;
}

test("table clipboard menu copies the rectangle as TSV and rich HTML or explicit Markdown", async ({
  page,
}, info) => {
  await mockClipboard(page);
  const table = await startTableClipboard(page);
  await table
    .getByRole("cell", { name: "keep", exact: true })
    .click({ button: "right" });
  await expect(tableItem(page, "复制所选单元格")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await table
    .getByRole("cell", { name: "Beta", exact: true })
    .click({ button: "right" });
  await expect(tableItem(page, "复制所选单元格")).toBeFocused();
  await page.screenshot({ path: info.outputPath("table-clipboard-menu.png") });
  await tableItem(page, "复制所选单元格").click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("Alpha\tBeta\nGamma\tDelta");
  await expect(page.locator("body")).toHaveAttribute(
    "data-clipboard-html",
    /<table>[\s\S]*<strong>Alpha<\/strong>/u,
  );
  await expect(table).toHaveAttribute("data-md-source-block", clipboardTable);
  await expect(table).toBeFocused();
  await table.press("Shift+F10");
  await tableItem(page, "复制所选为 Markdown").click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("| **Alpha** | Beta |\n| ---: | :---: |\n| Gamma | Delta |");
  await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
});

test("table clipboard menu cuts only after the clipboard write and undoes the whole edit", async ({
  page,
}) => {
  await mockClipboard(page, "late-write");
  const table = await startTableClipboard(page);
  await table.press("Shift+F10");
  await tableItem(page, "剪切所选单元格").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-clipboard-pending",
    "true",
  );
  await expect(table).toHaveAttribute("data-md-source-block", clipboardTable);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("finish-test-clipboard")),
  );
  await expect(table).toHaveAttribute("data-md-source-block", clearedTable);
  await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
  await table.press("ControlOrMeta+z");
  await expect(table).toHaveAttribute("data-md-source-block", clipboardTable);
  await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
});

test("table clipboard menu retains all cells when a cut's clipboard access is denied", async ({
  page,
}) => {
  await mockClipboard(page, "reject");
  const table = await startTableClipboard(page);
  await table.press("Shift+F10");
  await tableItem(page, "剪切所选单元格").click();
  await expect(page.locator(".document-notice")).toContainText(
    "无法访问剪贴板",
  );
  await expect(table).toHaveAttribute("data-md-source-block", clipboardTable);
  await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
});

for (const [action, mode, label] of [
  ["cut", "late-write", "剪切所选单元格"],
  ["paste", "late-read", "粘贴到选区"],
] as const) {
  test(`table clipboard menu cancels a delayed ${action} when the selected cells change`, async ({
    page,
  }) => {
    await mockClipboard(page, mode);
    const table = await startTableClipboard(page);
    await table.press("Shift+F10");
    await tableItem(page, label).click();
    await expect(page.locator("body")).toHaveAttribute(
      "data-clipboard-pending",
      "true",
    );
    await table.getByRole("cell", { name: "stay", exact: true }).click();
    await table
      .getByRole("cell", { name: "Alpha", exact: true })
      .click({ modifiers: ["Shift"] });
    await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
    await page.evaluate(() =>
      document.dispatchEvent(new Event("finish-test-clipboard")),
    );
    await table.press("Escape");
    expect(await source(page)).toBe(
      "Before\n\n" + clipboardTable + "\n\nAfter",
    );
  });
}

test("table clipboard menu pastes HTML cells and plain text using the table's existing rules", async ({
  page,
}) => {
  await mockClipboard(
    page,
    "immediate",
    "<table><tr><td><strong>North</strong></td><td>South</td></tr><tr><td>East</td><td>West</td></tr></table>",
  );
  const table = await startTableClipboard(page);
  await table.getByRole("cell", { name: "Alpha", exact: true }).click();
  await table
    .getByRole("cell", { name: "Delta", exact: true })
    .click({ modifiers: ["Shift"] });
  await table.press("Shift+F10");
  await tableItem(page, "粘贴到选区").click();
  const pasted = clipboardTable
    .replace("**Alpha**", "**North**")
    .replace("Beta", "South")
    .replace("Gamma", "East")
    .replace("Delta", "West");
  await expect(table).toHaveAttribute("data-md-source-block", pasted);
  await table.press("Shift+F10");
  await tableItem(page, "清空所选单元格").click();
  await expect(table).toHaveAttribute("data-md-source-block", clearedTable);
  await table.press("ControlOrMeta+z");
  await expect(table).toHaveAttribute("data-md-source-block", pasted);
  await table.press("ControlOrMeta+z");
  await expect(table).toHaveAttribute("data-md-source-block", clipboardTable);
  await table.press("Shift+F10");
  await tableItem(page, "粘贴为纯文本").click();
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    /\| keep \| Plain \*\*literal\*\* \| Plain \*\*literal\*\* \|/u,
  );
  await table.press("ControlOrMeta+z");
  await expect(table).toHaveAttribute("data-md-source-block", clipboardTable);
  await table.press("Shift+F10");
  await tableItem(page, "清空所选单元格").click();
  await expect(table).toHaveAttribute("data-md-source-block", clearedTable);
});

test("table clipboard menu and keyboard cut share the rectangular payload", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const table = await startTableClipboard(page);
  await table.press("ControlOrMeta+x");
  await expect(table).toHaveAttribute("data-md-source-block", clearedTable);
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("Alpha\tBeta\nGamma\tDelta");
  await table.press("ControlOrMeta+z");
  await expect(table).toHaveAttribute("data-md-source-block", clipboardTable);
});

test("right-click copies the pointed link address with the caret elsewhere", async ({
  page,
}) => {
  await mockClipboard(page);
  const text = "前文 [说明文档](../docs/intro.md#start) 后文";
  await start(page, text, "说明文档");
  const point = await selectionPoint(page);
  await editor(page).press("ControlOrMeta+Home");
  await page.mouse.click(point.x, point.y, { button: "right" });
  await expect(
    links(page).getByRole("menuitem", { name: "打开链接" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const copy = links(page).getByRole("menuitem", { name: "复制链接地址" });
  await expect(copy).toBeFocused();
  await copy.press("Enter");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("../docs/intro.md#start");
  await expect(editor(page)).toBeFocused();
  expect(await source(page)).toBe(text);
});

test("the context menu removes only the pointed reference link and preserves its rich label", async ({
  page,
}) => {
  const shared = " 后文 [另一处][ref]\n\n[ref]: ./目标.md";
  const original = `前文 [**保留格式**][ref]${shared}`;
  await start(page, original, "保留格式");
  const point = await selectionPoint(page);
  await editor(page).press("ControlOrMeta+Home");
  await page.mouse.click(point.x, point.y, { button: "right" });
  await page.keyboard.press("End");
  const remove = links(page).getByRole("menuitem", {
    name: "移除链接",
    exact: true,
  });
  await expect(remove).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(page.getByRole("dialog", { name: "编辑链接" })).toHaveCount(0);
  expect(await source(page)).toBe(`前文 **保留格式**${shared}`);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(original);
});

test("the context menu edits the pointed reference instead of the link at the caret", async ({
  page,
}) => {
  const original =
    "[其他](keep.md) [**参考资料**][ref]\n\n[另一次引用][ref]\n\n[ref]: old.md";
  await start(page, original, "参考资料");
  const point = await selectionPoint(page);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowRight");
  await page.mouse.click(point.x, point.y, { button: "right" });
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  const edit = links(page).getByRole("menuitem", {
    name: "编辑链接…",
    exact: true,
  });
  await expect(edit).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "编辑链接", exact: true });
  const address = dialog.getByRole("textbox", { name: "链接地址" });
  await expect(address).toHaveValue("old.md");
  await expect(dialog.getByRole("textbox", { name: "链接文字" })).toHaveValue(
    "参考资料",
  );
  await address.fill("new.md");
  await address.press("Enter");
  await expect(editor(page)).toBeFocused();
  expect(await source(page)).toBe(
    original.replace("[**参考资料**][ref]", "[**参考资料**](new.md)"),
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(original);
});

test("the command palette removes a single selected link and protects a wider selection", async ({
  page,
}) => {
  const original = "前文 [**保留**](#heading) 后文";
  const command = () =>
    page.getByRole("option", { name: "链接：移除链接", exact: true });
  const search = async () => {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill("解除链接");
  };
  await start(page, original, "保留", "混合");
  await search();
  await expect(command()).not.toHaveAttribute("aria-disabled", "true");
  await command().click();
  await expect(editor(page)).toBeFocused();
  expect(await source(page)).toBe("前文 **保留** 后文");
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+a");
  await search();
  await expect(command()).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  expect(await source(page)).toBe(original);
});

test("the selection menu highlights Unicode text and copies a highlighted fragment as Markdown", async ({
  page,
}) => {
  await mockClipboard(page);
  await start(page);
  await editor(page).press("Shift+F10");
  await item(page, "高亮文字").press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveText("before ==中文🙂== after");
  await editor(page).press("Shift+F10");
  await item(page, "复制为 Markdown").press("Enter");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("中文🙂");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("Shift+F10");
  await item(page, "复制为 Markdown").press("Enter");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("==中文🙂==");
});

test("the caret context menu copies a resolved reference destination in hybrid mode", async ({
  page,
}) => {
  await mockClipboard(page);
  const text =
    "[说明][entry]\n\n[entry]: https://example.com/manual?lang=zh&amp;page=2";
  await start(page, text, "说", "混合");
  await editor(page).press("ArrowRight");
  await page.keyboard.press("Shift+F10");
  await links(page).getByRole("menuitem", { name: "复制链接地址" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("https://example.com/manual?lang=zh&page=2");
  expect(await source(page)).toBe(text);
});

test("a selected link keeps selection actions alongside its address", async ({
  page,
}) => {
  await mockClipboard(page);
  const text = "[说明文档](#target)";
  await start(page, text, "说明文档");
  await page.keyboard.press("Shift+F10");
  await expect(item(page, "复制")).toBeFocused();
  await item(page, "复制链接地址").click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("#target");
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
    "说明文档",
  );
});

test("the command palette can open a document anchor at the caret", async ({
  page,
}) => {
  const text = "[跳转](#target)\n\n正文\n\n# Target\n\n末段";
  await start(page, text, "跳");
  await editor(page).press("ArrowRight");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("打开链接");
  await page
    .getByRole("option", { name: "链接：打开链接", exact: true })
    .click();
  await expect(page.locator(".cm-activeLine")).toContainText("Target");
  expect(await source(page)).toBe(text);
});

test("the context menu can copy and then follow a document anchor", async ({
  page,
}) => {
  await mockClipboard(page);
  const text = "[跳转](#target)\n\n正文\n\n# Target\n\n末段";
  await start(page, text, "跳");
  await editor(page).press("ArrowRight");
  await page.keyboard.press("Shift+F10");
  await links(page).getByRole("menuitem", { name: "复制链接地址" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("#target");
  await page.keyboard.press("Shift+F10");
  await links(page).getByRole("menuitem", { name: "打开链接" }).click();
  await expect(page.locator(".cm-activeLine")).toContainText("Target");
  await expect(editor(page)).toBeFocused();
  expect(await source(page)).toBe(text);
});

test("opening a link from the context menu retains the existing protocol checks", async ({
  page,
}) => {
  const text = "[旧式地址](ftp://example.com/file)";
  await start(page, text, "旧");
  await editor(page).press("ArrowRight");
  await page.keyboard.press("Shift+F10");
  await links(page).getByRole("menuitem", { name: "打开链接" }).click();
  await expect(page.locator(".document-notice")).toContainText(
    "不受支持的链接协议“ftp:”",
  );
  expect(await source(page)).toBe(text);
});

test("right-click inside the selection applies bold with one undo", async ({
  page,
}) => {
  await start(page);
  const point = await selectionPoint(page);
  await page.mouse.click(point.x, point.y, { button: "right" });
  await expect(item(page, "复制")).toBeFocused();
  await item(page, "粗体").click();
  await expect(menu(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  expect(await source(page)).toBe("before **中文🙂** after");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("before 中文🙂 after");
});

for (const { name, formatted, mode } of [
  { name: "删除线", formatted: "~~中文🙂~~", mode: "混合" },
  { name: "下划线", formatted: "<u>中文🙂</u>", mode: "源码" },
]) {
  test(`the selection menu applies ${name} with one undo in ${mode}`, async ({
    page,
  }) => {
    await start(page, "before 中文🙂 after", "中文🙂", mode);
    const point = await selectionPoint(page);
    await page.mouse.click(point.x, point.y, { button: "right" });
    await item(page, name).click();
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(`before ${formatted} after`);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("before 中文🙂 after");
  });
}

test("the selection menu scrolls the inline code command into view and applies it from the keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 350 });
  await start(page);
  await page.keyboard.press("Shift+F10");
  await expect(item(page, "复制")).toBeFocused();
  await page.keyboard.press("End");
  await expect(item(page, "清除样式")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  const code = item(page, "行内代码");
  await expect(code).toBeFocused();
  const menuBounds = (await menu(page).boundingBox())!;
  const codeBounds = (await code.boundingBox())!;
  expect(codeBounds.y).toBeGreaterThanOrEqual(menuBounds.y);
  expect(codeBounds.y + codeBounds.height).toBeLessThanOrEqual(
    menuBounds.y + menuBounds.height,
  );
  await page.keyboard.press("Enter");
  await expect(menu(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "before `中文🙂` after",
  );
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "before 中文🙂 after",
  );
});

test("keyboard navigation keeps a selected range on dismissal within a small viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 350 });
  await start(page);
  await page.keyboard.press("Shift+F10");
  await expect(item(page, "复制")).toBeFocused();
  const bounds = (await menu(page).boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(8);
  expect(bounds.y).toBeGreaterThanOrEqual(8);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(312);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(342);
  await page.keyboard.press("ArrowUp");
  await expect(item(page, "清除样式")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(item(page, "复制")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "剪切")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
    "中文🙂",
  );
});

test("selection menu copy exposes semantic Markdown, HTML code and rich clipboard formats", async ({
  page,
}) => {
  await mockClipboard(page);
  await start(page, "before **styled** after", "styled", "混合");
  for (const [label, expected] of [
    ["复制为 Markdown", "**styled**"],
    ["复制为 HTML 代码", "<p><strong>styled</strong></p>"],
    ["复制", "styled"],
  ]) {
    await page.keyboard.press("Shift+F10");
    await item(page, label).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(expected);
    await expect(editor(page)).toBeFocused();
  }
  await expect(page.locator("body")).toHaveAttribute(
    "data-clipboard-html",
    /<strong>styled<\/strong>/,
  );
  expect(await source(page)).toBe("before **styled** after");
});

test("selection menu copies plain text and restores the original source selection", async ({
  page,
}, info) => {
  const text = "前文 **中文🙂** 后文";
  const marked = "**中文🙂**";
  await mockClipboard(page);
  await start(page, text, marked);
  await editor(page).press("ArrowRight");
  const glyphCount = Array.from(marked).length;
  for (let index = 0; index < glyphCount; index++)
    await editor(page).press("Shift+ArrowLeft");
  const before = await page.evaluate(() => getSelection()?.direction);
  expect(before).toBe("backward");
  await editor(page).press("Shift+F10");
  const plain = item(page, "复制为纯文本");
  await expect(plain).toBeVisible();
  await page.screenshot({ path: info.outputPath("selection-copy-plain.png") });
  await plain.click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("中文🙂");
  await expect(editor(page)).toBeFocused();
  expect(
    await page.evaluate(() => ({
      text: getSelection()?.toString(),
      direction: getSelection()?.direction,
    })),
  ).toEqual({ text: marked, direction: before });
  expect(await source(page)).toBe(text);
});

test("menu cut edits only after clipboard success and supports undo", async ({
  page,
}) => {
  await mockClipboard(page, "late-write");
  await start(page);
  await page.keyboard.press("Shift+F10");
  await item(page, "剪切").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-clipboard-pending",
    "true",
  );
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "before 中文🙂 after",
  );
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "中文🙂",
  );
  await page.evaluate(() =>
    document.dispatchEvent(new Event("finish-test-clipboard")),
  );
  await expect(editor(page).locator(".cm-line")).toHaveText("before  after");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "before 中文🙂 after",
  );
});

test("menu cut preserves text when clipboard access is denied", async ({
  page,
}) => {
  await mockClipboard(page, "reject");
  await start(page);
  await page.keyboard.press("Shift+F10");
  await item(page, "剪切").click();
  await expect(page.locator(".document-notice")).toContainText(
    "无法访问剪贴板",
  );
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "before 中文🙂 after",
  );
});

test("menu paste converts rich HTML in hybrid mode and pastes literal text on request", async ({
  page,
}) => {
  await mockClipboard(page);
  await start(page, "before 中文🙂 after", "中文🙂", "混合");
  await page.keyboard.press("Shift+F10");
  await item(page, "粘贴").click();
  await expect(editor(page).locator(".cm-line")).toContainText("Paste");
  expect(await source(page)).toBe("before <!---->**Paste**<!----> after");
  await editor(page).press("ControlOrMeta+z");
  await page.keyboard.press("Shift+F10");
  await item(page, "粘贴为纯文本").click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "before Plain **literal** after",
  );
});

test("delayed menu paste cannot overwrite a new editing position", async ({
  page,
}) => {
  await mockClipboard(page, "late-read");
  await start(page);
  await page.keyboard.press("Shift+F10");
  await item(page, "粘贴").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-clipboard-pending",
    "true",
  );
  await page.keyboard.press("Home");
  await page.keyboard.insertText("new ");
  await page.evaluate(() =>
    document.dispatchEvent(new Event("finish-test-clipboard")),
  );
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "new before 中文🙂 after",
  );
  await page.keyboard.press("End");
  await page.keyboard.insertText(" now");
  expect(await source(page)).toBe("new before 中文🙂 after now");
});

test("Shift right-click and an empty selection retain the ordinary context path", async ({
  page,
}) => {
  await start(page);
  await editor(page).evaluate((element) => {
    element.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        shiftKey: true,
      }),
    );
  });
  await expect(menu(page)).toHaveCount(0);
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+F10");
  await expect(menu(page)).toHaveCount(0);
});

test("switching documents dismisses the menu and invalidates a pending cut", async ({
  page,
}) => {
  await mockClipboard(page, "late-write");
  await start(page);
  await page.locator(".file-menu > summary").click();
  await page.locator('[data-shortcut-action="newDocument"]').click();
  await editor(page).fill("Second document");
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(2);
  await tabs.first().click();
  await editor(page).focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu(page)).toBeVisible();
  await tabs.last().click();
  await expect(menu(page)).toHaveCount(0);
  await tabs.first().click();
  await expect(menu(page)).toHaveCount(0);
  await editor(page).focus();
  await page.keyboard.press("Shift+F10");
  await item(page, "剪切").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-clipboard-pending",
    "true",
  );
  await tabs.last().click();
  await expect(editor(page).locator(".cm-line")).toHaveText("Second document");
  await tabs.first().click();
  await editor(page).focus();
  await page.evaluate(() =>
    document.dispatchEvent(new Event("finish-test-clipboard")),
  );
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "before 中文🙂 after",
  );
});
