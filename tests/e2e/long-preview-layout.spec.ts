import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Frame, type Page } from "@playwright/test";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

function content(mib: number, heading: boolean) {
  // Put a surrogate pair across a 64 Ki UTF-16 boundary, then a combining mark.
  const prefix =
    "a".repeat(65535) + "🙂e\u0301中文" + "a".repeat(mib * 1048576);
  return {
    prefix,
    source: prefix + (heading ? "\n尾段🙂\n---\n" : "\n**尾段🙂**\n"),
    tag: heading ? "h2" : "p",
  };
}

async function verifyLayout(page: Page | Frame, tag: string, prefix: string) {
  const text = await page.locator(tag).first().textContent();
  expect(hash(text?.slice(0, prefix.length) ?? "")).toBe(hash(prefix));
  expect(text?.endsWith("尾段🙂")).toBe(true);
  const geometry = await page.evaluate((selector) => {
    const scroll = document.scrollingElement!;
    scroll.scrollTop = scroll.scrollHeight;
    const block = document.querySelector(selector)!;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let tail: Text | null = null;
    while (walker.nextNode()) tail = walker.currentNode as Text;
    if (tail === null) throw new Error("Missing rendered text");
    const range = document.createRange();
    range.setStart(tail, Math.max(0, tail.length - 4));
    range.setEnd(tail, tail.length);
    const bounds = range.getBoundingClientRect();
    return {
      scrollWidth: scroll.scrollWidth,
      clientWidth: scroll.clientWidth,
      clientHeight: scroll.clientHeight,
      tailTop: bounds.top,
      tailBottom: bounds.bottom,
      tailLeft: bounds.left,
      tailRight: bounds.right,
    };
  }, tag);
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1);
  expect(geometry.tailTop).toBeGreaterThanOrEqual(0);
  expect(geometry.tailBottom).toBeLessThanOrEqual(geometry.clientHeight);
  expect(geometry.tailLeft).toBeGreaterThanOrEqual(0);
  expect(geometry.tailRight).toBeLessThanOrEqual(geometry.clientWidth);
  return geometry;
}

for (const mib of [1, 10])
  for (const heading of [false, true])
    for (const width of [900, 1280])
      test(`${mib} MiB ${heading ? "heading" : "paragraph"} wraps within split preview at ${width}px`, async ({
        page,
      }, info) => {
        await page.setViewportSize({ width, height: 900 });
        const { source, prefix, tag } = content(mib, heading);
        await page.goto("/");
        await page.getByRole("radio", { name: "源码", exact: true }).click();
        await editor(page).fill(source);
        await page.getByRole("radio", { name: "双栏", exact: true }).click();
        const iframe = page.locator('iframe[title="Markdown 实时预览"]');
        await iframe.waitFor();
        const handle = await iframe.elementHandle();
        const frame = await handle?.contentFrame();
        expect(frame).toBeTruthy();
        await frame!.waitForURL("about:srcdoc", { waitUntil: "load" });
        await page.getByRole("checkbox", { name: "同步滚动" }).uncheck();
        const geometry = await verifyLayout(frame!, tag, prefix);
        await page.screenshot({ path: info.outputPath("end-of-preview.png") });
        await page.getByRole("radio", { name: "源码", exact: true }).click();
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
        expect(hash(copied)).toBe(hash(source));
        await writeFile(
          info.outputPath("layout-proof.json"),
          JSON.stringify(
            {
              mib,
              heading,
              width,
              sourceSha256: hash(source),
              prefixSha256: hash(prefix),
              geometry,
            },
            null,
            2,
          ) + "\n",
        );
      });

for (const styled of [true, false])
  test(`10 MiB heading survives actual HTML download, styled=${styled}`, async ({
    page,
  }, info) => {
    const { source, prefix, tag } = content(10, true);
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill(source);
    await page.locator(".export-menu > summary").click();
    const pending = page.waitForEvent("download");
    await page
      .getByRole("button", {
        name: styled ? "导出带样式 HTML" : "导出无样式 HTML",
        exact: true,
      })
      .click();
    const file = info.outputPath("actual.html");
    await (await pending).saveAs(file);
    const bytes = await readFile(file);
    const output = await page.context().newPage();
    await output.setViewportSize({ width: 550, height: 700 });
    await output.setContent(bytes.toString("utf8"));
    if (styled) await verifyLayout(output, tag, prefix);
    else {
      const text = await output.locator(tag).textContent();
      expect(hash(text?.slice(0, prefix.length) ?? "")).toBe(hash(prefix));
      expect(text?.endsWith("尾段🙂")).toBe(true);
    }
    await output.screenshot({ path: info.outputPath("actual-html.png") });
    await output.close();
  });
