import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const forms = [
  { name: "eof", ending: "\n", tag: "p" },
  { name: "soft", ending: "\n**尾段🙂**\n", tag: "p" },
  { name: "setext", ending: "\n尾段🙂\n---\n", tag: "h2" },
] as const;
async function paint(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}
async function split(page: Page) {
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const iframe = page.locator(".split-preview iframe");
  await iframe.waitFor();
  const frame = await (await iframe.elementHandle())?.contentFrame();
  expect(frame).toBeTruthy();
  await frame!.waitForURL("about:srcdoc", { waitUntil: "load" });
  await expect(
    page.getByRole("checkbox", { name: "同步滚动", exact: true }),
  ).toBeChecked();
  await paint(page);
}
async function geometry(page: Page, tag: string) {
  return page.evaluate((tag) => {
    const source = document.querySelector<HTMLElement>(".cm-scroller")!;
    const viewport = source.getBoundingClientRect();
    const last = [...source.querySelectorAll(".cm-line")].at(-1)!;
    const lastBounds = last.getBoundingClientRect();
    const frame = document.querySelector<HTMLIFrameElement>(
      ".split-preview iframe",
    )!;
    const doc = frame.contentDocument!;
    const scroll = doc.scrollingElement!;
    const block = doc.querySelector(tag)!;
    const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let tail: Text | null = null;
    while (walker.nextNode()) tail = walker.currentNode as Text;
    if (!tail) throw new Error("Preview missing text");
    const range = doc.createRange();
    range.setStart(tail, Math.max(0, tail.length - 4));
    range.setEnd(tail, tail.length);
    const tailBounds = range.getBoundingClientRect();
    const blockBounds = block.getBoundingClientRect();
    return {
      sourceLastText: last.textContent,
      sourceEndVisible:
        lastBounds.top >= viewport.top - 1 &&
        lastBounds.bottom <= viewport.bottom + 1,
      previewEndVisible:
        tailBounds.top >= 0 && tailBounds.bottom <= scroll.clientHeight,
      sourceFraction:
        source.scrollTop /
        Math.max(1, source.scrollHeight - source.clientHeight),
      previewFraction: -blockBounds.top / Math.max(1, blockBounds.height),
      sourceTop: source.scrollTop,
      sourceHeight: source.scrollHeight,
      lastTop: lastBounds.top,
      sourceBottom: viewport.bottom,
      tailTop: tailBounds.top,
      previewHeight: scroll.clientHeight,
    };
  }, tag);
}
async function sourceHash(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return hash(
    await editor(page).evaluate((element) => {
      const clipboardData = new DataTransfer();
      element.dispatchEvent(
        new ClipboardEvent("copy", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
      return clipboardData.getData("text/plain");
    }),
  );
}

for (const characters of [80, 1048576, 10485760])
  for (const form of forms)
    test(`${characters} characters ${form.name} keeps source and preview ends across repeated layout changes`, async ({
      page,
    }, info) => {
      if (characters >= 10485760) test.setTimeout(60_000);
      const text = "中文🙂 " + "a".repeat(characters) + form.ending;
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(text);
      const observations = [];
      for (const round of [0, 1]) {
        if (round)
          await page.getByRole("radio", { name: "源码", exact: true }).click();
        await editor(page).press("ControlOrMeta+End");
        await paint(page);
        await split(page);
        observations.push({ round, first: await geometry(page, form.tag) });
        await writeFile(
          info.outputPath("geometry.json"),
          JSON.stringify(observations, null, 2),
        );
        await expect
          .poll(async () => {
            const g = await geometry(page, form.tag);
            return (
              g.sourceLastText === "" &&
              g.sourceEndVisible &&
              g.previewEndVisible
            );
          })
          .toBe(true);
      }
      expect(await sourceHash(page)).toBe(hash(text));
    });

for (const mib of [1, 10])
  for (const form of forms)
    test(`${mib} MiB ${form.name} maps the middle of wrapped blocks in both directions`, async ({
      page,
    }, info) => {
      const text = "中文🙂 " + "a".repeat(mib * 1048576) + form.ending;
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(text);
      await editor(page).press("ControlOrMeta+Home");
      await split(page);
      await page.locator(".cm-scroller").evaluate((el) => {
        el.scrollTop = (el.scrollHeight - el.clientHeight) * 0.4;
      });
      const observations = [
        { action: "source40", first: await geometry(page, form.tag) },
      ];
      await writeFile(
        info.outputPath("geometry.json"),
        JSON.stringify(observations, null, 2),
      );
      await expect
        .poll(async () =>
          Math.abs((await geometry(page, form.tag)).previewFraction - 0.4),
        )
        .toBeLessThan(0.04);
      await page
        .locator(".split-preview iframe")
        .evaluate((iframe: HTMLIFrameElement, tag) => {
          const doc = iframe.contentDocument!;
          const block = doc.querySelector(tag)!;
          const scroll = doc.scrollingElement!;
          const r = block.getBoundingClientRect();
          scroll.scrollTop += r.top + r.height * 0.65;
        }, form.tag);
      observations.push({
        action: "preview65",
        first: await geometry(page, form.tag),
      });
      await writeFile(
        info.outputPath("geometry.json"),
        JSON.stringify(observations, null, 2),
      );
      await expect
        .poll(async () =>
          Math.abs((await geometry(page, form.tag)).sourceFraction - 0.65),
        )
        .toBeLessThan(0.04);
      expect(await sourceHash(page)).toBe(hash(text));
    });
