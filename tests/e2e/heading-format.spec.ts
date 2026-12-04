import { expect, test, type Page } from "@playwright/test";
const editor = (p: Page) =>
  p.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(
  p: Page,
  text: string,
  mode: string,
  at = 0,
  selected = 0,
) {
  await p.goto("/");
  await p.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(p).fill(text);
  await editor(p).press("ControlOrMeta+Home");
  for (let i = 0; i < at; i++) await editor(p).press("ArrowRight");
  for (let i = 0; i < selected; i++) await editor(p).press("Shift+ArrowRight");
  await p.getByRole("radio", { name: mode, exact: true }).click();
}
async function format(p: Page, label: string) {
  await p.locator(".paragraph-menu > summary").click();
  await p
    .locator(".paragraph-menu")
    .getByRole("button", { name: label, exact: true })
    .click();
  await expect(editor(p)).toBeFocused();
}
async function source(p: Page) {
  await p.getByRole("radio", { name: "源码", exact: true }).click();
  return (await editor(p).locator(".cm-line").allTextContents()).join("\n");
}
for (const mode of ["源码", "混合", "双栏"]) {
  for (const prefix of ["> ", "- ", "> - "]) {
    test(`nested heading conversion ${JSON.stringify(prefix)} in ${mode} preserves container and selection`, async ({
      page,
    }, info) => {
      const text = prefix + "## 中文🙂\n\n尾段🙂\n";
      await start(page, text, mode, prefix.length + 3, 3);
      await format(page, "一级标题");
      const changed = text.replace("## 中文", "# 中文");
      expect(await source(page)).toBe(changed);
      await expect(
        page.locator(".paragraph-menu > summary"),
      ).toHaveAccessibleName("段落格式：标题 1");
      expect(
        await editor(page).evaluate((el) =>
          el.ownerDocument.getSelection()?.toString(),
        ),
      ).toBe("中文🙂");
      if (mode === "混合" && prefix === "> - ")
        await page.screenshot({
          path: info.outputPath("nested-heading-converted.png"),
        });
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(changed);
    });
  }
  for (const [label, changed] of [
    ["正文", "> 前行  \n> 后行\n\n尾段🙂\n"],
    ["一级标题", "> 前行  \n> 后行\n> ===\n\n尾段🙂\n"],
    ["三级标题", "> ### 前行<br>后行\n\n尾段🙂\n"],
  ]) {
    test(`Setext conversion to ${label} in ${mode} preserves full heading content and history`, async ({
      page,
    }, info) => {
      const text = "> 前行  \n> 后行\n> ---\n\n尾段🙂\n";
      await start(page, text, mode, 3);
      await format(page, label!);
      expect(await source(page)).toBe(changed);
      if (label === "三级标题") {
        await page.getByRole("radio", { name: "双栏", exact: true }).click();
        const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
        await expect(preview.locator("blockquote > h3")).toHaveText("前行后行");
        await expect(preview.locator("blockquote > h3 > br")).toHaveCount(1);
      }
      if (mode === "混合" && label === "三级标题")
        await page.screenshot({
          path: info.outputPath("setext-converted.png"),
        });
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(changed);
    });
  }
}
