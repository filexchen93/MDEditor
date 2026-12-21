import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const needle = "编辑目标🙂";
const sourceEditor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const frameSelector = 'iframe[title="Markdown 实时预览"]';
const longCell = "长内容换行 repeated English 中文🙂 ".repeat(80);

async function find(page: Page, text: string) {
  await sourceEditor(page).press("ControlOrMeta+f");
  const input = page.getByRole("textbox", { name: "查找", exact: true });
  await input.fill(text);
  await input.press("Enter");
  await input.press("Escape");
}

const smallTable = "| H | V |\n| --- | --- |\n| A | one |\n| B | two |";
for (const fixture of [
  {
    name: "quoted list",
    text: "> - " + smallTable.replaceAll("\n", "\n>   "),
    lines: ["1", "3", "4"],
  },
  {
    name: "alert",
    text: "> [!NOTE]\n> " + smallTable.replaceAll("\n", "\n> "),
    lines: ["2", "4", "5"],
  },
  {
    name: "footnote",
    text: "Reference[^n]\n\n[^n]: " + smallTable.replaceAll("\n", "\n    "),
    lines: ["3", "5", "6"],
  },
]) {
  test(`preview table metadata identifies ${fixture.name} physical lines`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await sourceEditor(page).fill(fixture.text);
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const frame = page.frameLocator(frameSelector);
    await expect(
      frame.getByRole("cell", { name: "two", exact: true }),
    ).toBeAttached();
    const rows = frame.locator("tr[data-md-source-row]");
    await expect(rows).toHaveCount(3);
    expect(
      await rows.evaluateAll((elements) =>
        elements.map((row) => (row as HTMLElement).dataset.mdSourceRow),
      ),
    ).toEqual(fixture.lines);
    expect(
      await rows.evaluateAll((elements) =>
        elements.map((row) => row.getAttribute("id")),
      ),
    ).toEqual([null, null, null]);
  });
}

test("preview row identities reject user attributes and stay out of exported HTML", async ({
  page,
}, info) => {
  const text =
    smallTable +
    '\n\n<table data-md-source-line="999"><tr data-md-source-row="3"><td>forged</td></tr></table>';
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await sourceEditor(page).fill(text);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.frameLocator(frameSelector);
  const forged = frame.getByRole("cell", { name: "forged", exact: true });
  await expect(forged).toBeAttached();
  await expect(frame.locator("tr[data-md-source-row]")).toHaveCount(3);
  expect(
    await forged.locator("..").getAttribute("data-md-source-row"),
  ).toBeNull();
  expect(
    await forged
      .locator("xpath=ancestor::table")
      .getAttribute("data-md-source-line"),
  ).toBeNull();
  for (const [label, file] of [
    ["导出带样式 HTML", "styled.html"],
    ["导出无样式 HTML", "unstyled.html"],
  ]) {
    const menu = page.locator("details.export-menu");
    if ((await menu.getAttribute("open")) === null)
      await menu.locator("summary").click();
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: label, exact: true }).click();
    const download = await pending;
    const output = info.outputPath(file!);
    await download.saveAs(output);
    const html = await readFile(output, "utf8");
    expect(html).toContain("forged");
    expect(html).not.toContain("data-md-source-row");
    expect(html).not.toContain("data-md-source-line");
    expect(html).not.toMatch(/id="user-content-md-preview-[^"]+-row-/u);
  }
});

async function source(page: Page) {
  await sourceEditor(page).press("ControlOrMeta+a");
  return sourceEditor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain").replace(/\r\n?/gu, "\n");
  });
}

test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  await page.screenshot({ path: info.outputPath("failure.png") });
  const geometry = await page.locator(frameSelector).evaluate((element) => {
    const frame = element as HTMLIFrameElement;
    const cells = [...frame.contentDocument!.querySelectorAll("td")];
    const target = cells.find((cell) =>
      cell.textContent.includes("编辑目标🙂"),
    );
    const row = target?.closest("tr");
    const bounds = row?.getBoundingClientRect();
    return {
      top: bounds?.top,
      bottom: bounds?.bottom,
      viewportHeight: frame.clientHeight,
      previewTop: frame.contentDocument!.scrollingElement!.scrollTop,
    };
  });
  await info.attach("row-geometry", {
    body: JSON.stringify(geometry, null, 2),
    contentType: "application/json",
  });
});

