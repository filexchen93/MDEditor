import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "编辑 Mermaid 图表", exact: true });
const editButton = (page: Page) =>
  page.getByRole("button", { name: "编辑 Mermaid 图表", exact: true });
const original =
  "前文\n\n~~~mermaid\nflowchart LR\n  A[开始] --> B[结束]\n~~~\n\n后文";

async function source(page: Page) {
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) =>
          Array.from(line.childNodes)
            .filter(
              (node) =>
                !(node instanceof Element && node.matches(".cm-placeholder")),
            )
            .map((node) => node.textContent)
            .join(""),
        )
        .join("\n"),
    );
}

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}

test("edits current diagram from the keyboard at 320px and undoes as one change", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  for (let line = 0; line < 4; line++) await editor(page).press("ArrowDown");
  await expect(editButton(page)).toBeVisible();
  await editor(page).press("F10");
  // Home then rove over earlier controls, using the toolbar's accessible focus order.
  await page.keyboard.press("Home");
  for (let step = 0; step < 8; step++) {
    if (
      await editButton(page).evaluate(
        (button) => button === document.activeElement,
      )
    )
      break;
    await page.keyboard.press("ArrowRight");
  }
  await expect(editButton(page)).toBeFocused();
  await page.keyboard.press("Enter");

  const draft = dialog(page).getByRole("textbox", { name: "Mermaid 源码" });
  const preview = dialog(page).getByRole("img", { name: "Mermaid 图表预览" });
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue("flowchart LR\n  A[开始] --> B[结束]");
  await expect(preview).toContainText("结束");
  await draft.fill("flowchart LR\n  A[开始] --> B[完成]");
  await expect(preview).toContainText("完成");
  await expect(dialog(page).getByRole("status")).toBeEmpty();
  await expect(
    dialog(page).getByRole("button", { name: "应用修改" }),
  ).toBeInViewport();
  expect(
    await dialog(page).evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBe(0);
  expect(
    (await new AxeBuilder({ page }).include(".diagram-editor").analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath("diagram-editing-320.png") });
  await draft.press("ControlOrMeta+Enter");
  await expect(dialog(page)).not.toBeVisible();
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe(original.replace("结束", "完成"));
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
  await editor(page).press("ControlOrMeta+Shift+z");
  await expect.poll(() => source(page)).toBe(original.replace("结束", "完成"));
});

test("edits a hybrid preview inside a quoted list while preserving its fence and siblings", async ({
  page,
}) => {
  const text =
    "> - 前文\n>\n>   ~~~~mermaid\n>   flowchart LR\n>     A[开始] --> B[结束]\n>   ~~~~\n>\n> - 后文";
  await start(page, text);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const widget = page.locator('[data-md-complex-widget="mermaid"]');
  await expect(widget.locator("svg")).toBeVisible();
  await page
    .getByRole("button", { name: "编辑 Mermaid 图表源码", exact: true })
    .click();
  await editButton(page).click();
  const draft = dialog(page).getByRole("textbox", { name: "Mermaid 源码" });
  await expect(draft).toHaveValue("flowchart LR\n  A[开始] --> B[结束]");
  await draft.fill("flowchart LR\n  A[开始] --> B[结束]\n  B --> C[完成]");
  await expect(dialog(page).getByRole("img")).toContainText("完成");
  await dialog(page).getByRole("button", { name: "应用修改" }).click();
  await expect(dialog(page)).not.toBeVisible();
  await editor(page).press("ControlOrMeta+End");
  await expect(widget.locator("svg")).toBeVisible();
  await expect(widget).toContainText("完成");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => source(page))
    .toBe(text.replace("B[结束]\n", "B[结束]\n>     B --> C[完成]\n"));
});

test("recovers from a preview error and refuses a draft that closes the fence early", async ({
  page,
}) => {
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  for (let line = 0; line < 4; line++) await editor(page).press("ArrowDown");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("编辑 Mermaid");
  await palette
    .getByRole("option", { name: "图表：编辑 Mermaid 图表", exact: true })
    .click();
  const draft = dialog(page).getByRole("textbox", { name: "Mermaid 源码" });
  const preview = dialog(page).getByRole("img");
  await expect(preview.locator("svg")).toBeVisible();
  await draft.fill("不是 Mermaid");
  await expect(dialog(page).getByRole("status")).toContainText("图表无法预览");
  await expect(preview.locator("svg")).toHaveCount(0);
  await draft.fill("flowchart LR\nA[过渡] --> B");
  await draft.fill("flowchart LR\nA[最终] --> B");
  await expect(preview).toContainText("最终");
  await expect(preview).not.toContainText("过渡");
  await draft.fill("flowchart LR\n~~~\n变成正文");
  await dialog(page).getByRole("button", { name: "应用修改" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "请检查源码中的围栏标记",
  );
  await draft.press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe(original);
});
