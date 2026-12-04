import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const mode = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });
const finish = (page: Page) =>
  page
    .getByRole("toolbar", { name: "Markdown 格式与插入工具" })
    .getByRole("button", { name: "完成公式编辑", exact: true });

async function start(page: Page, text: string, layout = "源码") {
  await page.goto("/");
  await mode(page, "源码").click();
  await editor(page).fill(text);
  if (layout !== "源码") await mode(page, layout).click();
}

for (const layout of ["源码", "混合", "双栏"]) {
  test(`type a dollar opener and continue after the formula in ${layout}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 320, height: 760 });
    await start(page, "前文\n\n", layout);
    await editor(page).press("ControlOrMeta+End");
    await page.keyboard.type("$$");
    await editor(page).press("Enter");
    await expect(finish(page)).toBeInViewport({ ratio: 1 });
    await page.keyboard.insertText(String.raw`x^2 + \frac{1}{2}`);
    const tex = String.raw`x^2 + \frac{1}{2}`;
    await page.screenshot({ path: info.outputPath("editing-formula.png") });
    if (layout === "混合") await finish(page).click();
    else await editor(page).press("ControlOrMeta+Enter");
    await expect(editor(page)).toBeFocused();
    await expect(finish(page)).toBeHidden();
    if (layout === "混合") {
      await expect(
        page.getByRole("button", { name: "编辑 KaTeX 数学源码" }),
      ).toBeVisible();
    }
    await mode(page, "源码").click();
    const original = ["前文", "", "$$", tex, "$$"];
    await expect(editor(page).locator(".cm-line")).toHaveText([
      ...original,
      "",
      "",
    ]);
    await editor(page).press("ControlOrMeta+z");
    await expect(editor(page).locator(".cm-line")).toHaveText(original);
    await editor(page).press("ControlOrMeta+z");
    await expect(editor(page).locator(".cm-line")).toHaveText([
      "前文",
      "",
      "$$",
      "",
      "$$",
    ]);
    await editor(page).press("ControlOrMeta+z");
    await expect(editor(page).locator(".cm-line")).toHaveText([
      "前文",
      "",
      "$$",
    ]);
  });
}

test("an opener in a quoted task uses its continuation, and typing continues after the existing formula", async ({
  page,
}) => {
  await start(page, "> - [ ] $$\n\n后文");
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("End");
  await editor(page).press("Enter");
  await page.keyboard.insertText("a+b");
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "> - [ ] $$",
    ">   a+b",
    ">   $$",
    "",
    "后文",
  ]);
  await finish(page).click();
  await page.keyboard.insertText("继续");
  await expect(editor(page).locator(".cm-line").last()).toHaveText("继续后文");
});

test("a closed math fence returns the caret to the following paragraph", async ({
  page,
}) => {
  await start(page, "```latex\nx+y\n```\n\n后文");
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await expect(finish(page)).toBeVisible();
  await editor(page).press("ControlOrMeta+Enter");
  await page.keyboard.insertText("继续");
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "```latex",
    "x+y",
    "```",
    "",
    "继续后文",
  ]);
});

test("the single-line formula exit chord waits for a processed IME key", async ({
  page,
}) => {
  await start(page, "$$x+y$$\n\n后文");
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 3; i++) await editor(page).press("ArrowRight");
  await expect(finish(page)).toBeVisible();
  await editor(page).evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        ctrlKey: true,
        isComposing: true,
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(finish(page)).toBeVisible();
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "$$x+y$$",
    "",
    "后文",
  ]);
  await editor(page).press("ControlOrMeta+Enter");
  await page.keyboard.insertText("继续");
  await expect(editor(page).locator(".cm-line").last()).toHaveText("继续后文");
});

test("dollar signs in an ordinary code fence and a closing math delimiter use ordinary Enter", async ({
  page,
}) => {
  await start(page, "```text\n$$\n```\n\n$$\na+b\n$$");
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await editor(page).press("End");
  await expect(finish(page)).toBeHidden();
  await editor(page).press("Enter");
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("Enter");
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "```text",
    "$$",
    "",
    "```",
    "",
    "$$",
    "a+b",
    "$$",
    "",
  ]);
});
