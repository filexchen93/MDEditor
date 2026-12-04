import { expect, test, type Page, type Locator } from "@playwright/test";
import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";

const fixture =
  "# 连续空格\n\n**LEFT**    *RIGHT* 中文\nNEXT\n\n> **QUOTE**    *VALUE*\n\nINLINE `CODE    TEXT`\n\n尾部\n";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const summary = (page: Page) =>
  page.locator(".settings-menu > summary").filter({ hasText: /^设置$/ });
const preview = (page: Page) =>
  page.frameLocator('iframe[title="Markdown 实时预览"]');
const preference = (page: Page) =>
  page.getByRole("checkbox", {
    name: "在预览和导出中保留连续空格",
    exact: true,
  });
async function setup(page: Page, source = fixture) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(source);
}
async function settings(page: Page, spaces: boolean, breaks?: boolean) {
  await summary(page).click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await preference(page).setChecked(spaces);
  if (breaks !== undefined)
    await page
      .getByRole("checkbox", {
        name: "在预览和导出中保留段内换行",
        exact: true,
      })
      .setChecked(breaks);
  await summary(page).click();
}
async function source(page: Page) {
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}
async function selection(page: Page) {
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
  if ((await page.locator(".export-menu").getAttribute("open")) === null)
    await page.locator(".export-menu > summary").click();
}
async function download(page: Page, label: string, file: string) {
  await openExport(page);
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: label, exact: true }).click();
  await (await pending).saveAs(file);
  return readFile(file);
}
async function gap(paragraph: Locator) {
  return paragraph.evaluate((element) => {
    const left = element.querySelector("strong")!.getBoundingClientRect();
    const right = element.querySelector("em")!.getBoundingClientRect();
    const walker = element.ownerDocument.createTreeWalker(element, 4);
    let node: Node | null;
    while ((node = walker.nextNode()) !== null) {
      if (!/^[ \u00a0]+$/u.test(node.textContent ?? "")) continue;
      const range = element.ownerDocument.createRange();
      range.setStart(node, 0);
      range.setEnd(node, 1);
      return (right.left - left.right) / range.getBoundingClientRect().width;
    }
    throw new Error("Missing actual rendered space cell");
  });
}
async function waitSpaces(paragraph: Locator, enabled: boolean) {
  await expect
    .poll(() =>
      paragraph.evaluate((element) => element.textContent.includes("\u00a0")),
    )
    .toBe(enabled);
}

