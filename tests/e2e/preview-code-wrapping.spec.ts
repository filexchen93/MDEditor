import { expect, test, type Page } from "@playwright/test";

const frame = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');
const toggle = (page: Page) =>
  page.getByRole("checkbox", { name: "预览代码换行", exact: true });
const body =
  'const message = "' +
  "Unbroken中文".repeat(55) +
  '";\n\n\treturn message;\n ';

async function openPreview(page: Page, source: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill(source);
  await editor.press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
}

test("preview wrapping changes only layout and keeps copy text and the open preview", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          sessionStorage.setItem("wrapped-code-copy", text);
          return Promise.resolve();
        },
      },
    });
  });
  await openPreview(
    page,
    "~~~js\n" +
      body +
      "\n~~~\n\n<pre><code>raw " +
      "token".repeat(120) +
      "</code></pre>",
  );
  const pre = frame(page).locator("pre").first();
  const overflow = () =>
    pre.evaluate((node) => node.scrollWidth - node.clientWidth);
  await expect(toggle(page)).not.toBeChecked();
  await expect.poll(overflow).toBeGreaterThan(50);
  await pre.evaluate((node) => node.setAttribute("data-test-mounted", "yes"));
  await toggle(page).press("Space");
  await expect(toggle(page)).toBeChecked();
  await expect(toggle(page)).toBeFocused();
  await expect.poll(overflow).toBeLessThanOrEqual(1);
  await expect(pre).toHaveCSS("white-space", "pre-wrap");
  await expect(pre).toHaveAttribute("data-test-mounted", "yes");
  await expect(frame(page).locator("pre").last()).toHaveCSS(
    "white-space",
    "pre",
  );
  await frame(page).locator(".md-code-copy-block").first().click();
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("wrapped-code-copy")),
    )
    .toBe(body);
  await toggle(page).uncheck();
  await expect.poll(overflow).toBeGreaterThan(50);
  await expect(pre).toHaveAttribute("data-test-mounted", "yes");
  await page.emulateMedia({ media: "print" });
  await expect(pre).toHaveCSS("white-space", "pre-wrap");
  await page.emulateMedia({ media: "screen" });
  await toggle(page).check();
  await page.reload();
  const settings = page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u });
  await settings.click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "双栏预览代码自动换行", exact: true }),
  ).toBeChecked();
});

test("preview gutter numbers remain next to logical lines after wrapping and resizing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ codeLineNumbers: true }),
    ),
  );
  await openPreview(page, "~~~js\n" + body + "\n~~~");
  const pre = frame(page).locator("pre").first();
  await expect(pre).toHaveAttribute("data-md-code-gutter", "1\n2\n3\n4");
  await toggle(page).check();
  async function measured() {
    return pre.evaluate((node) => {
      const code = node.querySelector("code")!;
      const keywords = [...code.querySelectorAll(".cm-code-keyword")];
      const begins = keywords.find((token) => token.textContent === "const")!;
      const returns = keywords.find((token) => token.textContent === "return")!;
      const lineHeight = parseFloat(getComputedStyle(code).lineHeight);
      const raw = Math.round(
        (returns.getBoundingClientRect().top -
          begins.getBoundingClientRect().top) /
          lineHeight,
      );
      const gutter =
        node.getAttribute("data-md-wrapped-code-gutter")?.split("\n") ?? [];
      return {
        raw,
        numbered: gutter.indexOf("3"),
        blankAligned: gutter.indexOf("2") === raw - 1,
      };
    });
  }
  await expect.poll(measured).toMatchObject({ blankAligned: true });
  const wide = await measured();
  expect(wide.raw).toBeGreaterThan(2);
  expect(wide.numbered).toBe(wide.raw);
  await page.setViewportSize({ width: 800, height: 760 });
  await expect
    .poll(async () => {
      const narrow = await measured();
      return (
        narrow.raw > wide.raw &&
        narrow.numbered === narrow.raw &&
        narrow.blankAligned
      );
    })
    .toBe(true);
  await page.locator(".format-menu > summary").click();
  await page.getByRole("button", { name: "代码块行号", exact: true }).click();
  await expect(pre).not.toHaveAttribute("data-md-wrapped-code-gutter", /./u);
  await expect(pre).toHaveCSS("white-space", "pre-wrap");
});

test("wrapping preserves an independent preview reading position below a code block", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ synchronizedScrolling: false }),
    ),
  );
  await openPreview(
    page,
    "开头\n\n~~~js\n" +
      body +
      "\n~~~\n\n## 阅读位置\n\n" +
      "后文。\n\n".repeat(70),
  );
  const heading = frame(page).getByRole("heading", { name: "阅读位置" });
  await heading.evaluate((node) => node.scrollIntoView({ block: "start" }));
  const top = () =>
    heading.evaluate((node) => node.getBoundingClientRect().top);
  await expect.poll(async () => Math.abs(await top())).toBeLessThan(3);
  await toggle(page).check();
  await expect(frame(page).locator("pre")).toHaveCSS("white-space", "pre-wrap");
  await expect.poll(async () => Math.abs(await top())).toBeLessThan(12);
});
