import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

async function openSource(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}

test("the narrow toolbar applies superscript and the palette toggles it off", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 650 });
  await openSource(page, "x中文🙂");
  for (let index = 0; index < 3; index++)
    await editor(page).press("Shift+ArrowLeft");
  const more = page.locator(".editor-toolbar .format-menu > summary");
  const superscript = page.locator('[data-format-command="superscript"]');
  await more.click();
  await superscript.click();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "x<sup>中文🙂</sup>",
  );
  await more.click();
  await expect(superscript).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const search = page.getByRole("combobox", { name: "搜索命令" });
  await search.fill("指数");
  await expect(
    page.getByRole("option", { name: "格式：上标", exact: true }),
  ).toBeVisible();
  await search.press("Enter");
  await expect(editor(page).locator(".cm-line")).toHaveText("x中文🙂");
});

test("subscript from the selection menu remains editable in hybrid mode", async ({
  page,
}) => {
  await openSource(page, "H2O\n\n水");
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("Shift+ArrowRight");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("Shift+F10");
  await page
    .getByRole("menu", { name: "选区操作" })
    .getByRole("menuitem", { name: "下标", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("3");
  await editor(page).press("ControlOrMeta+End");
  await expect(editor(page).locator("sub.cm-md-subscript")).toHaveText("3");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page).locator(".cm-line").first()).toHaveText(
    "H<sub>3</sub>O",
  );
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line").first()).toHaveText("H2O");
});

test("rich paste, split preview and a downloaded HTML file preserve script styles", async ({
  page,
}, info) => {
  await openSource(page, "");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "x2 H2O");
    clipboardData.setData(
      "text/html",
      '<p>x<sup onclick="alert(1)">2</sup> H<sub>2</sub>O</p>',
    );
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
  });
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    "x<sup>2</sup> H<sub>2</sub>O",
  );
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator("sup")).toHaveText("2");
  await expect(preview.locator("sub")).toHaveText("2");

  await page.locator("details.export-menu > summary").click();
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  const download = await pending;
  const output = info.outputPath("scripts.html");
  await download.saveAs(output);
  const html = await readFile(output, "utf8");
  expect(html).toContain("x<sup>2</sup> H<sub>2</sub>O");
  expect(html).not.toContain("onclick=");
});
