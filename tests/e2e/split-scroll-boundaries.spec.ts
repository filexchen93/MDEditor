import { expect, test, type Page } from "@playwright/test";
import { markdown } from "../fixtures/figure-pagination.mjs";

const frameSelector = 'iframe[title="Markdown 实时预览"]';
const editorSelector = ".editor-document-host:not([hidden]) .cm-content";

async function setup(page: Page, source: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill(source);
  await editor.press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(
    page.frameLocator(frameSelector).locator("[data-md-source-line]").first(),
  ).toBeVisible();
  return editor;
}
async function geometry(page: Page) {
  return page.evaluate(() => {
    const source = document.querySelector<HTMLElement>(
      ".editor-document-host:not([hidden]) .cm-scroller",
    )!;
    const frame = document.querySelector<HTMLIFrameElement>(
      'iframe[title="Markdown 实时预览"]',
    )!;
    const doc = frame.contentDocument!,
      scroll = doc.scrollingElement!;
    const heading = doc.querySelector("h1")?.getBoundingClientRect();
    const last = doc.body.lastElementChild?.getBoundingClientRect();
    return {
      sourceTop: source.scrollTop,
      sourceMaximum: source.scrollHeight - source.clientHeight,
      previewTop: scroll.scrollTop,
      previewMaximum: scroll.scrollHeight - scroll.clientHeight,
      headingTop: heading?.top ?? -1,
      headingBottom: heading?.bottom ?? -1,
      lastBottom: last?.bottom ?? -1,
      previewHeight: frame.clientHeight,
    };
  });
}
async function readSource(page: Page) {
  const editor = page.locator(editorSelector);
  await editor.press("ControlOrMeta+a");
  return editor.evaluate((e) => {
    const d = new DataTransfer();
    e.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: d,
        bubbles: true,
        cancelable: true,
      }),
    );
    return d.getData("text/plain");
  });
}
async function previewScroll(page: Page, edge: "start" | "end") {
  await page.locator(frameSelector).evaluate((element, edge) => {
    const scroll = (element as HTMLIFrameElement).contentDocument!
      .scrollingElement!;
    scroll.scrollTop = edge === "start" ? 0 : scroll.scrollHeight;
  }, edge);
}

test("long diagram Home and End retain visible document boundaries in both panes", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const editor = await setup(page, markdown);
  const proof = [];
  await expect.poll(async () => (await geometry(page)).previewTop).toBe(0);
  await expect
    .poll(async () => (await geometry(page)).headingTop)
    .toBeGreaterThanOrEqual(0);
  proof.push({ step: "start", ...(await geometry(page)) });
  await editor.press("ControlOrMeta+End");
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return Math.abs(g.previewTop - g.previewMaximum);
    })
    .toBeLessThanOrEqual(1);
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return g.lastBottom - g.previewHeight;
    })
    .toBeLessThanOrEqual(1);
  proof.push({ step: "end", ...(await geometry(page)) });
  await editor.press("ControlOrMeta+Home");
  await expect.poll(async () => (await geometry(page)).previewTop).toBe(0);
  proof.push({ step: "home", ...(await geometry(page)) });
  await previewScroll(page, "end");
  await expect
    .poll(async () => (await geometry(page)).sourceTop)
    .toBeGreaterThan(700);
  proof.push({ step: "preview-end", ...(await geometry(page)) });
  await previewScroll(page, "start");
  await expect.poll(async () => (await geometry(page)).sourceTop).toBe(0);
  expect(await readSource(page)).toBe(markdown);
  await editor.press("ControlOrMeta+z");
  expect(await readSource(page)).toBe("");
  await editor.press("ControlOrMeta+Shift+z");
  expect(await readSource(page)).toBe(markdown);
  expect(errors).toEqual([]);
  await info.attach("boundary-proof", {
    body: JSON.stringify(
      { proof, sourcePreserved: true, historyPreserved: true, errors },
      null,
      2,
    ),
    contentType: "application/json",
  });
});

