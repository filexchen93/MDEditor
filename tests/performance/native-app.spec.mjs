/* global describe, it, document, window */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { browser, $ } from "@wdio/globals";
import { nativeWorkspaceRoot } from "../native/fixtures.mjs";

const runDirectory = process.env.MDEDITOR_NATIVE_RUN_DIR;
const workspace = nativeWorkspaceRoot(runDirectory);
const largePath = path.join(workspace, "large-10MiB.md");
const memoryScript = path.resolve("tests/performance/process-memory.ps1");
const appBinary = path.resolve(
  process.env.MDEDITOR_NATIVE_PERF_BINARY ??
    "apps/desktop/src-tauri/target/debug/mdeditor.exe",
);
const runFile = promisify(execFile);
const reportPath = path.join(runDirectory, "report.json");
let report;

function comparablePath(value) {
  return value?.replace(/^\\\\\?\\/u, "");
}

async function saveReport() {
  await writeFile(reportPath, JSON.stringify(report, null, 2));
}

async function processMemory() {
  const { stdout } = await runFile(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      memoryScript,
      "-AppBinaryPath",
      appBinary,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 30_000 },
  );
  return JSON.parse(stdout.trim());
}

async function surfaceSnapshot() {
  return browser.execute(() => {
    const navigation = window.performance.getEntriesByType("navigation")[0];
    return {
      observedAtUnixMs: Date.now(),
      navigationDomReadyMs: navigation?.domContentLoadedEventEnd ?? null,
      path: document.querySelector(".document-state")?.getAttribute("title"),
      tabs: document.querySelectorAll('.document-tabs [role="tab"]').length,
      editorHosts: document.querySelectorAll(".editor-document-host").length,
      editorInstances: document.querySelectorAll(".cm-editor").length,
      visibleEditor: Boolean(
        document.querySelector(
          '.editor-document-host:not([hidden]) .cm-content[contenteditable="true"]',
        ),
      ),
    };
  });
}

async function activateDocument(kind, fileName) {
  const expectedPath = path.join(workspace, fileName);
  const result = await browser.executeAsync(
    (operation, name, expected, done) => {
      const selector =
        operation === "open"
          ? ".workspace-file-open"
          : '.document-tabs [role="tab"]';
      const title = operation === "open" ? name : expected;
      const normalize = (value) => value?.replace(/^\\\\\?\\/u, "");
      const button = [...document.querySelectorAll(selector)].find(
        (element) => normalize(element.getAttribute("title")) === title,
      );
      if (!button || button.disabled) {
        done({ error: `Missing or disabled document action: ${title}` });
        return;
      }
      const startedAt = window.performance.now();
      button.click();
      const check = () => {
        const current = document.querySelector(".document-state");
        const content = document.querySelector(
          ".editor-document-host:not([hidden]) .cm-content",
        );
        if (
          normalize(current?.getAttribute("title")) === expected &&
          content?.childElementCount > 0 &&
          !document.querySelector(
            '.document-tabs [role="tab"][aria-selected="true"]',
          )?.disabled
        ) {
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() =>
              done({ milliseconds: window.performance.now() - startedAt }),
            ),
          );
        } else if (window.performance.now() - startedAt > 45_000) {
          done({ error: `Document activation timed out: ${expected}` });
        } else window.setTimeout(check, 10);
      };
      check();
    },
    kind,
    fileName,
    expectedPath,
  );
  assert.equal(result.error, undefined, result.error);
  return result.milliseconds;
}

function percentile(values, quantile) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * quantile) - 1];
}

