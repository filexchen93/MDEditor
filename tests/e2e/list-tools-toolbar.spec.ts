import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const mode = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });
const tools = (page: Page) =>
  page.locator('.editor-toolbar [data-toolbar-context="list-tools"] > summary');
const menu = (page: Page) =>
  page.getByRole("group", { name: "列表工具", exact: true });
const action = (page: Page, name: string) =>
  menu(page).getByRole("button", { name, exact: true });

async function start(
  page: Page,
  text: string,
  needle: string,
  layout = "源码",
) {
  await page.goto("/");
  await mode(page, "源码").click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  const steps = [...text.slice(0, text.indexOf(needle) + 1)].length;
  for (let index = 0; index < steps; index++)
    await editor(page).press("ArrowRight");
  if (layout !== "源码") await mode(page, layout).click();
}

test("the narrow contextual toolbar reorders a whole quoted ordered item by keyboard", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const original =
    "> 9. 调研\n> 10. 编写方案\n>     - 子任务\n> 11. 发布\n\n尾部";
  const reordered =
    "> 9. 编写方案\n>    - 子任务\n> 10. 调研\n> 11. 发布\n\n尾部";
  await start(page, original, "编写方案");
  await expect(tools(page)).toBeVisible();
  await expect(tools(page)).toBeInViewport({ ratio: 1 });
  await editor(page).press("F10");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(tools(page)).toBeFocused();
  await tools(page).press("ArrowDown");
  await expect(action(page, "增加列表缩进")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(action(page, "上移列表项")).toBeFocused();
  await page.screenshot({ path: info.outputPath("narrow-list-tools.png") });
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    reordered.split("\n"),
  );
  await tools(page).click();
  await expect(action(page, "上移列表项")).toBeDisabled();
  await expect(action(page, "上移列表项")).toHaveAttribute(
    "aria-description",
    "没有可上移的同级列表项",
  );
  await page.keyboard.press("Escape");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("the bottom list menu can complete and duplicate the current task without changing its parent", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 620 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarPosition: "bottom" }),
    ),
  );
  const original = "- [ ] 父任务\n  - [ ] 子任务\n  - [ ] 同级\n- 尾项\n\n正文";
  await start(page, original, "子任务", "双栏");
  await tools(page).click();
  await expect(action(page, "标记任务完成")).toBeVisible();
  await expect(action(page, "标记任务未完成")).toBeDisabled();
  await action(page, "标记任务完成").click();
  await expect(editor(page)).toBeFocused();
  const completed = original.replace("[ ] 子任务", "[x] 子任务");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    completed.split("\n"),
  );
  await tools(page).click();
  await expect(action(page, "标记任务未完成")).toBeEnabled();
  await action(page, "复制列表项到下方").click();
  const duplicated = completed.replace(
    "  - [x] 子任务",
    "  - [x] 子任务\n  - [x] 子任务",
  );
  await expect(editor(page).locator(".cm-line")).toHaveText(
    duplicated.split("\n"),
  );
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(
    preview.locator("li").filter({ hasText: /^\s*子任务\s*$/u }),
  ).toHaveCount(2);
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    completed.split("\n"),
  );
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("the contextual menu keeps list indents reachable when their pin moves into overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 980, height: 650 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: ["indentList"] }),
    ),
  );
  const original = "正文\n\n- 首项\n- 编写方案\n\n```md\n- [ ] 字面内容\n```";
  await start(page, original, "编写方案", "混合");
  await tools(page).click();
  await expect(
    page.locator('.editor-toolbar > [data-format-command="indentList"]'),
  ).toBeVisible();
  await expect(action(page, "增加列表缩进")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 320, height: 650 });
  await tools(page).click();
  await expect(action(page, "增加列表缩进")).toBeEnabled();
  await action(page, "增加列表缩进").click();
  await expect(editor(page)).toBeFocused();
  await mode(page, "源码").click();
  const indented = original.replace("- 编写方案", "  - 编写方案");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    indented.split("\n"),
  );
  await tools(page).click();
  await expect(action(page, "减少列表缩进")).toBeEnabled();
  await action(page, "减少列表缩进").click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
  await editor(page)
    .locator(".cm-line")
    .filter({ hasText: "字面内容" })
    .click();
  await expect(tools(page)).toBeHidden();
});
