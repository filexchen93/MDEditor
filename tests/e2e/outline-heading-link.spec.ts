import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const outline = (page: Page) =>
  page.getByRole("navigation", { name: "文档大纲" });
const copyLabel = "复制标题链接";
const markdown = async (page: Page) =>
  (await editor(page).locator(".cm-line").allTextContents()).join("\n");

async function openOutline(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await page.getByRole("button", { name: "大纲", exact: true }).click();
}

test("copying a duplicate heading uses the whole outline and links to the same target in HTML", async ({
  page,
}) => {
  const body = "# 中文\n\n# 章节\n\n## 中文\n\n## 中文-2\n\n# 尾部";
  const source = "引用在此\n\n" + body;
  await openOutline(page, source);
  const filter = outline(page).getByRole("searchbox", { name: "筛选大纲" });
  await filter.fill("中文");
  const toggle = outline(page)
    .getByRole("button", {
      name: "章节操作：中文",
      exact: true,
    })
    .last();
  await toggle.click();
  await outline(page)
    .getByRole("button", { name: copyLabel, exact: true })
    .click();
  await expect(toggle).toBeFocused();
  const link = "[中文](#md-heading-中文-3)";
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(link);

  // Copying a link leaves the source and undo history intact. Pasting the
  // copied Markdown at a different location is an ordinary text edit.
  expect(await markdown(page)).toBe(source);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ControlOrMeta+v");
  await expect.poll(() => markdown(page)).toBe(link + source);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await frame.getByRole("link", { name: "中文", exact: true }).click();
  const target = frame.getByRole("heading", {
    name: "中文",
    level: 2,
    exact: true,
  });
  await expect(target).toBeFocused();

  await page.locator(".export-menu > summary").click();
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  const download = await pending;
  const html = await readFile(await download.path(), "utf8");
  const output = await page.context().newPage();
  await output.setContent(html);
  const exportedLink = output.getByRole("link", { name: "中文", exact: true });
  const exportedHeading = output.getByRole("heading", {
    name: "中文",
    level: 2,
    exact: true,
  });
  const exportedId = await exportedHeading.getAttribute("id");
  await expect(exportedLink).toHaveAttribute("href", "#" + exportedId);
  await exportedLink.click();
  await expect
    .poll(() =>
      output.evaluate(() => decodeURIComponent(location.hash.slice(1))),
    )
    .toBe(exportedId);
  await output.close();
});

test("a multiline Setext heading produces a usable Markdown link with a literal label", async ({
  page,
}, info) => {
  const source = "正文\n\n甲 & \\[乙\\]\n第二行\n---\n\n# Ending";
  await page.setViewportSize({ width: 420, height: 700 });
  await openOutline(page, source);
  const toggle = outline(page).getByRole("button", { name: /^章节操作：甲/ });
  await toggle.focus();
  await toggle.press("Enter");
  const copy = outline(page).getByRole("button", {
    name: copyLabel,
    exact: true,
  });
  await expect(copy).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("copy-heading-link.png") });
  await copy.focus();
  await copy.press("Enter");
  const link = "[甲 &amp; \\[乙\\] 第二行](#md-heading-甲-乙-第二行)";
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(link);
  await expect(toggle).toBeFocused();
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ControlOrMeta+v");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await frame
    .getByRole("link", { name: "甲 & [乙] 第二行", exact: true })
    .click();
  await expect(frame.getByRole("heading", { level: 2 })).toBeFocused();
});
