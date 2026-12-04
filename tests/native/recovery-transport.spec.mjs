/* global describe, it, window */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { browser } from "@wdio/globals";

describe("native recovery byte transport", () => {
  it("preserves raw bytes and rejects JSON without replacing the existing recovery file", async () => {
    await browser.switchToWindow("main");
    const bytes = Uint8Array.from({ length: 256 * 1024 }, (_, i) => i % 256);
    const expectedSha256 = createHash("sha256").update(bytes).digest("hex");
    const run = process.env.MDEDITOR_NATIVE_RUN_DIR;
    const recoveryPath = path.join(run, "app-data", "recovery", "active.json");
    try {
      const result = await browser.executeAsync((done) => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        const bytes = Uint8Array.from(
          { length: 256 * 1024 },
          (_, i) => i % 256,
        );
        void (async () => {
          await invoke("save_recovery_snapshot", bytes);
          let rejected = false;
          try {
            await invoke("save_recovery_snapshot", { bytes: "e30=" });
          } catch {
            rejected = true;
          }
          done({ rejected });
        })().catch((error) => done({ error: String(error) }));
      });
      assert.equal(result.error, undefined, result.error);
      assert.equal(result.rejected, true);
      const saved = await readFile(recoveryPath);
      assert.deepEqual(saved, Buffer.from(bytes));
      await writeFile(
        path.join(run, "recovery-transport-proof.json"),
        JSON.stringify(
          {
            bytes: saved.length,
            sha256: expectedSha256,
            rejectedJsonPreservedFile: true,
          },
          null,
          2,
        ),
      );
    } finally {
      const cleared = await browser.executeAsync((done) => {
        void window.__TAURI_INTERNALS__.invoke("clear_recovery_snapshot").then(
          () => done(null),
          (error) => done({ error: String(error) }),
        );
      });
      assert.equal(cleared, null);
      await assert.rejects(readFile(recoveryPath), { code: "ENOENT" });
    }
  });
});