async function concurrentIoProbe() {
  const result = await browser.executeAsync(
    (root, targetPath, done) => {
      void (async () => {
        const api = window.__TAURI_INTERNALS__;
        const normalize = (value) => value?.replace(/^\\\\\?\\/u, "");
        const event = "workspace-search";
        const requestId = `native-performance-${Date.now()}`;
        const encoder = new window.TextEncoder();
        const opened = await Promise.all(
          ["save-a.md", "save-b.md"].map((relativePath) =>
            api.invoke("open_workspace_document", { root, relativePath }),
          ),
        );
        let searchResolve;
        let searchReject;
        const searchDone = new Promise((resolve, reject) => {
          searchResolve = resolve;
          searchReject = reject;
        });
        const search = { matches: 0, firstBatchMs: null };
        let startedAt = 0;
        const callback = api.transformCallback(({ payload }) => {
          if (payload.requestId !== requestId) return;
          if (payload.kind === "batch") {
            search.matches += payload.matches.length;
            search.firstBatchMs ??= window.performance.now() - startedAt;
          } else if (payload.kind === "complete") {
            searchResolve({
              ...search,
              truncated: payload.truncated,
              milliseconds: window.performance.now() - startedAt,
            });
          } else {
            searchReject(new Error(payload.message ?? payload.kind));
          }
        });
        const eventId = await api.invoke("plugin:event|listen", {
          event,
          target: { kind: "Any" },
          handler: callback,
        });
        const timeout = window.setTimeout(() => {
          searchReject(new Error("Concurrent search exceeded 45 seconds."));
          void api.invoke("cancel_workspace_search", { requestId });
        }, 45_000);
        try {
          const ioStartedAt = window.performance.now();
          startedAt = ioStartedAt;
          const submissionPaint = new Promise((resolve) => {
            window.requestAnimationFrame(() =>
              window.requestAnimationFrame(() =>
                resolve(window.performance.now() - ioStartedAt),
              ),
            );
          });
          const saveWork = opened.map(async (file, index) => {
            const saveStartedAt = window.performance.now();
            const prefix = `# save-${index} 中文🙂\n`;
            const text =
              prefix +
              "x".repeat(1024 * 1024 - encoder.encode(prefix).byteLength);
            const bytes = encoder.encode(text);
            const nativeEncoding = typeof bytes.toBase64 === "function";
            const chunks = [];
            if (!nativeEncoding) {
              for (let offset = 0; offset < bytes.length; offset += 24 * 1024) {
                chunks.push(
                  window.btoa(
                    String.fromCharCode(
                      ...bytes.subarray(offset, offset + 24 * 1024),
                    ),
                  ),
                );
              }
            }
            const encoded = nativeEncoding ? bytes.toBase64() : chunks.join("");
            const payloadReadyAt = window.performance.now();
            const savePromise = api.invoke("save_document", {
              request: {
                path: file.path,
                bytes: encoded,
                expectedFingerprint: file.diskFingerprint,
              },
            });
            const submittedAt = window.performance.now();
            const saved = await savePromise;
            return {
              path: saved.path,
              bytes: bytes.length,
              wireCharacters: encoded.length,
              wireEncoding: nativeEncoding ? "native-base64" : "chunked-base64",
              preparePayloadMs: payloadReadyAt - saveStartedAt,
              invokeSyncMs: submittedAt - payloadReadyAt,
              milliseconds: window.performance.now() - saveStartedAt,
            };
          });
          const startSearch = api.invoke("start_workspace_search", {
            root,
            requestId,
            query: "performance-needle-2026",
            options: {
              caseSensitive: true,
              wholeWord: false,
              regularExpression: false,
            },
          });
          const probeStartedAt = window.performance.now();
          const target = [
            ...document.querySelectorAll('.document-tabs [role="tab"]'),
          ].find(
            (button) => normalize(button.getAttribute("title")) === targetPath,
          );
          if (!target)
            throw new Error("The tab responsiveness probe is missing.");
          target.click();
          const tabPaint = new Promise((resolve) => {
            window.requestAnimationFrame(() =>
              window.requestAnimationFrame(() =>
                resolve(window.performance.now() - probeStartedAt),
              ),
            );
          });
          const [
            saves,
            ,
            searchResult,
            tabActivationDuringIoMs,
            submitToPaintMs,
          ] = await Promise.all([
            Promise.all(saveWork),
            startSearch,
            searchDone,
            tabPaint,
            submissionPaint,
          ]);
          if (
            normalize(
              document.querySelector(".document-state")?.getAttribute("title"),
            ) !== targetPath
          )
            throw new Error("The tab did not activate during concurrent I/O.");
          return {
            saves,
            search: searchResult,
            tabActivationDuringIoMs,
            submitToProbeMs: probeStartedAt - ioStartedAt,
            submitToPaintMs,
            totalMs: window.performance.now() - ioStartedAt,
          };
        } finally {
          window.clearTimeout(timeout);
          window.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener(
            event,
            eventId,
          );
          await api.invoke("plugin:event|unlisten", { event, eventId });
        }
      })().then(done, (error) => done({ error: String(error) }));
    },
    workspace,
    largePath,
  );
  assert.equal(result.error, undefined, result.error);
  assert.equal(result.search.matches, 1);
  for (const [index, save] of result.saves.entries()) {
    const prefix = `# save-${index} 中文🙂\n`;
    const expected =
      prefix + "x".repeat(1024 * 1024 - Buffer.byteLength(prefix));
    const actual = await readFile(save.path);
    assert.equal(actual.length, 1024 * 1024);
    assert.equal(actual.toString("utf8"), expected);
    save.sha256 = createHash("sha256").update(actual).digest("hex");
  }
  return result;
}

