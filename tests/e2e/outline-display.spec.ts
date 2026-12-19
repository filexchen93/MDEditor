import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const panel = (page: Page) =>
  page.getByRole("navigation", { name: "文档大纲" });
const display = (page: Page) =>
  panel(page).getByRole("combobox", { name: "大纲显示方式" });
const group = (page: Page, name: string) =>
  panel(page).getByRole("button", { name, exact: true });
const filter = (page: Page) =>
  panel(page).getByRole("searchbox", { name: "筛选大纲" });
const titles = (page: Page) => panel(page).locator(".outline-jump");
const fixture = [
  "# 第一章",
  "## 子节",
  "### 当前小节",
  "正文",
  "# 第二章",
  "### 另一个小节",
  "结尾",
].join("\n\n");

async function begin(page: Page) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(fixture);
  await editor(page).press("ControlOrMeta+Home");
}

async function openOutline(page: Page) {
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  await expect(titles(page)).toHaveCount(5);
}

test("outline edits preserve collapsed chapters across typing, undo and redo", async ({
  page,
}) => {
  await begin(page);
  await openOutline(page);
  await group(page, "折叠：第一章").click();
  await expect(group(page, "展开：第一章")).toBeVisible();
  const chapter = group(page, "第一章");
  const initialId = await chapter.getAttribute("id");
  await editor(page).press("ControlOrMeta+Home");
  await page.keyboard.insertText("新增引言🙂\n\n");
  await expect(chapter).not.toHaveAttribute("id", initialId!);
  await expect(group(page, "展开：第一章")).toBeEnabled();
  await expect(group(page, "子节")).toHaveCount(0);
  await editor(page).press("ControlOrMeta+z");
  await expect(chapter).toHaveAttribute("id", initialId!);
  await expect(group(page, "展开：第一章")).toBeEnabled();
  await editor(page).press("ControlOrMeta+Shift+z");
  await expect(chapter).not.toHaveAttribute("id", initialId!);
  await expect(group(page, "展开：第一章")).toBeEnabled();
  await expect(group(page, "当前小节")).toHaveCount(0);
});

test("outline edits never transfer a deleted fold to a different occurrence of the same heading", async ({
  page,
}) => {
  await begin(page);
  await editor(page).fill(
    "# 重复\n\n## 第一个子节\n\n# 重复\n\n## 第二个子节\n\n正文",
  );
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  const fold = group(page, "折叠：重复");
  await expect(fold).toHaveCount(2);
  await fold.first().click();
  await expect(group(page, "展开：重复")).toBeVisible();
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 4; i++) await editor(page).press("Shift+ArrowDown");
  await editor(page).press("Delete");
  await expect(group(page, "重复")).toHaveCount(1);
  await expect(fold).toBeEnabled();
  await expect(group(page, "第二个子节")).toBeVisible();
  await expect(group(page, "展开：重复")).toHaveCount(0);
});

test("outline edits preserve per-tab folds while the outline is hidden", async ({
  page,
}) => {
  await begin(page);
  await openOutline(page);
  await group(page, "折叠：第一章").click();
  await expect(group(page, "展开：第一章")).toBeVisible();
  await page.locator(".file-menu > summary").click();
  await page.locator('[data-shortcut-action="newDocument"]').click();
  await editor(page).fill(fixture);
  await expect(group(page, "折叠：第一章")).toBeEnabled();
  await group(page, "折叠：第二章").click();
  await expect(group(page, "展开：第二章")).toBeVisible();

  await page.getByRole("tab").first().click();
  await expect(group(page, "展开：第一章")).toBeEnabled();
  await expect(group(page, "折叠：第二章")).toBeEnabled();
  const toggle = page.getByRole("button", { name: "大纲", exact: true });
  await toggle.click();
  await expect(panel(page)).toHaveCount(0);
  await editor(page).press("ControlOrMeta+Home");
  await page.keyboard.insertText("隐藏大纲时写下的内容\n\n");
  await toggle.click();
  await expect(group(page, "展开：第一章")).toBeEnabled();
  await expect(group(page, "子节")).toHaveCount(0);

  await page.getByRole("tab").nth(1).click();
  await expect(group(page, "折叠：第一章")).toBeEnabled();
  await expect(group(page, "展开：第二章")).toBeEnabled();
});

