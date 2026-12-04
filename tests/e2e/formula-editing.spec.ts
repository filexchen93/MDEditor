import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const mode = (page: Page, label: string) =>
  page.getByRole("radio", { name: label, exact: true });
const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const edit = (page: Page) =>
  toolbar(page).getByRole("button", { name: "编辑 LaTeX 公式", exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "编辑 LaTeX 公式", exact: true });
const draft = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "LaTeX 源码", exact: true });
const preview = (page: Page) =>
  dialog(page).getByRole("group", { name: "LaTeX 公式预览", exact: true });
const source = async (page: Page) =>
  (await editor(page).locator(".cm-line").allTextContents()).join("\n");

async function start(page: Page, text: string) {
  await page.goto("/");
  await mode(page, "源码").click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
}

test("edits a quoted display formula with preview and undo at 320px", async ({
  page,
}, info) => {
  const original = "前文\n\n> - [ ] $$\n>   x+1\n>   $$\n>\n> - 同级\n\n后文";
  await page.setViewportSize({ width: 320, height: 800 });
  await start(page, original);
  await editor(page).locator(".cm-line").filter({ hasText: "x+1" }).click();
  await expect(edit(page)).toBeInViewport({ ratio: 1 });
  await expect(
    toolbar(page).getByRole("button", { name: "完成公式编辑" }),
  ).toBeInViewport({ ratio: 1 });
  await expect(toolbar(page).locator(".format-menu > summary")).toBeInViewport({
    ratio: 1,
  });
  await page.screenshot({ path: info.outputPath("formula-toolbar-320.png") });
  await editor(page).press("F10");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(edit(page)).toBeFocused();
  await edit(page).press("Enter");
  await expect(draft(page)).toBeFocused();
  await expect(draft(page)).toHaveValue("x+1");
  await expect(preview(page).locator(".katex-display")).toBeVisible();
  const modified = "\\frac{1}{2}\n+y";
  await draft(page).fill(modified);
  await expect(preview(page).locator("math annotation")).toHaveText(modified);
  await expect(dialog(page).getByRole("status")).toBeEmpty();
  expect(
    await dialog(page).evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBe(0);
  expect(
    (await new AxeBuilder({ page }).include(".formula-editor").analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath("formula-editing-320.png") });
  await draft(page).press("ControlOrMeta+Enter");
  await expect(editor(page)).toBeFocused();
  const expected = original.replace("x+1", "\\frac{1}{2}\n>   +y");
  await expect.poll(() => source(page)).toBe(expected);
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
  await editor(page).press("ControlOrMeta+Shift+z");
  await expect.poll(() => source(page)).toBe(expected);
});

test("edits an inline formula from hybrid mode and keeps the last good preview while typing", async ({
  page,
}) => {
  const original = "保留 $x+1$ 和正文。";
  await start(page, original);
  await mode(page, "混合").click();
  await expect(page.locator(".cm-md-complex-inline .katex")).toBeVisible();
  await page.getByRole("button", { name: "编辑 KaTeX 数学源码" }).click();
  await edit(page).click();
  await expect(draft(page)).toHaveAttribute("type", "text");
  await expect(preview(page).locator("math annotation")).toHaveText("x+1");
  await expect(preview(page).locator(".katex-display")).toHaveCount(0);
  await draft(page).fill("\\frac{");
  await expect(dialog(page).getByRole("status")).toContainText(
    "保留上一次有效结果",
  );
  await expect(preview(page).locator("math annotation")).toHaveText("x+1");
  await draft(page).fill("\\frac{1}{2}");
  await expect(preview(page).locator("math annotation")).toHaveText(
    "\\frac{1}{2}",
  );
  await expect(dialog(page).getByRole("status")).toBeEmpty();
  await draft(page).press("ControlOrMeta+Enter");
  await expect(dialog(page)).not.toBeVisible();
  await editor(page).press("ControlOrMeta+Home");
  await expect(
    page.locator(".cm-md-complex-inline math annotation"),
  ).toHaveText("\\frac{1}{2}");
  await mode(page, "源码").click();
  await expect.poll(() => source(page)).toBe("保留 $\\frac{1}{2}$ 和正文。");
});

test("opens a fenced formula from the command palette and rejects an early closing fence", async ({
  page,
}) => {
  const original = "前文\n\n~~~LaTeX\nx+1\n~~~\n\n后文";
  await start(page, original);
  await editor(page).locator(".cm-line").filter({ hasText: "x+1" }).click();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("编辑 LaTeX");
  await palette
    .getByRole("option", { name: "公式：编辑 LaTeX 公式", exact: true })
    .click();
  await expect(draft(page)).toHaveValue("x+1");
  await draft(page).fill("x+2\n~~~\n后续");
  await dialog(page).getByRole("button", { name: "应用修改" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "无法保留原公式边界",
  );
  await draft(page).press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe(original);
});

test("edits a table formula in split view while retaining table tools", async ({
  page,
}) => {
  const original = "| 数值 | 说明 |\n| --- | --- |\n| $x+1$ | 保留 |";
  await start(page, original);
  await mode(page, "双栏").click();
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("Home");
  for (let column = 0; column < 4; column++)
    await editor(page).press("ArrowRight");
  await expect(
    toolbar(page).locator('[data-toolbar-context="table-tools"] > summary'),
  ).toBeVisible();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("编辑 LaTeX");
  await palette
    .getByRole("option", { name: "公式：编辑 LaTeX 公式", exact: true })
    .click();
  await expect(draft(page)).toHaveValue("x+1");
  await draft(page).fill("\\frac{1}{2}");
  await dialog(page).getByRole("button", { name: "应用修改" }).click();
  await expect(dialog(page)).not.toBeVisible();
  const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(frame.locator("td math mfrac")).toHaveCount(1);
  await expect
    .poll(() => source(page))
    .toBe(original.replace("x+1", "\\frac{1}{2}"));
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
});
