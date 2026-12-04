import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";

const fixture = `---
title: 深海项目周报 # 原有标题备注
subtitle: 第二阶段进展
author: 林川
date: 2026-10-18
keywords: [项目, 进展]
custom:
  owner: 保留此字段 # 原有备注
---

# 本周进展

完成 **接口联调**，下一步进行验收。

> 引用说明保持原样。
`;
const editor = (p: Page) =>
  p.getByRole("textbox", { name: "Markdown 源码编辑器" });
const dialog = (p: Page) =>
  p.getByRole("dialog", { name: "文档信息", exact: true });
const preview = (p: Page) =>
  p.frameLocator('iframe[title="Markdown 实时预览"]');
async function source(p: Page) {
  await editor(p).press("ControlOrMeta+a");
  const value = await editor(p).evaluate((element) => {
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
  await editor(p).press("ControlOrMeta+End");
  return value;
}
async function setup(p: Page, text = fixture, mode = "源码") {
  await p.goto("/");
  await p.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(p).fill(text);
  await editor(p).press("ControlOrMeta+End");
  if (mode !== "源码")
    await p.getByRole("radio", { name: mode, exact: true }).click();
}
async function open(p: Page, palette = false) {
  if (palette) {
    await p.getByRole("button", { name: "命令", exact: true }).click();
    await p.getByRole("combobox", { name: "搜索命令" }).fill("metadata cover");
    await p
      .getByRole("option", { name: "格式：文档信息", exact: true })
      .click();
  } else {
    await p.locator(".format-menu > summary").click();
    await p.getByRole("button", { name: "编辑文档信息", exact: true }).click();
  }
  await expect(dialog(p)).toBeVisible();
}
async function save(p: Page) {
  await dialog(p)
    .getByRole("button", { name: "保存文档信息", exact: true })
    .click();
  await expect(dialog(p)).toBeHidden();
}
async function download(p: Page, name: string, file: string) {
  if (!(await p.locator(".export-menu").getAttribute("open"))) {
    // The open attribute is an empty string when this details element is open.
    if ((await p.locator(".export-menu").getAttribute("open")) === null)
      await p.locator(".export-menu > summary").click();
  }
  const pending = p.waitForEvent("download");
  await p.getByRole("button", { name, exact: true }).click();
  await (await pending).saveAs(file);
  return readFile(file);
}

for (const mode of ["源码", "混合"])
  for (const palette of [false, true])
    test(`document information ${mode} palette=${palette} preserves local source and separate undo`, async ({
      page,
    }) => {
      await setup(page, fixture, mode);
      await open(page, palette);
      await expect(
        dialog(page).getByLabel("文档标题", { exact: true }),
      ).toBeFocused();
      await expect(
        dialog(page).getByLabel("文档作者", { exact: true }),
      ).toHaveValue("林川");
      await dialog(page)
        .getByLabel("文档标题", { exact: true })
        .fill("深海项目周报 · 第三阶段");
      await save(page);
      await expect(editor(page)).toBeFocused();
      const changed = fixture.replace(
        "title: 深海项目周报",
        'title: "深海项目周报 · 第三阶段"',
      );
      expect(await source(page)).toBe(changed);
      await expect(editor(page)).toBeFocused();
      await page.keyboard.insertText("续写😀");
      expect(await source(page)).toBe(`${changed}续写😀`);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(changed);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(fixture);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(changed);
    });

test("cancel and no-op keep exact YAML and create no undo step", async ({
  page,
}) => {
  await setup(page);
  await open(page);
  await dialog(page).getByLabel("文档标题", { exact: true }).fill("不保存");
  await dialog(page).getByRole("button", { name: "取消", exact: true }).click();
  expect(await source(page)).toBe(fixture);
  await open(page);
  await save(page);
  expect(await source(page)).toBe(fixture);
  await page.keyboard.insertText("续");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(fixture);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).not.toBe(fixture);
});

for (const styled of [false, true])
  for (const cover of [false, true])
    test(`actual HTML properties and opt-in cover styled=${styled} cover=${cover}`, async ({
      page,
    }, info) => {
      await setup(page);
      await open(page);
      await dialog(page)
        .getByLabel("文档作者", { exact: true })
        .fill("林川\n苏禾");
      await dialog(page).getByLabel("在正文前显示封面").setChecked(cover);
      await dialog(page).getByText("更多信息", { exact: true }).click();
      await dialog(page)
        .getByLabel("文档主题", { exact: true })
        .fill("开发进展");
      await dialog(page)
        .getByLabel("文档摘要", { exact: true })
        .fill('中文摘要 <script>alert("x")</script>');
      await save(page);
      const canonical = await source(page);
      await page.getByRole("radio", { name: "双栏", exact: true }).click();
      await expect(preview(page).locator("pre")).toHaveCount(0);
      await expect(preview(page).locator(".md-document-cover")).toHaveCount(
        cover ? 1 : 0,
      );
      await expect(
        preview(page).getByRole("heading", { name: "本周进展", exact: true }),
      ).toBeVisible();
      const bytes = await download(
        page,
        styled ? "导出带样式 HTML" : "导出无样式 HTML",
        info.outputPath("document.html"),
      );
      const output = await page.context().newPage();
      await output.setContent(bytes.toString("utf8"));
      await expect(output).toHaveTitle("深海项目周报");
      await expect(
        output.locator('meta[name="author"]').first(),
      ).toHaveAttribute("content", "林川");
      expect(
        await output
          .locator('meta[name="author"]')
          .evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute("content")),
          ),
      ).toEqual(["林川", "苏禾"]);
      await expect(output.locator('meta[name="subject"]')).toHaveAttribute(
        "content",
        "开发进展",
      );
      await expect(output.locator('meta[name="description"]')).toHaveAttribute(
        "content",
        '中文摘要 <script>alert("x")</script>',
      );
      await expect(output.locator("script")).toHaveCount(0);
      await expect(output.locator("body")).not.toContainText("custom:");
      await expect(output.locator(".md-document-cover")).toHaveCount(
        cover ? 1 : 0,
      );
      await expect(output.locator("h1")).toHaveCount(cover ? 2 : 1);
      await expect(output.locator("blockquote")).toContainText(
        "引用说明保持原样",
      );
      await output.close();
      expect(await source(page)).toBe(canonical);
    });

