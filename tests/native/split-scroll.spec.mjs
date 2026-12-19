/* global describe, it, document, window, KeyboardEvent, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";
import { Key } from "webdriverio";
import { markdown } from "../fixtures/figure-pagination.mjs";

const primaryModifier = process.platform === "darwin" ? Key.Command : Key.Ctrl;

async function source(editor) {
  await editor.click();
  await browser.execute((e) => e.focus(), editor);
  await browser.keys([primaryModifier, "a"]);
  return browser.execute((e) => {
    const data = new DataTransfer();
    e.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain").replaceAll("\r\n", "\n");
  }, editor);
}
async function metrics() {
  return browser.execute(() => {
    const s = document.querySelector(
      ".editor-document-host:not([hidden]) .cm-scroller",
    );
    const frame = document.querySelector('iframe[title="Markdown 实时预览"]');
    const doc = frame?.contentDocument,
      p = doc?.scrollingElement;
    if (!p) return null;
    const heading = doc.querySelector("h1")?.getBoundingClientRect();
    return {
      sourceTop: s.scrollTop,
      previewTop: p.scrollTop,
      maximum: p.scrollHeight - p.clientHeight,
      headingTop: heading?.top ?? -1,
      headingBottom: heading?.bottom ?? -1,
      lastBottom:
        doc.body.lastElementChild?.getBoundingClientRect().bottom ?? -1,
      previewHeight: frame.clientHeight,
    };
  });
}
async function navigate(editor, key) {
  await editor.click();
  await browser.execute((e) => e.focus(), editor);
  await browser.waitUntil(() =>
    browser.execute(
      (e) =>
        document.activeElement === e &&
        (!document.hasFocus() ||
          e.closest(".cm-editor").classList.contains("cm-focused")),
      editor,
    ),
  );
  // The embedded driver forwards WebDriver's private Home/End codes literally.
  // Exercise the native WebView's editor binding with complete DOM key events.
  await browser.execute(
    (e, key, mac) => {
      e.focus();
      const mapped = mac ? (key === "Home" ? "ArrowUp" : "ArrowDown") : key;
      const keyCode = mac
        ? key === "Home"
          ? 38
          : 40
        : key === "Home"
          ? 36
          : 35;
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, {
          key: mapped,
          code: mapped,
          ctrlKey: !mac,
          metaKey: mac,
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperties(event, {
          keyCode: { value: keyCode },
          which: { value: keyCode },
        });
        e.dispatchEvent(event);
      }
    },
    editor,
    key,
    process.platform === "darwin",
  );
  await browser.executeAsync((done) => {
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    );
  });
}

describe("Split preview document boundaries", () => {
  it("keeps native Home End and manual preview scrolling aligned without source or history changes", async () => {
    await browser.switchToWindow("main");
    await $('//button[@role="radio" and normalize-space(.)="源码"]').click();
    const editor = await $(
      '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
    );
    await browser.execute((e) => {
      window.splitScrollKeys = [];
      e.addEventListener("keydown", (event) => {
        window.splitScrollKeys.push({
          key: event.key,
          code: event.code,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          trusted: event.isTrusted,
        });
      });
    }, editor);
    const previous = await source(editor);
    await browser.execute(
      (e, text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        e.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      editor,
      markdown,
    );
    await navigate(editor, "Home");
    await browser.waitUntil(() =>
      browser.execute((e) => e.closest(".cm-scroller").scrollTop <= 49, editor),
    );
    await $('//button[@role="radio" and normalize-space(.)="双栏"]').click();
    await browser.waitUntil(async () => (await metrics()) !== null);
    const control = await $(
      '//section[@aria-label="文档预览"]//label[contains(normalize-space(.),"同步滚动")]//input[@type="checkbox"]',
    );
    const original = await control.isSelected();
    if (!original) await control.click();
    const proof = [];
    const run = process.env.MDEDITOR_NATIVE_RUN_DIR;
    try {
      await browser.waitUntil(async () => {
        const m = await metrics();
        return (
          m &&
          m.previewTop === 0 &&
          m.headingTop >= 0 &&
          m.headingBottom <= m.previewHeight
        );
      });
      proof.push({ step: "start", ...(await metrics()) });
      await browser.saveScreenshot(path.join(run, "split-scroll-home.png"));
      await navigate(editor, "End");
      await browser.waitUntil(async () => {
        const m = await metrics();
        return (
          m &&
          Math.abs(m.previewTop - m.maximum) <= 1 &&
          m.lastBottom > 0 &&
          m.lastBottom <= m.previewHeight + 1
        );
      });
      proof.push({ step: "end", ...(await metrics()) });
      await browser.saveScreenshot(path.join(run, "split-scroll-end.png"));
      await navigate(editor, "Home");
      await browser.waitUntil(async () => (await metrics())?.previewTop === 0);
      proof.push({ step: "home", ...(await metrics()) });
      await browser.execute(() => {
        const p = document.querySelector('iframe[title="Markdown 实时预览"]')
          .contentDocument.scrollingElement;
        p.scrollTop = p.scrollHeight;
      });
      await browser.waitUntil(async () => (await metrics())?.sourceTop > 700);
      proof.push({ step: "preview-end", ...(await metrics()) });
      await control.click();
      await navigate(editor, "Home");
      const independent = await metrics();
      assert.ok(Math.abs(independent.previewTop - independent.maximum) <= 1);
      await control.click();
      await browser.waitUntil(async () => (await metrics())?.previewTop === 0);
      assert.equal(await source(editor), markdown);
      await browser.keys([primaryModifier, "z"]);
      assert.equal(await source(editor), previous);
      await browser.keys([primaryModifier, Key.Shift, "z"]);
      assert.equal(await source(editor), markdown);
      await writeFile(path.join(run, "split-scroll-source.md.txt"), markdown);
      await writeFile(
        path.join(run, "split-scroll-proof.json"),
        JSON.stringify(
          {
            sourcePreserved: true,
            historyPreserved: true,
            navigationInput:
              "DOM KeyboardEvent in the native WebView; physical keyboard unverified",
            proof,
            independent,
            keys: await browser.execute(() => window.splitScrollKeys),
          },
          null,
          2,
        ) + "\n",
      );
    } catch (error) {
      await browser.saveScreenshot(path.join(run, "split-scroll-failure.png"));
      await writeFile(
        path.join(run, "split-scroll-failure.json"),
        JSON.stringify(
          {
            metrics: await metrics(),
            proof,
            error: String(error),
            keys: await browser.execute(() => window.splitScrollKeys),
          },
          null,
          2,
        ) + "\n",
      );
      throw error;
    } finally {
      if ((await control.isSelected()) !== original) await control.click();
      await $('//button[@role="radio" and normalize-space(.)="源码"]').click();
    }
  });
});
