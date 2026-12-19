import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const original = Array.from(
  { length: 100 },
  (_, i) =>
    `## 段落 ${i + 1}\n\n第 ${i + 1} 段正文。${"长篇中文内容。".repeat(8)}\n`,
).join("\n");
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const frame = (page: Page) => page.locator('iframe[title="Markdown 实时预览"]');
const scroller = (page: Page) => page.locator(".cm-scroller:visible").first();
const frames = (page: Page, count: number) =>
  page.evaluate(async (count) => {
    for (let i = 0; i < count; i++)
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
  }, count);
type HeldWindow = Window & {
  __syncToggle?: {
    callbacks: Map<number, FrameRequestCallback>;
    release: () => void;
    document: Document;
  };
};
async function start(page: Page) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect(
    page
      .frameLocator('iframe[title="Markdown 实时预览"]')
      .locator("[data-md-source-line]"),
  ).toHaveCount(200);
  await frames(page, 3);
  await scroller(page).evaluate((element) => {
    element.scrollTop = 2500;
  });
  await expect
    .poll(() =>
      frame(page).evaluate(
        (element: HTMLIFrameElement) =>
          element.contentDocument!.scrollingElement!.scrollTop,
      ),
    )
    .toBeGreaterThan(1500);
  await frame(page).evaluate((element: HTMLIFrameElement) => {
    const doc = element.contentDocument!;
    doc.scrollingElement!.scrollTop = 700;
    doc.dispatchEvent(new Event("scroll"));
  });
  await expect
    .poll(() => scroller(page).evaluate((element) => element.scrollTop))
    .toBeLessThan(2300);
  await frames(page, 8);
}
async function disableDuringReconnect(page: Page) {
  const before = await scroller(page).evaluate((element) => element.scrollTop);
  await page.evaluate(() => {
    const target = window as HeldWindow,
      request = window.requestAnimationFrame.bind(window),
      cancel = window.cancelAnimationFrame.bind(window),
      callbacks = new Map<number, FrameRequestCallback>();
    let sequence = 1000000000;
    target.__syncToggle = {
      callbacks,
      document: document.querySelector<HTMLIFrameElement>(
        'iframe[title="Markdown 实时预览"]',
      )!.contentDocument!,
      release() {
        window.requestAnimationFrame = request;
        window.cancelAnimationFrame = cancel;
        for (const callback of callbacks.values()) request(callback);
        callbacks.clear();
      },
    };
    window.requestAnimationFrame = (callback) => {
      const id = sequence++;
      callbacks.set(id, callback);
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      if (!callbacks.delete(id)) cancel(id);
    };
    [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
      .find((element) =>
        element.parentElement!.textContent.includes("同步滚动"),
      )!
      .click();
  });
  let held: number;
  try {
    await page.waitForTimeout(40);
    held = await page.evaluate(() => {
      const target = window as HeldWindow,
        doc = document.querySelector<HTMLIFrameElement>(
          'iframe[title="Markdown 实时预览"]',
        )!.contentDocument!;
      doc.scrollingElement!.scrollTop = 1600;
      doc.dispatchEvent(new Event("scroll"));
      return target.__syncToggle!.callbacks.size;
    });
  } finally {
    await page.evaluate(() => (window as HeldWindow).__syncToggle?.release());
  }
  expect(held).toBeGreaterThan(0);
  await frames(page, 6);
  await expect(
    page.getByRole("checkbox", { name: "同步滚动", exact: true }),
  ).not.toBeChecked();
  const after = await frame(page).evaluate(
    (element: HTMLIFrameElement) =>
      element.contentDocument!.scrollingElement!.scrollTop,
  );
  expect(after).toBe(1600);
  expect(
    Math.abs(
      (await scroller(page).evaluate((element) => element.scrollTop)) - before,
    ),
  ).toBeLessThan(2);
  return { before, after, held };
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
test("split sync toggle retains later independent scroll during reconnection", async ({
  page,
}, info) => {
  await start(page);
  const observed = await disableDuringReconnect(page);
  expect(await source(page)).toBe(original);
  await writeFile(
    info.outputPath("context-proof.json"),
    JSON.stringify(
      {
        family: "sync-toggle",
        case: "reconnect",
        observed,
        laterScrollPreserved: true,
        sourcePreserved: true,
        scheduler:
          "Held public requestAnimationFrame callbacks; no product internals.",
      },
      null,
      2,
    ),
  );
});
test("split sync toggle keeps independent reading through resize and reopen", async ({
  page,
}, info) => {
  await start(page);
  const observed = await disableDuringReconnect(page);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: size.height + 80 });
  await frames(page, 5);
  expect(
    await frame(page).evaluate(
      (element: HTMLIFrameElement) =>
        element.contentDocument!.scrollingElement!.scrollTop,
    ),
  ).toBe(1600);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect
    .poll(() =>
      frame(page).evaluate(
        (element: HTMLIFrameElement) =>
          element.contentDocument?.scrollingElement?.scrollTop ?? 0,
      ),
    )
    .toBeGreaterThan(1500);
  await expect(
    page.getByRole("checkbox", { name: "同步滚动", exact: true }),
  ).not.toBeChecked();
  expect(await source(page)).toBe(original);
  await writeFile(
    info.outputPath("context-proof.json"),
    JSON.stringify(
      {
        family: "sync-toggle",
        case: "resize-reopen",
        observed,
        laterScrollPreserved: true,
        sourcePreserved: true,
        scheduler:
          "Held public requestAnimationFrame callbacks; no product internals.",
      },
      null,
      2,
    ),
  );
});
