import { expect, test, type Page } from "@playwright/test";
import { appendFileSync } from "node:fs";

test.beforeEach(({ page }, info) => {
  if (process.env.MDEDITOR_SCROLL_TRACE !== "1") return;
  const file = info.outputPath("scroll-events.jsonl");
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith("SPLITTRACE "))
      appendFileSync(file, text.slice(11) + "\n");
  });
});

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus)
    await page.screenshot({ path: info.outputPath("failure.png") });
});

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function find(page: Page, text: string) {
  await editor(page).press("ControlOrMeta+f");
  const input = page.getByRole("textbox", { name: "查找", exact: true });
  await input.fill(text);
  await input.press("Enter");
  await input.press("Escape");
  await expect(editor(page)).toBeFocused();
}
async function source(page: Page) {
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
  for (const [prefix, label] of [
    ["", "root"],
    ["> - ", "nested"],
  ])
    test(`large ${label} table keeps local navigation, append and history in ${mode}`, async ({
      page,
    }, info) => {
      test.setTimeout(60000);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await page.setViewportSize({ width: 1100, height: 800 });
      const next = prefix!.replace("- ", "  ");
      const text =
        "Before 中文🙂\n\n" +
        prefix +
        "| header-one | header-two |\n" +
        next +
        "| --- | --- |\n" +
        Array.from(
          { length: 1000 },
          (_, index) => `${next}| left-${index} | right-${index} |`,
        ).join("\n") +
        "\n\nAfter";
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(text);
      await editor(page).press("ControlOrMeta+Home");
      await page.getByRole("radio", { name: mode, exact: true }).click();
      if (mode === "混合") {
        await page
          .getByRole("group", { name: "Markdown 表格" })
          .getByRole("button", { name: "编辑表格源码", exact: true })
          .click();
        await expect(editor(page)).toBeFocused();
      }
      await find(page, "left-500");
      await editor(page).press("ArrowRight");
      await editor(page).press("Tab");
      await page.keyboard.insertText("右🙂");
      expect(await source(page)).toBe(
        text.replace("right-500", "右🙂right-500"),
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await find(page, "left-500");
      await editor(page).press("ArrowLeft");
      await editor(page).press("Shift+Tab");
      await page.keyboard.insertText("前🙂");
      expect(await source(page)).toBe(
        text.replace("right-499", "前🙂right-499"),
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await find(page, "header-two");
      await editor(page).press("ArrowRight");
      await editor(page).press("Tab");
      await page.keyboard.insertText("首🙂");
      expect(await source(page)).toBe(text.replace("left-0", "首🙂left-0"));
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await find(page, "right-999");
      await editor(page).press("ArrowRight");
      await editor(page).press("Tab");
      await page.keyboard.insertText("新增🙂");
      await page.setViewportSize({ width: 1100, height: 766 });
      const empty = text.replace(
        "| left-999 | right-999 |",
        "| left-999 | right-999 |\n" + next + "|  |  |",
      );
      const changed = empty.replace(next + "|  |  |", next + "| 新增🙂 |  |");
      await expect(editor(page)).toBeFocused();
      await expect(
        editor(page).locator(".cm-line").filter({ hasText: "新增🙂" }),
      ).toBeInViewport({ ratio: 1 });
      if (mode === "双栏") {
        await expect(
          page.getByRole("status").filter({ hasText: "正在更新预览" }),
        ).toHaveCount(0);
        await expect(
          page
            .frameLocator('iframe[title="Markdown 实时预览"]')
            .getByRole("cell", { name: "新增🙂", exact: true }),
        ).toBeInViewport({ ratio: 1 });
        await page
          .locator('iframe[title="Markdown 实时预览"]')
          .evaluate((element) => {
            const frame = element as HTMLIFrameElement;
            const doc = frame.contentDocument!;
            frame.style.display = "none";
            // A retiring/hidden document cannot represent a reader scroll.
            doc.dispatchEvent(new Event("scroll"));
            frame.style.display = "";
          });
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        await expect(
          editor(page).locator(".cm-line").filter({ hasText: "新增🙂" }),
        ).toBeInViewport({ ratio: 1 });
        await expect(
          page
            .frameLocator('iframe[title="Markdown 实时预览"]')
            .getByRole("cell", { name: "新增🙂", exact: true }),
        ).toBeInViewport({ ratio: 1 });
        const sync = page.getByRole("checkbox", {
          name: "同步滚动",
          exact: true,
        });
        await sync.uncheck();
        const frame = page.locator('iframe[title="Markdown 实时预览"]');
        await frame.evaluate((element) => {
          const doc = (element as HTMLIFrameElement).contentDocument!;
          doc.scrollingElement!.scrollTop = 0;
          doc.dispatchEvent(new Event("scroll"));
        });
        await editor(page).press("Tab");
        await editor(page).press("Shift+Tab");
        expect(
          await frame.evaluate(
            (element) =>
              (element as HTMLIFrameElement).contentDocument!.scrollingElement!
                .scrollTop,
          ),
        ).toBe(0);
        await frame.evaluate((element) => {
          const doc = (element as HTMLIFrameElement).contentDocument!;
          doc.scrollingElement!.scrollTop = 80;
          doc.dispatchEvent(new Event("scroll"));
        });
        await sync.check();
        await expect
          .poll(() =>
            frame.evaluate(
              (element) =>
                (element as HTMLIFrameElement).contentDocument!
                  .scrollingElement!.scrollTop,
            ),
          )
          .toBeGreaterThan(1000);
        await editor(page).press("Tab");
        await editor(page).press("Shift+Tab");
        await expect(
          page
            .frameLocator('iframe[title="Markdown 实时预览"]')
            .getByRole("cell", { name: "新增🙂", exact: true }),
        ).toBeInViewport({ ratio: 1 });
      }
      await page.screenshot({ path: info.outputPath("large-table.png") });
      expect(await source(page)).toBe(changed);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(empty);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(empty);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(changed);
      expect(errors).toEqual([]);
    });

test("re-enabling synchronization follows the source without another navigation command", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const text = Array.from(
    { length: 100 },
    (_, index) => `Paragraph ${index} 中文🙂`,
  ).join("\n\n");
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.locator('iframe[title="Markdown 实时预览"]');
  const sync = page.getByRole("checkbox", { name: "同步滚动", exact: true });
  await expect(
    page
      .frameLocator('iframe[title="Markdown 实时预览"]')
      .locator("[data-md-source-line]")
      .first(),
  ).toBeVisible();
  await sync.uncheck();
  await frame.evaluate((element) => {
    const doc = (element as HTMLIFrameElement).contentDocument!;
    doc.scrollingElement!.scrollTop = doc.scrollingElement!.scrollHeight;
    doc.dispatchEvent(new Event("scroll"));
  });
  await expect
    .poll(() =>
      page.locator(".cm-scroller").evaluate((element) => element.scrollTop),
    )
    .toBeLessThan(60);
  expect(
    await frame.evaluate(
      (element) =>
        (element as HTMLIFrameElement).contentDocument!.scrollingElement!
          .scrollTop,
    ),
  ).toBeGreaterThan(500);
  await sync.check();
  await expect
    .poll(() =>
      frame.evaluate(
        (element) =>
          (element as HTMLIFrameElement).contentDocument!.scrollingElement!
            .scrollTop,
      ),
    )
    .toBe(0);
  await expect
    .poll(() =>
      page.locator(".cm-scroller").evaluate((element) => element.scrollTop),
    )
    .toBeLessThan(60);
  await page.screenshot({ path: info.outputPath("sync-reenable.png") });
  expect(await source(page)).toBe(text);
  expect(errors).toEqual([]);
});
