import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const frame = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');
const body = "const 文本 = '中文🙂';\n\nconsole.log(文本);";
const fixture = [
  "前文 `inline`",
  "",
  "```js",
  body,
  "```",
  "",
  "    one",
  "    two",
  "",
  "尾段",
].join("\n");

async function fillSource(page: Page, text = fixture) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
}

async function toggleToolbar(page: Page, enabled: boolean) {
  await page.locator(".format-menu > summary").click();
  const toggle = page.getByRole("button", { name: "代码块行号", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", String(enabled));
  await toggle.click();
}

test("mixed-mode gutters restart per block and skip fence markers", async ({
  page,
}) => {
  await page.goto("/");
  await fillSource(page);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const decorated = page.locator(".cm-md-hybrid .cm-line[data-md-code-line]");
  await expect(page.locator(".cm-md-code-line-numbers")).toHaveCount(0);
  await toggleToolbar(page, false);
  await expect(
    page.locator(".cm-md-hybrid.cm-md-code-line-numbers"),
  ).toHaveCount(1);
  await expect(decorated).toHaveCount(5);
  expect(
    await decorated.evaluateAll((lines) =>
      lines.map((line) => line.getAttribute("data-md-code-line")),
    ),
  ).toEqual(["1", "2", "3", "1", "2"]);
  expect(
    await decorated.first().evaluate((line) => {
      const range = line.ownerDocument.createRange();
      range.selectNodeContents(line);
      const textX = range.getBoundingClientRect().left;
      const lineX = line.getBoundingClientRect().left;
      return {
        content: getComputedStyle(line, "::after").content,
        leavesSpace: textX > lineX + 24,
      };
    }),
  ).toEqual({ content: '"1" / ""', leavesSpace: true });
  await expect(
    page.locator(".cm-line.cm-md-code-block-end[data-md-code-line]"),
  ).toHaveCount(1);

  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    fixture.split("\n"),
  );
});

test("dual-pane gutters toggle in place and code copy retains exact characters", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          sessionStorage.setItem("copied-code", text);
          return Promise.resolve();
        },
      },
    });
  });
  await page.goto("/");
  await fillSource(page, fixture + "\n\n<pre>原始 <code>html</code></pre>");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const pre = frame(page).locator("pre");
  await expect(pre).toHaveCount(3);
  await pre
    .first()
    .evaluate((node) => node.setAttribute("data-test-mounted", "yes"));
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("代码块行号");
  await page
    .getByRole("option", { name: "视图：开启代码块行号", exact: true })
    .click();
  await expect(pre.first()).toHaveAttribute("data-md-code-gutter", "1\n2\n3");
  await expect(pre.nth(1)).toHaveAttribute("data-md-code-gutter", "1\n2");
  await expect(pre.last()).not.toHaveAttribute("data-md-code-gutter", /.+/u);
  await expect(pre.first()).toHaveAttribute("data-test-mounted", "yes");
  expect(
    await pre.first().evaluate((node) => {
      const code = node.querySelector("code")!;
      const style = getComputedStyle(node, "::before");
      return {
        content: style.content,
        preformatted: style.whiteSpace,
        display: getComputedStyle(node).display,
        leavesSpace:
          code.getBoundingClientRect().left -
            node.getBoundingClientRect().left >
          24,
      };
    }),
  ).toEqual({
    content: '"1\\a 2\\a 3" / ""',
    preformatted: "pre",
    display: "flex",
    leavesSpace: true,
  });
  await frame(page).locator(".md-code-copy-block").first().click();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("copied-code")))
    .toBe(body);
  await toggleToolbar(page, true);
  await expect(frame(page).locator("pre[data-md-code-gutter]")).toHaveCount(0);
  await expect(pre.first()).toHaveAttribute("data-test-mounted", "yes");
});

test("the writing setting persists and numbers follow edits", async ({
  page,
}) => {
  await page.goto("/");
  const settingsMenu = page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u });
  await settingsMenu.click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "显示代码块行号", exact: true })
    .check();
  await page.reload();
  await fillSource(page, "```\nfirst\nsecond\n```");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const decorated = page.locator(
    ".cm-md-hybrid.cm-md-code-line-numbers .cm-line[data-md-code-line]",
  );
  await expect(decorated).toHaveCount(2);
  await decorated.first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("new");
  await expect(decorated).toHaveCount(3);
  await expect(decorated.nth(1)).toHaveText("new");
  await expect(decorated.nth(2)).toHaveAttribute("data-md-code-line", "3");
});
