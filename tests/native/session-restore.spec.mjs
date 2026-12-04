/* global describe, it, window */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";
import {
  readSessionRecord,
  sessionDiskAddition,
  sessionSource,
} from "./session-fixture.mjs";

describe("native saved session restore", () => {
  it("restores a fresh process from disk, skips missing files and retains native save authority", async () => {
    const run = process.env.MDEDITOR_NATIVE_RUN_DIR;
    await browser.switchToWindow("main");
    await $(".workspace-files").waitForDisplayed();
    await browser.waitUntil(async () =>
      (
        await $(
          '[role="tablist"][aria-label="文档标签页"] [role="tab"][aria-selected="true"]',
        ).getText()
      ).includes("会话恢复.md"),
    );
    assert.equal(
      (
        await browser.$$(
          '[role="tablist"][aria-label="文档标签页"] [role="tab"]',
        )
      ).length,
      1,
    );
    assert.equal(
      await $('//button[normalize-space(.)="源码"]').getAttribute(
        "aria-checked",
      ),
      "true",
    );
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"]',
    );
    await editor.waitForDisplayed();
    await browser.waitUntil(
      async () => {
        const record = await readSessionRecord(run);
        const position = record?.documents[0]?.position;
        return (
          record?.documents.length === 1 &&
          position.head === sessionSource.length &&
          position.anchor === position.head &&
          position.scrollLine > 80
        );
      },
      {
        timeout: 10000,
        timeoutMsg: "New process lost the restored caret or scroll",
      },
    );
    await editor.addValue("X");
    const expected = `${sessionSource}X${sessionDiskAddition}`;
    await browser.waitUntil(
      async () =>
        (await browser.executeAsync((done) => {
          void window.__TAURI_INTERNALS__
            .invoke("load_recovery_snapshot")
            .then((bytes) => {
              if (bytes === null) return done(null);
              const snapshot = JSON.parse(
                new TextDecoder().decode(
                  Uint8Array.from(window.atob(bytes), (character) =>
                    character.charCodeAt(0),
                  ),
                ),
              );
              done(
                snapshot.documents.find(
                  ({ session }) => session.id === snapshot.activeId,
                )?.text ?? null,
              );
            })
            .catch(() => done(null));
        })) === expected,
    );
    await $('//button[normalize-space(.)="保存"]').click();
    const file = await $(".document-state").getAttribute("title");
    await browser.waitUntil(
      async () => (await readFile(file, "utf8")) === expected,
    );
    assert.equal(await readFile(file, "utf8"), expected);
    await browser.saveScreenshot(path.join(run, "session-restored.png"));
  });
});
