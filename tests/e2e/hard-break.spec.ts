import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
const fixture = "**LEFT RIGHT** 中文\n\nTAIL\n";
const editor = (p: Page) =>
  p.getByRole("textbox", { name: "Markdown 源码编辑器" });
const preview = (p: Page) =>
  p.frameLocator('iframe[title="Markdown 实时预览"]');
const hard = (p: Page) =>
  p.getByRole("button", { name: "插入硬换行", exact: true });
async function setup(
  p: Page,
  text = fixture,
  mode = "混合",
  at = text.indexOf("RIGHT"),
) {
  await p.goto("/");
  await p.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(p).fill(text);
  await editor(p).press("ControlOrMeta+Home");
  for (let i = 0; i < Array.from(text.slice(0, at)).length; i++)
    await editor(p).press("ArrowRight");
  if (mode !== "源码")
    await p.getByRole("radio", { name: mode, exact: true }).click();
}
async function source(p: Page) {
  return (await editor(p).locator(".cm-line").allTextContents()).join("\n");
}
async function insert(p: Page, entry = "menu") {
  if (entry === "shortcut") {
    await p.keyboard.press("ControlOrMeta+Shift+Enter");
  } else if (entry === "menu") {
    await p.locator(".format-menu > summary").click();
    await expect(hard(p)).toBeEnabled();
    await hard(p).click();
  } else {
    await p.getByRole("button", { name: "命令", exact: true }).click();
    await p.getByRole("combobox", { name: "搜索命令" }).fill("hard line break");
    await expect(
      p.getByRole("option", { name: "格式：硬换行", exact: true }),
    ).toBeEnabled();
    await p.getByRole("combobox", { name: "搜索命令" }).press("Enter");
    await expect(p.getByRole("dialog", { name: "命令面板" })).toBeHidden();
  }
}
async function softPolicy(p: Page, enabled: boolean) {
  const menu = p
    .locator(".settings-menu > summary")
    .filter({ hasText: /^设置$/ });
  await menu.click();
  await p.getByRole("tab", { name: "编辑", exact: true }).click();
  await p
    .getByRole("checkbox", { name: "在预览和导出中保留段内换行", exact: true })
    .setChecked(enabled);
  await menu.click();
}
async function download(p: Page, label: string, file: string) {
  if ((await p.locator(".export-menu").getAttribute("open")) === null)
    await p.locator(".export-menu > summary").click();
  const pending = p.waitForEvent("download");
  await p.getByRole("button", { name: label, exact: true }).click();
  await (await pending).saveAs(file);
  return readFile(file);
}

for (const mode of ["源码", "混合"])
  for (const entry of ["menu", "palette", "shortcut"])
    test(`hard break via ${entry} in ${mode} preserves typing style and separate undo`, async ({
      page,
    }) => {
      await setup(page, fixture, mode);
      await insert(page, entry);
      const inserted = await source(page);
      expect(inserted).toContain("TAIL\n");
      expect(inserted).not.toBe(fixture);
      await expect(editor(page)).toBeFocused();
      await expect(
        page.getByRole("button", { name: "粗体（Ctrl/⌘ B）", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.insertText("续😀");
      expect((await source(page)).replace("续😀", "")).toBe(inserted);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(inserted);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(fixture);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(inserted);
      await page.getByRole("radio", { name: "双栏", exact: true }).click();
      const p = preview(page).locator("p").filter({ hasText: /LEFT/u });
      await expect(p.locator("br")).toHaveCount(1);
      await expect(p.locator("strong")).toHaveText(["LEFT", "RIGHT"]);
    });

test("the macOS hard break shortcut is discoverable and leaves composition and the palette alone", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }),
  );
  await setup(page, fixture, "源码");
  await editor(page).press("ControlOrMeta+Shift+Enter");
  await editor(page).evaluate((element) =>
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        metaKey: true,
        shiftKey: true,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(await source(page)).toBe(fixture);

  await page.getByRole("button", { name: "命令", exact: true }).click();
  const query = page.getByRole("combobox", { name: "搜索命令" });
  await query.fill("Cmd+Shift+Enter");
  const command = page.getByRole("option", {
    name: "格式：硬换行",
    exact: true,
  });
  await expect(
    command.getByText("⌘ Shift Enter", { exact: true }),
  ).toBeVisible();
  await query.press("Meta+Shift+Enter");
  await expect(query).toBeFocused();
  expect(await source(page)).toBe(fixture);
  await query.press("Escape");

  await editor(page).press("Meta+Shift+Enter");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(
    preview(page).locator("p").filter({ hasText: /LEFT/u }).locator("br"),
  ).toHaveCount(1);
});