test("invalid YAML remains visible and form cannot overwrite it", async ({
  page,
}) => {
  const invalid = "---\ntitle: [坏语法\n---\n\n# 正文\n";
  await setup(page, invalid);
  await open(page);
  await expect(dialog(page).getByRole("alert")).not.toBeEmpty();
  await expect(
    dialog(page).getByRole("button", { name: "保存文档信息" }),
  ).toBeDisabled();
  await dialog(page).getByRole("button", { name: "取消", exact: true }).click();
  expect(await source(page)).toBe(invalid);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(preview(page).locator("pre")).toContainText("title: [坏语法");
});

test("complex fields stay in source while supported fields remain editable", async ({
  page,
}) => {
  const text = fixture.replace(
    "author: 林川",
    "author: {name: 林川, org: 工作室}",
  );
  await setup(page, text);
  await open(page);
  await expect(
    dialog(page).getByLabel("文档作者", { exact: true }),
  ).toBeDisabled();
  await dialog(page).getByLabel("文档日期", { exact: true }).fill("2026 年秋");
  await save(page);
  expect(await source(page)).toBe(
    text.replace("date: 2026-10-18", 'date: "2026 年秋"'),
  );
});

test("empty document can add metadata and requires content for a visible cover", async ({
  page,
}) => {
  await setup(page, "");
  await open(page);
  await dialog(page).getByLabel("在正文前显示封面").check();
  await dialog(page).getByRole("button", { name: "保存文档信息" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("请至少填写");
  await dialog(page).getByLabel("文档标题", { exact: true }).fill("独立封面");
  await save(page);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(preview(page).locator(".md-document-cover-title")).toHaveText(
    "独立封面",
  );
  await expect(preview(page).locator("pre")).toHaveCount(0);
});

test("hybrid information card reveals the exact original YAML on activation", async ({
  page,
}) => {
  await setup(page, fixture, "混合");
  const card = page.locator(".md-document-information");
  await expect(card).toContainText("深海项目周报");
  await expect(card).not.toContainText("title:");
  await card.dblclick();
  await expect(editor(page)).toBeFocused();
  await expect(card).toHaveCount(0);
  expect(await source(page)).toBe(fixture);
});

test("actual PNG adds the opt-in cover and leaves canonical source intact", async ({
  page,
}, info) => {
  await setup(page);
  const plain = await download(
    page,
    "导出 PNG 图片",
    info.outputPath("metadata-off.png"),
  );
  await page.locator(".export-menu > summary").click();
  await open(page);
  await dialog(page).getByLabel("在正文前显示封面").check();
  await save(page);
  const canonical = await source(page);
  const covered = await download(
    page,
    "导出 PNG 图片",
    info.outputPath("metadata-on.png"),
  );
  expect(plain.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(covered.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(covered.readUInt32BE(16)).toBe(plain.readUInt32BE(16));
  expect(covered.readUInt32BE(20)).toBeGreaterThan(plain.readUInt32BE(20));
  expect(await source(page)).toBe(canonical);
});

test("BOM metadata and YAML heading/fence text preserve the actual body anchor", async ({
  page,
}) => {
  const text =
    "\uFEFF--- \ntitle: 主标题\nmdeditor-cover: true\ndescription: |\n  # GHOST\n  ```mermaid\n  [toc]\n...\n\n# BODY\n\n[toc]\n";
  await setup(page, text, "混合");
  await expect(page.locator(".md-document-information")).toContainText(
    "主标题",
  );
  expect(await source(page)).toBe(text);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(preview(page).locator(".md-document-cover-title")).toHaveText(
    "主标题",
  );
  await expect(
    preview(page).getByRole("heading", { name: "BODY", exact: true }),
  ).toHaveAttribute("id", /md-heading-body$/u);
  await expect(preview(page).locator(".md-toc")).not.toContainText("GHOST");
  await expect(
    preview(page).locator('.md-toc a[href$="md-heading-body"]'),
  ).toHaveCount(1);
  await expect(preview(page).locator("pre")).toHaveCount(0);
  expect(await source(page)).toBe(text);
});

for (const width of [320, 768, 1280])
  test(`document information keyboard and accessibility at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await setup(page);
    await open(page, true);
    await dialog(page).getByText("更多信息", { exact: true }).click();
    const overflow = await dialog(page).evaluate(
      (el) => el.scrollWidth > el.clientWidth + 1,
    );
    expect(overflow).toBe(false);
    expect(
      (
        await new AxeBuilder({ page })
          .include(".document-information-editor")
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(fixture);
  });