test("consecutive spaces update reading while source, selection, revision and undo stay intact", async ({
  page,
}) => {
  await setup(page);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ControlOrMeta+ArrowDown");
  // Select the first heading word through the public editor keyboard path.
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  for (let i = 0; i < 4; i++) await editor(page).press("Shift+ArrowRight");
  const selected = await selection(page);
  expect(selected).toBe("连续空格");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const p = preview(page).locator("p").filter({ hasText: /^LEFT/u });
  await expect.poll(() => gap(p)).toBeCloseTo(1, 1);
  const revision = (await page.locator(".statusbar").textContent())!.match(
    /修订\s*\d+/u,
  )![0];
  for (const enabled of [true, false, true]) {
    await settings(page, enabled);
    await waitSpaces(p, enabled);
    expect(await gap(p)).toBeCloseTo(enabled ? 4 : 1, 1);
    expect(await source(page)).toBe(fixture);
    expect(await selection(page)).toBe(selected);
    expect(
      (await page.locator(".statusbar").textContent())!.match(
        /修订\s*\d+/u,
      )![0],
    ).toBe(revision);
  }
  await page.keyboard.insertText("新😀");
  expect(await source(page)).toBe(fixture.replace(selected, "新😀"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(fixture);
});

test("consecutive space preference is opt-in and persists through reload", async ({
  page,
}) => {
  await setup(page);
  await summary(page).click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await expect(preference(page)).not.toBeChecked();
  await summary(page).click();
  for (const enabled of [true, false]) {
    await settings(page, enabled);
    await page.reload();
    await summary(page).click();
    await page.getByRole("tab", { name: "编辑", exact: true }).click();
    await expect(preference(page)).toBeChecked({ checked: enabled });
    await summary(page).click();
  }
});

test("consecutive space preference reaches new and cached document previews", async ({
  page,
}) => {
  await setup(page);
  await settings(page, true);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await waitSpaces(
    preview(page).locator("p").filter({ hasText: /^LEFT/u }),
    true,
  );
  await page.locator(".file-menu > summary").click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await editor(page).fill("**OTHER**    *DOC*");
  await waitSpaces(
    preview(page)
      .locator("p")
      .filter({ hasText: /^OTHER/u }),
    true,
  );
  await page.getByRole("tab", { name: /^未命名 1/ }).click();
  const p = preview(page).locator("p").filter({ hasText: /^LEFT/u });
  await waitSpaces(p, true);
  expect(await source(page)).toBe(fixture);
  await settings(page, false);
  await waitSpaces(p, false);
});

for (const spaces of [false, true])
  for (const breaks of [false, true]) {
    test(`consecutive spaces and paragraph breaks are independent: spaces=${spaces} breaks=${breaks}`, async ({
      page,
    }) => {
      await setup(page);
      await settings(page, spaces, breaks);
      await page.getByRole("radio", { name: "双栏", exact: true }).click();
      const p = preview(page).locator("p").filter({ hasText: /^LEFT/u });
      await waitSpaces(p, spaces);
      await expect(p.locator("br")).toHaveCount(breaks ? 1 : 0);
      expect(await gap(p)).toBeCloseTo(spaces ? 4 : 1, 1);
      expect(await source(page)).toBe(fixture);
    });
  }

for (const enabled of [false, true])
  for (const styled of [false, true]) {
    test(`consecutive spaces reach actual HTML: enabled=${enabled} styled=${styled}`, async ({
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
      const p = output.locator("p").filter({ hasText: /^LEFT/u });
      expect(await gap(p)).toBeCloseTo(enabled ? 4 : 1, 1);
      expect((await p.textContent())!.replaceAll("\u00a0", " ")).toBe(
        "LEFT    RIGHT 中文\nNEXT",
      );
      const code = output.locator("p code");
      expect(await code.textContent()).toBe("CODE    TEXT");
      if (styled) {
        const ratio = await code.evaluate((element) => {
          const widths = [1, 4].map((length) => {
            const range = document.createRange();
            range.setStart(element.firstChild!, 4);
            range.setEnd(element.firstChild!, 4 + length);
            return range.getBoundingClientRect().width;
          });
          return widths[1]! / widths[0]!;
        });
        expect(ratio).toBeCloseTo(4, 2);
      }
      expect(await source(page)).toBe(fixture);
      await output.close();
    });
  }

test("space preservation crosses inline nodes, respects boundaries and protects literals and attributes", async ({
  page,
}, info) => {
  const text = [
    "<p><strong>CROSS</strong> <span> </span> <em>INLINE</em></p>",
    "<p>LEFT <span></span> RIGHT</p>",
    '<p>A <br> B <img src="data:image/png;base64,AA==" alt="two  spaces"> C <code>CODE    TEXT</code> D</p>',
    "<div>\n  <p>ONE    TWO</p>\n  <p>THREE    FOUR</p>\n</div>",
    '<p><a href="https://example.com/a%20%20b" title="two  spaces">LINK    TEXT</a> A&#32;&#32;B\tC　D&nbsp;E</p>',
    "```text\nBLOCK    CODE\n```",
    "<p><kbd>KEY    VALUE</kbd></p>",
    "$x    +    y$",
    '```mermaid\ngraph TD\n  A["two    spaces"] --> B\n```',
  ].join("\n\n");
  await setup(page, text);
  await settings(page, true);
  const bytes = await download(
    page,
    "导出带样式 HTML",
    info.outputPath("boundaries.html"),
  );
  const output = await page.context().newPage();
  await output.setContent(bytes.toString("utf8"));
  const p = output.locator("p").filter({ hasText: /^CROSS/u });
  expect(await gap(p)).toBeCloseTo(3, 1);
  expect(await p.textContent()).toBe("CROSS\u00a0 \u00a0INLINE");
  expect(
    await output
      .getByText("LEFT", { exact: false })
      .filter({ has: output.locator("span") })
      .textContent(),
  ).toBe("LEFT\u00a0\u00a0RIGHT");
  const boundaryParagraph = output
    .locator("p")
    .filter({ has: output.locator("br") });
  expect(await boundaryParagraph.textContent()).toBe("A  B  C CODE    TEXT D");
  expect(
    await output
      .locator("div")
      .first()
      .evaluate((element) =>
        [...element.childNodes]
          .filter((node) => node.nodeType === 3)
          .map((node) => node.textContent),
      ),
  ).toEqual(["\n  ", "\n  ", "\n"]);
  const link = output.locator("a").filter({ hasText: "LINK" });
  expect(await link.getAttribute("href")).toBe("https://example.com/a%20%20b");
  expect(await link.getAttribute("title")).toBe("two  spaces");
  expect(
    await output.locator('img[alt="two  spaces"]').getAttribute("alt"),
  ).toBe("two  spaces");
  expect(await link.locator("..").textContent()).toBe(
    "LINK\u00a0 \u00a0\u00a0TEXT A\u00a0\u00a0B\tC　D\u00a0E",
  );
  expect(await output.locator("pre code").textContent()).toBe(
    "BLOCK    CODE\n",
  );
  expect(await output.locator("p code").textContent()).toBe("CODE    TEXT");
  expect(await output.locator("kbd").textContent()).toBe("KEY    VALUE");
  expect(await output.locator("math annotation").textContent()).toBe(
    "x    +    y",
  );
  await expect(output.locator(".md-diagram-mermaid img")).toHaveCount(1);
  expect(await source(page)).toBe(text);
  await output.close();
});

for (const width of [320, 360]) {
  test(`long consecutive space runs wrap at ${width}px without losing cells`, async ({
    page,
  }, info) => {
    await setup(page, "LEFT" + " ".repeat(400) + "RIGHT");
    await settings(page, true);
    const bytes = await download(
      page,
      "导出带样式 HTML",
      info.outputPath("long.html"),
    );
    const output = await page.context().newPage();
    await output.setViewportSize({ width, height: 800 });
    await output.setContent(bytes.toString("utf8"));
    const result = await output.locator("p").evaluate((element) => ({
      text: element.textContent,
      client: element.clientWidth,
      scroll: element.scrollWidth,
      height: element.getBoundingClientRect().height,
      line: parseFloat(getComputedStyle(element).lineHeight),
      page: document.documentElement.scrollWidth,
      viewport: innerWidth,
    }));
    expect(result.text.replaceAll("\u00a0", " ")).toBe(
      "LEFT" + " ".repeat(400) + "RIGHT",
    );
    expect(result.scroll).toBeLessThanOrEqual(result.client + 1);
    expect(result.page).toBeLessThanOrEqual(result.viewport + 1);
    expect(result.height).toBeGreaterThan(result.line * 2);
    await output.close();
  });
}

test("consecutive spaces reach actual PNG output", async ({ page }, info) => {
  await setup(page);
  const outputs: Buffer[] = [];
  for (const enabled of [false, true]) {
    await settings(page, enabled);
    const bytes = await download(
      page,
      "导出 PNG 图片",
      info.outputPath(`actual-${enabled}.png`),
    );
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(16)).toBeGreaterThan(800);
    outputs.push(bytes);
  }
  expect(outputs[1]!.equals(outputs[0]!)).toBe(false);
  expect(await source(page)).toBe(fixture);
});

test("consecutive spaces reach the public system print frame", async ({
  page,
}) => {
  await setup(page);
  await page.evaluate(() => {
    const root = window as Window & { __spacePrints?: string[] };
    root.__spacePrints = [];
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
              const child = node.contentWindow!;
              child.print = () => {
                root.__spacePrints!.push(
                  node.contentDocument!.querySelector("p")!.textContent,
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
  const prints = await page.evaluate(
    () => (window as Window & { __spacePrints?: string[] }).__spacePrints!,
  );
  expect(prints).toHaveLength(2);
  expect(prints[0]).toBe("LEFT    RIGHT 中文\nNEXT");
  expect(prints[1]).toBe("LEFT\u00a0 \u00a0\u00a0RIGHT 中文\nNEXT");
  await expect(page.locator(".document-print-frame")).toHaveCount(0);
});

for (const width of [320, 360, 1280]) {
  test(`consecutive space settings fit and are accessible at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await setup(page);
    await summary(page).click();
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
    await expect(page.locator("#consecutive-space-hint")).toBeVisible();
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
