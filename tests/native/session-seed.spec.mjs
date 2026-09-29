/* global describe, it, document, KeyboardEvent */
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";
import { Key } from "webdriverio";
import { nativeFixturePath, nativeWorkspaceRoot } from "./fixtures.mjs";
import {
  isolatedSessionPath,
  readSessionRecord,
  sessionSource,
} from "./session-fixture.mjs";

describe("native saved session seed", () => {
  it("records authorized tabs, renamed path, folder, caret and distant reading position", async () => {
    const run = process.env.MDEDITOR_NATIVE_RUN_DIR;
    await writeFile(
      isolatedSessionPath(
        run,
        path.join(nativeWorkspaceRoot(run), "可访问性.md"),
      ),
      sessionSource,
    );
    await browser.switchToWindow("main");
    await $("details.file-menu > summary").waitForDisplayed();
    await $("details.file-menu > summary").click();
    await browser.execute((file) => {
      const select = document.querySelector('[aria-label="最近文件"]');
      select.value = file;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }, nativeFixturePath(run));
    await browser.waitUntil(async () =>
      (await $(".document-state").getAttribute("title"))?.includes(
        "字节保真.md",
      ),
    );
    await $("details.file-menu > summary").click();
    await $('//button[normalize-space(.)="打开文件夹"]').click();
    await $(".workspace-files").waitForDisplayed();
    await $(".workspace-files")
      .$(
        './/button[contains(@class,"workspace-file-open") and normalize-space(.)="可访问性.md"]',
      )
      .click();
    await browser.waitUntil(async () =>
      (await $(".document-state").getAttribute("title"))?.endsWith(
        "可访问性.md",
      ),
    );
    await $('//button[normalize-space(.)="源码"]').click();
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"]',
    );
    await editor.waitForDisplayed();
    // Use the real search flow: the embedded WebView driver does not deliver
    // Ctrl+End consistently to CodeMirror on Windows.
    await $('//button[normalize-space(.)="查找 / 替换"]').click();
    await $('[aria-label="查找"]').setValue(sessionSource.split("\n").at(-1));
    await $('//button[normalize-space(.)="下一个"]').click();
    await browser.keys(Key.Escape);
    // Match the established native shortcut harness: WebView2's embedded
    // driver can omit legacy key codes required by CodeMirror navigation.
    await browser.execute((element) => {
      element.focus();
      const event = new KeyboardEvent("keydown", {
        key: "ArrowRight",
        code: "ArrowRight",
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperties(event, {
        keyCode: { value: 39 },
        which: { value: 39 },
      });
      element.dispatchEvent(event);
    }, editor);
    await browser.waitUntil(
      async () => {
        const record = await readSessionRecord(run);
        const active = record?.documents.find(
          ({ path: file }) => file === record.activePath,
        );
        return (
          active?.position.head === sessionSource.length &&
          active.position.anchor === active.position.head &&
          active.position.scrollLine > 80
        );
      },
      {
        timeout: 10000,
        timeoutMsg: "Search did not position the native source caret",
      },
    );
    // Native WebView key dispatch exercises the same global F2 handler.
    await browser.keys(Key.F2);
    const rename = await $("dialog.rename-document");
    await rename.waitForDisplayed();
    await rename.$("input").setValue("会话恢复.md");
    await $('//button[normalize-space(.)="重命名"]').click();
    await rename.waitForDisplayed({ reverse: true });
    await browser.waitUntil(
      async () => {
        const record = await readSessionRecord(run);
        const active = record?.documents.find(
          ({ path: file }) => file === record.activePath,
        );
        return (
          record?.documents.length === 2 &&
          record.workspaceRoot !== null &&
          record.editorMode === "source" &&
          active?.path.endsWith("会话恢复.md") &&
          active.position.head === sessionSource.length &&
          active.position.anchor === active.position.head &&
          active.position.scrollLine > 80
        );
      },
      {
        timeout: 10000,
        timeoutMsg: "Saved session did not retain source caret and scroll",
      },
    );
    const record = await readSessionRecord(run);
    assert.ok(!JSON.stringify(record).includes("重启后保留阅读位置"));
    await browser.saveScreenshot(path.join(run, "session-seed.png"));
  });
});
