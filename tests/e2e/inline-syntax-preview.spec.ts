import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

async function seed(page: Page, text: string, caret = text.length) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < caret; i++) await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
}

async function readSource(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines.map((line) => line.textContent ?? "").join("\n"),
    );
}

test("highlights a selection from the toolbar and renders Typora markers in hybrid and split views", async ({
  page,
}) => {
  const text = "前文 中文🙂 后文\n\n导入 ==重点==，代码 `==原样==`";
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 3; i++) await editor(page).press("ArrowRight");
  for (let i = 0; i < 3; i++) await editor(page).press("Shift+ArrowRight");
  await page.locator(".format-menu > summary").click();
  await page
    .locator(".format-menu")
    .getByRole("button", { name: "高亮文字", exact: true })
    .click();
  const marked = text.replace("中文🙂", "==中文🙂==");
  expect(await readSource(page)).toBe(marked);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(editor(page).locator(".cm-md-highlight")).toHaveText([
    "中文🙂",
    "重点",
  ]);
  await expect(editor(page).locator(".cm-md-code")).toHaveText("==原样==");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator("mark")).toHaveText(["中文🙂", "重点"]);
  await expect(preview.locator("code")).toHaveText("==原样==");
  expect(await readSource(page)).toBe(marked);
  await editor(page).press("ControlOrMeta+z");
  expect(await readSource(page)).toBe(text);
});

test("styled HTML export retains highlight and nested formatting", async ({
  page,
}) => {
  const text = "==中文🙂 **重点**==，`==原样==`";
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await page.locator("details.export-menu > summary").click();
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  const download = await pending;
  const html = await readFile(await download.path(), "utf8");
  const output = await page.context().newPage();
  await output.setContent(html);
  await expect(output.locator("mark")).toHaveText("中文🙂 重点");
  await expect(output.locator("mark strong")).toHaveText("重点");
  await expect(output.locator("code")).toHaveText("==原样==");
  await expect(output.locator("mark")).toHaveCSS(
    "background-color",
    "rgb(255, 224, 138)",
  );
  await output.close();
  expect(await readSource(page)).toBe(text);
});

test("inactive escaped link text hides its title and restores exact source on activation", async ({
  page,
}, testInfo) => {
  const text = '[**中文\\*🙂**](one.md   "隐藏的中文标题")\n\n尾段';
  await seed(page, text);
  const first = editor(page).locator(".cm-line").first();
  await expect(first).toHaveText("中文*🙂");
  await expect(first.locator(".cm-md-strong")).toHaveCSS("font-weight", "750");
  await expect(first.locator(".cm-md-link")).toHaveText("中文*🙂");
  await page.screenshot({
    path: testInfo.outputPath("inline-syntax-preview.png"),
  });

  await editor(page).focus();
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < text.indexOf("\\") + 1; i++)
    await editor(page).press("ArrowRight");
  await expect(first).toHaveText(text.split("\n")[0] ?? "");
  await expect(first.locator(".cm-md-syntax-active")).toContainText(["\\"]);
  await editor(page).press("ControlOrMeta+End");
  await expect(first).toHaveText("中文*🙂");
  expect(await readSource(page)).toBe(text);
});

test("escape preview preserves non-escapes, inline code and active mathematical source", async ({
  page,
}) => {
  const text =
    "普通 \\*字 \\a \\中文\n\n代码 `\\*code`\n\n数学 $a\\{b\\}$\n\n尾段";
  await seed(page, text);
  await expect(editor(page).locator(".cm-line").first()).toHaveText(
    "普通 *字 \\a \\中文",
  );
  await expect(editor(page).locator(".cm-md-code")).toHaveText("\\*code");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+Home");
  const beforeMath = text.slice(0, text.indexOf("$a") + 2);
  for (let i = 0; i < beforeMath.length; i++)
    await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const math = editor(page).locator(".cm-line").filter({ hasText: "数学" });
  await expect(math.locator(".katex")).toBeVisible();
  await expect
    .poll(() =>
      math.evaluate((line) => {
        const copy = line.cloneNode(true) as HTMLElement;
        copy
          .querySelectorAll(".cm-md-complex-widget, .cm-widgetBuffer")
          .forEach((node) => node.remove());
        return copy.textContent;
      }),
    )
    .toBe("数学 $a\\{b\\}$");
  expect(await readSource(page)).toBe(text);
});

test("short inline math keeps prose line spacing and display math stays centered on its own line", async ({
  page,
}) => {
  const text = "公式：$y^2+1$ 后文\n\n普通正文 中文🙂\n\n$$\ny^2+1\n$$\n\n末段";
  await seed(page, text, 0);
  await editor(page).press("ControlOrMeta+End");
  const first = editor(page).locator(".cm-line").first();
  const plain = editor(page)
    .locator(".cm-line")
    .filter({ hasText: "普通正文" });
  const inline = first.locator(".cm-md-complex-inline");
  const display = page.locator(
    '[data-md-complex-widget="katex"]:not(.cm-md-complex-inline)',
  );
  await expect(inline).toHaveAttribute("data-md-render-state", "ready");
  await expect(display).toHaveAttribute("data-md-render-state", "ready");
  await expect(inline.locator(".katex-display")).toHaveCount(0);
  await expect(display.locator(".katex-display")).toBeVisible();
  await expect(inline.locator("math")).not.toHaveAttribute("display", "block");
  await expect(display.locator("math")).toHaveAttribute("display", "block");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const inlineRect = await first.boundingBox();
  const plainRect = await plain.boundingBox();
  expect(inlineRect).not.toBeNull();
  expect(plainRect).not.toBeNull();
  expect(inlineRect!.height - plainRect!.height).toBeLessThan(4);
  await inline.click();
  await expect(editor(page)).toBeFocused();
  await expect(first).toContainText("$y^2+1$");
  expect(await readSource(page)).toBe(text);
});

test("multiline link titles stay hidden without replacing source line breaks", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const text = '[中文](one.md\n  "第一行\n第二行")\n\n尾段';
  await seed(page, text);
  await expect(editor(page)).not.toContainText("第一行");
  await expect(editor(page)).not.toContainText("第二行");
  await expect(editor(page).locator(".cm-md-link").first()).toHaveText("中文");
  expect(await readSource(page)).toBe(text);
  expect(errors).toEqual([]);
});