for (const enabled of [false, true])
  for (const styled of [false, true])
    test(`explicit hard break HTML has one break: soft=${enabled} styled=${styled}`, async ({
      page,
    }, info) => {
      await setup(page);
      await softPolicy(page, enabled);
      await insert(page);
      const bytes = await download(
        page,
        styled ? "导出带样式 HTML" : "导出无样式 HTML",
        info.outputPath("actual.html"),
      );
      const output = await page.context().newPage();
      await output.setContent(bytes.toString("utf8"));
      const p = output.locator("p").filter({ hasText: /LEFT/u });
      await expect(p.locator("br")).toHaveCount(1);
      await expect(p.locator("strong")).toHaveText(["LEFT", "RIGHT"]);
      await expect(output.locator("p")).toHaveCount(2);
      await output.close();
    });

for (const [text, selector, count] of [
  ["> - [x] **LEFT RIGHT**", "li", 1],
  ["## **LEFT RIGHT**", "h2", 1],
  ["LEFT RIGHT\n---", "h2", 1],
  ["| A |\n| --- |\n| **LEFT RIGHT** |", "td", 1],
  ["ref[^n]\n\n[^n]: LEFT RIGHT", ".md-footnotes li p", 1],
  ["**LEFT\nRIGHT**", "p", 1],
] as const)
  test(`hard break preserves ${selector}: ${text}`, async ({ page }) => {
    await setup(
      page,
      text,
      "源码",
      text.includes("LEFT\n") ? text.indexOf("\n") : text.indexOf("RIGHT"),
    );
    await insert(page);
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const block = preview(page).locator(selector).filter({ hasText: /LEFT/u });
    await expect(block).toHaveCount(count);
    await expect(block.locator("br")).toHaveCount(1);
    await expect(block).toContainText("RIGHT");
  });

test("hard break retains active hybrid table cell, continued input and Tab", async ({
  page,
}) => {
  const text = "| A | B |\n| --- | --- |\n| **LEFT RIGHT** | NEXT |\n\nTAIL";
  await setup(page, text, "源码", text.length);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.locator(".cm-md-table-preview td").first().dblclick();
  const input = page.locator(".cm-md-cell-input");
  await expect(input).toBeVisible();
  await input.press("Home");
  for (let i = 0; i < 7; i++) await input.press("ArrowRight");
  await insert(page);
  await expect(input).toBeFocused();
  expect(await input.inputValue()).toContain("<br>");
  await page.keyboard.insertText("续😀");
  expect(await input.inputValue()).toContain("续😀RIGHT");
  await input.press("Tab");
  await expect(input).toHaveValue("NEXT");
  await expect(input).toBeFocused();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const actual = await source(page);
  expect(actual).toContain("| --- | --- |");
  expect(actual).toContain("<br>");
  expect(actual).toContain("NEXT");
});

test("the hard break shortcut retains the active table cell and its undo history", async ({
  page,
}) => {
  const text = "| A | B |\n| --- | --- |\n| LEFT RIGHT | NEXT |";
  await setup(page, text, "源码", text.length);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.locator(".cm-md-table-preview td").first().dblclick();
  const input = page.locator(".cm-md-cell-input");
  await input.press("Home");
  for (let i = 0; i < 5; i++) await input.press("ArrowRight");
  await insert(page, "shortcut");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("LEFT <br>RIGHT");
  await input.press("ControlOrMeta+z");
  await expect(input).toHaveValue("LEFT RIGHT");
  await input.press("Tab");
  await expect(input).toHaveValue("NEXT");
});