describe("Native application performance", () => {
  it("records real large-file startup, tab lifetime, memory and parallel I/O", async () => {
    report = JSON.parse(
      await readFile(path.join(runDirectory, "manifest.json"), "utf8"),
    );
    report.notes = [
      "Startup observation is an upper bound: WebDriver attaches after process launch.",
      "Fresh application and WebView profiles; OS filesystem caches are not cleared.",
      "Working-set sums can double-count shared pages; private bytes are separate.",
      "No forced garbage collection; memory is observed immediately and after ten idle seconds.",
      "Tab timings exclude WebDriver transport and include two animation frames.",
      "Parallel save/search uses the real authorized native bridge and isolated files.",
      "Byte payloads use the same compact Base64 transport as the application adapter.",
    ];
    report.measurements = {};
    try {
      await browser.setTimeout({ script: 60_000 });
      await browser.switchToWindow("main");
      await browser.waitUntil(
        async () => {
          const surface = await surfaceSnapshot();
          return (
            comparablePath(surface.path) === largePath && surface.visibleEditor
          );
        },
        { timeout: 60_000, interval: 100 },
      );
      const startup = await surfaceSnapshot();
      const baselineMemory = await processMemory();
      report.measurements.startup = {
        ...startup,
        processToObservedEditableUpperBoundMs:
          startup.observedAtUnixMs - baselineMemory.appStartedAtUnixMs,
        memory: baselineMemory,
      };
      await saveReport();
      await $("details.file-menu > summary").click();
      await $("//button[normalize-space(.)='打开文件夹']").click();
      await $(".workspace-files").waitForDisplayed();
      const openTimes = [];
      for (let index = 1; index <= 8; index += 1) {
        openTimes.push(await activateDocument("open", `tab-${index}.md`));
      }
      const opened = await surfaceSnapshot();
      assert.equal(opened.tabs, startup.tabs + 8);
      report.measurements.openTabs = {
        ...opened,
        individualOpenMs: openTimes,
        p95OpenMs: percentile(openTimes, 0.95),
        memory: await processMemory(),
      };
      await saveReport();
      const switches = [];
      for (let round = 0; round < 2; round += 1) {
        for (let index = 1; index <= 8; index += 1) {
          switches.push(await activateDocument("tab", `tab-${index}.md`));
        }
      }
      report.measurements.switchTabs = {
        samples: switches,
        p50Ms: percentile(switches, 0.5),
        p95Ms: percentile(switches, 0.95),
      };
      report.measurements.concurrentIo = await concurrentIoProbe();
      report.measurements.concurrentIo.memory = await processMemory();
      await saveReport();
      for (let index = 1; index <= 8; index += 1) {
        await $(`[aria-label="关闭 tab-${index}.md"]`).click();
      }
      const closed = await surfaceSnapshot();
      assert.equal(closed.tabs, startup.tabs);
      assert.equal(closed.editorInstances, startup.editorInstances);
      report.measurements.closedTabs = {
        ...closed,
        immediateMemory: await processMemory(),
      };
      await saveReport();
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      report.measurements.closedTabs.idleMemory = await processMemory();
      for (const corpus of report.corpora) {
        const disk = await readFile(path.join(workspace, corpus.name));
        assert.equal(disk.length, corpus.bytes);
        assert.equal(
          createHash("sha256").update(disk).digest("hex"),
          corpus.sha256,
        );
      }
      report.fixtureFilesUnchanged = true;
      await browser.saveScreenshot(path.join(runDirectory, "application.png"));
      report.completed = true;
    } catch (error) {
      report.completed = false;
      report.error = String(error);
      await browser.saveScreenshot(path.join(runDirectory, "failure.png"));
      throw error;
    } finally {
      await saveReport();
    }
  });
});
