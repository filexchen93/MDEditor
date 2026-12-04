/* global describe, it, window, document, KeyboardEvent */

import assert from "node:assert/strict";
import { browser, $ } from "@wdio/globals";
import { restartRecoverySource } from "./restart-fixture.mjs";

async function recoveryText() {
  return browser.executeAsync((done) => {
    void window.__TAURI_INTERNALS__
      .invoke("load_recovery_snapshot")
      .then((bytes) => {
        if (bytes === null) {
          done(null);
          return;
        }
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
      });
  });
}

describe("native process-restart recovery seed", () => {
  it("persists the exact latest source before the first process exits", async () => {
    await browser.switchToWindow("main");
    const editor = await $(
      '[role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await editor.waitForDisplayed();
    await $('//button[normalize-space(.)="源码"]').click();
    await browser.waitUntil(async () =>
      browser.execute(
        (element) =>
          document.querySelector('[role="radio"][aria-checked="true"]')
            ?.textContent === "源码" &&
          !element.closest(".cm-editor")?.classList.contains("cm-md-hybrid"),
        editor,
      ),
    );
    await browser.execute(
      (element, useMeta) => {
        element.focus();
        for (const type of ["keydown", "keyup"]) {
          const event = new KeyboardEvent(type, {
            key: "a",
            code: "KeyA",
            bubbles: true,
            cancelable: true,
            ctrlKey: !useMeta,
            metaKey: useMeta,
          });
          Object.defineProperties(event, {
            keyCode: { value: 65 },
            which: { value: 65 },
          });
          element.dispatchEvent(event);
        }
      },
      editor,
      process.platform === "darwin",
    );
    await editor.addValue(restartRecoverySource);
    await browser.waitUntil(
      async () => (await recoveryText()) === restartRecoverySource,
      {
        timeout: 5_000,
        interval: 100,
        timeoutMsg: "The first process did not persist its latest exact source",
      },
    );
    assert.equal(await recoveryText(), restartRecoverySource);
  });
});
