import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const samples = [
  ["javascript", 'const 消息 = "你好🙂"; // 注释\nconsole.log(消息);'],
  ["typescript", 'const 消息: string = "你好🙂"; // 注释\nconsole.log(消息);'],
  ["json", '{"消息": "你好🙂", "启用": true, "次数": 42}'],
  ["jsonc", '{"消息": "你好🙂", // 注释\n "启用": true}'],
  ["html", '<div title="你好🙂">中文 &amp; 标签</div><!-- 注释 -->'],
  ["css", '.示例 { color: red; content: "你好🙂"; } /* 注释 */'],
  ["python", 'def 问候(名字):\n    # 注释\n    return "你好🙂" + 名字'],
  ["bash", '# 注释\nif true; then\n  echo "你好🙂"\nfi'],
  ["sql", "-- 注释\nSELECT 名字 FROM 成员 WHERE 状态 = '你好🙂';"],
  ["yaml", '消息: "你好🙂"\n启用: true # 注释'],
  [
    "rust",
    'fn main() {\n    let 消息 = "你好🙂"; // 注释\n    println!("{}", 消息);\n}',
  ],
  ["markdown", "# 中文标题\n\n**正文**与[链接](https://example.com/)"],
] as const;
const tokenSelector =
  ".cm-code-keyword,.cm-code-string,.cm-code-literal,.cm-code-comment,.cm-code-definition,.cm-code-function";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const frame = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');
const fixture = (info: string, body: string) =>
  `导语 中文\n\n\x60\x60\x60${info}\n${body}\n\x60\x60\x60\n\n后文`;