test("one click folds and expands all outline branches, including nested branches", async ({
  page,
}) => {
  await begin(page);
  await openOutline(page);
  await expect(display(page)).toHaveValue("tree");
  const fold = group(page, "全部折叠");
  const expand = group(page, "全部展开");
  await expect(expand).toBeDisabled();
  await fold.focus();
  await fold.press("Enter");
  await expect(fold).toBeFocused();
  await expect(fold).toBeDisabled();
  await expect(titles(page)).toHaveText(["H1第一章", "H1第二章"]);
  await group(page, "展开：第一章").click();
  await expect(group(page, "展开：子节")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(titles(page)).toHaveText(["H1第一章", "H2子节", "H1第二章"]);
  await expand.click();
  await expect(titles(page)).toHaveCount(5);
  await expect(group(page, "当前小节")).toBeVisible();
  await expect(group(page, "另一个小节")).toBeVisible();
});

test("flat outline shows all levels, respects filtering and remembers the tree folding", async ({
  page,
}) => {
  await begin(page);
  await openOutline(page);
  await group(page, "当前小节").click();
  await expect(group(page, "当前小节")).toHaveAttribute(
    "aria-current",
    "location",
  );
  await group(page, "全部折叠").click();
  await expect(group(page, "当前小节")).toHaveCount(0);
  await filter(page).fill("另一个");
  await expect(group(page, "全部展开")).toBeDisabled();
  await display(page).selectOption("flat");
  await expect(filter(page)).toHaveValue("另一个");
  await expect(titles(page)).toHaveText(["H3另一个小节"]);
  await expect(group(page, "全部展开")).toHaveCount(0);
  await group(page, "定位当前标题").click();
  await expect(group(page, "当前小节")).toBeFocused();
  await expect(group(page, "当前小节")).toHaveAttribute(
    "aria-current",
    "location",
  );
  await expect(titles(page)).toHaveCount(5);
  await expect(panel(page).locator(".outline-toggle")).toHaveCount(0);
  const positions = await titles(page).evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().left)),
  );
  expect(new Set(positions).size).toBe(1);

  await display(page).selectOption("tree");
  await expect(titles(page)).toHaveCount(2);
  await expect(group(page, "展开：第一章")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await group(page, "定位当前标题").click();
  await expect(group(page, "当前小节")).toBeFocused();
  await expect(group(page, "展开：第二章")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("palette opens flat mode, the preference reloads and both views fit in a narrow window", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 690 });
  await begin(page);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("平铺大纲");
  await page
    .getByRole("option", { name: "视图：平铺大纲", exact: true })
    .click();
  await expect(display(page)).toHaveValue("flat");
  await expect(titles(page)).toHaveCount(5);
  const panelColors = await panel(page).evaluate((node) => ({
    panel: getComputedStyle(node).backgroundColor,
    header: getComputedStyle(node.querySelector(".outline-controls")!)
      .backgroundColor,
  }));
  expect(panelColors.panel).toBe(panelColors.header);
  expect(panelColors.panel).toMatch(/^rgb\(/u);
  await page.screenshot({ path: info.outputPath("outline-flat-narrow.png") });

  await begin(page);
  await openOutline(page);
  await expect(display(page)).toHaveValue("flat");
  await display(page).focus();
  await display(page).selectOption("tree");
  await expect(display(page)).toHaveValue("tree");
  await expect(group(page, "全部折叠")).toBeInViewport();
  await expect(filter(page)).toBeInViewport();
  await page.screenshot({ path: info.outputPath("outline-tree-narrow.png") });
});
