import { expect, test, type Page } from "@playwright/test";

const content = (page: Page) =>
  page.locator(".editor-document-host:not([hidden]) .cm-content");
const completion = (page: Page) => page.locator(".cm-tooltip-autocomplete");
const picker = (page: Page) => page.getByRole("dialog", { name: "表情与符号" });

async function openFromToolbar(page: Page) {
  await page.locator(".format-menu > summary").click();
  await page
    .getByRole("button", { name: "插入表情与符号", exact: true })
    .click();
  await expect(picker(page)).toBeVisible();
}

for (const mode of ["源码", "混合"]) {
  test(`${mode} completes the typed alias and undoes only the insertion`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await content(page).fill("中文 ");
    await content(page).press("End");
    await page.keyboard.type(":smi");
    await expect(completion(page)).toContainText("😄");
    await content(page).dispatchEvent("keydown", {
      key: "Enter",
      code: "Enter",
      keyCode: 229,
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    await expect(content(page)).toHaveText("中文 :smi");
    await page.keyboard.press("Enter");
    await expect(content(page)).toHaveText("中文 😄");
    await expect(completion(page)).toHaveCount(0);
    await content(page).press("ControlOrMeta+z");
    await expect(content(page)).toHaveText("中文 :smi");
    await content(page).press("ControlOrMeta+Shift+z");
    await expect(content(page)).toHaveText("中文 😄");
    await page.keyboard.type(" :joy");
    await expect(completion(page)).toContainText("😂");
    await page.keyboard.press("Escape");
    await expect(completion(page)).toHaveCount(0);
    await expect(content(page)).toHaveText("中文 😄 :joy");
  });
}

test("Enter immediately after the suggestion becomes visible accepts the emoji", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await content(page).fill("立即 ");
  await content(page).press("End");
  await content(page).evaluate((element) => {
    const readTime = Date.now;
    const instant = readTime();
    Date.now = () => instant;
    const observer = new MutationObserver(() => {
      const tooltip = document.querySelector(".cm-tooltip-autocomplete");
      if (!tooltip?.textContent.includes("😄")) return;
      observer.disconnect();
      try {
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
      } finally {
        Date.now = readTime;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await page.keyboard.type(":smi");
  await expect(content(page)).toHaveText("立即 😄");
  await expect(content(page).locator(".cm-line")).toHaveCount(1);
});

test("the command picker replaces a backwards selection with a searched Unicode symbol", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 500, height: 570 });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await content(page).fill("前文🙂后文");
  await content(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 3; i++) await content(page).press("ArrowRight");
  await content(page).press("Shift+ArrowLeft");
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("🙂");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("emoji");
  await page
    .getByRole("option", { name: "格式：表情与符号", exact: true })
    .click();
  const search = picker(page).getByRole("searchbox", {
    name: "搜索表情或符号",
  });
  await expect(search).toBeFocused();
  await page.screenshot({ path: info.outputPath("symbol-picker.png") });
  await search.fill("右箭头");
  await expect(
    picker(page).getByRole("button", { name: "插入右箭头" }),
  ).toBeVisible();
  await search.evaluate((input) => {
    input.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "右" }),
    );
    input.closest("form")!.requestSubmit();
  });
  await expect(picker(page)).toBeVisible();
  await search.dispatchEvent("compositionend", { bubbles: true, data: "右" });
  await search.press("Enter");
  await expect(picker(page)).toHaveCount(0);
  await expect(content(page)).toHaveText("前文→后文");
  await content(page).press("ControlOrMeta+z");
  await expect(content(page)).toHaveText("前文🙂后文");
});

test("the toolbar picker can insert a joined emoji into a preview table cell", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await content(page).fill("| 项目 | 状态 |\n| --- | --- |\n| 原样 | 完成 |");
  await content(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "原样", exact: true }).click();
  const cell = table.getByRole("textbox");
  await expect(cell).toBeFocused();
  await cell.press("End");
  await openFromToolbar(page);
  await picker(page).getByRole("searchbox").fill("woman_technologist");
  await picker(page).getByRole("button", { name: "插入女程序员" }).click();
  await expect(picker(page)).toHaveCount(0);
  await expect(cell).toHaveValue("原样👩‍💻");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(content(page).locator(".cm-line").last()).toHaveText(
    "| 原样👩‍💻 | 完成 |",
  );
  await content(page).press("ControlOrMeta+z");
  await expect(content(page).locator(".cm-line").last()).toHaveText(
    "| 原样 | 完成 |",
  );
});

test("a saved opt-out leaves aliases literal while the explicit picker remains available", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator(
      ".titlebar-actions > details.settings-menu:not(.export-menu) > summary",
    )
    .click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "输入表情名称时显示补全" })
    .uncheck();
  await page.reload();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await content(page).fill("状态 ");
  await content(page).press("End");
  await page.keyboard.type(":smi", { delay: 120 });
  await expect(completion(page)).toHaveCount(0);
  await content(page).press("Enter");
  await expect(content(page).locator(".cm-line").first()).toHaveText(
    "状态 :smi",
  );
  await expect(content(page).locator(".cm-line")).toHaveCount(2);
  await openFromToolbar(page);
  await picker(page).getByRole("searchbox").fill("绝无此字符");
  await expect(picker(page).getByRole("status")).toHaveText(
    "没有匹配的表情或符号。",
  );
  await page.keyboard.press("Escape");
  await expect(picker(page)).toHaveCount(0);
  await expect(content(page)).toBeFocused();
});
