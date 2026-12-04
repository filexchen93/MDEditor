/* global describe, it, document, window, KeyboardEvent, NodeFilter, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";
import { nativeWorkspaceRoot } from "../native/fixtures.mjs";

// Dedicated diagnostic: select this spec explicitly in the performance config.
// It uses public DOM selection and element text input, never editor/React internals.
const runDirectory = process.env.MDEDITOR_NATIVE_RUN_DIR;
const workspace = nativeWorkspaceRoot(runDirectory);
const reportPath = path.join(runDirectory, "typing-report.json");
const samplesPerMode = Number(
  process.env.MDEDITOR_NATIVE_PERF_TYPING_SAMPLES ?? 15,
);
assert.ok(
  Number.isInteger(samplesPerMode) &&
    samplesPerMode >= 1 &&
    samplesPerMode <= 100,
  "Typing samples per mode must be an integer from 1 through 100",
);

function percentile(values, fraction) {
  return [...values].sort((a, b) => a - b)[
    Math.ceil(values.length * fraction) - 1
  ];
}

async function prepareCaret() {
  const result = await browser.executeAsync((done) => {
    const content = document.querySelector(
      ".editor-document-host:not([hidden]) .cm-content",
    );
    if (!content || content.getAttribute("contenteditable") !== "true") {
      done({ error: "No editable active document" });
      return;
    }
    content.focus();
    content.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Home",
        code: "Home",
        keyCode: 36,
        which: 36,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (node.nodeValue?.startsWith("包含 ")) break;
        }
        if (!node) {
          done({ error: "The first corpus prose fragment is not visible" });
          return;
        }
        const line = node.parentElement.closest(".cm-line");
        window.getSelection().setBaseAndExtent(node, 2, node, 2);
        document.dispatchEvent(new window.Event("selectionchange"));
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() =>
            done({ originalLine: line.textContent }),
          ),
        );
      }),
    );
  });
  assert.equal(result.error, undefined, result.error);
  return result.originalLine;
}

async function armInputProbe(originalLine) {
  return browser.execute((expectedLine) => {
    const content = document.querySelector(
      ".editor-document-host:not([hidden]) .cm-content",
    );
    const revision = () =>
      Number(
        /修订\s*(\d+)/u.exec(
          document.querySelector(".statusbar")?.textContent ?? "",
        )?.[1],
      );
    const beforeRevision = revision();
    if (!content || !Number.isFinite(beforeRevision))
      throw new Error("Missing editor or revision");
    const probe = {
      phase: "armed",
      beforeRevision,
      originalLine: expectedLine,
      startedAt: null,
      revisionAt: null,
      keydownHandlingMs: null,
      inputEvents: 0,
      beforeInputEvents: 0,
      startEvent: null,
      result: null,
    };
    let timeout = 0;
    const cleanup = () => {
      content.removeEventListener("keydown", capture, true);
      content.removeEventListener("keydown", bubble);
      content.removeEventListener("input", input, true);
      content.removeEventListener("beforeinput", beforeInput, true);
      window.clearTimeout(timeout);
    };
    const input = (event) => {
      probe.inputEvents++;
      start(event);
    };
    const beforeInput = (event) => {
      probe.beforeInputEvents++;
      start(event);
    };
    const bubble = (event) => {
      if (event.key === "x" && probe.startedAt !== null)
        probe.keydownHandlingMs = window.performance.now() - probe.startedAt;
    };
    const check = () => {
      if (probe.phase !== "running") return;
      const changedLine = [...content.querySelectorAll(".cm-line")].find(
        (line) => line.textContent.startsWith("包含x "),
      );
      const currentRevision = revision();
      if (currentRevision > beforeRevision && probe.revisionAt === null)
        probe.revisionAt = window.performance.now();
      if (changedLine && probe.revisionAt !== null) {
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => {
            if (probe.phase !== "running") return;
            probe.result = {
              inputStartToObservedRevisionMs:
                probe.revisionAt - probe.startedAt,
              inputStartToPaintOpportunityMs:
                window.performance.now() - probe.startedAt,
              keydownHandlingMs: probe.keydownHandlingMs,
              inputEvents: probe.inputEvents,
              beforeInputEvents: probe.beforeInputEvents,
              startEvent: probe.startEvent,
              revision: currentRevision,
            };
            probe.phase = "complete";
            cleanup();
          }),
        );
      } else window.requestAnimationFrame(check);
    };
    const start = (event) => {
      if (probe.phase !== "armed") return;
      probe.startedAt = window.performance.now();
      probe.startEvent = event.type;
      probe.phase = "running";
      timeout = window.setTimeout(() => {
        probe.phase = "error";
        probe.failureReason =
          "Typing did not reach a visible line and revised application state";
        probe.failureSnapshot = {
          status: document.querySelector(".statusbar")?.textContent,
          lines: [...content.querySelectorAll(".cm-line")]
            .slice(0, 8)
            .map((line) => line.textContent),
          active: document.activeElement?.className,
          selection: window
            .getSelection()
            ?.focusNode?.parentElement?.closest(".cm-line")?.textContent,
        };
        cleanup();
      }, 10_000);
      window.requestAnimationFrame(check);
    };
    const capture = (event) => {
      if (event.key === "x" && !event.ctrlKey && !event.metaKey) start(event);
    };
    content.addEventListener("keydown", capture, true);
    content.addEventListener("keydown", bubble);
    content.addEventListener("input", input, true);
    content.addEventListener("beforeinput", beforeInput, true);
    window.__mdeditorTypingProbe = probe;
    return beforeRevision;
  }, originalLine);
}

async function undoSample(originalLine) {
  await browser.execute(() => {
    const content = document.querySelector(
      ".editor-document-host:not([hidden]) .cm-content",
    );
    content.focus();
    content.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "z",
        code: "KeyZ",
        keyCode: 90,
        which: 90,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await browser.waitUntil(
    () =>
      browser.execute((expected) => {
        const content = document.querySelector(
          ".editor-document-host:not([hidden]) .cm-content",
        );
        return [...content.querySelectorAll(".cm-line")].some(
          (line) => line.textContent === expected,
        );
      }, originalLine),
    { timeout: 10_000 },
  );
}

describe("Native application typing diagnostic", () => {
  it("measures public input through application revision and paint opportunity", async () => {
    const report = JSON.parse(
      await readFile(path.join(runDirectory, "manifest.json"), "utf8"),
    );
    report.diagnosticStatus = "incomplete";
    report.samplesPerMode = samplesPerMode;
    report.notes = [
      "WebDriver element text input and public DOM selection; not physical keyboard or OS IME evidence.",
      "Timing starts at the first observed keydown/beforeinput/input capture (recorded per sample), includes application revision, and ends after two further animation frames.",
      "A frame boundary is a paint opportunity, not a measured display scanout.",
      "Original corpus files are never saved or modified by this probe; each character is undone.",
      "Application recovery/statistics remain enabled. Scheduling and filesystem caches are uncontrolled.",
      "After timing, verify the restored source and latest revision in the real automatic recovery file.",
    ];
    report.typing = [];
    try {
      await browser.switchToWindow("main");
      await $(
        '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
      ).waitForExist({ timeout: 60_000 });
      for (const mode of ["源码", "混合"]) {
        await $(
          `//button[@role='radio' and normalize-space(.)='${mode}']`,
        ).click();
        const samples = [];
        for (let index = 0; index < samplesPerMode; index++) {
          const originalLine = await prepareCaret();
          await armInputProbe(originalLine);
          await $(".editor-document-host:not([hidden]) .cm-content").addValue(
            "x",
          );
          await browser.waitUntil(
            () =>
              browser.execute(() =>
                ["complete", "error"].includes(
                  window.__mdeditorTypingProbe?.phase,
                ),
              ),
            { timeout: 15_000 },
          );
          const probe = await browser.execute(
            () => window.__mdeditorTypingProbe,
          );
          if (probe.phase !== "complete") report.probeFailure = probe;
          assert.equal(probe.phase, "complete", probe.failureReason);
          samples.push(probe.result);
          await undoSample(originalLine);
        }
        const times = samples.map(
          (sample) => sample.inputStartToPaintOpportunityMs,
        );
        report.typing.push({
          mode,
          samples,
          p50Ms: percentile(times, 0.5),
          p95Ms: percentile(times, 0.95),
        });
        await writeFile(reportPath, JSON.stringify(report, null, 2));
      }
      // Read through the real public copy handler after measurements, not per key.
      const copiedHash = await browser.executeAsync((done) => {
        const content = document.querySelector(
          ".editor-document-host:not([hidden]) .cm-content",
        );
        content.focus();
        content.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "a",
            code: "KeyA",
            keyCode: 65,
            which: 65,
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        const clipboardData = new DataTransfer();
        content.dispatchEvent(
          new ClipboardEvent("copy", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
        const bytes = new TextEncoder().encode(
          clipboardData.getData("text/plain").replaceAll("\r\n", "\n"),
        );
        window.crypto.subtle.digest("SHA-256", bytes).then(
          (buffer) =>
            done(
              [...new Uint8Array(buffer)]
                .map((value) => value.toString(16).padStart(2, "0"))
                .join(""),
            ),
          (error) => done({ error: String(error) }),
        );
      });
      const corpus = report.corpora.find(
        (entry) => entry.name === "large-10MiB.md",
      );
      assert.equal(copiedHash, corpus.sha256);
      const disk = await readFile(path.join(workspace, corpus.name));
      assert.equal(disk.length, corpus.bytes);
      assert.equal(
        createHash("sha256").update(disk).digest("hex"),
        corpus.sha256,
      );
      report.sourceRestored = true;
      const expectedRevision = report.typing.at(-1).samples.at(-1).revision + 1;
      let recoveredDocument;
      await browser.waitUntil(
        async () => {
          let snapshot;
          try {
            snapshot = JSON.parse(
              await readFile(
                path.join(runDirectory, "app-data", "recovery", "active.json"),
                "utf8",
              ),
            );
          } catch (error) {
            if (error.code === "ENOENT") return false;
            throw error;
          }
          assert.equal(snapshot.version, 2);
          recoveredDocument = snapshot.documents.find(
            ({ session }) => session.id === snapshot.activeId,
          );
          return (
            recoveredDocument?.session.currentRevision === expectedRevision &&
            createHash("sha256")
              .update(recoveredDocument.text)
              .digest("hex") === corpus.sha256
          );
        },
        {
          timeout: 10_000,
          interval: 100,
          timeoutMsg:
            "Automatic recovery did not persist the latest exact source",
        },
      );
      report.recoveryVerified = {
        revision: recoveredDocument.session.currentRevision,
        sourceSha256: corpus.sha256,
        utf8Bytes: Buffer.byteLength(recoveredDocument.text),
      };
      report.diagnosticStatus = "complete";
    } catch (error) {
      report.error = String(error);
      throw error;
    } finally {
      await writeFile(reportPath, JSON.stringify(report, null, 2));
    }
  });
});
