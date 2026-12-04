import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function source(page: Page) {
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const copy = line.cloneNode(true) as HTMLElement;
          copy
            .querySelectorAll(".cm-placeholder")
            .forEach((node) => node.remove());
          return copy.textContent ?? "";
        })
        .join("\n"),
    );
}
async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}
async function open(page: Page) {
  await page.locator(".format-menu > summary").click();
  await page.locator('[data-format-command="diagram"]').click();
  return page.getByRole("dialog", { name: "插入图表", exact: true });
}
for (const [id, label, editable, syntax] of [
  ["flowchart", "流程图", "处理事项", "flowchart TD"],
  ["sequence", "时序图", "请求内容", "sequenceDiagram"],
  ["class", "类图", "用户", "classDiagram"],
  ["state", "状态图", "处理中", "stateDiagram-v2"],
  ["gantt", "甘特图", "项目计划", "gantt"],
  ["pie", "饼图", "数据占比", "pie title"],
])
  test(`${label} previews, inserts, edits and renders without losing source`, async ({
    page,
  }) => {
    await start(page, "保留正文");
    await editor(page).press("ControlOrMeta+a");
    const dialog = await open(page);
    await dialog.getByRole("combobox", { name: "图表类型" }).selectOption(id!);
    await expect(
      dialog.getByRole("img", { name: `${label}模板预览` }).locator("svg"),
    ).toBeVisible();
    await expect(dialog.getByRole("status")).toBeEmpty();
    await dialog.getByRole("button", { name: "插入图表", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(editor(page)).toBeFocused();
    const inserted = await source(page);
    expect(inserted).toContain("保留正文\n\n```mermaid\n" + syntax);
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
      editable,
    );
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe("保留正文");
    await editor(page).press("ControlOrMeta+Shift+z");
    await expect.poll(() => source(page)).toBe(inserted);
    await page.keyboard.insertText("中文新标签😀");
    await expect
      .poll(() => source(page))
      .toBe(inserted.replace(editable!, "中文新标签😀"));
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await editor(page).press("ControlOrMeta+Home");
    await expect(
      page.locator('[data-md-complex-widget="mermaid"] svg'),
    ).toBeVisible();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect
      .poll(() => source(page))
      .toBe(inserted.replace(editable!, "中文新标签😀"));
  });

test("nested list/quote diagram stays with its item and preserves a following sibling", async ({
  page,
}) => {
  const original = "> - 当前事项\n> - 下一事项";
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const dialog = await open(page);
  await dialog.getByRole("button", { name: "插入图表", exact: true }).click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const inserted = await source(page);
  expect(inserted).toContain(
    "> - 当前事项\n>\n>   ```mermaid\n>   flowchart TD",
  );
  expect(inserted).toContain("\n>   ```\n>\n> - 下一事项");
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
});

test("Escape cancels with the original selection and typing focus intact", async ({
  page,
}) => {
  await start(page, "原有文字");
  await editor(page).press("ControlOrMeta+a");
  const dialog = await open(page);
  await dialog.getByRole("combobox").selectOption("sequence");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe("原有文字");
  await page.keyboard.insertText("选区已保留");
  await expect.poll(() => source(page)).toBe("选区已保留");
});

test("command discovery opens the same picker and unsafe insertion stays recoverable", async ({
  page,
}) => {
  await start(page, "```txt\n未闭合");
  await editor(page).press("ControlOrMeta+End");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("Mermaid");
  await palette
    .getByRole("option", { name: "格式：图表", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "插入图表", exact: true });
  await dialog.getByRole("button", { name: "插入图表", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("代码围栏已闭合");
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect.poll(() => source(page)).toBe("```txt\n未闭合");
  await expect(editor(page)).toBeFocused();
});

for (const width of [320, 1280])
  test(`diagram picker fits and is accessible at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page, "图表写作");
    const dialog = await open(page);
    await expect(
      dialog.getByRole("combobox", { name: "图表类型" }),
    ).toBeFocused();
    await expect(dialog.locator("svg")).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "插入图表", exact: true }),
    ).toBeInViewport();
    const geometry = await dialog.evaluate((element) => ({
      left: element.getBoundingClientRect().left,
      right: element.getBoundingClientRect().right,
      overflow: element.scrollWidth - element.clientWidth,
    }));
    expect(geometry.left).toBeGreaterThanOrEqual(0);
    expect(geometry.right).toBeLessThanOrEqual(width);
    expect(geometry.overflow).toBe(0);
    expect(
      (await new AxeBuilder({ page }).include(".diagram-insertion").analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`diagram-picker-${width}.png`),
    });
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await expect(editor(page)).toBeFocused();
  });

test("rapid template changes keep only the final preview and cancellation leaves source untouched in both themes", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await start(page, "取消不修改正文");
  for (const theme of ["paper", "dark"]) {
    await page.locator("details.settings-menu > summary").first().click();
    await page.getByLabel("主题", { exact: true }).selectOption(theme);
    await page.locator("details.settings-menu > summary").first().click();
    const dialog = await open(page);
    for (const id of ["sequence", "class", "gantt", "state", "pie"])
      await dialog.getByRole("combobox").selectOption(id);
    const preview = dialog.getByRole("img", { name: "饼图模板预览" });
    await expect(preview.locator("svg")).toBeVisible();
    await expect(preview).toContainText("数据占比");
    await expect(dialog.getByRole("status")).toBeEmpty();
    expect(
      (await new AxeBuilder({ page }).include(".diagram-insertion").analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`diagram-${theme}.png`),
    });
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => source(page)).toBe("取消不修改正文");
  }
});
