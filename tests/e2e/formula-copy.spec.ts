import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const mode = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });
const lines = (page: Page) => editor(page).locator(".cm-line");
const clipboard = (page: Page) =>
  page.evaluate(() => navigator.clipboard.readText());

async function start(page: Page, markdown: string) {
  await page.addInitScript(() => {
    let plain = "原有剪贴板";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        readText: () => Promise.resolve(plain),
        writeText: (value: string) => {
          plain = value;
          return Promise.resolve();
        },
      },
    });
  });
  await page.goto("/");
  await mode(page, "源码").click();
  await editor(page).fill(markdown);
  await editor(page).press("ControlOrMeta+Home");
}

async function runPaletteCommand(page: Page, label: string) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill(label);
  await palette
    .getByRole("option", { name: "公式：" + label, exact: true })
    .click();
}

test("copies the rendered inline formula under the pointer", async ({
  page,
}) => {
  const markdown = "第一行\n\n正文 $x+1$ 完成。";
  await start(page, markdown);
  await mode(page, "混合").click();
  await editor(page).press("ControlOrMeta+Home");
  await page.locator(".cm-md-complex-inline .katex-html").click({
    button: "right",
  });
  await page
    .getByRole("menu", { name: "公式操作" })
    .getByRole("menuitem", { name: "复制 LaTeX 源码" })
    .click();
  await expect.poll(() => clipboard(page)).toBe("x+1");
  await expect(editor(page)).toBeFocused();
  await mode(page, "源码").click();
  await expect(lines(page)).toHaveText(markdown.split("\n"));
});

test("copies standalone display MathML from the narrow formatting toolbar", async ({
  page,
}) => {
  const latex = "\\frac{1}{2}";
  const markdown = "前文\n\n> - [ ] $$\n>   " + latex + "\n>   $$\n>\n> - 后续";
  await page.setViewportSize({ width: 320, height: 800 });
  await start(page, markdown);
  await lines(page).filter({ hasText: latex }).click();
  await page.locator(".format-menu > summary").click();
  await page
    .getByRole("region", { name: "剪贴板" })
    .getByRole("button", { name: "复制为 MathML" })
    .click();
  await expect.poll(() => clipboard(page)).toMatch(/^<math\b/);
  expect(
    await page.evaluate(async () => {
      const xml = await navigator.clipboard.readText();
      const root = new DOMParser().parseFromString(
        xml,
        "application/xml",
      ).documentElement;
      return {
        name: root.localName,
        namespace: root.namespaceURI,
        display: root.getAttribute("display"),
        fraction: root.querySelector("mfrac")?.textContent,
        source: root.querySelector("annotation")?.textContent,
      };
    }),
  ).toEqual({
    name: "math",
    namespace: "http://www.w3.org/1998/Math/MathML",
    display: "block",
    fraction: "12",
    source: latex,
  });
  await expect(editor(page)).toBeFocused();
  await expect(lines(page)).toHaveText(markdown.split("\n"));
});

test("palette copies malformed LaTeX while a failed conversion preserves the clipboard", async ({
  page,
}) => {
  const markdown = "~~~latex\n\\frac{\n~~~";
  await start(page, markdown);
  await lines(page).filter({ hasText: "\\frac{" }).click();
  await runPaletteCommand(page, "复制为 MathML");
  await expect(
    page.getByText("公式无法转换为 MathML，请检查 LaTeX 源码。"),
  ).toBeVisible();
  expect(await clipboard(page)).toBe("原有剪贴板");
  await runPaletteCommand(page, "复制 LaTeX 源码");
  await expect.poll(() => clipboard(page)).toBe("\\frac{");
  await expect(editor(page)).toBeFocused();
  await expect(lines(page)).toHaveText(markdown.split("\n"));
});
