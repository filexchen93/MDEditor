import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const outline = (page: Page) =>
  page.getByRole("navigation", { name: "文档大纲" });
const heading = (page: Page, name: string) =>
  outline(page).getByRole("button", { name, exact: true });
const filter = (page: Page) =>
  outline(page).getByRole("searchbox", { name: "筛选大纲" });

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  await expect(outline(page).locator(".outline-jump").first()).toBeEnabled();
}

test("outline arrows navigate and fold headings without moving the document selection", async ({
  page,
}) => {
  await start(
    page,
    "# 章甲\n\n## 甲节\n\n#### 甲小节\n\n# 章乙\n\n## 尾节\n\n正文",
  );
  await editor(page).press("Shift+ArrowRight");
  await heading(page, "章甲").focus();
  await page.keyboard.press("ArrowDown");
  await expect(heading(page, "甲节")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(heading(page, "甲小节")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(heading(page, "甲节")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(heading(page, "甲小节")).toHaveCount(0);
  await expect(heading(page, "展开：甲节")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(heading(page, "甲节")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(heading(page, "甲小节")).toBeVisible();
  await page.keyboard.press("End");
  await expect(heading(page, "尾节")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(heading(page, "章乙")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(heading(page, "章甲")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeFocused();
  expect(
    await editor(page).evaluate((node) =>
      node.ownerDocument.getSelection()?.toString(),
    ),
  ).toBe("#");
});

test("outline filter navigates duplicate matches by occurrence and respects Chinese composition", async ({
  page,
}) => {
  await start(
    page,
    "# 第一部\n\n## 同名标题\n\n甲\n\n# 第二部\n\n## 同名标题\n\n乙",
  );
  await heading(page, "折叠：第一部").click();
  await filter(page).fill("同名");
  const matches = heading(page, "同名标题");
  await expect(matches).toHaveCount(2);
  await filter(page).evaluate((node) => {
    for (const key of ["ArrowDown", "Enter"])
      node.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          code: key,
          isComposing: true,
          keyCode: 229,
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  await expect(filter(page)).toBeFocused();
  await filter(page).press("ArrowDown");
  await expect(matches.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(matches.last()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(matches.last()).toHaveAttribute("aria-current", "location");
  await filter(page).press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(matches.first()).toHaveAttribute("aria-current", "location");
  await filter(page).fill("");
  await expect(heading(page, "展开：第一部")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await filter(page).fill("没有结果");
  await filter(page).press("Enter");
  await expect(filter(page)).toBeFocused();
});

test("keyboard browsing keeps a long flat outline visible below its sticky controls", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 420, height: 640 });
  await start(
    page,
    Array.from(
      { length: 55 },
      (_, index) => `# 第 ${index + 1} 章\n\n正文`,
    ).join("\n\n"),
  );
  await outline(page)
    .getByRole("combobox", { name: "大纲显示方式" })
    .selectOption("flat");
  const scroller = page.locator(
    ".editor-document-host:not([hidden]) .cm-scroller",
  );
  const scrollBefore = await scroller.evaluate((node) => node.scrollTop);
  const first = heading(page, "第 1 章");
  const last = heading(page, "第 55 章");
  await filter(page).press("ArrowDown");
  await expect(first).toBeFocused();
  await page.keyboard.press("End");
  await expect(last).toBeFocused();
  await expect(first).toHaveAttribute("aria-current", "location");
  await expect(last).toHaveCSS("outline-style", "solid");
  await expect(last).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("outline-keyboard.png") });
  await page.keyboard.press("Home");
  await expect(first).toBeFocused();
  const visible = await first.evaluate((node) => {
    const sticky = node.closest("nav")!.querySelector(".outline-controls")!;
    return (
      node.getBoundingClientRect().top >=
      sticky.getBoundingClientRect().bottom - 1
    );
  });
  expect(visible).toBe(true);
  expect(await scroller.evaluate((node) => node.scrollTop)).toBe(scrollBefore);
  await page.keyboard.press("Tab");
  await expect(heading(page, "章节操作：第 1 章")).toBeFocused();
});