for (const fixture of [
  {
    name: "uniform control",
    prefix: "",
    tall: -1,
    target: 25,
    multiple: false,
  },
  { name: "early tall row", prefix: "", tall: 2, target: 25, multiple: false },
  { name: "late tall row", prefix: "", tall: 36, target: 15, multiple: false },
  {
    name: "nested tall row",
    prefix: "> - ",
    tall: 2,
    target: 25,
    multiple: false,
  },
  {
    name: "two quoted tables",
    prefix: "> ",
    tall: 2,
    target: 12,
    multiple: true,
  },
  {
    name: "two quote-list tables",
    prefix: "> - ",
    tall: 2,
    target: 12,
    multiple: true,
  },
]) {
  test(`split preview reveals the edited row: ${fixture.name}`, async ({
    page,
  }, info) => {
    const next = fixture.prefix.replace("- ", "  ");
    const table = (prefix: string, tall: number, second = false) =>
      prefix +
      "| same | same |\n" +
      next +
      "| --- | --- |\n" +
      Array.from({ length: 45 }, (_, index) => {
        const label = second ? `target-${index}` : `left-${index}`;
        return `${next}| ${label} | ${index === tall ? longCell : "重复🙂"} |`;
      }).join("\n");
    const text =
      "Before\n\n" +
      table(fixture.prefix, fixture.tall) +
      (fixture.multiple
        ? `\n${next.trimEnd()}\n${next}两张表之间的正文。\n${next.trimEnd()}\n` +
          table(next, -1, true)
        : "") +
      "\n\nAfter";
    const label = `${fixture.multiple ? "target" : "left"}-${fixture.target}`;
    const expected = text.replace(
      `${label} | 重复🙂`,
      `${label} | ${needle}重复🙂`,
    );
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setViewportSize({ width: 1100, height: 766 });
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await sourceEditor(page).fill(text);
    await sourceEditor(page).press("ControlOrMeta+Home");
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    await find(page, label);
    await sourceEditor(page).press("ArrowRight");
    await sourceEditor(page).press("Tab");
    await page.keyboard.insertText(needle);
    await expect(sourceEditor(page)).toBeFocused();
    await expect(
      sourceEditor(page).locator(".cm-line").filter({ hasText: needle }),
    ).toBeInViewport({ ratio: 1 });
    const cell = page.frameLocator(frameSelector).getByRole("cell", {
      name: needle + "重复🙂",
      exact: true,
    });
    await expect(cell).toBeInViewport({ ratio: 1 });
    await expect(sourceEditor(page)).toBeFocused();
    await expect(
      sourceEditor(page).locator(".cm-line").filter({ hasText: needle }),
    ).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath("edited-row.png") });
    expect(await source(page)).toBe(expected);
    await sourceEditor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await sourceEditor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(expected);
    expect(errors).toEqual([]);
  });
}

test("preview list item metadata rejects forged attributes, stays out of exports, and aligns nested scrolling", async ({
  page,
}, info) => {
  const longItem = "长列表正文换行 repeated English 中文🙂 ".repeat(70);
  const listMarkdown =
    "# 列表同步\n\n" +
    Array.from({ length: 40 }, (_, index) => {
      if (index === 2) return `- 列表项 ${index + 1}：${longItem}`;
      if (index === 18) {
        return (
          `- 列表项 ${index + 1}\n` +
          `  - 嵌套子项 19-A\n` +
          `  - 嵌套子项 19-B 目标锚点`
        );
      }
      return `- 列表项 ${index + 1} 普通内容`;
    }).join("\n") +
    '\n\n<ul><li data-md-source-item="999" data-md-source-item-end="1000">forged-item</li></ul>';

  await page.setViewportSize({ width: 1100, height: 766 });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await sourceEditor(page).fill(listMarkdown);
  await sourceEditor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();

  const frame = page.frameLocator(frameSelector);
  const forged = frame.locator("li", { hasText: "forged-item" });
  await expect(forged).toBeAttached();
  expect(await forged.getAttribute("data-md-source-item")).toBeNull();
  expect(await forged.getAttribute("data-md-source-item-end")).toBeNull();

  const targetItem = frame.locator("li[data-md-source-item]", {
    hasText: /^嵌套子项 19-B 目标锚点$/u,
  });
  await expect(targetItem).toBeAttached();
  await targetItem.evaluate((element) => {
    const scroller = element.ownerDocument.scrollingElement!;
    scroller.scrollTop += element.getBoundingClientRect().top;
  });

  const targetSourceLine = sourceEditor(page)
    .locator(".cm-line")
    .filter({ hasText: "嵌套子项 19-B 目标锚点" });
  await expect
    .poll(async () =>
      targetSourceLine
        .evaluate((element) =>
          Math.abs(
            element.getBoundingClientRect().top -
              element.closest(".cm-scroller")!.getBoundingClientRect().top,
          ),
        )
        .catch(() => Infinity),
    )
    .toBeLessThanOrEqual(8);

  const menu = page.locator("details.export-menu");
  if ((await menu.getAttribute("open")) === null)
    await menu.locator("summary").click();
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  const download = await pending;
  const output = info.outputPath("list-styled.html");
  await download.saveAs(output);
  const html = await readFile(output, "utf8");
  expect(html).toContain("forged-item");
  expect(html).not.toContain("data-md-source-item");
  expect(html).not.toMatch(/id="user-content-md-preview-[^"]+-item-/u);
});
