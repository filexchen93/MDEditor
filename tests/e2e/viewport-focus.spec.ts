import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const targetText = "目标编辑🙂";
const before = "前段正文 English 中文\n\n".repeat(90);
const after = "\n\n后段正文 English 中文".repeat(90);
const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const collected: string[] = [];
  errors.set(page, collected);
  page.on("pageerror", (error) => collected.push(String(error)));
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));
async function start(page: Page, text: string) {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
}
async function find(page: Page, text: string) {
  await editor(page).press("ControlOrMeta+f");
  const input = page.getByRole("textbox", { name: "查找", exact: true });
  await input.fill(text);
  await input.press("Enter");
  await input.press("Escape");
  await expect(editor(page)).toBeFocused();
}
async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}
async function caretInEditorViewport(page: Page) {
  return editor(page).evaluate((element) => {
    const selection = element.ownerDocument.getSelection();
    if (!selection?.rangeCount || !selection.isCollapsed) return false;
    const caret = selection.getRangeAt(0).getBoundingClientRect();
    const scroll = element.closest(".cm-scroller")!;
    const viewport = scroll.getBoundingClientRect();
    return (
      caret.height > 0 &&
      caret.top >= viewport.top &&
      caret.bottom <= viewport.top + scroll.clientHeight &&
      caret.left >= viewport.left &&
      caret.right <= viewport.left + scroll.clientWidth
    );
  });
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
}

for (const mode of ["源码", "混合", "双栏"])
  test(`keeps a visible middle caret reachable after height loss in ${mode}`, async ({
    page,
  }, info) => {
    const text = before + targetText + after;
    await start(page, text);
    await find(page, targetText);
    await editor(page).press("ArrowRight");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const line = editor(page)
      .locator(".cm-line")
      .filter({ hasText: targetText });
    await line.evaluate((element) => element.scrollIntoView({ block: "end" }));
    await settle(page);
    await expect(line).toBeInViewport({ ratio: 1 });
    await expect(editor(page)).toBeFocused();
    await page.setViewportSize({ width: 1100, height: 766 });
    await expect(line).toBeInViewport({ ratio: 1 });
    await expect(editor(page)).toBeFocused();
    await page.screenshot({ path: info.outputPath("middle-caret.png") });
    await editor(page).press("!");
    expect(await source(page)).toBe(before + targetText + "!" + after);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(before + targetText + "!" + after);
  });

test("keeps the active middle table cell visible after height loss", async ({
  page,
}, info) => {
  const text =
    before + "| A | B |\n| --- | --- |\n| 目标编辑🙂 | keep |" + after;
  await start(page, text);
  await find(page, targetText);
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowDown");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: targetText, exact: true }).click();
  const input = table.getByRole("textbox");
  await expect(input).toBeFocused();
  await input.evaluate((element) => element.scrollIntoView({ block: "end" }));
  await settle(page);
  await expect(input).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1100, height: 766 });
  await expect(input).toBeInViewport({ ratio: 1 });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(targetText);
  await page.screenshot({ path: info.outputPath("middle-cell.png") });
  await input.press("End");
  await input.press("!");
  expect(await source(page)).toBe(text.replace(targetText, targetText + "!"));
});

for (const mode of ["源码", "双栏"])
  test(`height loss keeps middle reading still with an offscreen caret in ${mode}`, async ({
    page,
  }) => {
    const text = before + targetText + after;
    await start(page, text);
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const scroll = page.locator(".cm-scroller");
    await scroll.evaluate(
      (element) => (element.scrollTop = element.scrollHeight * 0.55),
    );
    await settle(page);
    const top = await scroll.evaluate((element) => element.scrollTop);
    await page.setViewportSize({ width: 1100, height: 766 });
    await settle(page);
    expect(
      Math.abs((await scroll.evaluate((element) => element.scrollTop)) - top),
    ).toBeLessThan(1);
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(text);
  });

test("height loss leaves the reading position alone while search has focus", async ({
  page,
}) => {
  const text = before + targetText + after;
  await start(page, text);
  await find(page, targetText);
  await editor(page).press("ControlOrMeta+f");
  const input = page.getByRole("textbox", { name: "查找", exact: true });
  await expect(input).toBeFocused();
  const line = editor(page).locator(".cm-line").filter({ hasText: targetText });
  await line.evaluate((element) => element.scrollIntoView({ block: "end" }));
  await settle(page);
  const scroll = page.locator(".cm-scroller");
  const top = await scroll.evaluate((element) => element.scrollTop);
  await page.setViewportSize({ width: 1100, height: 766 });
  await settle(page);
  expect(
    Math.abs((await scroll.evaluate((element) => element.scrollTop)) - top),
  ).toBeLessThan(1);
  await expect(input).toBeFocused();
  await input.press("Escape");
  expect(await source(page)).toBe(text);
});

