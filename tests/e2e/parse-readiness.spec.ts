import { expect, test, type Page } from "@playwright/test";

const prelude = "普通正文 English 中文🙂\n\n".repeat(1200);
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+End");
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
async function languageCommand(page: Page) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("代码语言");
  return page.getByRole("option", { name: "代码块：设置语言", exact: true });
}

for (const mode of ["源码", "混合", "双栏"]) {
  test(`completed parsing keeps bold and heading feedback usable after a long paste in ${mode}`, async ({
    page,
  }, info) => {
    const text = prelude + "## **内容🙂**",
      promoted = prelude + "# **内容🙂**";
    await start(page, text);
    await editor(page).press("ArrowLeft");
    await editor(page).press("ArrowLeft");
    await editor(page).press("Shift+ArrowLeft");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await expect(
      page.locator('.editor-toolbar [data-format-command="bold"]'),
    ).toHaveAttribute("aria-pressed", "true");
    await page.locator(".paragraph-menu > summary").click();
    const action = page
      .locator(".paragraph-menu")
      .getByRole("button", { name: "提升标题级别", exact: true });
    await expect(action).toBeEnabled();
    await action.click();
    await expect(editor(page)).toBeFocused();
    await page.screenshot({ path: info.outputPath("heading-feedback.png") });
    expect(await source(page)).toBe(promoted);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(promoted);
  });

  test(`completed parsing keeps nested language commands usable after a long paste in ${mode}`, async ({
    page,
  }, info) => {
    const text =
      prelude +
      '> - ~~~~ javascript title="例子"\n>   const 内容🙂 = 1;\n>   ~~~~';
    await start(page, text);
    await editor(page).press("ArrowUp");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const command = await languageCommand(page);
    await expect(command).toBeEnabled();
    await command.click();
    const dialog = page.getByRole("dialog", {
      name: "设置代码块语言",
      exact: true,
    });
    await expect(
      dialog.getByRole("textbox", { name: "代码语言和附加信息" }),
    ).toHaveValue('javascript title="例子"');
    await dialog
      .getByRole("combobox", { name: "选择常用代码语言" })
      .selectOption("typescript");
    await dialog.getByRole("button", { name: "应用语言", exact: true }).click();
    await expect(editor(page)).toBeFocused();
    await page.screenshot({ path: info.outputPath("language-feedback.png") });
    const changed = text.replace("javascript", "typescript");
    expect(await source(page)).toBe(changed);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(changed);
    await editor(page).fill("ordinary text");
    await editor(page).press("ControlOrMeta+End");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await expect(await languageCommand(page)).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await page.keyboard.press("Escape");
    expect(await source(page)).toBe("ordinary text");
  });
}

for (const mode of ["源码", "双栏"])
  test(`keeps the edited document end visible when its viewport loses height in ${mode}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    const text = prelude + "## **内容🙂**";
    await start(page, text);
    await editor(page).press("ArrowLeft");
    await editor(page).press("ArrowLeft");
    await editor(page).press("Shift+ArrowLeft");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await page.locator(".paragraph-menu > summary").click();
    await page
      .locator(".paragraph-menu")
      .getByRole("button", { name: "提升标题级别", exact: true })
      .click();
    const line = editor(page)
      .locator(".cm-line")
      .filter({ hasText: "# **内容🙂**" });
    await expect(line).toBeInViewport({ ratio: 1 });
    const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
    if (mode === "双栏") {
      await expect(frame.locator("h1")).toHaveText("内容🙂");
      await expect(frame.locator("h1")).toBeInViewport({ ratio: 1 });
    }
    // A save notice takes the same 34px from the real native editor. A normal
    // window resize exercises the shared viewport change without an adapter mock.
    await page.setViewportSize({ width: 1100, height: 766 });
    await expect(line).toBeInViewport({ ratio: 1 });
    if (mode === "双栏")
      await expect(frame.locator("h1")).toBeInViewport({ ratio: 1 });
    await expect(editor(page)).toBeFocused();
    await page.screenshot({
      path: info.outputPath("end-after-height-loss.png"),
    });
    expect(await source(page)).toBe(prelude + "# **内容🙂**");
  });

test("a viewport height loss preserves a middle reading position when the caret is elsewhere", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await start(page, prelude + "End");
  const scroll = page.locator(".cm-scroller");
  await scroll.evaluate(
    (element) =>
      (element.scrollTop = (element.scrollHeight - element.clientHeight) * 0.4),
  );
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  const before = await scroll.evaluate((element) => element.scrollTop);
  const readingAnchor = () =>
    scroll.evaluate((element) => {
      const viewport = element.getBoundingClientRect();
      const line = [
        ...element.querySelectorAll(".cm-lineNumbers .cm-gutterElement"),
      ].find((node) => {
        const bounds = node.getBoundingClientRect();
        return (
          /^\d+$/u.test(node.textContent ?? "") &&
          bounds.height > 1 &&
          bounds.bottom > viewport.top + 1 &&
          bounds.top < viewport.bottom
        );
      });
      return line
        ? {
            line: Number(line.textContent),
            offset: line.getBoundingClientRect().top - viewport.top,
          }
        : null;
    });
  const anchorBefore = await readingAnchor();
  await page.setViewportSize({ width: 1100, height: 766 });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  console.log({
    before,
    after: await scroll.evaluate((element) => element.scrollTop),
    anchorBefore,
    anchorAfter: await readingAnchor(),
  });
  await expect
    .poll(async () =>
      Math.abs(
        (await scroll.evaluate((element) => element.scrollTop)) - before,
      ),
    )
    .toBeLessThan(1);
  expect(await source(page)).toBe(prelude + "End");
});
