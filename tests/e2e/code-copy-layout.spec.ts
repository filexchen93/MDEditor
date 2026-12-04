import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const preview = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');
const body = `const 消息 = "${"中文🙂 long code ".repeat(24)}";  \n\tconsole.log(消息);\n\n`;
const original = `前文 \x60行内中文\x60\n\n\x60\x60\x60typescript title="保留"\n${body}\x60\x60\x60\n\n尾段`;

async function start(page: Page, text = original, theme = "paper") {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          if (sessionStorage.getItem("copy-fail") === "yes")
            return Promise.reject(new Error("test clipboard failure"));
          sessionStorage.setItem("copied-code", text);
          return Promise.resolve();
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page)).toBeEditable();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  const settings = page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u });
  await settings.click();
  await page.getByLabel("主题", { exact: true }).selectOption(theme);
  await settings.click();
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(preview(page).locator("pre code").first()).toBeVisible();
}

async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
}

async function geometry(page: Page) {
  return preview(page)
    .locator("pre")
    .first()
    .evaluate((pre) => {
      const doc = pre.ownerDocument;
      const button = doc.querySelector(".md-code-copy-block")!;
      const b = button.getBoundingClientRect(),
        p = pre.getBoundingClientRect();
      return {
        button: { left: b.left, right: b.right, top: b.top, bottom: b.bottom },
        pre: { left: p.left, right: p.right, top: p.top },
        scrollLeft: pre.scrollLeft,
        viewport: doc.documentElement.clientWidth,
      };
    });
}

for (const theme of ["paper", "dark"])
  for (const width of [900, 1366])
    for (const fontSize of [16, 24])
      test(`code copy stays above scrollable code in ${theme} ${width}px ${fontSize}px`, async ({
        page,
      }, info) => {
        await page.setViewportSize({ width, height: 950 });
        await start(page, original, theme);
        const pre = preview(page).locator("pre").first();
        // Stress the rendered document independently of the editor font setting.
        await pre.evaluate((element, size) => {
          element.style.fontSize = `${size}px`;
        }, fontSize);
        const before = await geometry(page);
        await info.attach("geometry-before-scroll", {
          body: JSON.stringify(before),
          contentType: "application/json",
        });
        await page.screenshot({ path: info.outputPath("code-copy.png") });
        expect(before.button.bottom).toBeLessThanOrEqual(before.pre.top);
        expect(before.button.left).toBeGreaterThanOrEqual(before.pre.left);
        expect(before.button.right).toBeLessThanOrEqual(before.viewport);
        await pre.evaluate((element) => {
          element.scrollLeft = element.scrollWidth;
        });
        const after = await geometry(page);
        expect(after.scrollLeft).toBeGreaterThan(100);
        expect(after.button).toEqual(before.button);
        const button = preview(page).locator(".md-code-copy-block").first();
        await page.evaluate(() => sessionStorage.setItem("copy-fail", "yes"));
        await button.click();
        await expect(button).toHaveText("复制失败");
        expect((await geometry(page)).button.bottom).toBeLessThanOrEqual(
          (await geometry(page)).pre.top,
        );
        await page.evaluate(() => sessionStorage.removeItem("copy-fail"));
        await button.focus();
        await button.press("Enter");
        await expect(button).toHaveText("已复制");
        expect(
          await page.evaluate(() => sessionStorage.getItem("copied-code")),
        ).toBe(body.slice(0, -1));
        await preview(page)
          .getByRole("button", { name: "复制行内代码", exact: true })
          .click();
        expect(
          await page.evaluate(() => sessionStorage.getItem("copied-code")),
        ).toBe("行内中文");
        expect(await source(page)).toBe(original);
        await editor(page).press("ControlOrMeta+End");
        await page.keyboard.insertText("续");
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(original);
      });

test("raw HTML pre keeps mixed text, code siblings, copy data and print output", async ({
  page,
}) => {
  const text =
    "前文\n\n<pre>中文 <code>first</code> between <code>second</code> 尾行</pre>\n\n尾段";
  await start(page, text);
  const pre = preview(page).locator("pre");
  await expect(pre.locator(":scope > code")).toHaveCount(2);
  await expect(pre).toHaveText("中文 first between second 尾行");
  await expect(preview(page).locator(".md-code-copy-block")).toHaveCount(1);
  await preview(page).locator(".md-code-copy-block").click();
  expect(await page.evaluate(() => sessionStorage.getItem("copied-code"))).toBe(
    "中文 first between second 尾行",
  );
  await page.emulateMedia({ media: "print" });
  await expect(preview(page).locator(".md-code-copy-block")).toBeHidden();
  await expect(pre).toHaveText("中文 first between second 尾行");
  await page.emulateMedia({ media: "screen" });
  expect(await source(page)).toBe(text);
});