test("visible top focus takes priority over keeping the document end", async ({
  page,
}) => {
  const heightLoss = 34;
  const text = before + targetText + "\nTail".repeat(16) + "\nLast tail";
  await start(page, text);
  await find(page, targetText);
  const line = editor(page).locator(".cm-line").filter({ hasText: targetText });
  const tail = editor(page)
    .locator(".cm-line")
    .filter({ hasText: "Last tail" });
  const size = await line.evaluate((element) => {
    const scroll = element.closest(".cm-scroller")!;
    const last = element.parentElement!.querySelector(".cm-line:last-child")!;
    return {
      needed:
        last.getBoundingClientRect().bottom -
        element.getBoundingClientRect().top +
        3,
      height: scroll.clientHeight,
    };
  });
  const height = Math.round(800 + size.needed - size.height);
  await page.setViewportSize({ width: 1100, height });
  await expect
    .poll(async () => {
      await line.evaluate((element) => {
        const scroll = element.closest(".cm-scroller")!;
        scroll.scrollTop +=
          element.getBoundingClientRect().top -
          scroll.getBoundingClientRect().top -
          1;
      });
      await settle(page);
      return line.evaluate((element, loss) => {
        const scroll = element.closest(".cm-scroller")!;
        const last = element.parentElement!.querySelector(
          ".cm-line:last-child",
        );
        const top = scroll.getBoundingClientRect().top;
        const targetGap = element.getBoundingClientRect().top - top;
        const tailGap =
          top +
          scroll.clientHeight -
          (last?.getBoundingClientRect().bottom ?? Infinity);
        return (
          last?.textContent === "Last tail" &&
          targetGap >= 0 &&
          tailGap >= 0 &&
          targetGap + tailGap < loss - 1
        );
      }, heightLoss);
    })
    .toBe(true);
  await expect(line).toBeInViewport({ ratio: 1 });
  await expect(tail).toBeInViewport({ ratio: 1 });
  const scroller = page.locator(".cm-scroller");
  const beforeHeight = await scroller.evaluate(
    (element) => element.clientHeight,
  );
  await page.setViewportSize({ width: 1100, height: height - heightLoss });
  await expect
    .poll(() => scroller.evaluate((element) => element.clientHeight))
    .toBe(beforeHeight - heightLoss);
  await expect(line).toBeInViewport({ ratio: 1 });
  await expect(editor(page)).toBeFocused();
  await editor(page).press("!");
  expect(await source(page)).toBe(text.replace(targetText, "!"));
});

const wrappedText = before + "wrapped word ".repeat(100) + targetText + after;

for (const [scene, widths] of [
  ["a single width change", [560]],
  [
    "continuous resizing",
    [1000, 960, 880, 820, 760, 685, 610, 570, 520, 460, 395, 360],
  ],
] as const) {
  test(`keeps the visible wrapped caret reachable after ${scene}`, async ({
    page,
  }) => {
    await start(page, wrappedText);
    await find(page, targetText);
    await editor(page).press("ArrowRight");
    const line = editor(page)
      .locator(".cm-line")
      .filter({ hasText: targetText });
    await line.evaluate((element) => element.scrollIntoView({ block: "end" }));
    await expect.poll(() => caretInEditorViewport(page)).toBe(true);
    const initialHeight = await line.evaluate(
      (element) => element.clientHeight,
    );

    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          ),
      );
    }
    await expect
      .poll(() => line.evaluate((element) => element.clientHeight))
      .toBeGreaterThan(initialHeight);
    await expect.poll(() => caretInEditorViewport(page)).toBe(true);
    await expect(editor(page)).toBeFocused();
    await editor(page).press("!");
    expect(await source(page)).toBe(
      wrappedText.replace(targetText, targetText + "!"),
    );
  });
}

test("width loss respects manual scrolling away from a wrapping caret", async ({
  page,
}) => {
  await start(page, wrappedText);
  await find(page, targetText);
  await editor(page).press("ArrowRight");
  await expect.poll(() => caretInEditorViewport(page)).toBe(true);
  const scroller = page.locator(".cm-scroller");
  await scroller.evaluate((element) => (element.scrollTop = 0));
  await settle(page);
  await expect.poll(() => caretInEditorViewport(page)).toBe(false);

  await page.setViewportSize({ width: 560, height: 800 });
  await settle(page);
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0);
  await expect(editor(page)).toBeFocused();
  await editor(page).press("!");
  expect(await source(page)).toBe(
    wrappedText.replace(targetText, targetText + "!"),
  );
});

test("Home navigation wins over a pending height correction", async ({
  page,
}) => {
  const text = "Start🙂\n\n" + before + targetText + after;
  await start(page, text);
  await find(page, targetText);
  const line = editor(page).locator(".cm-line").filter({ hasText: targetText });
  await line.evaluate((element) => element.scrollIntoView({ block: "end" }));
  await settle(page);
  await expect(line).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1100, height: 766 });
  await editor(page).press("ControlOrMeta+Home");
  await settle(page);
  await expect(
    editor(page).locator(".cm-line").filter({ hasText: "Start🙂" }),
  ).toBeInViewport({ ratio: 1 });
  await expect(editor(page)).toBeFocused();
  await editor(page).press("!");
  expect(await source(page)).toBe("!" + text);
});

test("height loss does not reveal a horizontally offscreen caret", async ({
  page,
}) => {
  const text = before + "long ".repeat(300) + targetText + after;
  await start(page, text);
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await page.getByRole("checkbox", { name: "自动换行", exact: true }).uncheck();
  await page.getByText("设置", { exact: true }).click();
  await find(page, targetText);
  await editor(page).press("ArrowRight");
  const line = editor(page).locator(".cm-line").filter({ hasText: targetText });
  await line.evaluate((element) =>
    element.scrollIntoView({ block: "end", inline: "nearest" }),
  );
  const scroll = page.locator(".cm-scroller");
  await scroll.evaluate((element) => (element.scrollLeft = 0));
  await settle(page);
  const top = await scroll.evaluate((element) => element.scrollTop);
  await expect(editor(page)).toBeFocused();
  await page.setViewportSize({ width: 1100, height: 766 });
  await settle(page);
  expect(await scroll.evaluate((element) => element.scrollLeft)).toBe(0);
  expect(
    Math.abs((await scroll.evaluate((element) => element.scrollTop)) - top),
  ).toBeLessThan(1);
  expect(await source(page)).toBe(text);
});
