import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const source = (page: Page) =>
  editor(page)
    .locator(".cm-line")
    .allTextContents()
    .then((lines) => lines.join("\n"));
async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}

const longId = "中文来源与资料".repeat(9);

test("image and link labels stay literal in source navigation, hybrid and reading preview", async ({
  page,
}) => {
  const pixel =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZj8AAAAASUVORK5CYII=";
  const original = `[链接[^hidden]](https://example.com) 和 ![图[^hidden]](data:image/png;base64,${pixel})，正文[^real]。\n\n[^hidden]: 不应参与编号\n\n[^real]: 有效脚注\n\n结束`;
  await start(page, original);
  await editor(page).press("ControlOrMeta+Home");
  for (let index = 0; index < 5; index++)
    await editor(page).press("ArrowRight");
  await editor(page).press("ControlOrMeta+Alt+Enter");
  await expect
    .poll(() =>
      editor(page).evaluate(() => {
        const selection = window.getSelection();
        const node = selection?.focusNode;
        const line = (
          node instanceof Element ? node : node?.parentElement
        )?.closest(".cm-line");
        if (!node || !line) return null;
        const range = document.createRange();
        range.selectNodeContents(line);
        range.setEnd(node, selection.focusOffset);
        return { line: line.textContent, offset: range.toString().length };
      }),
    )
    .toEqual({ line: original.split("\n")[0], offset: 5 });
  await page.locator(".format-menu > summary").click();
  await page.locator('[data-format-command="footnoteNavigate"]').click();
  await expect(
    page.getByRole("status").filter({ hasText: "跳转需要配对" }),
  ).toBeVisible();
  await expect.poll(() => source(page)).toBe(original);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("ControlOrMeta+End");
  await expect(
    page.locator('[data-md-extension-preview="footnote-reference"] sup'),
  ).toHaveText(["real"]);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator(".md-footnote-ref a")).toHaveText(["1"]);
  await expect(preview.locator("img")).toHaveAttribute("alt", "图[^hidden]");
  await expect(preview.locator('a[href="https://example.com"]')).toHaveText(
    "链接[^hidden]",
  );
  await expect(preview.locator("a a")).toHaveCount(0);
  await expect(preview.locator(".md-footnotes li")).toHaveCount(1);
  await expect(preview.locator(".md-footnotes")).not.toContainText(
    "不应参与编号",
  );
  await expect.poll(() => source(page)).toBe(original);
});

test("compact note cards retain explicit breaks, paragraphs and literal code spacing", async ({
  page,
}) => {
  const original =
    "正文[^a]\n\n[^a]: 首段  \n    第二行\n\n    第二段\n\n    ```text\n    A  B\n    C\n    ```\n\n结束";
  await start(page, original);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("ControlOrMeta+End");
  const card = page.locator(
    '[data-md-extension-preview="footnote-definition"]',
  );
  await expect(card.locator(".cm-md-footnote-label")).toHaveText("脚注 a");
  await expect(card.locator("p")).toHaveCount(2);
  await expect(card.locator("p").first().locator("br")).toHaveCount(1);
  await expect(card.locator("p").nth(1)).toHaveText("第二段");
  await expect
    .poll(() => card.locator("pre code").textContent())
    .toBe("A  B\nC\n");
  expect(
    await card
      .locator("pre")
      .evaluate((node) => getComputedStyle(node).whiteSpace),
  ).toMatch(/^pre/u);
  await editor(page).press("ControlOrMeta+a");
  const copied = await editor(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
    return clipboardData.getData("text/plain");
  });
  expect(copied).toBe(original);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => source(page)).toBe(original);
});

