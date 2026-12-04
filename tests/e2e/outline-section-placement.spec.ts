import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const outline = (page: Page) => page.locator(".outline-panel");
const actions = (page: Page, title: string) =>
  outline(page).getByRole("button", {
    name: "章节操作：" + title,
    exact: true,
  });
const placement = (page: Page) =>
  page.getByRole("dialog", { name: "移动章节", exact: true });
const outlineFilter = (page: Page) =>
  outline(page).getByRole("searchbox", { name: "筛选大纲" });
const source = async (page: Page) =>
  (await editor(page).locator(".cm-line").allTextContents()).join("\n");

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

async function open(page: Page, chapter: string) {
  await actions(page, chapter).press("Enter");
  await outline(page)
    .getByRole("group", { name: "章节操作：" + chapter, exact: true })
    .getByRole("button", { name: "移动章节到…", exact: true })
    .press("Enter");
  await expect(placement(page)).toBeVisible();
}

test("places a chapter across multiple siblings from a filtered outline and undoes in one step", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const first = "# 起始章\n\n交接正文😀\n\n## 随章小节\n\n列表\n\n- 内容";
  const second = "# 中间章\n\n段落";
  const third = "# 末章\n\n尾部正文";
  const original = [first, second, third].join("\n\n");
  await start(page, original);
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("Shift+Home");
  await outlineFilter(page).fill("起始章");
  await open(page, "起始章");

  const dialog = placement(page);
  const filter = dialog.getByRole("searchbox", { name: "筛选同级章节" });
  const list = dialog.getByRole("listbox", { name: "目标章节" });
  const apply = dialog.getByRole("button", { name: "移动章节", exact: true });
  await expect(filter).toBeFocused();
  await expect(apply).toBeDisabled();
  await expect(list.getByRole("option")).toHaveText([/中间章/, /末章/]);
  await filter.fill("末章");
  await filter.press("Tab");
  await expect(list).toBeFocused();
  await list.press("ArrowDown");
  await expect(apply).toBeEnabled();
  await dialog.getByRole("radio", { name: "目标章节之后" }).check();
  await expect(apply).toBeInViewport();
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBe(0);
  expect(
    (await new AxeBuilder({ page }).include(".section-placement").analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath("section-placement-360.png") });
  await apply.press("Enter");
  await expect(dialog).not.toBeVisible();
  await expect
    .poll(() => source(page))
    .toBe([second, third, first].join("\n\n"));
  await expect(editor(page)).toBeFocused();
  expect(
    await page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]),
  ).toEqual(["尾部正文", "backward"]);
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
  await editor(page).press("ControlOrMeta+Shift+z");
  await expect
    .poll(() => source(page))
    .toBe([second, third, first].join("\n\n"));
});

test("finds only real siblings, distinguishes duplicate names and keeps folds through relocation", async ({
  page,
}) => {
  const first = "## 同名\n\n### 折叠中的子节\n\n第一处";
  const second = "## 同名\n\n第二处";
  const last = "## 源小节\n\n第三处";
  const other = "# 另一章\n\n## 外部小节";
  const original = ["# 父章", first, second, last, other].join("\n\n");
  await start(page, original);
  await actions(page, "源小节").press("Enter");
  const move = outline(page)
    .getByRole("group", { name: "章节操作：源小节", exact: true })
    .getByRole("button", { name: "移动章节到…", exact: true });
  await expect(move).toBeVisible();
  await outline(page)
    .getByRole("button", { name: "折叠：同名", exact: true })
    .click();
  await expect(
    outline(page).getByRole("button", { name: "展开：同名", exact: true }),
  ).toBeVisible();
  await move.press("Enter");
  const dialog = placement(page);
  const filter = dialog.getByRole("searchbox", { name: "筛选同级章节" });
  const list = dialog.getByRole("listbox", { name: "目标章节" });
  await expect(list.getByRole("option")).toHaveText([
    "同名 · 第 3 行",
    "同名 · 第 9 行",
  ]);
  await filter.fill("外部小节");
  await expect(dialog.getByRole("status")).toHaveText("没有匹配的同级章节。");
  await dialog.getByRole("button", { name: "取消" }).press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(actions(page, "源小节")).toBeFocused();
  await expect.poll(() => source(page)).toBe(original);

  await open(page, "源小节");
  await list.selectOption({ label: "同名 · 第 9 行" });
  await expect(
    dialog.getByRole("radio", { name: "目标章节之后" }),
  ).toBeDisabled();
  await list.selectOption({ label: "同名 · 第 3 行" });
  await dialog.getByRole("button", { name: "移动章节", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect
    .poll(() => source(page))
    .toBe(["# 父章", last, first, second, other].join("\n\n"));
  await expect(
    outline(page).getByRole("button", { name: "展开：同名", exact: true }),
  ).toBeVisible();
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
  await expect(
    outline(page).getByRole("button", { name: "展开：同名", exact: true }),
  ).toBeVisible();
});

test("refuses to move an unclosed fence ahead of another chapter", async ({
  page,
}) => {
  const original = "# 安全章\n\n保留原文\n\n# 代码章\n\n~~~text\n未闭合";
  await start(page, original);
  await open(page, "代码章");
  const dialog = placement(page);
  await dialog
    .getByRole("listbox", { name: "目标章节" })
    .selectOption({ label: "安全章 · 第 1 行" });
  await dialog.getByRole("button", { name: "移动章节", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "无法在保留 Markdown 结构的情况下移动",
  );
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).not.toBeVisible();
  await expect.poll(() => source(page)).toBe(original);
});

test("allows IME confirmation in the filter without submitting a selected move", async ({
  page,
}) => {
  const original = "# 甲章\n\n甲正文\n\n# 乙章\n\n乙正文";
  await start(page, original);
  await open(page, "甲章");
  const dialog = placement(page);
  const filter = dialog.getByRole("searchbox", { name: "筛选同级章节" });
  await dialog
    .getByRole("listbox", { name: "目标章节" })
    .selectOption({ label: "乙章 · 第 5 行" });
  const apply = dialog.getByRole("button", { name: "移动章节", exact: true });
  await expect(apply).toBeEnabled();
  await filter.focus();
  await filter.dispatchEvent("compositionstart");
  await dialog
    .locator("form")
    .evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(dialog).toBeVisible();
  await expect.poll(() => source(page)).toBe(original);
  await filter.dispatchEvent("compositionend");
  await apply.click();
  await expect(dialog).not.toBeVisible();
  await expect
    .poll(() => source(page))
    .toBe("# 乙章\n\n乙正文\n\n# 甲章\n\n甲正文");
});