async function start(page: Page, text: string, mode = "源码") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(
    page.getByRole("radio", { name: "源码", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(() =>
      editor(page).evaluate((element) =>
        element.closest(".cm-editor")?.classList.contains("cm-md-hybrid"),
      ),
    )
    .toBe(false);
  if (text.length > 4096) {
    await expect(editor(page)).toBeEditable();
    await editor(page).press("ControlOrMeta+a");
    await editor(page).evaluate((element, value) => {
      const data = new DataTransfer();
      data.setData("text/plain", value);
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, text);
    expect(await source(page)).toBe(text);
  } else await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let n = 0; n < 3; n++) await editor(page).press("ArrowDown");
  await page.getByRole("radio", { name: mode, exact: true }).click();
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
async function reading(page: Page) {
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(frame(page).locator("body")).toContainText("后文");
  return frame(page).locator("pre > code").first();
}

function luminance(color: string): number {
  expect(color).toMatch(/^rgb\(\d+,\s*\d+,\s*\d+\)$/u);
  const channels = color.match(/\d+/gu)!.map((value) => Number(value) / 255);
  const linear = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
}

test.describe("code highlighting", () => {
  for (const [language, body] of samples)
    for (const mode of ["源码", "混合"])
      test(`${language} editing in ${mode} colors literal code and keeps input plus undo`, async ({
        page,
      }) => {
        const original = fixture(`${language} title="中文"`, body);
        await start(page, original, mode);
        await expect(editor(page).locator(tokenSelector).first()).toBeVisible();
        await expect(
          editor(page).locator(".cm-md-table-preview,.cm-md-heading-1"),
        ).toHaveCount(0);
        await editor(page).press("End");
        await page.keyboard.insertText("续");
        const first = body.split("\n")[0]!;
        expect(await source(page)).toBe(
          original.replace(body, body.replace(first, first + "续")),
        );
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(original);
      });

  for (const [language, body] of samples)
    test(`${language} reading colors the same text without changing source or copy data`, async ({
      page,
    }) => {
      const original = fixture(`${language} title="中文"`, body);
      await start(page, original);
      const code = await reading(page);
      expect(await code.getAttribute("class")).toContain("md-code-highlight");
      expect(await code.locator(tokenSelector).count()).toBeGreaterThan(0);
      expect(await code.textContent()).toBe(body + "\n");
      await expect(code).toHaveAttribute("data-md-code-text", body);
      expect(await source(page)).toBe(original);
    });

  for (const [alias, body] of [
    ["PY", samples[6][1]],
    ["SH", samples[7][1]],
    ["YML", samples[9][1]],
  ] as const)
    test(`${alias} uses its shared alias with metadata intact`, async ({
      page,
    }) => {
      const original = fixture(`${alias}\t title="保留"`, body);
      await start(page, original);
      const code = await reading(page);
      expect(await code.getAttribute("class")).toContain("md-code-highlight");
      expect(await code.textContent()).toBe(body + "\n");
      expect(await source(page)).toBe(original);
    });

  test("the language picker uses all shared choices and preserves metadata plus one undo", async ({
    page,
  }) => {
    const body = samples[3][1],
      original = fixture('javascript title="中文"', body);
    await start(page, original);
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill("代码语言");
    await page
      .getByRole("option", { name: "代码块：设置语言", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "设置代码块语言" });
    await expect(dialog).toBeVisible();
    const choices = dialog.getByRole("combobox", { name: "选择常用代码语言" });
    expect(await choices.locator("option").count()).toBe(14);
    await choices.selectOption("jsonc");
    await expect(dialog.getByLabel("代码语言和附加信息")).toHaveValue(
      'jsonc title="中文"',
    );
    await dialog.getByRole("button", { name: "应用语言", exact: true }).click();
    expect(await source(page)).toBe(
      original.replace("```javascript", "```jsonc"),
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });

  for (const info of ["text", "unknown-python", 'unknown" onclick="bad'])
    test(`${info} remains escaped plain code`, async ({ page }) => {
      const body =
        '<script>window.__codeExecuted = true</script>\n<img src=x onerror="bad">';
      const original = fixture(info, body);
      await start(page, original);
      const code = await reading(page);
      expect(await code.locator(tokenSelector).count()).toBe(0);
      expect(
        await code.locator("script,img,iframe,[onclick],[onerror]").count(),
      ).toBe(0);
      expect(await code.textContent()).toBe(body + "\n");
      expect(
        await code.evaluate(
          (element) => "__codeExecuted" in element.ownerDocument.defaultView!,
        ),
      ).toBe(false);
      expect(await source(page)).toBe(original);
    });

  test("HTML highlighting creates only inert spans around literal hostile markup", async ({
    page,
  }) => {
    const body =
      '<script>window.__codeExecuted = true</script>\n<img src=x onerror="bad">\n<a href="javascript:bad">中文🙂</a>';
    const original = fixture("html", body);
    await start(page, original);
    const code = await reading(page);
    expect(await code.locator(tokenSelector).count()).toBeGreaterThan(0);
    expect(
      await code.locator("script,img,iframe,a,[onclick],[onerror]").count(),
    ).toBe(0);
    expect(await code.textContent()).toBe(body + "\n");
    expect(
      await code.evaluate(
        (element) => "__codeExecuted" in element.ownerDocument.defaultView!,
      ),
    ).toBe(false);
    expect(await source(page)).toBe(original);
  });

  test("large and numerous blocks retain their full text within presentation budgets", async ({
    page,
  }) => {
    const large = "const 中文 = 1;\n".repeat(5000);
    const blocks = Array.from({ length: 140 }, (_, n) =>
      fixture("python", `return "中文${n}"`),
    );
    const original =
      fixture("javascript", large) + "\n\n" + blocks.join("\n\n");
    await start(page, original);
    const code = await reading(page);
    expect(await code.locator(tokenSelector).count()).toBe(0);
    expect(await code.textContent()).toBe(large);
    const all = frame(page).locator("pre > code");
    await expect(all).toHaveCount(141);
    const highlighted = await frame(page)
      .locator("pre > code.md-code-highlight")
      .count();
    expect(highlighted).toBeGreaterThan(0);
    expect(highlighted).toBeLessThanOrEqual(128);
    expect(await all.last().textContent()).toBe('return "中文139"\n');
    expect(await source(page)).toBe(original);
  });

  for (const style of ["styled", "unstyled"] as const)
    test(`${style} HTML export retains safe highlighted code with complete whitespace`, async ({
      page,
    }, testInfo) => {
      const body = 'def 问候():\n\t# 中文注释\n\treturn "你好🙂"\n';
      const original = fixture("python", body);
      await start(page, original);
      await page.locator(".export-menu > summary").click();
      const pending = page.waitForEvent("download");
      await page
        .getByRole("button", {
          name: style === "styled" ? "导出带样式 HTML" : "导出无样式 HTML",
          exact: true,
        })
        .click();
      const download = await pending,
        file = testInfo.outputPath(`${style}.html`);
      await download.saveAs(file);
      const html = await readFile(file, "utf8");
      expect(html).toContain("md-code-highlight");
      expect(html).not.toContain("<script");
      expect(html.includes("<style>")).toBe(style === "styled");
      expect(await source(page)).toBe(original);
      const output = await page.context().newPage();
      await output.goto("file:///" + file.replaceAll("\\", "/"));
      const code = output.locator("pre > code");
      expect(await code.textContent()).toBe(body);
      expect(await code.locator(tokenSelector).count()).toBeGreaterThan(0);
      if (style === "styled") {
        const colors = await code
          .locator(".cm-code-keyword")
          .first()
          .evaluate((element) => ({
            token: getComputedStyle(element).color,
            base: getComputedStyle(element.parentElement!).color,
          }));
        expect(colors.token).not.toBe(colors.base);
      }
      await output.close();
    });

  for (const theme of ["paper", "dark"])
    test(`${theme} code comments are readable in editing and reading with matching colors`, async ({
      page,
    }) => {
      await start(page, fixture("python", samples[6][1]));
      const settings = page
        .locator("details.settings-menu > summary")
        .filter({ hasText: /^设置$/u });
      await settings.click();
      await page.getByLabel("主题", { exact: true }).selectOption(theme);
      await settings.click();
      await expect(
        editor(page).locator(".cm-code-comment").first(),
      ).toBeVisible();
      const sourceColor = await editor(page)
        .locator(".cm-code-comment")
        .first()
        .evaluate((element) => getComputedStyle(element).color);
      const code = await reading(page);
      await expect(code.locator("..")).toHaveCSS(
        "background-color",
        theme === "paper" ? "rgb(247, 239, 228)" : "rgb(33, 31, 29)",
      );
      await expect(code).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const comment = code.locator(".cm-code-comment").first();
      await expect(comment).toBeVisible();
      expect(
        await comment.evaluate((element) => getComputedStyle(element).color),
      ).toBe(sourceColor);
      const colors = await comment.evaluate((element) => ({
        foreground: getComputedStyle(element).color,
        background: getComputedStyle(element.closest("pre")!).backgroundColor,
      }));
      const a = luminance(colors.foreground),
        b = luminance(colors.background);
      expect(
        (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      ).toBeGreaterThanOrEqual(4.5);
    });
});

for (const mode of ["源码", "混合"])
  test(`code highlighting Markdown-fence Enter stays literal in ${mode}`, async ({
    page,
  }) => {
    const body =
      "- 任务\n\n# 代码中的标题\n\n| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |";
    const original = fixture("markdown", body);
    await start(page, original, mode);
    await expect(editor(page).locator(tokenSelector).first()).toBeVisible();
    await expect(
      editor(page).locator(".cm-md-table-preview,.cm-md-heading-1"),
    ).toHaveCount(0);
    await editor(page).press("End");
    await editor(page).press("Enter");
    expect(await source(page)).toBe(original.replace("- 任务", "- 任务\n"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });

test("code highlighting dense blocks bound generated token nodes and retain every line", async ({
  page,
}) => {
  const body = "# 中文注释\n".repeat(6000);
  const original = Array.from({ length: 4 }, () =>
    fixture("python", body),
  ).join("\n\n");
  await start(page, original);
  await reading(page);
  const codes = frame(page).locator("pre > code");
  await expect(codes).toHaveCount(4);
  expect(await codes.locator(tokenSelector).count()).toBeLessThanOrEqual(16384);
  for (const code of await codes.all())
    expect(await code.textContent()).toBe(body);
  expect(await source(page)).toBe(original);
});
