import { expect, test, type Locator, type Page } from "@playwright/test";

const url = "https://example.com/a(b)?x=1&y=2";
const linked = "[**参考**](<https://example.com/a(b)?x=1&amp;y=2>)";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

async function load(page: Page, markdown: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(markdown);
  await editor(page).press("ControlOrMeta+Home");
}

async function paste(
  target: Locator,
  text: string,
  options: { plain?: boolean; html?: string } = {},
) {
  await target.evaluate(
    (element, { text, options }) => {
      if (options.plain) {
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "V",
            ctrlKey: true,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      const data = new DataTransfer();
      data.setData("text/plain", text);
      if (options.html) data.setData("text/html", options.html);
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { text, options },
  );
}

test("a regular URL paste links the selected formatted text in mixed editing", async ({
  page,
}, info) => {
  await load(page, "**参考**");
  await editor(page).press("Shift+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await paste(editor(page), url);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page).locator(".cm-line")).toHaveText(linked);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  const link = preview.getByRole("link", { name: "参考", exact: true });
  await expect(link).toHaveAttribute("href", url);
  await expect(link.locator("strong")).toHaveText("参考");
  await page.screenshot({ path: info.outputPath("paste-link-preview.png") });
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText("**参考**");
});

test("source mode, plain paste and rich paste keep their existing paste semantics", async ({
  page,
}) => {
  await load(page, "参考");
  await editor(page).press("Shift+End");
  await paste(editor(page), url);
  await expect(editor(page).locator(".cm-line")).toHaveText(url);
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+a");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await paste(editor(page), url, { plain: true });
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page).locator(".cm-line")).toHaveText(url);
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+a");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await paste(editor(page), url, { html: "<strong>富文本</strong>" });
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page).locator(".cm-line")).toHaveText("**富文本**");
});

test("a pasted URL links selected table cell text and can be undone inside the cell", async ({
  page,
}) => {
  await load(page, "| 名称 | 数量 |\n| --- | --- |\n| 参考 | 2 |");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "参考", exact: true }).click();
  const cell = table.getByRole("textbox");
  await cell.press("ControlOrMeta+a");
  await paste(cell, "https://example.com");
  await expect(cell).toHaveValue("[参考](https://example.com)");
  await expect(table).toHaveAttribute(
    "data-md-source-block",
    /\| \[参考\]\(https:\/\/example\.com\) \| 2 \|/u,
  );
  await expect(cell).toBeFocused();
  await cell.press("ControlOrMeta+z");
  await expect(cell).toHaveValue("参考");
});