for (const text of [
  "`LEFT RIGHT`",
  "```js\nLEFT RIGHT\n```",
  "$LEFT RIGHT$",
  "[label](LEFT-RIGHT)",
  "---\nname: RIGHT\n---",
])
  test(`hard break is disabled in literal context: ${text}`, async ({
    page,
  }) => {
    await setup(page, text, "源码");
    await insert(page, "shortcut");
    expect(await source(page)).toBe(text);
    await page.locator(".format-menu > summary").click();
    await expect(hard(page)).toBeDisabled();
    await expect(hard(page)).toHaveAttribute(
      "aria-description",
      /正文、标题或表格单元格/u,
    );
    await page.locator(".format-menu > summary").click();
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill("硬换行");
    await expect(
      page.getByRole("option", { name: "格式：硬换行", exact: true }),
    ).toBeDisabled();
    await page.getByRole("combobox", { name: "搜索命令" }).press("Enter");
    await expect(page.getByRole("dialog", { name: "命令面板" })).toBeVisible();
    await page.getByRole("button", { name: "关闭命令面板" }).click();
    expect(await source(page)).toBe(text);
  });

for (const mode of ["源码", "混合"])
  test(`trailing hard break continues on one line boundary in ${mode}`, async ({
    page,
  }) => {
    await setup(page, "**LEFT**", mode, "**LEFT**".length);
    await softPolicy(page, true);
    await insert(page);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("RIGHT");
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const p = preview(page).locator("p").filter({ hasText: /LEFT/u });
    await expect(p.locator("br")).toHaveCount(1);
    await expect(p).toContainText("RIGHT");
  });

test("heading hard break preserves canonical and legacy HTML anchors", async ({
  page,
}, info) => {
  const text =
    "## LEFT RIGHT\n\n[跳转](#md-heading-left-right) [旧链接](#md-heading-left-br-right)\n";
  await setup(page, text);
  await insert(page);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = preview(page);
  await expect(frame.locator("h2")).toHaveAttribute(
    "id",
    "user-content-md-heading-left-right",
  );
  await expect(frame.locator("h2 br")).toHaveCount(1);
  await expect(
    frame.locator('[id="user-content-md-heading-left-br-right"]'),
  ).toHaveCount(1);
  const bytes = await download(
    page,
    "导出带样式 HTML",
    info.outputPath("heading-anchors.html"),
  );
  const output = await page.context().newPage();
  await output.setContent(bytes.toString("utf8"));
  for (const id of [
    "user-content-md-heading-left-right",
    "user-content-md-heading-left-br-right",
  ]) {
    await expect(output.locator(`[id="${id}"]`)).toHaveCount(1);
    await expect(output.locator(`a[href="#${id}"]`)).toHaveCount(1);
  }
  await output.close();
});

test("Shift Enter keeps its existing soft-break behavior", async ({ page }) => {
  await setup(page);
  await editor(page).press("Shift+Enter");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const p = preview(page).locator("p").filter({ hasText: /LEFT/u });
  await expect(p.locator("br")).toHaveCount(0);
  await softPolicy(page, true);
  await expect(p.locator("br")).toHaveCount(1);
});

test("explicit hard break reaches actual PNG output", async ({
  page,
}, info) => {
  await setup(page);
  const before = await download(
    page,
    "导出 PNG 图片",
    info.outputPath("before.png"),
  );
  await page.locator(".export-menu > summary").click();
  await insert(page);
  const after = await download(
    page,
    "导出 PNG 图片",
    info.outputPath("after.png"),
  );
  expect(after.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(after.readUInt32BE(16)).toBe(before.readUInt32BE(16));
  expect(after.readUInt32BE(20)).toBeGreaterThan(before.readUInt32BE(20));
});

for (const width of [320, 360, 1280])
  test(`hard-break menu fits and is accessible at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await setup(page);
    await page.locator(".format-menu > summary").click();
    await hard(page).scrollIntoViewIfNeeded();
    await expect(hard(page)).toBeVisible();
    await hard(page).focus();
    await expect(hard(page)).toBeFocused();
    const geometry = await page.locator(".format-panel").evaluate((el) => ({
      client: el.clientWidth,
      scroll: el.scrollWidth,
      page: document.documentElement.scrollWidth,
      viewport: innerWidth,
    }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
    expect(geometry.page).toBeLessThanOrEqual(geometry.viewport + 1);
    await page.screenshot({ path: info.outputPath(`menu-${width}.png`) });
    expect(
      (await new AxeBuilder({ page }).include(".format-menu[open]").analyze())
        .violations,
    ).toEqual([]);
    await hard(page).press("Enter");
    await expect(editor(page)).toBeFocused();
  });
