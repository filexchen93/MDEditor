import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const outline = (page: Page) => page.locator(".outline-panel");
const actions = (page: Page, heading: string) =>
  outline(page).getByRole("button", {
    name: `章节操作：${heading}`,
    exact: true,
  });
const group = (page: Page, heading: string) =>
  outline(page).getByRole("group", {
    name: `章节操作：${heading}`,
    exact: true,
  });

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await page
    .locator(".editor-toolbar")
    .getByRole("button", { name: "大纲", exact: true })
    .click();
  await expect(outline(page)).toBeVisible();
}

async function source(page: Page) {
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}

test("a filtered outline moves the clicked chapter and leaves a parked selection in the editor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1120, height: 760 });
  const first = "# 第一章\n\n正文一\n\n## 一节\n\n章节内容";
  const second = "# 第二章\n\n正文二";
  const last = "# 末章\n\n尾段 中文🙂";
  const original = [first, second, last].join("\n\n");
  await start(page, original);
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("Shift+Home");
  await outline(page)
    .getByRole("searchbox", { name: "筛选大纲" })
    .fill("第二章");
  await actions(page, "第二章").click();
  const moveUp = group(page, "第二章").getByRole("button", {
    name: "上移章节",
  });
  await expect(moveUp).toBeEnabled();
  await moveUp.click();
  await expect
    .poll(() => source(page))
    .toBe([second, first, last].join("\n\n"));
  await expect(editor(page)).toBeFocused();
  expect(
    await page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]),
  ).toEqual(["尾段 中文🙂", "backward"]);
  await expect(actions(page, "第二章")).toBeEnabled();
  await actions(page, "第二章").click();
  await expect(
    group(page, "第二章").getByRole("button", { name: "上移章节" }),
  ).toBeDisabled();
  await actions(page, "第二章").press("Escape");
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
});

test("outline chapter actions support keyboard dismissal and never use a different parent as a sibling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 680 });
  const prefix = "# 上部\n\n## 唯一节\n\n说明\n\n# 下部\n\n";
  const first = "## 前节\n\n前节正文";
  const second = "## 后节\n\n后节正文\n\n### 子节\n\n子节正文";
  const original = prefix + first + "\n\n" + second;
  await start(page, original);
  await actions(page, "唯一节").press("Enter");
  const standalone = outline(page).getByRole("group", {
    name: "章节操作：唯一节",
  });
  await expect(
    standalone.getByRole("button", { name: "上移章节" }),
  ).toHaveCount(0);
  await expect(
    standalone.getByRole("button", { name: "下移章节" }),
  ).toHaveCount(0);
  await expect(
    standalone.getByRole("button", { name: "选中整章" }),
  ).toBeEnabled();
  await actions(page, "唯一节").press("Escape");
  const control = actions(page, "后节");
  await control.press("Enter");
  await expect(control).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  const moveUp = group(page, "后节").getByRole("button", { name: "上移章节" });
  await expect(moveUp).toBeFocused();
  await expect(
    group(page, "后节").getByRole("button", { name: "下移章节" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(group(page, "后节")).toHaveCount(0);
  await expect(control).toBeFocused();
  await expect.poll(() => source(page)).toBe(original);
  await control.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect.poll(() => source(page)).toBe(prefix + second + "\n\n" + first);
});