for (const width of [320, 1280])
  for (const theme of ["paper", "dark"])
    test(`authoring labels identify footnotes without changing source at ${width} in ${theme}`, async ({
      page,
    }, testInfo) => {
      const original = `先看[^乙]，再看[^${longId}]，重复[^乙]。\n\n[^unused]: 未引用的草稿\n\n[^${longId}]: **中文注释**\n\n[^乙]: 另一说明\n\n结束`;
      await page.setViewportSize({ width, height: 850 });
      await start(page, original);
      await page.locator("details.settings-menu > summary").first().click();
      await page.getByLabel("主题", { exact: true }).selectOption(theme);
      await page.locator("details.settings-menu > summary").first().click();
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      await editor(page).press("ControlOrMeta+End");
      const labels = page.locator(".cm-md-footnote-label");
      await expect(labels).toHaveText([
        "脚注 unused",
        `脚注 ${longId}`,
        "脚注 乙",
      ]);
      await expect(
        page.locator('[data-md-extension-preview="footnote-reference"] sup'),
      ).toHaveText(["乙", longId, "乙"]);
      const geometry = await labels.evaluateAll((nodes) =>
        nodes.map((label) => {
          const box = label.getBoundingClientRect();
          return {
            left: box.left,
            right: box.right,
            text: getComputedStyle(label).color,
            body: getComputedStyle(label.parentElement!).color,
          };
        }),
      );
      for (const label of geometry) {
        expect(label.left).toBeGreaterThanOrEqual(0);
        expect(label.right).toBeLessThanOrEqual(width);
        expect(label.text).toBe(label.body);
      }
      const spacing = await labels
        .filter({ hasText: /^脚注 乙$/u })
        .evaluate((label) => {
          const card = label.closest(
            '[data-md-extension-preview="footnote-definition"]',
          )!;
          const body = card.querySelector("p")!.getBoundingClientRect();
          const back = card
            .querySelector(".cm-md-footnote-return")!
            .getBoundingClientRect();
          return {
            labelToBody: body.top - label.getBoundingClientRect().bottom,
            bodyToReturn: back.top - body.bottom,
          };
        });
      await writeFile(
        testInfo.outputPath("footnote-spacing-proof.json"),
        JSON.stringify(spacing, null, 2),
      );
      expect(spacing.labelToBody).toBeLessThanOrEqual(12);
      expect(spacing.bodyToReturn).toBeLessThanOrEqual(16);
      expect(
        (
          await new AxeBuilder({ page })
            .include('[data-md-extension-preview="footnote-definition"]')
            .analyze()
        ).violations,
      ).toEqual([]);
      await labels.nth(1).scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath(`footnote-labels-${width}-${theme}.png`),
      });
      await editor(page).press("ControlOrMeta+a");
      const copied = await editor(page).evaluate((element) => {
        const clipboardData = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
        return clipboardData.getData("text/plain");
      });
      expect(copied).toBe(original);
      await editor(page).press("ControlOrMeta+End");
      await labels.filter({ hasText: /^脚注 乙$/u }).click();
      await expect(editor(page)).toBeFocused();
      await editor(page).press("ControlOrMeta+Alt+Enter");
      await page.keyboard.insertText("续");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await expect
        .poll(() => source(page))
        .toBe(original.replace("先看[^乙]", "先看[^乙]续"));
      await editor(page).press("ControlOrMeta+z");
      await expect.poll(() => source(page)).toBe(original);
    });

for (const [kind, prefix] of [
  ["prose", "先看[^乙]，再看[^甲]，重复[^乙]。"],
  [
    "containers",
    "> 引用[^乙]\n\n- 项目[^甲]\n\n| 列 |\n| --- |\n| 重复[^乙] |",
  ],
])
  test(`reading preview and downloaded HTML use contiguous first-reference numbers in ${kind}`, async ({
    page,
  }, testInfo) => {
    const original = `${prefix}\n\n[^unused]: 未引用的内容[^hidden]\n\n[^甲]: **甲注释**\n\n[^hidden]: 不应输出\n\n[^乙]: 乙注释\n\n结束`;
    await start(page, original);
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
    await expect(preview.locator(".md-footnote-ref a")).toHaveText([
      "1",
      "2",
      "1",
    ]);
    await expect(preview.locator(".md-footnotes > ol > li")).toHaveCount(2);
    await expect(
      preview.locator(".md-footnotes > ol > li").first(),
    ).toContainText("乙注释");
    await expect(preview.locator(".md-footnotes")).not.toContainText(
      "不应输出",
    );
    const downloadPromise = page.waitForEvent("download");
    await page.locator("details.export-menu > summary").click();
    await page
      .getByRole("button", { name: "导出无样式 HTML", exact: true })
      .click();
    const download = await downloadPromise;
    const file = await download.path();
    expect(file).not.toBeNull();
    const html = await readFile(file, "utf8");
    await writeFile(testInfo.outputPath("footnote-first-reference.html"), html);
    const proof = await page.evaluate((html) => {
      const document = new DOMParser().parseFromString(html, "text/html");
      const links = [
        ...document.querySelectorAll(
          ".md-footnote-ref a, .md-footnote-backref",
        ),
      ];
      const ids = [...document.querySelectorAll("[id]")].map((node) => node.id);
      return {
        numbers: [...document.querySelectorAll(".md-footnote-ref a")].map(
          (node) => node.textContent,
        ),
        notes: [...document.querySelectorAll(".md-footnotes > ol > li")].map(
          (node) => node.textContent,
        ),
        allTargetsExist: links.every(
          (node) =>
            document.getElementById(node.getAttribute("href")!.slice(1)) !==
            null,
        ),
        uniqueIds: new Set(ids).size === ids.length,
      };
    }, html);
    expect(proof.numbers).toEqual(["1", "2", "1"]);
    expect(proof.notes).toHaveLength(2);
    expect(proof.notes[0]).toContain("乙注释");
    expect(proof.notes[1]).toContain("甲注释");
    expect(proof.allTargetsExist && proof.uniqueIds).toBe(true);
    expect(html).not.toContain("不应输出");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect.poll(() => source(page)).toBe(original);
    await editor(page).fill(original.replace("[^乙]", "[^甲]"));
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    await expect(preview.locator(".md-footnote-ref a")).toHaveText([
      "1",
      "1",
      "2",
    ]);
    await expect(
      preview.locator(".md-footnotes > ol > li").first(),
    ).toContainText("甲注释");
    await editor(page).press("ControlOrMeta+z");
    await expect(preview.locator(".md-footnote-ref a")).toHaveText([
      "1",
      "2",
      "1",
    ]);
    await expect.poll(() => source(page)).toBe(original);
    await writeFile(
      testInfo.outputPath("footnote-output-proof.json"),
      JSON.stringify({ ...proof, sourcePreserved: true }, null, 2),
    );
  });
