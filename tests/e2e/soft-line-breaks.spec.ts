import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";

const fixture =
  "**FIRST 中文**\nSECOND 😀\n\n> QUOTE_FIRST\n> QUOTE_SECOND\n\nTAIL\n";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const preference = (page: Page) =>
  page.getByRole("checkbox", {
    name: "在预览和导出中保留段内换行",
    exact: true,
  });
const preview = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');
const settingsSummary = (page: Page) =>
  page.locator(".settings-menu > summary").filter({ hasText: /^设置$/ });

async function setup(page: Page, source = fixture) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(source);
}
async function settings(page: Page, enabled: boolean) {
  await settingsSummary(page).click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await expect(preference(page)).toBeVisible();
  await preference(page).setChecked(enabled);
  await settingsSummary(page).click();
}
async function source(page: Page) {
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}
async function copiedSelection(page: Page) {
  return editor(page).evaluate((element) => {
    (element as HTMLElement).focus();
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
async function openExport(page: Page) {
  const menu = page.locator(".export-menu");
  if ((await menu.getAttribute("open")) === null)
    await menu.locator(":scope > summary").click();
}
async function download(page: Page, label: string, file: string) {
  await openExport(page);
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: label, exact: true }).click();
  const result = await pending;
  await result.saveAs(file);
  return readFile(file);
}

test("soft-line-break preference updates reading without changing source, selection or history", async ({
  page,
}) => {
  await setup(page);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  for (let index = 0; index < 5; index++)
    await editor(page).press("Shift+ArrowRight");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const paragraph = preview(page)
    .locator("p")
    .filter({ hasText: /^FIRST 中文/u });
  await expect(paragraph.locator("br")).toHaveCount(0);
  expect(await copiedSelection(page)).toBe("FIRST");
  const revision = (await page.locator(".statusbar").textContent())?.match(
    /修订\s*\d+/u,
  )?.[0];
  await settings(page, true);
  await expect(paragraph.locator("br")).toHaveCount(1);
  expect(await source(page)).toBe(fixture);
  expect(await copiedSelection(page)).toBe("FIRST");
  expect(
    (await page.locator(".statusbar").textContent())?.match(/修订\s*\d+/u)?.[0],
  ).toBe(revision);
  await settings(page, false);
  await expect(paragraph.locator("br")).toHaveCount(0);
  expect(await copiedSelection(page)).toBe("FIRST");
  await page.keyboard.insertText("新😀");
  expect(await source(page)).toBe(fixture.replace("FIRST", "新😀"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(fixture);
});

test("soft-line-break preference applies to new and reactivated documents", async ({
  page,
}) => {
  await setup(page);
  await settings(page, true);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(
    preview(page)
      .locator("p")
      .filter({ hasText: /^FIRST 中文/u })
      .locator("br"),
  ).toHaveCount(1);
  await page.locator(".file-menu > summary").click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await editor(page).fill("OTHER_A\nOTHER_B");
  await expect(
    preview(page).locator("p").filter({ hasText: "OTHER_A" }).locator("br"),
  ).toHaveCount(1);
  await page.getByRole("tab", { name: /^未命名 1/ }).click();
  await expect(
    preview(page)
      .locator("p")
      .filter({ hasText: /^FIRST 中文/u })
      .locator("br"),
  ).toHaveCount(1);
  expect(await source(page)).toBe(fixture);
  await settings(page, false);
  await expect(
    preview(page)
      .locator("p")
      .filter({ hasText: /^FIRST 中文/u })
      .locator("br"),
  ).toHaveCount(0);
});

test("soft-line-break preference persists across reload and can be disabled", async ({
  page,
}) => {
  await setup(page);
  await settings(page, true);
  await page.reload();
  await settingsSummary(page).click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await expect(preference(page)).toBeChecked();
  await preference(page).uncheck();
  await settingsSummary(page).click();
  await page.reload();
  await settingsSummary(page).click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await expect(preference(page)).not.toBeChecked();
});

for (const enabled of [false, true]) {
  for (const styled of [false, true]) {
    test(`soft-line-break HTML export enabled=${enabled} styled=${styled}`, async ({
      page,
    }, info) => {
      await setup(page);
      await settings(page, enabled);
      const bytes = await download(
        page,
        styled ? "导出带样式 HTML" : "导出无样式 HTML",
        info.outputPath("actual.html"),
      );
      const output = await page.context().newPage();
      await output.setContent(bytes.toString("utf8"));
      const paragraph = output.locator("p").filter({ hasText: /^FIRST 中文/u });
      await expect(paragraph.locator("br")).toHaveCount(enabled ? 1 : 0);
      await expect(paragraph.locator("strong")).toHaveText("FIRST 中文");
      await expect(output.locator("blockquote br")).toHaveCount(
        enabled ? 1 : 0,
      );
      expect(await source(page)).toBe(fixture);
      await output.close();
    });
  }
}

test("soft-line-break rendering protects literal content and explicit hard breaks", async ({
  page,
}) => {
  const text = [
    "FIRST\nSECOND",
    "HARD_A  \nHARD_B",
    "SLASH_A\\\nSLASH_B",
    "HTML_A<br>HTML_B",
    "- ITEM_A\n  ITEM_B",
    "> QUOTE_A\n> QUOTE_B",
    "```text\nCODE_A\nCODE_B\n```",
    "$$\nx+y\nz+w\n$$",
    "<div>RAW_A\nRAW_B</div>",
    "ref[^n]",
    "[^n]: NOTE_A\n    NOTE_B",
  ].join("\n\n");
  await setup(page, text);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  for (const enabled of [false, true, false]) {
    await settings(page, enabled);
    for (const marker of ["FIRST", "QUOTE_A", "NOTE_A"])
      await expect(
        preview(page).locator("p").filter({ hasText: marker }).locator("br"),
      ).toHaveCount(enabled ? 1 : 0);
    await expect(
      preview(page).locator("li").filter({ hasText: "ITEM_A" }).locator("br"),
    ).toHaveCount(enabled ? 1 : 0);
    for (const marker of ["HARD_A", "SLASH_A", "HTML_A"])
      await expect(
        preview(page).locator("p").filter({ hasText: marker }).locator("br"),
      ).toHaveCount(1);
    expect(await preview(page).locator("pre code").textContent()).toBe(
      "CODE_A\nCODE_B\n",
    );
    await expect(preview(page).locator("pre br, math br")).toHaveCount(0);
    await expect(preview(page).locator("math")).toHaveCount(1);
    await expect(
      preview(page)
        .locator("div")
        .filter({ hasText: /^RAW_A\s+RAW_B$/ })
        .locator("br"),
    ).toHaveCount(0);
    expect(await source(page)).toBe(text);
  }
});

test("soft-line-break preference reaches actual PNG output", async ({
  page,
}, info) => {
  await setup(page, "FIRST\nSECOND\nTHIRD");
  const sizes: { width: number; height: number }[] = [];
  for (const enabled of [false, true]) {
    await settings(page, enabled);
    const bytes = await download(
      page,
      "导出 PNG 图片",
      info.outputPath(`actual-${enabled}.png`),
    );
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    sizes.push({
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    });
  }
  expect(sizes[1]!.width).toBe(sizes[0]!.width);
  expect(sizes[1]!.height).toBeGreaterThan(sizes[0]!.height);
  expect(await source(page)).toBe("FIRST\nSECOND\nTHIRD");
});

test("soft-line-break preference reaches the public system-print frame", async ({
  page,
}) => {
  await setup(page, "FIRST\nSECOND");
  await page.evaluate(() => {
    const root = window as Window & { __softLinePrints?: number[] };
    root.__softLinePrints = [];
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (
            !(node instanceof HTMLIFrameElement) ||
            !node.classList.contains("document-print-frame")
          )
            continue;
          node.addEventListener(
            "load",
            () => {
              const child = node.contentWindow;
              if (!child) return;
              child.print = () => {
                root.__softLinePrints!.push(
                  node.contentDocument!.querySelectorAll("p br").length,
                );
                child.dispatchEvent(new Event("afterprint"));
              };
            },
            { capture: true, once: true },
          );
        }
    }).observe(document.body, { childList: true });
  });
  for (const enabled of [false, true]) {
    await settings(page, enabled);
    await openExport(page);
    await page.getByRole("button", { name: "打印 / PDF", exact: true }).click();
    await expect(page.locator(".document-notice")).toContainText(
      "已打开系统打印",
    );
  }
  expect(
    await page.evaluate(
      () =>
        (window as Window & { __softLinePrints?: number[] }).__softLinePrints,
    ),
  ).toEqual([0, 1]);
  await expect(page.locator(".document-print-frame")).toHaveCount(0);
});

for (const width of [320, 360, 1280]) {
  test(`soft-line-break settings remain readable at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await setup(page);
    await settingsSummary(page).click();
    await page.getByRole("tab", { name: "编辑", exact: true }).click();
    await preference(page).check();
    const geometry = await page
      .locator(".settings-panel:visible")
      .evaluate((element) => ({
        client: element.clientWidth,
        scroll: element.scrollWidth,
        page: document.documentElement.scrollWidth,
        viewport: innerWidth,
      }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
    expect(geometry.page).toBeLessThanOrEqual(geometry.viewport + 1);
    await expect(page.locator("#soft-line-break-hint")).toBeVisible();
    await page.screenshot({ path: info.outputPath(`settings-${width}.png`) });
    expect(
      (
        await new AxeBuilder({ page })
          .include(".settings-menu:not(.export-menu)[open] .settings-panel")
          .analyze()
      ).violations,
    ).toEqual([]);
  });
}