test("source that fits one screen can navigate a tall preview with Home and End", async ({
  page,
}) => {
  const short =
    "# 一屏源码\n\n```mermaid\nflowchart TB; " +
    Array.from({ length: 16 }, (_, n) => `n${n}[步骤${n}]`).join("; ") +
    "; " +
    Array.from({ length: 15 }, (_, n) => `n${n}-->n${n + 1}`).join("; ") +
    "\n```\n\n最后内容 SHORT_FINAL";
  const editor = await setup(page, short);
  await expect
    .poll(async () => (await geometry(page)).sourceMaximum)
    .toBeLessThanOrEqual(1);
  await editor.press("ControlOrMeta+Home");
  await expect.poll(async () => (await geometry(page)).previewTop).toBe(0);
  await editor.press("ControlOrMeta+End");
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return g.previewMaximum - g.previewTop;
    })
    .toBeLessThanOrEqual(1);
  await editor.press("ControlOrMeta+Home");
  await expect.poll(async () => (await geometry(page)).previewTop).toBe(0);
  expect(await readSource(page)).toBe(short);
});

test("disabled synchronization retains the independent preview and re-enabling follows the editor", async ({
  page,
}) => {
  const editor = await setup(page, markdown);
  const control = page.getByRole("checkbox", { name: "同步滚动", exact: true });
  await control.uncheck();
  await previewScroll(page, "end");
  await expect
    .poll(async () => (await geometry(page)).sourceTop)
    .toBeLessThan(60);
  const end = (await geometry(page)).previewTop;
  await editor.press("ControlOrMeta+Home");
  expect((await geometry(page)).previewTop).toBe(end);
  await control.check();
  await expect.poll(async () => (await geometry(page)).previewTop).toBe(0);
});

test("preview-driven end stays at the end when only the pane height changes", async ({
  page,
}) => {
  await setup(page, markdown);
  await previewScroll(page, "end");
  await expect
    .poll(async () => (await geometry(page)).sourceTop)
    .toBeGreaterThan(700);
  await page.setViewportSize({ width: 1280, height: 700 });
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return g.previewMaximum - g.previewTop;
    })
    .toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return g.previewMaximum - g.previewTop;
    })
    .toBeLessThanOrEqual(1);
  expect(await readSource(page)).toBe(markdown);
});

test("middle blocks align in both directions after editor padding and font changes", async ({
  page,
}) => {
  const source = Array.from(
    { length: 100 },
    (_, i) =>
      `## 段落 ${i + 1}\n\n正文 P${i + 1}：${"中文内容保持连续。".repeat(12)}\n`,
  ).join("\n");
  await setup(page, source);
  const preview = page.frameLocator(frameSelector);
  const sourceHeading = (n: number) =>
    page
      .locator(editorSelector + " .cm-line")
      .filter({ hasText: new RegExp(`^## 段落 ${n}$`, "u") });
  const sourceOffset = async (n: number) =>
    sourceHeading(n)
      .evaluate(
        (e) =>
          e.getBoundingClientRect().top -
          e.closest(".cm-scroller")!.getBoundingClientRect().top,
      )
      .catch(() => Infinity);
  const previewTo = async (n: number) =>
    preview
      .getByRole("heading", { name: `段落 ${n}`, exact: true })
      .evaluate((e) => {
        const s = e.ownerDocument.scrollingElement!;
        s.scrollTop += e.getBoundingClientRect().top;
      });
  await previewTo(41);
  await expect
    .poll(async () => Math.abs(await sourceOffset(41)))
    .toBeLessThanOrEqual(2);
  await page.addStyleTag({
    content:
      ".cm-content { padding-top: 88px !important; padding-bottom: 180px !important; font-size: 20px !important; }",
  });
  await previewTo(61);
  await expect
    .poll(async () => Math.abs(await sourceOffset(61)))
    .toBeLessThanOrEqual(2);
  await sourceHeading(63).evaluate((e) => {
    const s = e.closest<HTMLElement>(".cm-scroller")!;
    s.scrollTop +=
      e.getBoundingClientRect().top - s.getBoundingClientRect().top;
  });
  await expect
    .poll(async () =>
      Math.abs(
        await preview
          .getByRole("heading", { name: "段落 63", exact: true })
          .evaluate((e) => e.getBoundingClientRect().top),
      ),
    )
    .toBeLessThanOrEqual(2);
  expect(await readSource(page)).toBe(source);
});

test("a source Home command takes priority over a pending preview jump", async ({
  page,
}) => {
  const source = Array.from(
    { length: 100 },
    (_, i) => `## 段落 ${i + 1}\n\n${"中文正文。".repeat(30)}\n`,
  ).join("\n");
  await setup(page, source);
  await page.locator(frameSelector).evaluate((element) => {
    const doc = (element as HTMLIFrameElement).contentDocument!;
    doc.addEventListener(
      "scroll",
      () => {
        const content = document.querySelector<HTMLElement>(
          ".editor-document-host:not([hidden]) .cm-content",
        )!;
        content.focus();
        const apple = /Mac|iPhone|iPad|iPod/u.test(navigator.platform);
        const key = apple ? "ArrowUp" : "Home";
        const keyCode = apple ? 38 : 36;
        for (const type of ["keydown", "keyup"]) {
          const event = new KeyboardEvent(type, {
            key,
            code: key,
            ctrlKey: !apple,
            metaKey: apple,
            bubbles: true,
            cancelable: true,
          });
          Object.defineProperties(event, {
            keyCode: { value: keyCode },
            which: { value: keyCode },
          });
          content.dispatchEvent(event);
        }
      },
      { once: true },
    );
    doc.scrollingElement!.scrollTop = doc
      .querySelectorAll("h2")[60]!
      .getBoundingClientRect().top;
  });
  await expect
    .poll(async () => (await geometry(page)).sourceTop)
    .toBeLessThanOrEqual(48);
  await expect.poll(async () => (await geometry(page)).previewTop).toBe(0);
  expect(await readSource(page)).toBe(source);
});

test("preview-driven reading retains the document end across a narrow stacked layout", async ({
  page,
}) => {
  await setup(page, markdown);
  await previewScroll(page, "end");
  await expect
    .poll(async () => (await geometry(page)).sourceTop)
    .toBeGreaterThan(700);
  await page.setViewportSize({ width: 360, height: 900 });
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return g.previewMaximum - g.previewTop;
    })
    .toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return g.previewMaximum - g.previewTop;
    })
    .toBeLessThanOrEqual(1);
  expect(await readSource(page)).toBe(markdown);
});

test("Home after a layout change takes priority over its saved reading position", async ({
  page,
}, info) => {
  const editor = await setup(page, markdown);
  await editor.press("ControlOrMeta+End");
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return g.previewMaximum - g.previewTop;
    })
    .toBeLessThanOrEqual(1);
  const positions = await page.evaluate(async () => {
    const button = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    ].find((e) => e.textContent === "源码")!;
    button.click();
    await Promise.resolve();
    const content = document.querySelector<HTMLElement>(
      ".editor-document-host:not([hidden]) .cm-content",
    )!;
    content.focus();
    const apple = /Mac|iPhone|iPad|iPod/u.test(navigator.platform);
    const key = apple ? "ArrowUp" : "Home";
    const keyCode = apple ? 38 : 36;
    for (const type of ["keydown", "keyup"]) {
      const event = new KeyboardEvent(type, {
        key,
        code: key,
        ctrlKey: !apple,
        metaKey: apple,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperties(event, {
        keyCode: { value: keyCode },
        which: { value: keyCode },
      });
      content.dispatchEvent(event);
    }
    const scroll = content.closest<HTMLElement>(".cm-scroller")!;
    const tops: number[] = [];
    // Observe the queued layout restoration, including both of its old frames.
    for (let n = 0; n < 6; n++) {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      tops.push(scroll.scrollTop);
    }
    return tops;
  });
  await info.attach("layout-home-positions", {
    body: JSON.stringify(positions),
    contentType: "application/json",
  });
  expect(positions.at(-1)).toBeLessThanOrEqual(49);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(
    page.frameLocator(frameSelector).locator("[data-md-source-line]").first(),
  ).toBeVisible();
  await expect.poll(async () => (await geometry(page)).previewTop).toBe(0);
  expect(await readSource(page)).toBe(markdown);
});
