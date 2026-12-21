/* global afterEach, describe, document, it, KeyboardEvent, MutationObserver, window, ClipboardEvent, DataTransfer, CompositionEvent, InputEvent */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
/* global MouseEvent, NodeFilter */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import axe from "axe-core";
import { browser, $, $$ } from "@wdio/globals";
import { Key } from "webdriverio";
import { readDocxParts, readDocxFootnotes } from "./docx-parts.mjs";
import { crossContainerScenes } from "../fixtures/cross-container-selection.mjs";
import { nestedCaretJoinScenes } from "../fixtures/nested-caret-join.mjs";
import {
  indentedCodeFixture,
  indentedCodeLayouts,
} from "../fixtures/indented-code.mjs";
import {
  encodeNativeFixture,
  nativeFileSource,
  nativeFixturePath,
  nativeImagePath,
  nativeWorkspaceNextPath,
  nativeWorkspaceNextSource,
  nativeWorkspaceGuideSource,
  nativeWorkspaceRoot,
} from "./fixtures.mjs";

const primaryModifier = process.platform === "darwin" ? Key.Command : Key.Ctrl;

function exactButton(label) {
  const q = JSON.stringify(label);
  return $(
    `//button[normalize-space(.)=${q} or normalize-space(./span[1])=${q}]`,
  );
}

async function expectNativeClipboard(expected) {
  await browser.waitUntil(
    async () => {
      if (process.platform === "darwin") {
        try {
          return (
            execFileSync("pbpaste", [], {
              encoding: "utf8",
              timeout: 10_000,
              stdio: ["ignore", "pipe", "pipe"],
            }) === expected
          );
        } catch {
          return false;
        }
      }
      if (process.platform !== "win32")
        return browser.executeAsync((text, done) => {
          void navigator.clipboard.readText().then(
            (actual) => done(actual === text),
            () => done(false),
          );
        }, expected);
      try {
        return (
          execFileSync(
            "powershell.exe",
            [
              "-NoProfile",
              "-NonInteractive",
              "-File",
              path.join(import.meta.dirname, "assert-clipboard.ps1"),
              "-ExpectedBase64",
              Buffer.from(expected, "utf8").toString("base64"),
            ],
            {
              encoding: "utf8",
              windowsHide: true,
              timeout: 10_000,
              stdio: ["ignore", "pipe", "pipe"],
            },
          ).trim() === "MATCH"
        );
      } catch {
        return false;
      }
    },
    {
      timeout: 10_000,
      interval: 100,
      timeoutMsg: "OS clipboard did not match the synthetic copy fixture",
    },
  );
}

async function openFileMenu() {
  await $("details.file-menu > summary").click();
}

async function dispatchEditorShortcut(editor, key, shiftKey = false) {
  await editor.click();
  await browser.execute((element) => element.focus(), editor);
  await browser.waitUntil(() =>
    browser.execute(
      (element) =>
        element.isConnected &&
        document.activeElement === element &&
        (!document.hasFocus() ||
          element.closest(".cm-editor")?.classList.contains("cm-focused")),
      editor,
    ),
  );
  await browser.executeAsync((done) => {
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    );
  });
  await browser.execute(
    (element, shortcutKey, useMetaKey, useShiftKey) => {
      element.focus();
      const options = {
        key: useShiftKey ? shortcutKey.toUpperCase() : shortcutKey,
        code:
          shortcutKey.length === 1
            ? `Key${shortcutKey.toUpperCase()}`
            : shortcutKey,
        bubbles: true,
        cancelable: true,
        ctrlKey: !useMetaKey,
        metaKey: useMetaKey,
        shiftKey: useShiftKey,
      };
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, options);
        Object.defineProperties(event, {
          keyCode: {
            value:
              shortcutKey === "End"
                ? 35
                : shortcutKey === "Home"
                  ? 36
                  : shortcutKey.toUpperCase().charCodeAt(0),
          },
          which: {
            value:
              shortcutKey === "End"
                ? 35
                : shortcutKey === "Home"
                  ? 36
                  : shortcutKey.toUpperCase().charCodeAt(0),
          },
        });
        element.dispatchEvent(event);
      }
    },
    editor,
    key,
    process.platform === "darwin",
    shiftKey,
  );
  // Let React commit the matching revision and active-editor references before
  // a following native click reads them.
  await browser.executeAsync((done) => {
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    );
  });
}

// Embedded driver 1.3.0 dispatches special keys without modifier fields.
// Send Enter chords to the actual WebView handler, preserving its selection.
async function dispatchEnterChord(
  element,
  { shift = false, primary = false } = {},
) {
  await browser.execute(
    (target, shiftKey, primaryKey, useMetaKey) => {
      target.focus();
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, {
          key: "Enter",
          code: "Enter",
          bubbles: true,
          cancelable: true,
          shiftKey,
          ctrlKey: primaryKey && !useMetaKey,
          metaKey: primaryKey && useMetaKey,
        });
        Object.defineProperties(event, {
          keyCode: { value: 13 },
          which: { value: 13 },
        });
        target.dispatchEvent(event);
      }
    },
    element,
    shift,
    primary,
    process.platform === "darwin",
  );
  await browser.executeAsync((done) => {
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    );
  });
}

async function dispatchClipboardPaste(editor, plain, html = "") {
  return browser.execute(
    (element, plainText, richHtml) => {
      element.focus();
      const data = new DataTransfer();
      data.setData("text/plain", plainText);
      if (richHtml) data.setData("text/html", richHtml);
      const event = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      });
      element.dispatchEvent(event);
      return {
        prevented: event.defaultPrevented,
        active: document.activeElement?.className,
        hybrid: element
          .closest(".cm-editor")
          ?.classList.contains("cm-md-hybrid"),
      };
    },
    editor,
    plain,
    html,
  );
}

async function selectEditorRange(editor, from, to, backward = false) {
  const source = await readEditorSource(editor);
  const travel = [...source.slice(0, backward ? to : from)].length;
  const selectedCharacters = [...source.slice(from, to)].length;
  const statisticCharacters = [
    ...source.slice(from, to).normalize("NFC"),
  ].filter((character) => character !== "\r" && character !== "\n").length;
  const navigation = await browser.execute(
    (element, steps, width, reverse, useMeta) => {
      element.focus();
      const results = [];
      const send = (key, keyCode, primary = false, shift = false) => {
        for (const type of ["keydown", "keyup"]) {
          const event = new KeyboardEvent(type, {
            key,
            code: key,
            bubbles: true,
            cancelable: true,
            ctrlKey: primary && !useMeta,
            metaKey: primary && useMeta,
            shiftKey: shift,
          });
          Object.defineProperties(event, {
            keyCode: { value: keyCode },
            which: { value: keyCode },
          });
          const unhandled = element.dispatchEvent(event);
          if (type === "keydown")
            results.push({ key, primary, shift, unhandled });
        }
      };
      if (useMeta) send("ArrowUp", 38, true);
      else send("Home", 36, true);
      for (let id = 0; id < steps; id++) send("ArrowRight", 39);
      for (let id = 0; id < width; id++)
        send(
          reverse ? "ArrowLeft" : "ArrowRight",
          reverse ? 37 : 39,
          false,
          true,
        );
      const data = new DataTransfer();
      element.dispatchEvent(
        new ClipboardEvent("copy", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
      return {
        sourceSelection: data.getData("text/plain"),
        domSelection: window.getSelection()?.toString(),
        editorClass: element.closest(".cm-editor")?.className,
        focused: document.hasFocus(),
        active: document.activeElement?.className,
        results,
      };
    },
    editor,
    travel,
    selectedCharacters,
    backward,
    process.platform === "darwin",
  );
  await browser.executeAsync((done) =>
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    ),
  );
  await writeFile(
    path.join(
      process.env.MDEDITOR_NATIVE_RUN_DIR,
      `selection-range-proof-${from}-${to}.json`,
    ),
    JSON.stringify(
      {
        navigation,
        statistics: await $(".selection-statistics").getAttribute("aria-label"),
      },
      null,
      2,
    ),
  );
  assert.equal(navigation.sourceSelection, source.slice(from, to));
  assert.equal(navigation.editorClass.includes("cm-md-hybrid"), false);
  await browser.waitUntil(async () =>
    (await $(".selection-statistics").getAttribute("aria-label")).includes(
      `，${statisticCharacters} 字符，`,
    ),
  );
}
async function moveCaretToEnd(editor) {
  await browser.execute(
    (element, useMeta) => {
      element.focus();
      const key = useMeta ? "ArrowDown" : "End";
      const keyCode = useMeta ? 40 : 35;
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, {
          key,
          code: key,
          bubbles: true,
          cancelable: true,
          ctrlKey: !useMeta,
          metaKey: useMeta,
        });
        Object.defineProperties(event, {
          keyCode: { value: keyCode },
          which: { value: keyCode },
        });
        element.dispatchEvent(event);
      }
    },
    editor,
    process.platform === "darwin",
  );
  await browser.executeAsync((done) =>
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    ),
  );
}

async function waitForSource(editor, expected) {
  try {
    await browser.waitUntil(
      async () => (await readEditorSource(editor)) === expected,
      { timeout: 10_000, interval: 100 },
    );
  } catch {
    throw new Error(
      `Editor source did not become ${JSON.stringify(expected)}; received ${JSON.stringify(await readEditorSource(editor))}`,
    );
  }
}

// Add a lane through the real Source-mode pointer handler. The embedded driver
// drops modifiers, so send complete mouse events using rendered coordinates.
// This never reads or writes CodeMirror's EditorState.
async function addEditorRange(editor, from, to, expected, name) {
  const gesture = await browser.execute(
    (element, anchor, head, useMeta) => {
      const point = (offset) => {
        let remaining = offset;
        for (const line of element.querySelectorAll(".cm-line")) {
          if (remaining > line.textContent.length) {
            remaining -= line.textContent.length + 1;
            continue;
          }
          const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (remaining > node.textContent.length) {
              remaining -= node.textContent.length;
              continue;
            }
            const range = document.createRange();
            range.setStart(node, remaining);
            range.collapse(true);
            const rect = range.getBoundingClientRect();
            return { x: rect.left + 0.1, y: rect.top + rect.height / 2 };
          }
        }
        throw new Error(`No rendered Source coordinate at ${offset}`);
      };
      element.focus();
      const a = point(anchor),
        b = point(head);
      const send = (target, type, at, buttons) =>
        target.dispatchEvent(
          new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            view: window,
            button: 0,
            buttons,
            detail: 1,
            clientX: at.x,
            clientY: at.y,
            ctrlKey: !useMeta,
            metaKey: useMeta,
          }),
        );
      const down = send(document.elementFromPoint(a.x, a.y), "mousedown", a, 1);
      send(document, "mousemove", b, 1);
      send(document, "mouseup", b, 0);
      send(document.elementFromPoint(b.x, b.y), "click", b, 0);
      return {
        anchor,
        head,
        a,
        b,
        down,
        editorClass: element.closest(".cm-editor").className,
      };
    },
    editor,
    from,
    to,
    process.platform === "darwin",
  );
  await browser.executeAsync((done) =>
    window.requestAnimationFrame(() => window.requestAnimationFrame(done)),
  );
  const proof = await copyEditorClipboard(editor, "copy");
  await writeFile(
    path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, name),
    JSON.stringify({ gesture, proof }, null, 2),
  );
  assert.equal(gesture.editorClass.includes("cm-md-hybrid"), false);
  assert.equal(proof.plain, expected);
}

async function confirmHybridSelection(editor, expected, name, caret = false) {
  await browser.waitUntil(() =>
    browser.execute(
      (element) =>
        document.querySelector('[role="radio"][aria-checked="true"]')
          ?.textContent === "混合" &&
        element.closest(".cm-editor")?.classList.contains("cm-md-hybrid"),
      editor,
    ),
  );
  await browser.execute((element) => element.focus(), editor);
  await browser.waitUntil(() =>
    browser.execute(
      (element) =>
        element.isConnected &&
        document.activeElement === element &&
        (!document.hasFocus() ||
          element.closest(".cm-editor")?.classList.contains("cm-focused")),
      editor,
    ),
  );
  await browser.executeAsync((done) => {
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    );
  });
  let proof;
  let selectionError;
  try {
    await browser.waitUntil(async () => {
      proof = await browser.execute((element) => {
        element.focus();
        const data = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          }),
        );
        return {
          sourceSelection: data.getData("text/plain"),
          domSelection: window.getSelection()?.toString(),
          domCollapsed: window.getSelection()?.isCollapsed,
          focused: document.hasFocus(),
          active: document.activeElement?.className,
          editorClass: element.closest(".cm-editor")?.className,
        };
      }, editor);
      return (
        proof.sourceSelection === expected &&
        (!caret ||
          (proof.domCollapsed &&
            !(await $(".selection-statistics").isExisting())))
      );
    });
  } catch (error) {
    selectionError = error;
  }
  await writeFile(
    path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, name),
    JSON.stringify(
      { ...proof, clipboardMode: caret ? "linewise" : "selection" },
      null,
      2,
    ),
  );
  if (selectionError) throw selectionError;
  assert.equal(proof.sourceSelection, expected);
}

async function readEditorSource(editor) {
  return browser.execute((element) => {
    const content = element.classList.contains("cm-content")
      ? element
      : element.querySelector(".cm-content");
    const rows = content === null ? [] : [...content.children];
    return rows
      .map((row) => {
        const block = row.querySelector("[data-md-source-block]");
        if (block !== null) return block.dataset.mdSourceBlock ?? "";
        if (row.querySelector("[data-md-source-continuation]") !== null) {
          return null;
        }
        if (!row.classList.contains("cm-line")) return null;

        const sourceLine = row.cloneNode(true);
        sourceLine
          .querySelectorAll("[data-md-task-checkbox]")
          .forEach((checkbox) => {
            checkbox.replaceWith(
              document.createTextNode(checkbox.checked ? "[x]" : "[ ]"),
            );
          });
        sourceLine.querySelectorAll("[data-md-source-mark]").forEach((mark) => {
          mark.textContent = mark.dataset.mdSourceMark ?? "";
        });
        sourceLine
          .querySelectorAll("[data-md-source-inline]")
          .forEach((preview) => {
            preview.textContent = preview.dataset.mdSourceInline ?? "";
          });
        sourceLine
          .querySelectorAll(
            ".cm-placeholder, .cm-widgetBuffer, .cm-md-image-widget:not([data-md-source-inline]), .cm-md-complex-widget:not([data-md-source-inline])",
          )
          .forEach((widget) => widget.remove());
        return sourceLine.textContent ?? "";
      })
      .filter((row) => row !== null)
      .join("\n");
  }, editor);
}

async function copyEditorClipboard(editor, type = "copy") {
  return browser.execute(
    (element, eventType) => {
      element.focus();
      const data = new DataTransfer();
      const event = new ClipboardEvent(eventType, {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      });
      element.dispatchEvent(event);
      return {
        plain: data.getData("text/plain"),
        markdown: data.getData("application/x-mdeditor-markdown"),
        html: data.getData("text/html"),
        prevented: event.defaultPrevented,
      };
    },
    editor,
    type,
  );
}

async function replaceEditorSource(editor, source) {
  await editor.waitForDisplayed();
  const previousMode = await $('[role="radio"][aria-checked="true"]').getText();
  await exactButton("源码").then((button) => button.click());
  await browser.waitUntil(async () =>
    browser.execute(
      (element) =>
        document.querySelector('[role="radio"][aria-checked="true"]')
          ?.textContent === "源码" &&
        !element.closest(".cm-editor")?.classList.contains("cm-md-hybrid"),
      editor,
    ),
  );
  await browser.waitUntil(
    async () => (await editor.getAttribute("contenteditable")) === "true",
  );
  // Route selection through the editor binding; the embedded native driver's
  // Ctrl+A occasionally leaves a caret after a search result activates a tab.
  const previousSource = await readEditorSource(editor);
  await dispatchEditorShortcut(editor, "a");
  await browser.waitUntil(
    async () => (await copyEditorClipboard(editor)).plain === previousSource,
  );
  // Element Send Keys preserves supplementary Unicode characters such as emoji.
  await editor.addValue(source);
  await waitForSource(editor, source);
  if (previousMode !== "源码") {
    await exactButton(previousMode).then((button) => button.click());
    await browser.waitUntil(async () =>
      browser.execute(
        (element, mode) =>
          document.querySelector('[role="radio"][aria-checked="true"]')
            ?.textContent === mode &&
          Boolean(
            element.closest(".cm-editor")?.classList.contains("cm-md-hybrid"),
          ) ===
            (mode === "混合"),
        editor,
        previousMode,
      ),
    );
  }
  await browser.execute((element) => element.focus(), editor);
  await browser.executeAsync((done) => {
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    );
  });
}

async function readRecoverySnapshot() {
  return browser.executeAsync((done) => {
    const invoke = window.__TAURI_INTERNALS__?.invoke;
    if (invoke === undefined) {
      done(null);
      return;
    }
    void invoke("load_recovery_snapshot")
      .then((bytes) => {
        done(
          bytes === null
            ? null
            : JSON.parse(
                new TextDecoder().decode(
                  Uint8Array.from(window.atob(bytes), (character) =>
                    character.charCodeAt(0),
                  ),
                ),
              ),
        );
      })
      .catch(() => done(null));
  });
}

async function waitForRecoverySource(expected) {
  await browser.waitUntil(
    async () => {
      const snapshot = await readRecoverySnapshot();
      return (
        snapshot?.documents.find(
          ({ session }) => session.id === snapshot.activeId,
        )?.text === expected
      );
    },
    {
      timeout: 5_000,
      interval: 100,
      timeoutMsg:
        "The native recovery snapshot did not contain the exact source",
    },
  );
}

async function expectNativeAccessible(surface) {
  await browser.execute(axe.source);
  const violations = await browser.executeAsync((done) => {
    void window.axe
      .run(document)
      .then((results) => {
        done(
          results.violations.map(({ id, impact, nodes }) => ({
            id,
            impact,
            targets: nodes.map(({ target }) => target.join(" ")),
          })),
        );
      })
      .catch((error) => done([{ id: String(error), targets: [] }]));
  });
  assert.deepEqual(violations, [], `${surface} has accessibility violations`);
}

describe("Native Tauri workflows", () => {
  afterEach(async function () {
    if (this.currentTest?.state !== "failed") return;
    const directory = process.env.MDEDITOR_NATIVE_RUN_DIR;
    await browser.saveScreenshot(path.join(directory, "failure.png"));
    await writeFile(
      path.join(directory, "failure.html"),
      await browser.getPageSource(),
    );
  });

  it("keeps the native writing layout within its window", async () => {
    await browser.switchToWindow("main");
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await editor.waitForDisplayed();
    const directory = process.env.MDEDITOR_NATIVE_RUN_DIR;
    await browser.saveScreenshot(path.join(directory, "layout-default.png"));

    await editor.click();
    await browser.keys([primaryModifier, "a"]);
    await editor.addValue("a".repeat(500));
    const measureLayout = () =>
      browser.execute(() => {
        const widthOf = (selector) => {
          const element = document.querySelector(selector);
          if (element === null) throw new Error(`Missing ${selector}`);
          return {
            client: element.clientWidth,
            scroll: element.scrollWidth,
          };
        };
        return {
          viewport: document.documentElement.clientWidth,
          mode: document.querySelector(".app-shell")?.dataset.editorMode,
          page: widthOf("html"),
          titlebar: widthOf(".titlebar"),
          toolbar: widthOf(".editor-toolbar"),
          editor: widthOf(".cm-scroller"),
        };
      });
    const measurements = await measureLayout();
    assert.equal(measurements.mode, "hybrid");
    assert.ok(measurements.viewport >= 360);
    for (const name of ["page", "titlebar", "toolbar", "editor"]) {
      const area = measurements[name];
      assert.ok(
        area.scroll <= area.client + 1,
        `${name} horizontally overflows in the native window: ${JSON.stringify(area)}`,
      );
    }
    await browser.saveScreenshot(
      path.join(directory, "layout-wrapped-line.png"),
    );

    if (process.platform === "win32") {
      const originalWindow = await browser.getWindowRect();
      const pixelRatio = await browser.execute(() => window.devicePixelRatio);
      try {
        await browser.setWindowRect(
          originalWindow.x,
          originalWindow.y,
          Math.round(360 * pixelRatio),
          Math.round(640 * pixelRatio),
        );
        await browser.waitUntil(
          async () =>
            (await browser.execute(
              () => document.documentElement.clientWidth,
            )) <= 600,
        );
        await browser.waitUntil(
          async () => {
            const layout = await measureLayout();
            return layout.editor.scroll <= layout.editor.client + 1;
          },
          {
            timeout: 5_000,
            interval: 100,
            timeoutMsg: "The native editor did not reflow after window resize",
          },
        );
        const narrow = await measureLayout();
        await writeFile(
          path.join(directory, "layout-narrow-measurements.json"),
          JSON.stringify(
            { requestedCssWidth: 360, pixelRatio, ...narrow },
            null,
            2,
          ),
        );
        assert.ok(
          narrow.viewport > 0 && narrow.viewport <= 600,
          `Unexpected native narrow viewport: ${narrow.viewport}px`,
        );
        for (const name of ["page", "titlebar", "toolbar", "editor"]) {
          const area = narrow[name];
          assert.ok(
            area.scroll <= area.client + 1,
            `${name} horizontally overflows at ${narrow.viewport}px: ${JSON.stringify(area)}`,
          );
        }
        await browser.saveScreenshot(path.join(directory, "layout-narrow.png"));
        await $("details.file-menu > summary").click();
        const filePanel = await browser.execute(() => {
          const panel = document.querySelector(".file-panel");
          if (panel === null) throw new Error("Missing file panel");
          const rect = panel.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            viewport: document.documentElement.clientWidth,
          };
        });
        assert.ok(
          filePanel.left >= -1 && filePanel.right <= filePanel.viewport + 1,
        );
        await browser.saveScreenshot(
          path.join(directory, "layout-narrow-file-menu.png"),
        );
        await $("details.file-menu > summary").click();
      } finally {
        await browser.setWindowRect(
          originalWindow.x,
          originalWindow.y,
          originalWindow.width,
          originalWindow.height,
        );
      }
    }
  });

  it("keeps a continuous editing flow recoverable in the real WebView", async () => {
    await browser.switchToWindow("main");
    // The embedded provider names the initial Tauri window by its label. An
    // explicit switch also tells the service that this single-window test does
    // not need its optional frontend-plugin-based focus recovery.
    await browser.switchToWindow("main");
    let editor = await $('[role="textbox"][aria-label="Markdown 源码编辑器"]');
    await editor.waitForDisplayed();

    const seededSource = [
      "# 原生验收",
      "",
      "草稿包含中文与 emoji 🙂。",
      "",
      "## 清单",
      "",
      "- [ ] 校验恢复稿",
      "- [x] 校验混合模式",
      "",
      "尾段",
    ].join("\n");
    await replaceEditorSource(editor, seededSource);

    const hybrid = await exactButton("混合");
    await hybrid.click();
    await browser.waitUntil(
      async () => (await hybrid.getAttribute("aria-checked")) === "true",
    );
    assert.match(await $(".cm-md-heading-1").getText(), /原生验收/u);

    const task = await $('[data-md-task-checkbox="true"]');
    await task.click();
    let expectedSource = seededSource.replace(
      "- [ ] 校验恢复稿",
      "- [x] 校验恢复稿",
    );
    await waitForSource(editor, expectedSource);

    await exactButton("查找 / 替换").then((button) => button.click());
    const find = await $('[aria-label="查找"]');
    const replace = await $('[aria-label="替换"]');
    await find.setValue("草稿");
    await $('[aria-label="显示替换"]').click();
    await replace.setValue("终稿");
    await exactButton("全部替换").then((button) => button.click());
    expectedSource = expectedSource.replace("草稿", "终稿");
    await waitForSource(editor, expectedSource);

    await editor.click();
    await dispatchEditorShortcut(editor, "End");
    await confirmHybridSelection(
      editor,
      "尾段",
      "continuous-end-caret-proof.json",
      true,
    );
    await browser.execute((element) => {
      window.__nativeEnterEvents = [];
      for (const type of ["keydown", "keyup"])
        element.addEventListener(
          type,
          (event) => {
            window.__nativeEnterEvents.push({
              type,
              key: event.key,
              code: event.code,
              keyCode: event.keyCode,
              ctrlKey: event.ctrlKey,
              metaKey: event.metaKey,
              shiftKey: event.shiftKey,
              focused: document.hasFocus(),
              active: document.activeElement?.className,
            });
          },
          { once: true },
        );
    }, editor);
    await browser.keys(Key.Enter);
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "continuous-enter-proof.json",
      ),
      JSON.stringify(
        await browser.execute((element) => {
          const data = new DataTransfer();
          element.dispatchEvent(
            new ClipboardEvent("copy", {
              bubbles: true,
              cancelable: true,
              clipboardData: data,
            }),
          );
          return {
            events: window.__nativeEnterEvents,
            focused: document.hasFocus(),
            active: document.activeElement?.className,
            domCollapsed: window.getSelection()?.isCollapsed,
            sourceSelection: data.getData("text/plain"),
          };
        }, editor),
        null,
        2,
      ),
    );
    await waitForSource(editor, expectedSource + "\n\n");
    await editor.addValue("*");
    await waitForSource(editor, expectedSource + "\n\n**");
    await writeFile(
      path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, "pair-caret-proof.json"),
      JSON.stringify(
        await browser.execute((element) => {
          const selection = window.getSelection();
          const anchor = selection?.anchorNode;
          const row =
            anchor?.nodeType === 1
              ? anchor.closest?.(".cm-line")
              : anchor?.parentElement?.closest(".cm-line");
          return {
            focused: document.hasFocus(),
            active: document.activeElement?.className,
            selected: selection?.toString(),
            anchorRow: row?.textContent,
            anchorOffset: selection?.anchorOffset,
            activeRow: element.querySelector(".cm-activeLine")?.textContent,
          };
        }, editor),
        null,
        2,
      ),
    );
    // execCommand-based Send Keys must let the pair handler restore its caret.
    await browser.executeAsync((done) => {
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => done()),
      );
    });
    await editor.addValue("重点");
    await waitForSource(editor, expectedSource + "\n\n*重点*");
    await editor.addValue("*");
    expectedSource += "\n\n*重点*";
    await waitForSource(editor, expectedSource);

    await dispatchEditorShortcut(editor, "z");
    assert.notEqual(await readEditorSource(editor), expectedSource);
    await dispatchEditorShortcut(
      editor,
      process.platform === "darwin" ? "z" : "y",
      process.platform === "darwin",
    );
    await waitForSource(editor, expectedSource);

    await editor.click();
    await browser.keys([primaryModifier, "a"]);
    await browser.keys([Key.ArrowRight]);
    await $("details.format-menu > summary").click();
    await $('[aria-label="插入目录"]').click();
    const withToc = `${expectedSource}\n\n[toc]`;
    await waitForSource(editor, withToc);
    await editor.click();
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, expectedSource);
    await dispatchEditorShortcut(
      editor,
      process.platform === "darwin" ? "z" : "y",
      process.platform === "darwin",
    );
    await waitForSource(editor, withToc);
    expectedSource = withToc;

    await $("details.format-menu > summary").click();
    const focus = await exactButton("专注");
    const typewriter = await exactButton("打字机");
    if ((await focus.getAttribute("aria-pressed")) !== "true") {
      await focus.click();
    }
    if ((await typewriter.getAttribute("aria-pressed")) !== "true") {
      await typewriter.click();
    }
    assert.equal(await focus.getAttribute("aria-pressed"), "true");
    assert.equal(await typewriter.getAttribute("aria-pressed"), "true");
    await $(".cm-focus-dimmed").waitForDisplayed();

    if (process.platform === "win32") {
      await browser.execute(() => {
        window.__mdeditorPrintCalled = false;
        const observer = new MutationObserver(() => {
          document
            .querySelectorAll("iframe.document-print-frame")
            .forEach((frame) => {
              if (frame.contentWindow !== null) {
                frame.contentWindow.print = () => {
                  window.__mdeditorPrintCalled = true;
                  frame.contentWindow?.dispatchEvent(new Event("afterprint"));
                };
              }
            });
        });
        observer.observe(document.body, { childList: true });
      });
    }
    await $("summary=导出").click();
    const printButton = await exactButton("打印 / PDF");
    assert.equal(await printButton.isDisplayed(), true);
    if (process.platform !== "win32") {
      // WebKit opens a native print dialog that cannot be automated reliably
      // on macOS or under Linux Xvfb. The browser suite validates the output;
      // these native flows verify that the real WebView exposes the command.
      await $("summary=导出").click();
    } else {
      await printButton.click();
      await browser.waitUntil(() =>
        browser.execute(() => window.__mdeditorPrintCalled === true),
      );
    }

    // Polling the app's real invoke bridge proves the Rust command persisted a
    // snapshot before the WebView is refreshed.
    await browser.waitUntil(
      async () => {
        const snapshot = await readRecoverySnapshot();
        return (
          snapshot?.version === 2 &&
          snapshot.documents.length === 1 &&
          snapshot.documents[0].session.id === snapshot.activeId &&
          snapshot.documents[0].text === expectedSource
        );
      },
      {
        timeout: 5_000,
        interval: 200,
        timeoutMsg:
          "The latest exact source was not persisted to native recovery",
      },
    );
    await browser.refresh();
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("已恢复"),
    );
    editor = await $('[role="textbox"][aria-label="Markdown 源码编辑器"]');
    await waitForSource(editor, expectedSource);
  });

  it("centers a distant caret in typewriter mode without changing source", async () => {
    await browser.switchToWindow("main");
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const source = Array.from({ length: 100 }, (_, index) =>
      index === 62 ? "NATIVE-TYPEWRITER-TARGET 中文段落" : `原生段落 ${index}`,
    ).join("\n\n");
    const previousMode = await $(
      '[role="radio"][aria-checked="true"]',
    ).getText();
    await exactButton("源码").then((button) => button.click());
    await browser.waitUntil(async () =>
      browser.execute(
        (element) =>
          document.querySelector('[role="radio"][aria-checked="true"]')
            ?.textContent === "源码" &&
          !element.closest(".cm-editor")?.classList.contains("cm-md-hybrid"),
        editor,
      ),
    );
    await dispatchEditorShortcut(editor, "a");
    await editor.addValue(source);
    // CodeMirror virtualizes long documents, so validate the whole canonical
    // text through the app's real Rust recovery store rather than visible DOM.
    await waitForRecoverySource(source);
    if (previousMode !== "源码") {
      await exactButton(previousMode).then((button) => button.click());
      await browser.waitUntil(async () =>
        browser.execute(
          (element, mode) =>
            document.querySelector('[role="radio"][aria-checked="true"]')
              ?.textContent === mode &&
            Boolean(
              element.closest(".cm-editor")?.classList.contains("cm-md-hybrid"),
            ) ===
              (mode === "混合"),
          editor,
          previousMode,
        ),
      );
    }

    await $("details.format-menu > summary").click();
    const typewriter = await exactButton("打字机");
    if ((await typewriter.getAttribute("aria-pressed")) !== "true") {
      await typewriter.click();
    }
    assert.equal(await typewriter.getAttribute("aria-pressed"), "true");

    await exactButton("查找 / 替换").then((button) => button.click());
    await $('[aria-label="查找"]').setValue("NATIVE-TYPEWRITER-TARGET");
    await exactButton("下一个").then((button) => button.click());
    await $('[aria-label="关闭查找替换"]').click();
    // Retain the found selection; a center click can move the caret while
    // CodeMirror is still settling the distant virtual viewport.
    await browser.execute((element) => element.focus(), editor);
    await browser.keys([Key.ArrowRight]);

    await browser.waitUntil(
      async () =>
        (await browser.execute(() => {
          const active = document.querySelector(
            ".editor-document-host:not([hidden])",
          );
          const cursor = active
            ?.querySelector(".cm-cursor")
            ?.getBoundingClientRect();
          const scroller = active
            ?.querySelector(".cm-scroller")
            ?.getBoundingClientRect();
          if (cursor === undefined || scroller === undefined) return Infinity;
          return Math.abs(
            cursor.y + cursor.height / 2 - (scroller.y + scroller.height / 2),
          );
        })) < 90,
      {
        timeout: 5_000,
        interval: 100,
        timeoutMsg: "Typewriter mode did not center the distant native caret",
      },
    );
    await waitForRecoverySource(source);
    await typewriter.click();
    await $("details.format-menu > summary").click();
  });

  it("preserves BOM and CRLF on disk and refuses an external-change overwrite", async () => {
    const file = nativeFixturePath(process.env.MDEDITOR_NATIVE_RUN_DIR);
    await openFileMenu();
    // The embedded driver's option click does not emit a select change on
    // WebView2. Dispatch the DOM event; the app still uses its real Rust bridge.
    await browser.execute((selectedPath) => {
      const select = document.querySelector('[aria-label="最近文件"]');
      select.value = selectedPath;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }, file);
    await browser.waitUntil(async () =>
      (
        await $(
          '[role="tablist"][aria-label="文档标签页"] [role="tab"][aria-selected="true"]',
        ).getText()
      ).includes("字节保真.md"),
    );
    // Inactive tabs keep their own editor instances, so only target the active one.
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"]',
    );
    await editor.waitForDisplayed();
    await waitForSource(editor, nativeFileSource);
    assert.deepEqual(
      await readFile(file),
      encodeNativeFixture(nativeFileSource),
    );

    const editedSource = nativeFileSource.replace("中文与", "已编辑中文与");
    await replaceEditorSource(editor, editedSource);
    await exactButton("保存").then((button) => button.click());
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("已安全保存"),
    );
    assert.deepEqual(await readFile(file), encodeNativeFixture(editedSource));
    await waitForSource(editor, editedSource);

    const unsavedSource = editedSource.replace("保存校验", "保留未保存内容");
    await replaceEditorSource(editor, unsavedSource);
    const externalBytes = encodeNativeFixture(
      "# 外部修改\n\n必须保留此版本。\n",
    );
    await writeFile(file, externalBytes);
    await exactButton("保存").then((button) => button.click());
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("保存失败"),
    );
    assert.deepEqual(await readFile(file), externalBytes);
    await waitForSource(editor, unsavedSource);
    await $("dialog.document-conflict").waitForDisplayed();
    await exactButton("查看差异").then(async (button) => {
      await button.waitForEnabled();
      await button.click();
    });
    await $(".document-diff").waitForDisplayed();
    await expectNativeAccessible("external conflict comparison");
    assert.match(await $(".document-diff").getText(), /必须保留此版本/u);
    await exactButton("暂不处理").then((button) => button.click());
  });

  it("previews and imports local images in a single opened document", async () => {
    const file = nativeFixturePath(process.env.MDEDITOR_NATIVE_RUN_DIR);
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlwsAAAAASUVORK5CYII=",
      "base64",
    );
    const imagePath = path.join(path.dirname(file), "本地图.png");
    await writeFile(imagePath, png);
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"]',
    );
    await replaceEditorSource(
      editor,
      `# 单文件图片\n\n![本地图](<${imagePath}>)\n\n`,
    );
    await browser.waitUntil(async () => {
      const image = await $(".cm-md-image-widget img");
      return (await image.isExisting()) && (await image.isDisplayed());
    });
    const directImageButton = await $(
      '.editor-toolbar > button[aria-label="插入图片"]',
    );
    if (
      (await directImageButton.isExisting()) &&
      (await directImageButton.isDisplayed())
    ) {
      await directImageButton.click();
    } else {
      await $("details.format-menu > summary").click();
      await $(
        'details.format-menu .format-panel button[aria-label="插入图片"]',
      ).click();
    }
    await browser.waitUntil(async () =>
      (await readEditorSource(editor)).includes(
        "assets/%E9%80%89%E6%8B%A9%E5%9B%BE.png",
      ),
    );
    assert.deepEqual(
      await readFile(path.join(path.dirname(file), "assets", "选择图.png")),
      png,
    );
    await browser.execute(
      (element, imageBytes) => {
        const transfer = new window.DataTransfer();
        transfer.items.add(
          new window.File([new Uint8Array(imageBytes)], "粘贴图片.png", {
            type: "image/png",
          }),
        );
        element.dispatchEvent(
          new window.ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: transfer,
          }),
        );
      },
      editor,
      [...png],
    );
    await browser.waitUntil(async () =>
      (await readEditorSource(editor)).includes(
        "assets/%E7%B2%98%E8%B4%B4%E5%9B%BE%E7%89%87.png",
      ),
    );
    assert.deepEqual(
      await readFile(path.join(path.dirname(file), "assets", "粘贴图片.png")),
      png,
    );
    await $("details.settings-menu > summary").click();
    await $('[aria-controls="settings-writing"]').click();
    const setting = await $('[aria-label="图片导入目录"]');
    await setting.selectByAttribute("value", "document-stem");
    await browser.execute((element) => {
      element.value = "document-stem";
      element.dispatchEvent(new window.Event("change", { bubbles: true }));
    }, setting);
    await browser.waitUntil(async () =>
      browser.execute(
        () =>
          JSON.parse(
            window.localStorage.getItem("mdeditor.settings.v2") ?? "{}",
          ).imageAssetDirectory === "document-stem",
      ),
    );
    await expectNativeAccessible("image import directory settings");
    await $("details.settings-menu > summary").click();
    await browser.execute(
      (element, imageBytes) => {
        const transfer = new window.DataTransfer();
        transfer.items.add(
          new window.File([new Uint8Array(imageBytes)], "目录图.png", {
            type: "image/png",
          }),
        );
        element.dispatchEvent(
          new window.ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: transfer,
          }),
        );
      },
      editor,
      [...png],
    );
    const assetFolder = `${path.basename(file, path.extname(file))}.assets`;
    await browser.waitUntil(async () =>
      (await readEditorSource(editor)).includes(
        `${encodeURIComponent(assetFolder)}/%E7%9B%AE%E5%BD%95%E5%9B%BE.png`,
      ),
    );
    assert.deepEqual(
      await readFile(path.join(path.dirname(file), assetFolder, "目录图.png")),
      png,
    );
    await $("details.settings-menu > summary").click();
    await setting.selectByAttribute("value", "workspace-assets");
    await browser.execute((element) => {
      element.value = "workspace-assets";
      element.dispatchEvent(new window.Event("change", { bubbles: true }));
    }, setting);
    await $("details.settings-menu > summary").click();
  });

  it("searches and saves a Chinese-path repository in the native workspace", async () => {
    await openFileMenu();
    await exactButton("打开文件夹").then((button) => button.click());
    const workspace = await $(".workspace-files");
    await workspace.waitForDisplayed();
    assert.match(await workspace.getText(), /中文 指南/u);

    await workspace
      .$(".workspace-discovery-actions button:first-child")
      .click();
    const quickOpen = await workspace.$('[aria-label="快速打开"] input');
    await quickOpen.setValue("开始");
    await workspace.$('[role="option"][title="中文 指南/开始.md"]').click();
    await browser.waitUntil(async () =>
      (
        await $(
          '[role="tablist"][aria-label="文档标签页"] [role="tab"][aria-selected="true"]',
        ).getText()
      ).includes("开始.md"),
    );
    await browser.waitUntil(async () => {
      const image = await $(".cm-md-image-widget img");
      return (
        (await image.isExisting()) &&
        (await image.getAttribute("src")).startsWith("data:image/png")
      );
    });

    await workspace
      .$(".workspace-discovery-actions button:first-child")
      .click();
    await workspace.$('[aria-label="快速打开"] input').setValue("下一步");
    await workspace.$('[role="option"][title="中文 指南/下一步.md"]').click();
    await browser.waitUntil(async () =>
      (
        await $(
          '[role="tablist"][aria-label="文档标签页"] [role="tab"][aria-selected="true"]',
        ).getText()
      ).includes("下一步.md"),
    );
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await editor.waitForDisplayed();
    await waitForSource(editor, nativeWorkspaceNextSource);

    const editedSource = nativeWorkspaceNextSource.replace(
      "数据库迁移方案。",
      "数据库迁移方案已核对。",
    );
    await replaceEditorSource(editor, editedSource);
    await exactButton("保存").then((button) => button.click());
    const savedPath = nativeWorkspaceNextPath(
      process.env.MDEDITOR_NATIVE_RUN_DIR,
    );
    await browser.waitUntil(
      async () => (await readFile(savedPath, "utf8")) === editedSource,
    );

    const searchToggle = await workspace.$(
      ".workspace-discovery-actions button:nth-child(2)",
    );
    await searchToggle.waitForEnabled();
    await searchToggle.click();
    const query = await workspace.$('[aria-label="全局搜索"] input[required]');
    await query.waitForDisplayed();
    await query.setValue("数据库迁移方案已核对");
    await workspace.$('[aria-label="全局搜索"] button[type="submit"]').click();
    await browser.waitUntil(async () =>
      (await workspace.$(".workspace-search-status").getText()).includes(
        "找到 1 处",
      ),
    );
    const result = await workspace.$(".workspace-search-results button");
    assert.match(await result.getText(), /中文 指南\/下一步\.md/u);
    await result.click();
    await waitForSource(editor, editedSource);
  });

  it("synchronizes saved open inbound and self links on rename without losing undo", async () => {
    const saveButton = await exactButton("保存");
    await saveButton.waitForEnabled();
    const runDirectory = process.env.MDEDITOR_NATIVE_RUN_DIR;
    const sourceTab = await $('[role="tab"][title$="下一步.md"]');
    await sourceTab.waitForEnabled();
    await sourceTab.click();
    await browser.waitUntil(
      async () => (await sourceTab.getAttribute("aria-selected")) === "true",
    );
    await exactButton("源码").then((button) => button.click());
    let editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const source = "# 中文🙂\n\n[自身](下一步.md#标题)\n";
    await replaceEditorSource(editor, source);
    await saveButton.waitForEnabled();
    await saveButton.click();
    await browser.waitUntil(
      async () =>
        (await readFile(nativeWorkspaceNextPath(runDirectory), "utf8")) ===
        source,
    );
    await openFileMenu();
    await exactButton("重命名…").then((button) => button.click());
    const dialog = await $("dialog.rename-document");
    await dialog.$("input").setValue("后续.md");
    await exactButton("重命名").then((button) => button.click());
    await dialog.waitForDisplayed({ reverse: true });
    const encodedName = encodeURIComponent("后续.md");
    const expected = source.replace("下一步.md", encodedName);
    await waitForSource(editor, expected);
    const destination = path.join(
      nativeWorkspaceRoot(runDirectory),
      "中文 指南",
      "后续.md",
    );
    assert.equal(await readFile(destination, "utf8"), expected);
    await assert.rejects(readFile(nativeWorkspaceNextPath(runDirectory)), {
      code: "ENOENT",
    });
    const guidePath = path.join(
      nativeWorkspaceRoot(runDirectory),
      "中文 指南",
      "开始.md",
    );
    const expectedGuide = nativeWorkspaceGuideSource.replace(
      "下一步.md",
      encodedName,
    );
    assert.equal(await readFile(guidePath, "utf8"), expectedGuide);
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, source);
    await dispatchEditorShortcut(
      editor,
      process.platform === "darwin" ? "z" : "y",
      process.platform === "darwin",
    );
    await waitForSource(editor, expected);
    await exactButton("保存").then((button) => button.click());
    const guideTab = await $('[role="tab"][title$="开始.md"]');
    await guideTab.waitForEnabled();
    await guideTab.click();
    await browser.waitUntil(
      async () => (await guideTab.getAttribute("aria-selected")) === "true",
    );
    editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await waitForSource(editor, expectedGuide);
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, nativeWorkspaceGuideSource);
    await waitForRecoverySource(nativeWorkspaceGuideSource);
    await dispatchEditorShortcut(
      editor,
      process.platform === "darwin" ? "z" : "y",
      process.platform === "darwin",
    );
    await waitForSource(editor, expectedGuide);
    await exactButton("保存").then((button) => button.click());
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("已安全保存"),
    );
    assert.equal(await readFile(guidePath, "utf8"), expectedGuide);
  });

  it("uses the command palette and undoable image description controls in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    const newButton = await exactButton("新建");
    await newButton.waitForEnabled();
    await newButton.click();
    await browser.waitUntil(async () =>
      (
        await $(
          '[role="tablist"][aria-label="文档标签页"] [role="tab"][aria-selected="true"]',
        ).getText()
      ).includes("未命名"),
    );
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await replaceEditorSource(editor, "中文正文");
    await browser.keys([primaryModifier, "a"]);
    await exactButton("命令").then((button) => button.click());
    await $("dialog.command-palette input").setValue("粗体");
    const boldCommand = await $(
      '.command-results button[aria-label="格式：粗体"]',
    );
    assert.equal(await boldCommand.$("kbd").getText(), "Ctrl/⌘ B");
    await boldCommand.click();
    await waitForSource(editor, "**中文正文**");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, "中文正文");
    for (const [query, label, expected] of [
      ["无序列表", "格式：项目列表", "- 中文正文"],
      ["标题3", "格式：三级标题", "### 中文正文"],
    ]) {
      await dispatchEditorShortcut(editor, "a");
      await exactButton("命令").then((button) => button.click());
      await $("dialog.command-palette input").setValue(query);
      await $(`.command-results button[aria-label="${label}"]`).click();
      await waitForSource(editor, expected);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, "中文正文");
    }
    await replaceEditorSource(editor, "![原图](old.png)");
    await exactButton("命令").then((button) => button.click());
    await $("dialog.command-palette input").setValue("图片：编辑");
    await exactButton("图片：编辑当前图片").then((button) => button.click());
    await $("dialog.image-operations").waitForDisplayed();
    await expectNativeAccessible("image operations");
    await $('dialog.image-operations input[aria-label="图片描述"]').setValue(
      "新描述",
    );
    await exactButton("应用修改").then((button) => button.click());
    await waitForSource(editor, "![新描述](old.png)");
    await waitForRecoverySource("![新描述](old.png)");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, "![原图](old.png)");
    await exactButton("双栏").then((button) => button.click());
    await browser.waitUntil(() =>
      browser.execute(() => {
        const preview = document.querySelector(
          'iframe[title="Markdown 实时预览"]',
        );
        return (
          preview?.contentDocument?.querySelector("[data-md-source-line]") !==
            null &&
          preview?.contentDocument?.querySelector("[data-md-source-line]") !==
            undefined
        );
      }),
    );
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, "![原图](old.png)");
  });

  it("audits real workspace, document and search views for accessibility", async () => {
    await openFileMenu();
    await exactButton("打开文件夹").then((button) => button.click());
    const workspace = await $(".workspace-files");
    await workspace.waitForDisplayed();
    assert.match(await workspace.getText(), /可访问性\.md/u);
    await expectNativeAccessible("workspace file tree");

    await workspace.$(".workspace-files-heading button").click();
    await workspace.$(".workspace-file-create").waitForDisplayed();
    await expectNativeAccessible("workspace document creation");
    await workspace.$(".workspace-file-create button[type=button]").click();

    await workspace.$(".workspace-file-manage-button").click();
    await workspace.$(".workspace-file-manage").waitForDisplayed();
    await expectNativeAccessible("workspace file management");
    await workspace.$(".workspace-file-manage button:last-child").click();

    await workspace
      .$(".workspace-discovery-actions button:first-child")
      .click();
    await workspace.$('[aria-label="快速打开"]').waitForDisplayed();
    await expectNativeAccessible("workspace quick open");
    await workspace
      .$(".workspace-discovery-actions button:first-child")
      .click();

    await workspace
      .$(
        './/button[contains(@class, "workspace-file-open") and normalize-space(.)="可访问性.md"]',
      )
      .click();
    await browser.waitUntil(async () =>
      (
        await $(
          '[role="tablist"][aria-label="文档标签页"] [role="tab"][aria-selected="true"]',
        ).getText()
      ).includes("可访问性.md"),
    );
    await expectNativeAccessible("workspace document");

    await workspace
      .$(".workspace-discovery-actions button:nth-child(2)")
      .click();
    await workspace.$('[aria-label="全局搜索"]').waitForDisplayed();
    await expectNativeAccessible("workspace search");
  });

  it("renames an authorized file while retaining unsaved text and its native save authorization", async () => {
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const sourcePath = await $(".document-state").getAttribute("title");
    const runDirectory = process.env.MDEDITOR_NATIVE_RUN_DIR;
    // Rust canonicalize returns Windows extended-length paths (\\?\).
    const fixtureRelative = path.relative(
      path.resolve(runDirectory),
      path.resolve(sourcePath.replace(/^\\\\\?\\/u, "")),
    );
    assert.ok(
      fixtureRelative !== "" &&
        fixtureRelative !== ".." &&
        !fixtureRelative.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(fixtureRelative),
      `Rename fixture must remain in the isolated run directory: ${sourcePath}`,
    );
    const before = await readFile(sourcePath);
    const original = await readEditorSource(editor);
    const edited = `${original}\n重命名保留编辑`;
    await replaceEditorSource(editor, edited);
    await openFileMenu();
    await exactButton("重命名…").then((button) => button.click());
    const dialog = await $("dialog.rename-document");
    await dialog.waitForDisplayed();
    await expectNativeAccessible("rename document");
    await dialog.$("input").setValue("中文 新名称.md");
    await browser.saveScreenshot(path.join(runDirectory, "rename-dialog.png"));
    await exactButton("重命名").then((button) => button.click());
    await dialog.waitForDisplayed({ reverse: true });
    const destination = path.join(path.dirname(sourcePath), "中文 新名称.md");
    await waitForSource(editor, edited);
    await browser.waitUntil(
      async () =>
        (await $(".document-state").getAttribute("title")) === destination,
    );
    assert.deepEqual(await readFile(destination), before);
    await assert.rejects(readFile(sourcePath), { code: "ENOENT" });
    await browser.waitUntil(async () => {
      const snapshot = await readRecoverySnapshot();
      const active = snapshot.documents.find(
        ({ session }) => session.id === snapshot.activeId,
      );
      return active?.session.path === destination && active.text === edited;
    });
    const recovery = await readRecoverySnapshot();
    assert.equal(
      recovery.documents.find(({ session }) => session.id === recovery.activeId)
        .session.path,
      destination,
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, original);
    await replaceEditorSource(editor, edited);
    await exactButton("保存").then((button) => button.click());
    await browser.waitUntil(
      async () => (await readFile(destination, "utf8")) === edited,
    );

    const unauthorized = path.join(runDirectory, "unauthorized.md");
    await writeFile(unauthorized, "unopened document");
    const rejected = await browser.execute(async (file) => {
      try {
        await window.__TAURI_INTERNALS__.invoke("rename_document", {
          request: {
            path: file,
            newName: "unauthorized-new.md",
            expectedFingerprint: "bogus",
          },
        });
        return "unexpected success";
      } catch (error) {
        return String(error);
      }
    }, unauthorized);
    assert.match(rejected, /未经文件选择器授权/u);
    assert.equal(await readFile(unauthorized, "utf8"), "unopened document");
  });

  it("reloads fresh external bytes and saves a protected copy through the native bridge", async () => {
    let editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"]',
    );
    const originalPath = await $(".document-state").getAttribute("title");
    await replaceEditorSource(editor, "# 本地未保存");
    await writeFile(originalPath, "# 比较时的磁盘版本");
    await exactButton("保存").then((button) => button.click());
    await $("dialog.document-conflict").waitForDisplayed();
    await exactButton("查看差异").then(async (button) => {
      await button.waitForEnabled();
      await button.click();
    });
    await $(".document-diff").waitForDisplayed();
    await browser.waitUntil(async () =>
      (await $(".document-diff").getText()).includes("比较时的磁盘版本"),
    );
    await writeFile(originalPath, "# 确认时的最新版本");
    await exactButton("重新载入磁盘版本").then((button) => button.click());
    await $("dialog.document-conflict").waitForDisplayed({ reverse: true });
    editor = await $('.editor-document-host:not([hidden]) [role="textbox"]');
    await waitForSource(editor, "# 确认时的最新版本");
    await replaceEditorSource(editor, "# 副本保留编辑");
    await writeFile(originalPath, "# 原文件必须保留");
    await exactButton("保存").then((button) => button.click());
    await $("dialog.document-conflict").waitForDisplayed();
    await exactButton("保留编辑并另存副本").then((button) => button.click());
    await $("dialog.document-conflict").waitForDisplayed({ reverse: true });
    const copy = path.join(
      process.env.MDEDITOR_NATIVE_RUN_DIR,
      "files",
      "中文 路径",
      "冲突副本.md",
    );
    assert.equal(await readFile(copy, "utf8"), "# 副本保留编辑");
    assert.equal(await readFile(originalPath, "utf8"), "# 原文件必须保留");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, "# 确认时的最新版本");
  });

  it("applies and stores an export preset in the real WebView without changing source", async () => {
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const source = await readEditorSource(editor);
    await $("details.export-menu > summary").click();
    const presets = await $('[aria-label="导出预设"]');
    await browser.execute((element) => {
      element.value = "builtin-2";
      element.dispatchEvent(new window.Event("change", { bubbles: true }));
    }, presets);
    await browser.waitUntil(async () =>
      browser.execute(
        () =>
          JSON.parse(
            window.localStorage.getItem("mdeditor.settings.v2") ?? "{}",
          ).printLayout?.orientation === "landscape",
      ),
    );
    await $('[aria-label="导出预设名称"]').setValue("原生报告🙂");
    await exactButton("保存当前导出预设").then((button) => button.click());
    await browser.waitUntil(async () =>
      browser.execute(
        () =>
          JSON.parse(
            window.localStorage.getItem("mdeditor.settings.v2") ?? "{}",
          ).exportPresets?.[0]?.name === "原生报告🙂",
      ),
    );
    assert.equal(await presets.getValue(), "personal-0");
    assert.equal(await $('[aria-label="打印方向"]').getValue(), "landscape");
    await expectNativeAccessible("export preset controls");
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "export-presets-native.png",
      ),
    );
    await exactButton("删除当前导出预设").then((button) => button.click());
    await $("details.export-menu > summary").click();
    await waitForSource(editor, source);
  });

  it("merges selected disk fragments with atomic save protection and retained undo", async () => {
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const file = await $(".document-state").getAttribute("title");
    const current = "# 本地第一段\n公共段\n本地第二段\n尾部";
    const disk = "# 磁盘第一段\n公共段\n磁盘第二段\n尾部";
    await replaceEditorSource(editor, current);
    await writeFile(file, disk);
    await exactButton("保存").then((button) => button.click());
    await $("dialog.document-conflict").waitForDisplayed();
    await exactButton("查看差异").then(async (button) => {
      await button.waitForEnabled();
      await button.click();
    });
    await $(".document-diff").waitForDisplayed();
    await exactButton("采用磁盘片段 1").then(async (button) => {
      await button.waitForEnabled();
      await button.click();
    });
    const merged = current.replace("本地第一段", "磁盘第一段");
    await waitForSource(editor, merged);
    assert.equal(await readFile(file, "utf8"), disk);
    await expectNativeAccessible("selected fragment merge");
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "document-merge-native.png",
      ),
    );
    const changedAgain = "# 比较后又变化\n公共段\n磁盘第二段\n尾部";
    await writeFile(file, changedAgain);
    await exactButton("保存合并结果").then((button) => button.click());
    await browser.waitUntil(async () =>
      (await $(".document-conflict-error").getText()).includes(
        "再次变化，未覆盖文件",
      ),
    );
    assert.equal(await readFile(file, "utf8"), changedAgain);
    await waitForSource(editor, merged);
    await exactButton("刷新磁盘内容").then((button) => button.click());
    await browser.waitUntil(async () =>
      (await $(".document-diff").getText()).includes("比较后又变化"),
    );
    await exactButton("保存合并结果").then((button) => button.click());
    await $("dialog.document-conflict").waitForDisplayed({ reverse: true });
    assert.equal(await readFile(file, "utf8"), merged);
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, current);
  });

  it("collects nested Markdown headings in the native outline without code or HTML headings", async () => {
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const original = await readEditorSource(editor);
    const source = [
      "# 原生 **标题**",
      "",
      "> ## 引用🙂",
      "",
      "- ### 列表标题",
      "",
      "```typescript",
      "const heading = '# 代码标题';",
      "```",
      "",
      "<div>",
      "# HTML 标题",
      "</div>",
      "",
      "末尾 `代码`",
      "===========",
    ].join("\n");
    await replaceEditorSource(editor, source);
    await exactButton("大纲").then((button) => button.click());
    await browser.waitUntil(async () =>
      browser.execute(
        () => document.querySelectorAll(".outline-jump").length === 4,
      ),
    );
    assert.deepEqual(
      await browser.execute(() =>
        [...document.querySelectorAll(".outline-jump")].map(
          (button) => button.textContent,
        ),
      ),
      ["H1原生 **标题**", "H2引用🙂", "H3列表标题", "H1末尾 `代码`"],
    );
    await waitForSource(editor, source);
    await exactButton("大纲").then((button) => button.click());
    await replaceEditorSource(editor, original);
  });

  it("persists image dimensions and alignment through native save and recovery with local undo", async () => {
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const bytes = await readFile(
      nativeImagePath(process.env.MDEDITOR_NATIVE_RUN_DIR),
    );
    const url = `data:image/png;base64,${bytes.toString("base64")}`;
    const source = `![图片](${url} "保留标题")`;
    await replaceEditorSource(editor, source);
    await exactButton("混合").then((button) => button.click());
    await exactButton("命令").then((button) => button.click());
    await $("dialog.command-palette input").setValue("图片：编辑");
    await exactButton("图片：编辑当前图片").then((button) => button.click());
    await $("dialog.image-operations").waitForDisplayed();
    await $('dialog.image-operations input[aria-label="图片宽度"]').setValue(
      "240",
    );
    await $(
      'dialog.image-operations select[aria-label="图片对齐"]',
    ).selectByAttribute("value", "center");
    await browser.execute(() => {
      const select = document.querySelector(
        'dialog.image-operations select[aria-label="图片对齐"]',
      );
      select.value = "center";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expectNativeAccessible("image dimensions");
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "image-dimensions-native.png",
      ),
    );
    await exactButton("应用修改").then((button) => button.click());
    const expected = `<p align="center"><img src="${url}" alt="图片" title="保留标题" width="240"></p>`;
    await waitForSource(editor, expected);
    await waitForRecoverySource(expected);
    await exactButton("保存").then((button) => button.click());
    const file = await $(".document-state").getAttribute("title");
    await browser.waitUntil(
      async () => (await readFile(file, "utf8")) === expected,
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, source);
  });

  it("edits preview cells and spreadsheet ranges through canonical native save and recovery", async () => {
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const original = "| 名称 | 数量 |\n| --- | ---: |\n| 中文 | 2 |\n\n结束";
    await replaceEditorSource(editor, original);
    await exactButton("混合").then((button) => button.click());
    await $('.cm-md-table-preview td[aria-label="中文"]').click();
    const input = await $(".cm-md-cell-input");
    await input.waitForDisplayed();
    await input.setValue("原地编辑🙂");
    await browser.waitUntil(
      async () => (await input.getValue()) === "原地编辑🙂",
    );
    await browser.execute((element) => {
      const data = new DataTransfer();
      data.setData("text/plain", "资料\t12\n下一行\t3");
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, input);
    const expected =
      "| 名称 | 数量 |\n| --- | ---: |\n| 资料 | 12 |\n| 下一行 | 3 |\n\n结束";
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, expected);
    await browser.waitUntil(async () => {
      const snapshot = await readRecoverySnapshot();
      return snapshot.documents.some(({ text }) => text === expected);
    });
    await exactButton("保存").then((button) => button.click());
    const file = await $(".document-state").getAttribute("title");
    await browser.waitUntil(
      async () => (await readFile(file, "utf8")) === expected,
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, original.replace("中文", "原地编辑🙂"));
    // Embedded WebDriver clicks do not consistently update CodeMirror's
    // source selection. Exercise its navigation binding explicitly.
    await browser.execute(
      (element, useMetaKey) => {
        element.focus();
        const event = new KeyboardEvent("keydown", {
          key: "End",
          code: "End",
          ctrlKey: !useMetaKey,
          metaKey: useMetaKey,
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperties(event, {
          keyCode: { value: 35 },
          which: { value: 35 },
        });
        element.dispatchEvent(event);
      },
      editor,
      process.platform === "darwin",
    );
    await exactButton("混合").then((button) => button.click());
    await $(".cm-md-table-preview").waitForDisplayed();
    await $('.cm-md-table-preview td[aria-label="原地编辑🙂"]').click();
    await browser.saveScreenshot(
      path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, "table-cell-native.png"),
    );
    await expectNativeAccessible("preview table cells");
  });

  it("moves an open directory with local link undo and retained save authorization for unchanged tabs", async () => {
    const runDirectory = process.env.MDEDITOR_NATIVE_RUN_DIR;
    const root = nativeWorkspaceRoot(runDirectory);
    const oldGuide = path.join(root, "中文 指南", "开始.md");
    const oldNext = path.join(root, "中文 指南", "后续.md");
    const beforeGuide = await readFile(oldGuide, "utf8");
    const beforeNext = await readFile(oldNext, "utf8");
    const workspace = await $('.workspace-files[aria-label="工作区文件"]');
    await exactButton("新建文件夹").then((button) => button.click());
    const newDirectoryInput = await workspace.$(".workspace-file-create input");
    await newDirectoryInput.waitForDisplayed();
    await newDirectoryInput.setValue("归档");
    await exactButton("创建").then((button) => button.click());
    const manage = await workspace.$('[aria-label="管理 中文 指南"]');
    await manage.waitForEnabled();
    await manage.click();
    await workspace
      .$(".workspace-file-manage input")
      .setValue("归档/中文 指南");
    await exactButton("移动 / 重命名").then((button) => button.click());
    const guideTab = await $('[role="tab"][title$="开始.md"]');
    await guideTab.waitForEnabled();
    await browser.waitUntil(async () =>
      (await guideTab.getAttribute("title")).includes("归档"),
    );
    const newGuide = path.join(root, "归档", "中文 指南", "开始.md");
    const newNext = path.join(root, "归档", "中文 指南", "后续.md");
    const expectedGuide = beforeGuide.replace("../assets/", "../../assets/");
    assert.equal(await readFile(newGuide, "utf8"), expectedGuide);
    assert.equal(await readFile(newNext, "utf8"), beforeNext);
    await assert.rejects(readFile(oldGuide), { code: "ENOENT" });
    await guideTab.click();
    await browser.waitUntil(
      async () => (await guideTab.getAttribute("aria-selected")) === "true",
    );
    await exactButton("源码").then((button) => button.click());
    let editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await waitForSource(editor, expectedGuide);
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, beforeGuide);
    await dispatchEditorShortcut(
      editor,
      process.platform === "darwin" ? "z" : "y",
      process.platform === "darwin",
    );
    await waitForSource(editor, expectedGuide);
    await exactButton("保存").then((button) => button.click());
    const nextTab = await $('[role="tab"][title$="后续.md"]');
    await nextTab.waitForEnabled();
    await nextTab.click();
    await browser.waitUntil(
      async () => (await nextTab.getAttribute("aria-selected")) === "true",
    );
    editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await waitForSource(editor, beforeNext);
    await replaceEditorSource(editor, `${beforeNext}继续写作\n`);
    await exactButton("保存").then((button) => button.click());
    await browser.waitUntil(
      async () =>
        (await readFile(newNext, "utf8")) === `${beforeNext}继续写作\n`,
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, beforeNext);
    await waitForRecoverySource(beforeNext);
    const snapshot = await readRecoverySnapshot();
    const active = snapshot.documents.find(
      ({ session }) => session.id === snapshot.activeId,
    );
    assert.ok(active.session.path.includes("归档"));
  });
  it("moves, copies and consolidates images while synchronizing an open editor and retaining unrelated drafts", async () => {
    const runDirectory = process.env.MDEDITOR_NATIVE_RUN_DIR;
    const root = nativeWorkspaceRoot(runDirectory);
    const guidePath = path.join(root, "归档", "中文 指南", "开始.md");
    const nextPath = path.join(root, "归档", "中文 指南", "后续.md");
    const nextDisk = await readFile(nextPath);
    const isNextDocument = ({ session }) =>
      session.path?.endsWith(path.join("归档", "中文 指南", "后续.md"));
    const initialRecovery = await readRecoverySnapshot();
    const nextRecovery = initialRecovery.documents.find(isNextDocument);
    assert.ok(nextRecovery);
    const imageBytes = await readFile(path.join(root, "assets", "流程 图.png"));
    const guideTab = await $('[role="tab"][title$="开始.md"]');
    await guideTab.waitForEnabled();
    await guideTab.click();
    await browser.waitUntil(
      async () => (await guideTab.getAttribute("aria-selected")) === "true",
    );
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const firstTarget = "../../assets/%E6%B5%81%E7%A8%8B%20%E5%9B%BE.png";
    let source = `# 图片整理🙂\n\n![图](${firstTarget} "保留标题")\n\n<p align="center"><img src="${firstTarget}" alt="图🙂" width="320"></p>\n`;
    await replaceEditorSource(editor, source);
    const save = await exactButton("保存");
    await save.waitForEnabled();
    await save.click();
    await browser.waitUntil(
      async () => (await readFile(guidePath, "utf8")) === source,
    );
    const workspace = await $('.workspace-files[aria-label="工作区文件"]');
    const nextTab = await $('[role="tab"][title$="后续.md"]');
    await nextTab.waitForEnabled();
    await nextTab.click();
    await browser.waitUntil(
      async () => (await nextTab.getAttribute("aria-selected")) === "true",
    );
    const nextEditor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await replaceEditorSource(
      nextEditor,
      `${nextRecovery.text}\n![草稿新图](${firstTarget})\n`,
    );
    await guideTab.click();
    await browser.waitUntil(
      async () => (await guideTab.getAttribute("aria-selected")) === "true",
    );
    const initialManage = await workspace.$('[aria-label="管理 流程 图.png"]');
    await initialManage.waitForEnabled();
    await initialManage.click();
    await workspace
      .$(".workspace-file-manage input")
      .setValue("assets/移动.png");
    await exactButton("移动 / 重命名").then((button) => button.click());
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("未保存编辑"),
    );
    assert.deepEqual(
      await readFile(path.join(root, "assets", "流程 图.png")),
      imageBytes,
    );
    await assert.rejects(readFile(path.join(root, "assets", "移动.png")), {
      code: "ENOENT",
    });
    assert.equal(await readFile(guidePath, "utf8"), source);
    await nextTab.waitForEnabled();
    await nextTab.click();
    await browser.waitUntil(
      async () => (await nextTab.getAttribute("aria-selected")) === "true",
    );
    await dispatchEditorShortcut(nextEditor, "z");
    await waitForSource(nextEditor, nextRecovery.text);
    await guideTab.click();
    await browser.waitUntil(
      async () => (await guideTab.getAttribute("aria-selected")) === "true",
    );
    const operations = [
      {
        name: "流程 图.png",
        destination: "assets/移动.png",
        button: "移动 / 重命名",
        target: "../../assets/%E7%A7%BB%E5%8A%A8.png",
        move: true,
      },
      {
        name: "移动.png",
        destination: "assets/副本.png",
        button: "复制并切换引用",
        target: "../../assets/%E5%89%AF%E6%9C%AC.png",
        move: false,
      },
      {
        destination: "统一图片",
        target:
          "../../%E7%BB%9F%E4%B8%80%E5%9B%BE%E7%89%87/%E5%89%AF%E6%9C%AC.png",
        move: false,
      },
    ];
    let previousTarget = firstTarget;
    for (const operation of operations) {
      if (operation.name) {
        const assets = await workspace.$(
          '[role="treeitem"][data-workspace-path="assets"]',
        );
        if ((await assets.getAttribute("aria-expanded")) === "false")
          await assets.$('button[title="assets"]').click();
        const manage = await workspace.$(
          `[aria-label="管理 ${operation.name}"]`,
        );
        await manage.waitForEnabled();
        await manage.click();
        await workspace
          .$(".workspace-file-manage input")
          .setValue(operation.destination);
        await exactButton(operation.button).then((button) => button.click());
      } else {
        const consolidate = await exactButton("归拢图片");
        await consolidate.waitForEnabled();
        await consolidate.click();
        await workspace
          .$(".workspace-file-create input")
          .setValue(operation.destination);
        await exactButton("预览并归拢").then((button) => button.click());
      }
      const expected = source.replaceAll(previousTarget, operation.target);
      await waitForSource(editor, expected);
      await guideTab.waitForEnabled();
      assert.equal(await readFile(guidePath, "utf8"), expected);
      const destination = operation.name
        ? path.join(root, ...operation.destination.split("/"))
        : path.join(root, operation.destination, "副本.png");
      assert.deepEqual(await readFile(destination), imageBytes);
      if (operation.name) {
        const priorImage = path.join(root, "assets", operation.name);
        if (operation.move)
          await assert.rejects(readFile(priorImage), { code: "ENOENT" });
        else assert.deepEqual(await readFile(priorImage), imageBytes);
      }
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, source);
      await waitForRecoverySource(source);
      await dispatchEditorShortcut(
        editor,
        process.platform === "darwin" ? "z" : "y",
        process.platform === "darwin",
      );
      await waitForSource(editor, expected);
      await browser.waitUntil(
        async () => !(await guideTab.getText()).includes("●"),
      );
      await save.waitForEnabled();
      await save.click();
      await browser.waitUntil(
        async () =>
          (await readFile(guidePath, "utf8")) === expected &&
          !(await guideTab.getText()).includes("●") &&
          (await save.isEnabled()),
      );
      assert.deepEqual(await readFile(nextPath), nextDisk);
      source = expected;
      previousTarget = operation.target;
    }
    assert.deepEqual(
      await readFile(path.join(root, "assets", "副本.png")),
      imageBytes,
    );
    const recovery = await readRecoverySnapshot();
    assert.equal(
      recovery.documents.find(isNextDocument)?.text,
      nextRecovery.text,
    );
    await browser.saveScreenshot(
      path.join(runDirectory, "open-image-operations-native.png"),
    );
  });

  it("exports actual DOCX with a persisted reference and preserves source on failures", async function () {
    const referencePath = process.env.MDEDITOR_NATIVE_DOCX_REFERENCE_FILE;
    if (!referencePath) {
      this.skip();
      return;
    }
    await browser.switchToWindow("main");
    const directory = process.env.MDEDITOR_NATIVE_RUN_DIR;
    const reference = await readFile(referencePath);
    const image = await readFile(nativeImagePath(directory));
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    let editor = await $(
      '.editor-document-host:not([hidden]) [aria-label="Markdown 源码编辑器"]',
    );
    const source = `# 原生 DOCX 验收\n\n中文正文与公式 $x^2$。首次[^甲]，再次[^甲]，另一条[^乙]。\n\n| 项目 | 状态 |\n| --- | --- |\n| 模板 | 完成 |\n\n![原生图片](data:image/png;base64,${image.toString("base64")})\n\n\`\`\`mermaid\nflowchart LR\n  A[开始] --> B[完成]\n\`\`\`\n\n[^甲]: **中文参考**与[资料](https://example.com)。\n\n    第二段😀和 $y^2$。\n\n    ![注释图片](data:image/png;base64,${image.toString("base64")})\n\n[^乙]: 另一说明。`;
    function assertNativeFootnotes(parts) {
      const proof = readDocxFootnotes(parts);
      assert.equal(proof.references.length, 3);
      assert.equal(proof.notes.length, 3);
      const byId = new Map(proof.notes.map((note) => [note.id, note]));
      const resolved = proof.references.map((id) => {
        const note = byId.get(id);
        assert.ok(note, `Missing native note ${id}`);
        return note;
      });
      assert.equal(resolved[0].text, resolved[1].text);
      assert.ok(resolved[0].text.includes("中文参考"));
      assert.ok(resolved[0].text.includes("第二段😀"));
      assert.ok(resolved[0].paragraphs >= 3);
      assert.ok(
        resolved[0].bold &&
          resolved[0].math &&
          resolved[0].image &&
          resolved[0].hyperlink,
      );
      assert.ok(resolved[2].text.includes("另一说明"));
      assert.ok(proof.notes.every((note) => !note.text.includes("↩")));
      assert.ok(!proof.bodyText.includes("中文参考"));
      assert.ok(
        proof.hasExternalLinkRelationship && proof.hasImageRelationship,
      );
      assert.equal(proof.imageReferences.length, 2);
      for (const reference of proof.imageReferences) {
        assert.ok(
          reference.resolved,
          `Unresolved footnote image ${reference.id}`,
        );
        assert.deepEqual(parts.get(reference.part), image);
      }
      return proof;
    }
    await replaceEditorSource(editor, source);
    await $("details.export-menu > summary").click();
    await exactButton("选择 DOCX 模板").then((button) =>
      button.waitForEnabled(),
    );
    async function selectReference(bytes, name) {
      await browser.execute(
        (base64, fileName) => {
          const bytes = Uint8Array.from(window.atob(base64), (character) =>
            character.charCodeAt(0),
          );
          const data = new DataTransfer();
          data.items.add(
            new window.File([bytes], fileName, {
              type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            }),
          );
          const input = document.querySelector(
            '[aria-label="选择 DOCX 模板文件"]',
          );
          input.files = data.files;
          input.dispatchEvent(new window.Event("change", { bubbles: true }));
        },
        bytes.toString("base64"),
        name,
      );
    }
    await selectReference(reference, "公司报告.docx");
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("已选择 DOCX 模板"),
    );
    const manifestPath = path.join(
      directory,
      "app-data",
      "docx-templates",
      "current.json",
    );
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    assert.equal(manifest.template.name, "公司报告.docx");
    assert.deepEqual(
      await readFile(
        path.join(path.dirname(manifestPath), manifest.template.id),
      ),
      reference,
    );
    await waitForRecoverySource(source);
    await browser.refresh();
    editor = await $(
      '.editor-document-host:not([hidden]) [aria-label="Markdown 源码编辑器"]',
    );
    await editor.waitForDisplayed();
    await waitForSource(editor, source);
    await $("details.export-menu > summary").click();
    await browser.waitUntil(async () =>
      (await $(".export-panel").getText()).includes("DOCX 模板：公司报告.docx"),
    );
    const exportButton = await exactButton("导出 DOCX（Pandoc）");
    async function waitForDocxExport() {
      await browser.waitUntil(
        async () => {
          const notice = await $(".document-notice").getText();
          return (
            notice.includes("DOCX 已导出") || notice.includes("DOCX 导出失败")
          );
        },
        { timeout: 30_000 },
      );
      const notice = await $(".document-notice").getText();
      assert.ok(notice.includes("DOCX 已导出"), notice);
      return notice;
    }
    await exportButton.waitForEnabled();
    await exportButton.click();
    const exportNotice = await waitForDocxExport();
    const target = path.join(directory, "docx-output.docx");
    const exported = await readFile(target);
    const parts = readDocxParts(exported);
    function assertStandaloneDiagram(packageParts) {
      const diagrams = [...packageParts.entries()].filter(
        ([name]) => name.startsWith("word/media/") && name.endsWith(".svg"),
      );
      assert.equal(diagrams.length, 1);
      const svg = diagrams[0][1].toString("utf8");
      assert.doesNotMatch(svg, /<(?:[a-z0-9_-]+:)?foreignObject\b/iu);
      const text = svg.replace(/<[^>]*>/gu, "");
      assert.ok(text.includes("开始") && text.includes("完成"));
      assert.match(svg, /<text\b/u);
      return {
        nativeSvgText: true,
        htmlLabelsAbsent: true,
        labels: ["开始", "完成"],
      };
    }
    const diagramLabels = assertStandaloneDiagram(parts);
    const nativeNotes = assertNativeFootnotes(parts);
    const body = parts.get("word/document.xml").toString("utf8");
    const paragraphs = [...body.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/gu)]
      .map((match) => match[1])
      .join("");
    assert.ok(paragraphs.includes("原生 DOCX 验收"));
    assert.ok(paragraphs.startsWith("原生 DOCX 验收"));
    assert.doesNotMatch(body, /<w:pStyle\b[^>]*w:val="Title"/u);
    assert.ok(body.includes("<m:oMath"));
    assert.ok(body.includes("<w:tbl>"));
    assert.ok(body.includes("landscape"));
    assert.ok(!body.includes("TEMPLATE BODY MUST NOT APPEAR"));
    assert.ok(
      parts.get("word/styles.xml").toString("utf8").includes("Microsoft YaHei"),
    );
    assert.ok(
      parts
        .get("word/header1.xml")
        .toString("utf8")
        .includes("REFERENCE HEADER"),
    );
    assert.ok(
      parts
        .get("word/footer1.xml")
        .toString("utf8")
        .includes("REFERENCE FOOTER"),
    );
    assert.ok(
      [...parts.keys()].filter((name) => name.startsWith("word/media/"))
        .length >= 2,
    );
    await writeFile(path.join(directory, "docx-with-template.docx"), exported);
    await writeFile(
      path.join(directory, "docx-proof.json"),
      JSON.stringify(
        {
          notice: exportNotice,
          parts: [...parts.keys()],
          sourcePreserved: true,
          nativeNotes,
          diagramLabels,
        },
        null,
        2,
      ),
    );
    await browser.saveScreenshot(
      path.join(directory, "docx-reference-active-native.png"),
    );
    await waitForSource(editor, source);
    await selectReference(Buffer.from("invalid DOCX"), "坏.docx");
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("DOCX 模板选择失败"),
    );
    assert.deepEqual(
      await readFile(manifestPath),
      Buffer.from(JSON.stringify(manifest)),
    );
    assert.deepEqual(await readFile(target), exported);
    const clear = await exactButton("使用默认 DOCX 样式");
    await clear.waitForEnabled();
    await clear.click();
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("DOCX 已恢复默认样式"),
    );
    await exportButton.waitForEnabled();
    await exportButton.click();
    await waitForDocxExport();
    const normal = readDocxParts(await readFile(target));
    await writeFile(
      path.join(directory, "docx-default.docx"),
      await readFile(target),
    );
    const defaultNativeNotes = assertNativeFootnotes(normal);
    assert.ok(defaultNativeNotes.bodyText.startsWith("原生 DOCX 验收"));
    assert.doesNotMatch(
      normal.get("word/document.xml").toString("utf8"),
      /<w:pStyle\b[^>]*w:val="Title"/u,
    );
    const defaultDiagramLabels = assertStandaloneDiagram(normal);
    await writeFile(
      path.join(directory, "docx-footnotes-proof.json"),
      JSON.stringify(
        {
          withTemplate: nativeNotes,
          defaultTemplate: defaultNativeNotes,
          diagramLabels,
          defaultDiagramLabels,
        },
        null,
        2,
      ),
    );
    assert.ok(
      !normal.get("word/document.xml").toString("utf8").includes("landscape"),
    );
    assert.ok(
      !normal
        .get("word/styles.xml")
        .toString("utf8")
        .includes("Microsoft YaHei"),
    );
    assert.deepEqual(await readFile(referencePath), reference);
    const lastOutput = await readFile(target);
    const invalidSource =
      "# 失败保护\n\n![缺失资源](https://example.com/no-image.png)";
    await $("details.export-menu > summary").click();
    await replaceEditorSource(editor, invalidSource);
    await $("details.export-menu > summary").click();
    await exportButton.waitForEnabled();
    await exportButton.click();
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes(
        "第 1 张图片（缺失资源）",
      ),
    );
    assert.deepEqual(await readFile(target), lastOutput);
    await waitForSource(editor, invalidSource);
    await $("details.export-menu > summary").click();
    await replaceEditorSource(editor, source);
    await $("details.export-menu > summary").click();
    await waitForSource(editor, source);
    await browser.saveScreenshot(
      path.join(directory, "docx-template-native.png"),
    );
    await $("details.export-menu > summary").click();
  });

  it("prepares a decoded native print document without changing the source", async () => {
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const directory = process.env.MDEDITOR_NATIVE_RUN_DIR;
    const imageBytes = await readFile(nativeImagePath(directory));
    const source = `# 原生打印验收\n\n![流程图](data:image/png;base64,${imageBytes.toString("base64")})\n\n\`\`\`text\n${"长代码abcdef".repeat(30)}\n\`\`\``;
    await replaceEditorSource(editor, source);
    await browser.execute(() => {
      // Only the dialog is intercepted: production code waits for the real
      // native WebView fonts and image decoder before calling this function.
      window.__nativePrintProbe = null;
      window.__nativePrintDebug = {
        added: 0,
        loads: 0,
        patched: 0,
        error: null,
      };
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const frame of record.addedNodes) {
            if (
              frame.nodeName !== "IFRAME" ||
              !frame.classList.contains("document-print-frame")
            )
              continue;
            window.__nativePrintDebug.added += 1;
            observer.disconnect();
            const patchPrint = () => {
              const child = frame.contentWindow;
              const printed = frame.contentDocument;
              if (!child || !printed) return;
              const intercept = () => {
                window.__nativePrintProbe = {
                  sandbox: frame.getAttribute("sandbox"),
                  fontState: printed.fonts.status,
                  imageCount: printed.images.length,
                  imagesReady: [...printed.images].every(
                    (image) => image.complete && image.naturalWidth > 0,
                  ),
                  text: printed.body.textContent,
                };
                const AfterPrintEvent = child.Event ?? Event;
                child.dispatchEvent(new AfterPrintEvent("afterprint"));
                frame.dispatchEvent(new Event("afterprint"));
              };
              try {
                Object.defineProperty(child, "print", {
                  configurable: true,
                  writable: true,
                  value: intercept,
                });
              } catch (error) {
                window.__nativePrintDebug.error = String(error);
                child.print = intercept;
              }
              window.__nativePrintDebug.patched += 1;
            };
            patchPrint();
            frame.addEventListener("load", () => {
              window.__nativePrintDebug.loads += 1;
              patchPrint();
            });
          }
        }
      });
      observer.observe(document.body, { childList: true });
    });
    const menu = await $("details.export-menu");
    if ((await menu.getAttribute("open")) === null)
      await $("summary=导出").click();
    await exactButton("打印 / PDF").then(async (button) => {
      await button.waitForEnabled();
      await button.scrollIntoView();
      await button.click();
    });
    try {
      await browser.waitUntil(
        async () =>
          (await browser.execute(() => window.__nativePrintProbe)) !== null,
      );
    } catch (error) {
      const diagnostics = await browser.execute(() => {
        const frame = document.querySelector(".document-print-frame");
        const printed = frame?.contentDocument;
        return {
          debug: window.__nativePrintDebug,
          notice: document.querySelector(".document-notice")?.textContent,
          exportOpen: document
            .querySelector("details.export-menu")
            ?.hasAttribute("open"),
          frameCount: document.querySelectorAll(".document-print-frame").length,
          readyState: printed?.readyState ?? null,
          fontState: printed?.fonts?.status ?? null,
          images: printed
            ? [...printed.images].map((img) => ({
                complete: img.complete,
                width: img.naturalWidth,
              }))
            : null,
        };
      });
      throw new Error(`Print probe timed out: ${JSON.stringify(diagnostics)}`, {
        cause: error,
      });
    }
    const probe = await browser.execute(() => window.__nativePrintProbe);
    assert.equal(probe.sandbox, "allow-modals allow-same-origin");
    assert.equal(probe.fontState, "loaded");
    assert.equal(probe.imageCount, 1);
    assert.equal(probe.imagesReady, true);
    assert.ok(probe.text.includes("原生打印验收"));
    assert.ok(probe.text.includes("长代码abcdef".repeat(30)));
    await browser.waitUntil(
      async () =>
        (await browser.execute(
          () => document.querySelectorAll(".document-print-frame").length,
        )) === 0,
    );
    await waitForSource(editor, source);
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("已打开系统打印"),
    );
    await browser.saveScreenshot(
      path.join(directory, "print-preparation-native.png"),
    );
  });

  it("protects footnote pairing during formatting and undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const original = "原生中文[^来源]\n\n[^来源]: 注释内容";
    await replaceEditorSource(editor, original);
    await dispatchEditorShortcut(editor, "a");
    await dispatchEditorShortcut(editor, "b");
    const changed = "**原生中文**[^来源]\n\n[^来源]: 注释内容";
    await waitForSource(editor, changed);
    assert.equal(
      await $('[data-format-command="bold"]').getAttribute("aria-pressed"),
      "true",
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, original);
    await dispatchEditorShortcut(editor, "z", true);
    await waitForSource(editor, changed);
    await $(".format-menu > summary").click();
    await browser.execute(
      (button) => button.click(),
      await $('[data-format-command="clearStyles"]'),
    );
    await waitForSource(editor, original);
  });

  it("navigates footnote definitions and returns to prose with independent edits in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const original = "原生正文[^来源]\n\n[^来源]: 注释内容";
    await replaceEditorSource(editor, original);
    const navigate = async () => {
      await $(".format-menu > summary").click();
      await browser.execute(
        (button) => button.click(),
        await $('[data-format-command="footnoteNavigate"]'),
      );
    };
    // The source replacement leaves the caret at the end of the definition.
    await navigate();
    await editor.addValue("续");
    await waitForSource(
      editor,
      original.replace("正文[^来源]", "正文[^来源]续"),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, original);
    await navigate();
    await editor.addValue("新");
    await waitForSource(editor, original.replace(": 注释", ": 新注释"));
    await navigate();
    await editor.addValue("续");
    await waitForSource(
      editor,
      original
        .replace("正文[^来源]", "正文[^来源]续")
        .replace(": 注释", ": 新注释"),
    );
    await dispatchEditorShortcut(editor, "z");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, original);
    await exactButton("混合").then((button) => button.click());
    await dispatchEditorShortcut(editor, "Home");
    await expectNativeAccessible("footnote navigation");
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "footnote-navigation-native.png",
      ),
    );
  });

  it("inserts and edits multi-paragraph footnotes with source and history intact in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const original = "# 原生中文😀";
    await replaceEditorSource(editor, original);
    await dispatchEditorShortcut(editor, "a");
    await $(".format-menu > summary").click();
    await $('[data-format-command="footnote"]').click();
    const content = await $("dialog.footnote-editor textarea");
    await content.waitForDisplayed();
    await content.setValue("**原生参考**\n\n第二段😀");
    await expectNativeAccessible("footnote editor");
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "footnote-editor-native.png",
      ),
    );
    // Avoid the embedded driver's extra post-click focus, as in history tests.
    await browser.execute(
      (button) => button.click(),
      await $('dialog.footnote-editor button[type="submit"]'),
    );
    const inserted =
      original + "[^1]\n\n[^1]: **原生参考**\n    \n    第二段😀";
    await waitForSource(editor, inserted);
    await browser.waitUntil(() =>
      browser.execute((element) => document.activeElement === element, editor),
    );
    await editor.addValue("续写");
    await waitForSource(editor, inserted.replace("[^1]\n", "[^1]续写\n"));
    await dispatchEditorShortcut(editor, "z");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, original);
    await dispatchEditorShortcut(editor, "z", true);
    await waitForSource(editor, inserted);
    await $(".format-menu > summary").click();
    await $('[data-format-command="footnote"]').click();
    const editedContent = await $("dialog.footnote-editor textarea");
    await editedContent.waitForDisplayed();
    assert.equal(await editedContent.getValue(), "**原生参考**\n\n第二段😀");
    await editedContent.setValue("修改说明\n\n末段");
    await browser.execute(
      (button) => button.click(),
      await $('dialog.footnote-editor button[type="submit"]'),
    );
    await waitForSource(
      editor,
      inserted.replace(
        "**原生参考**\n    \n    第二段😀",
        "修改说明\n    \n    末段",
      ),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, inserted);
    await exactButton("混合").then((button) => button.click());
    await dispatchEditorShortcut(editor, "Home");
    await browser.waitUntil(async () =>
      (
        await $(
          '.editor-document-host:not([hidden]) [data-md-extension-preview="footnote-definition"]',
        ).getText()
      ).includes("第二段😀"),
    );
    assert.equal(
      await $(
        ".editor-document-host:not([hidden]) .cm-md-footnote-label",
      ).getText(),
      "脚注 1",
    );
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "footnote-authoring-labels-native.png",
      ),
    );
  });

  it("keeps a preview cell editing after inserting its footnote definition in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const original = "| 名称 | 状态 |\n| --- | --- |\n| 中文 | 保留 |";
    await replaceEditorSource(editor, original);
    await exactButton("混合").then((button) => button.click());
    await $(
      ".editor-document-host:not([hidden]) .cm-md-table-preview td",
    ).doubleClick();
    const cell = await $(
      ".editor-document-host:not([hidden]) .cm-md-cell-input",
    );
    await cell.waitForDisplayed();
    // End is inserted as a private-use glyph by the embedded driver. Position
    // the public input selection and let its real select listener synchronize.
    await browser.execute((element) => {
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
      element.dispatchEvent(new window.Event("select", { bubbles: true }));
    }, cell);
    await $(".format-menu > summary").click();
    await $('[data-format-command="footnote"]').click();
    await $("dialog.footnote-editor textarea").setValue("单元格说明");
    await browser.execute(
      (button) => button.click(),
      await $('dialog.footnote-editor button[type="submit"]'),
    );
    await cell.waitForDisplayed();
    await browser.waitUntil(() =>
      browser.execute((element) => document.activeElement === element, cell),
    );
    assert.equal(await cell.getValue(), "中文[^1]");
    await cell.addValue("A");
    await browser.keys(Key.Tab);
    await browser.waitUntil(
      async () =>
        (await $(
          ".editor-document-host:not([hidden]) .cm-md-cell-input",
        ).getValue()) === "保留",
    );
    await exactButton("源码").then((button) => button.click());
    await waitForSource(
      editor,
      original.replace("中文", "中文[^1]A") + "\n\n[^1]: 单元格说明",
    );
    await dispatchEditorShortcut(editor, "z");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, original);
  });

  it("previews and inserts all diagram templates with undo and editable labels in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const [id, label] of [
      ["flowchart", "处理事项"],
      ["sequence", "请求内容"],
      ["class", "用户"],
      ["state", "处理中"],
      ["gantt", "项目计划"],
      ["pie", "数据占比"],
    ]) {
      await replaceEditorSource(editor, "原生中文正文😀");
      await dispatchEditorShortcut(editor, "a");
      await $(".format-menu > summary").click();
      await $('[data-format-command="diagram"]').click();
      const select = await $("dialog.diagram-insertion select");
      await select.waitForDisplayed();
      await select.selectByAttribute("value", id);
      // Embedded driver's option.click() does not perform the native select
      // default action. Use the same public change event as settings tests.
      await browser.execute(
        (element, value) => {
          element.value = value;
          element.dispatchEvent(new window.Event("change", { bubbles: true }));
        },
        select,
        id,
      );
      assert.equal(await select.getValue(), id);
      const typeName = await select.$(`option[value="${id}"]`).getText();
      await browser.waitUntil(
        async () =>
          (await $(".diagram-insertion-preview").getAttribute("aria-label")) ===
          `${typeName}模板预览`,
      );
      await $("dialog.diagram-insertion svg").waitForDisplayed();
      await browser.waitUntil(
        async () => (await $(".diagram-insertion-status").getText()) === "",
      );
      if (id === "flowchart") {
        await expectNativeAccessible("diagram template picker");
        await browser.saveScreenshot(
          path.join(
            process.env.MDEDITOR_NATIVE_RUN_DIR,
            "diagram-picker-native.png",
          ),
        );
      }
      // tauri-driver's click adds focus() after click(); execute the real button's
      // click handler without that extra driver focus, as in history-control tests.
      await browser.execute(
        (button) => button.click(),
        await $('dialog.diagram-insertion button[type="submit"]'),
      );
      await browser.waitUntil(() =>
        browser.execute(
          (element) => document.activeElement === element,
          editor,
        ),
      );
      const inserted = await readEditorSource(editor);
      assert.ok(inserted.startsWith("原生中文正文😀\n\n```mermaid\n"));
      assert.equal(
        await browser.execute(() => window.getSelection()?.toString()),
        label,
      );
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, "原生中文正文😀");
      await dispatchEditorShortcut(editor, "z", true);
      await waitForSource(editor, inserted);
      assert.equal(
        await browser.execute(() => window.getSelection()?.toString()),
        label,
      );
      await editor.addValue("中文新标签😀");
      await waitForSource(editor, inserted.replace(label, "中文新标签😀"));
    }
  });

  it("edits links and inserts chosen table dimensions in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await replaceEditorSource(editor, "中文🙂");
    await dispatchEditorShortcut(editor, "a");
    await browser.keys([primaryModifier, "k"]);
    const address = await $('.writing-insertion input[aria-label="链接地址"]');
    await address.waitForDisplayed();
    assert.equal(
      await $('.writing-insertion input[aria-label="链接文字"]').getValue(),
      "中文🙂",
    );
    await address.setValue("章节 one.md#标题");
    await expectNativeAccessible("link insertion");
    await browser.saveScreenshot(
      path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, "link-editor-native.png"),
    );
    await browser.execute(
      (button) => button.click(),
      await $('.writing-insertion button[type="submit"]'),
    );
    await browser.waitUntil(() =>
      browser.execute((element) => document.activeElement === element, editor),
    );
    await waitForSource(editor, "[中文🙂](<章节 one.md#标题>)");
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, "中文🙂");
    const tableAction = await $('[data-format-command="table"]');
    if (!(await tableAction.isDisplayed()))
      await $(".format-menu > summary").click();
    await tableAction.click();
    await $('.writing-insertion input[aria-label="表格列数"]').setValue("4");
    await $('.writing-insertion input[aria-label="表格数据行数"]').setValue(
      "2",
    );
    await expectNativeAccessible("table insertion");
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "table-insertion-native.png",
      ),
    );
    // The embedded driver focuses the clicked button after its handler. Use the
    // actual submit handler and verify the application's returned table caret.
    await browser.execute(
      (button) => button.click(),
      await $('.writing-insertion button[type="submit"]'),
    );
    const table =
      "中文🙂\n\n| 列 1 | 列 2 | 列 3 | 列 4 |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  |  |  |  |";
    await waitForSource(editor, table);
    const waitForCellCaret = async (expectedLine, expectedOffset) => {
      let observed;
      try {
        await browser.waitUntil(
          async () => {
            observed = await browser.execute((element) => {
              const selection = window.getSelection();
              const node = selection?.focusNode;
              const line = node
                ? (node.nodeType === 3 ? node.parentElement : node).closest?.(
                    ".cm-line",
                  )
                : null;
              let offset = null;
              if (node && line && element.contains(node)) {
                const prefix = document.createRange();
                prefix.selectNodeContents(line);
                prefix.setEnd(node, selection.focusOffset);
                offset = prefix.toString().length;
              }
              return {
                focused: document.activeElement === element,
                collapsed: selection?.isCollapsed === true,
                line: line?.textContent ?? null,
                offset,
              };
            }, editor);
            return (
              observed.focused &&
              observed.collapsed &&
              observed.line === expectedLine &&
              observed.offset === expectedOffset
            );
          },
          { timeout: 10_000, interval: 50 },
        );
      } catch {
        throw new Error(
          `Automatic table caret did not reach ${JSON.stringify({ line: expectedLine, offset: expectedOffset })}; observed ${JSON.stringify(observed)}`,
        );
      }
      return observed;
    };
    const firstCellCaret = await waitForCellCaret("|  |  |  |  |", 2);
    await editor.addValue("单元格");
    await browser.keys(Key.Tab);
    const secondCellCaret = await waitForCellCaret(
      "| 单元格 |  |  |  |",
      "| 单元格 | ".length,
    );
    await editor.addValue("第二列");
    await waitForSource(
      editor,
      table.replace("|  |  |  |  |", "| 单元格 | 第二列 |  |  |"),
    );
    await browser.keys([primaryModifier, "z"]);
    await browser.keys([primaryModifier, "z"]);
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, "中文🙂");
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "table-insertion-caret-proof.json",
      ),
      JSON.stringify(
        {
          firstCellCaret,
          secondCellCaret,
          sourceRestored: true,
          manualCaretPlacement: false,
        },
        null,
        2,
      ) + "\n",
    );
  });

  it("removes a partial nested style and unifies mixed blocks in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await replaceEditorSource(editor, "***ABCD***");
    await selectEditorRange(editor, 4, 6);
    await browser.waitUntil(
      async () =>
        (await browser.execute(() => window.getSelection()?.toString())) ===
        "BC",
    );
    await $('[data-format-command="bold"]').click();
    const partial = "***A***<!---->*BC*<!---->***D***";
    await waitForSource(editor, partial);
    await browser.waitUntil(
      async () =>
        (await $('[data-format-command="bold"]').getAttribute(
          "aria-pressed",
        )) === "false" &&
        (await $('[data-format-command="italic"]').getAttribute(
          "aria-pressed",
        )) === "true",
    );
    assert.equal(
      await $('[data-format-command="bold"]').getAttribute("aria-pressed"),
      "false",
    );
    assert.equal(
      await $('[data-format-command="italic"]').getAttribute("aria-pressed"),
      "true",
    );
    await exactButton("混合").then((button) => button.click());
    assert.equal(
      await $$('.cm-md-hidden-syntax[data-md-source-mark="<!---->"]').length,
      2,
    );
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "partial-nested-native.png",
      ),
    );
    await exactButton("源码").then((button) => button.click());
    await editor.click();
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, "***ABCD***");
    const mixed = "# **标题**\n\n- 清单";
    await replaceEditorSource(editor, mixed);
    await dispatchEditorShortcut(editor, "a");
    await $('[data-format-command="bold"]').click();
    await waitForSource(editor, "# **标题**\n\n- **清单**");
    await editor.addValue("中文🙂");
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, "# **标题**\n\n- **清单**");
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, mixed);
  });

  it("opens the current image from the toolbar and restores editing focus", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const source = '![原描述](assets/example.png "标题")';
    await replaceEditorSource(editor, source);
    await editor.click();
    await browser.keys([primaryModifier, Key.Home]);
    await browser.keys(Key.ArrowRight);
    const action = await $('[data-format-command="image"]');
    if (!(await action.isDisplayed()))
      await $(".format-menu > summary").click();
    await action.click();
    const description = await $(
      '.image-operations input[aria-label="图片描述"]',
    );
    await description.waitForDisplayed();
    assert.equal(await description.getValue(), "原描述");
    await description.setValue("中文🙂架构图");
    await expectNativeAccessible("current image editor");
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "image-toolbar-native.png",
      ),
    );
    await exactButton("应用修改").then((button) => button.click());
    await waitForSource(editor, '![中文🙂架构图](assets/example.png "标题")');
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, source);
  });

  it("continues caret text styles and commits preview-cell composition in the real WebView", async () => {
    await browser.switchToWindow("main");
    // Keep a rendered table in a hidden tab so cell operations must target the
    // active document rather than whichever preview appears first in the DOM.
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const hiddenEditor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await replaceEditorSource(hiddenEditor, "| hidden |\n| --- |\n| old |");
    await exactButton("混合").then((button) => button.click());
    await $(
      ".editor-document-host:not([hidden]) .cm-md-table-preview td",
    ).waitForDisplayed();
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await replaceEditorSource(editor, "开头 ");
    await moveCaretToEnd(editor);
    // The embedded driver focuses the clicked button after its handler, which
    // causes WebKit's following Send Keys call to reset the caret to offset 0.
    await browser.execute(
      (button) => button.click(),
      await $('[data-format-command="bold"]'),
    );
    await browser.waitUntil(() =>
      browser.execute((element) => document.activeElement === element, editor),
    );
    await browser.executeAsync((done) =>
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => done()),
      ),
    );
    await waitForSource(editor, "开头 ");
    await editor.addValue("中文🙂");
    await editor.addValue("连续");
    await waitForSource(editor, "开头 **中文🙂连续**");
    await browser.waitUntil(
      async () =>
        (await $('[data-format-command="bold"]').getAttribute(
          "aria-pressed",
        )) === "true",
    );
    assert.equal(
      await $('[data-format-command="bold"]').getAttribute("aria-pressed"),
      "true",
    );
    await exactButton("混合").then((button) => button.click());
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        "，12 字符，",
      ),
    );
    await browser.saveScreenshot(
      path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, "caret-typing-native.png"),
    );
    await browser.execute(
      (button) => button.click(),
      await $('[data-format-command="bold"]'),
    );
    await browser.waitUntil(() =>
      browser.execute((element) => document.activeElement === element, editor),
    );
    await browser.executeAsync((done) =>
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => done()),
      ),
    );
    await editor.addValue("结束");
    await waitForSource(editor, "开头 **中文🙂连续**结束");
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, "开头 **中文🙂连续**");
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, "开头 ");
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(editor, "| 列 |\n| --- |\n| AB |");
    await exactButton("混合").then((button) => button.click());
    const firstPreviewCell = await $(".cm-md-table-preview td");
    assert.equal(
      await browser.execute(
        (element) => Boolean(element.closest(".editor-document-host[hidden]")),
        firstPreviewCell,
      ),
      true,
    );
    await $(
      ".editor-document-host:not([hidden]) .cm-md-table-preview td",
    ).doubleClick();
    const cell = await $(
      ".editor-document-host:not([hidden]) .cm-md-cell-input",
    );
    // The embedded driver emits a private-use glyph for an unmodified End key.
    // Set the textarea caret and route selection through its production handler.
    await browser.execute((element) => {
      element.setSelectionRange(element.value.length, element.value.length);
      element.dispatchEvent(new Event("select", { bubbles: true }));
    }, cell);
    await $('[data-format-command="italic"]').click();
    await browser.execute((element) => {
      const prefix = element.value;
      element.dataset.compositionIdentity = "native-caret-stable";
      element.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      );
      for (const text of ["zhong", "中文🙂"]) {
        element.value = prefix + text;
        element.setSelectionRange(element.value.length, element.value.length);
        element.dispatchEvent(
          new InputEvent("input", {
            bubbles: true,
            inputType: "insertCompositionText",
            data: text,
            isComposing: true,
          }),
        );
        if (!element.isConnected || element.value !== prefix + text)
          throw new Error("composition changed before commit");
      }
      element.dispatchEvent(
        new CompositionEvent("compositionend", {
          bubbles: true,
          data: "中文🙂",
        }),
      );
    }, cell);
    await browser.waitUntil(
      async () => (await cell.getValue()) === "AB*中文🙂*",
    );
    assert.equal(
      await cell.getAttribute("data-composition-identity"),
      "native-caret-stable",
    );
    await waitForSource(editor, "| 列 |\n| --- |\n| AB*中文🙂* |");
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        "，23 字符，",
      ),
    );
    await browser.saveScreenshot(
      path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, "cell-typing-native.png"),
    );
    await cell.click();
    await browser.waitUntil(
      async () =>
        await browser.execute(
          (element) => document.activeElement === element,
          cell,
        ),
    );
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, "| 列 |\n| --- |\n| AB |");
    await cell.addValue("|");
    await waitForSource(editor, "| 列 |\n| --- |\n| AB\\| |");
    await browser.execute((element) => {
      element.setSelectionRange(0, element.value.length);
      element.dispatchEvent(new Event("select", { bubbles: true }));
    }, cell);
    await $(".format-menu > summary").click();
    await $('[data-format-command="inlineCode"]').click();
    await waitForSource(editor, "| 列 |\n| --- |\n| `AB\\|` |");
    assert.equal(await cell.getValue(), "`AB\\|`");
    await cell.click();
    await browser.waitUntil(
      async () =>
        await browser.execute(
          (element) => document.activeElement === element,
          cell,
        ),
    );
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, "| 列 |\n| --- |\n| AB\\| |");
  });

  it("creates hybrid paragraphs and source line breaks in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await replaceEditorSource(editor, "甲");
    await exactButton("混合").then((button) => button.click());
    await editor.click();
    await browser.keys([primaryModifier, Key.End]);
    await browser.keys(Key.Enter);
    await editor.addValue("乙");
    await dispatchEnterChord(editor, { shift: true });
    await editor.addValue("丙");
    await waitForSource(editor, "甲\n\n乙\n丙");
    await exactButton("源码").then((button) => button.click());
    await editor.click();
    await browser.keys([primaryModifier, Key.End]);
    await browser.keys(Key.Enter);
    await editor.addValue("丁");
    await waitForSource(editor, "甲\n\n乙\n丙\n丁");
  });

  it("navigates WebView table boundaries with reversible cell and row breaks", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const original = "| 列 |\n| --- |\n| ABCD |";
    await replaceEditorSource(editor, original);
    await exactButton("混合").then((button) => button.click());
    // Dismiss a formatting panel retained by an earlier workflow.
    await $(".statusbar").click();
    await $(
      ".editor-document-host:not([hidden]) .cm-md-table-preview td",
    ).click();
    const cell = await $(
      ".editor-document-host:not([hidden]) .cm-md-cell-input",
    );
    await browser.execute((element) => {
      element.setSelectionRange(1, 3, "backward");
      element.dispatchEvent(new Event("select", { bubbles: true }));
    }, cell);
    await $('[data-format-command="bold"]').click();
    await browser.waitUntil(async () => (await cell.getValue()) === "A**BC**D");
    assert.equal(
      await browser.execute((element) => element.selectionDirection, cell),
      "backward",
    );
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, original);
    await browser.execute((element) => {
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
      element.dispatchEvent(new Event("select", { bubbles: true }));
    }, cell);
    await dispatchEnterChord(cell, { shift: true });
    await cell.addValue("续行");
    const beforeRow = original.replace("ABCD", "ABCD<br>续行");
    await waitForSource(editor, beforeRow);
    await dispatchEnterChord(cell, { primary: true });
    await waitForSource(editor, beforeRow + "\n|  |");
    assert.equal(await cell.getValue(), "");
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, beforeRow);
    await browser.execute((element) => {
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
    }, cell);
    await browser.keys(Key.ArrowDown);
    await editor.addValue("正文");
    const expected = beforeRow + "\n\n正文";
    await waitForSource(editor, expected);
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        "，28 字符，",
      ),
    );
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "table-boundary-native.png",
      ),
    );
    await expectNativeAccessible("Native table boundary writing");
    await browser.keys([primaryModifier, "z"]);
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, beforeRow);
  });

  it("replaces cross-block selections with a paragraph in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "[**ABCD**](one.md)\n\n| A |\n| --- |\n| B |\n\n*EFGH*";
    await replaceEditorSource(editor, text);
    await $(".statusbar").click();
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    await browser.waitUntil(
      async () =>
        (
          await browser.execute(() => window.getSelection()?.toString())
        ).replaceAll("\n", "") ===
        text.slice(text.indexOf("CD"), text.indexOf("GH")).replaceAll("\n", ""),
    );
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      text.slice(text.indexOf("CD"), text.indexOf("GH")),
      "paragraph-hybrid-selection-proof.json",
    );
    await browser.keys(Key.Enter);
    await waitForSource(editor, "[**AB**](one.md)\n\n*GH*");
    await editor.addValue("正文");
    await waitForSource(editor, "[**AB**](one.md)\n\n正文*GH*");
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        "，22 字符，",
      ),
    );
    for (const menu of await $$(".editor-toolbar > details[open] > summary"))
      await menu.click();
    await browser.waitUntil(
      async () => (await $$(".editor-toolbar > details[open]")).length === 0,
    );
    await browser.execute((element) => element.focus(), editor);
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "selection-paragraph-native.png",
      ),
    );
    await browser.keys([primaryModifier, "z"]);
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, text);
  });

  it("deletes a cross-block selection and retains its heading in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "**ABCD**\n---\n\n*EFGH*";
    await replaceEditorSource(editor, text);
    await $(".statusbar").click();
    await selectEditorRange(editor, text.indexOf("CD"), text.indexOf("GH"));
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      text.slice(text.indexOf("CD"), text.indexOf("GH")),
      "delete-hybrid-selection-proof.json",
    );
    await browser.keys(Key.Delete);
    await waitForSource(editor, "## **AB**<!---->*GH*");
    await editor.addValue("X");
    await waitForSource(editor, "## **ABX**<!---->*GH*");
    await browser.waitUntil(
      async () => (await $(".paragraph-menu > summary").getText()) === "标题 2",
    );
    await browser.keys([primaryModifier, "z"]);
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, text);
  });

  it("types over a reverse cross-table selection and continues its link style in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "[**ABCD**](one.md)\n\n| A |\n| --- |\n| B |\n\n*EFGH*";
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    const beforeSwitch = await browser.execute(() => ({
      selected: window.getSelection()?.toString(),
      statistics: document
        .querySelector(".selection-statistics")
        ?.getAttribute("aria-label"),
    }));
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      text.slice(text.indexOf("CD"), text.indexOf("GH")),
      "selection-input-hybrid-settled-proof.json",
    );
    const afterSwitch = await browser.execute((element) => {
      const before = {
        selected: window.getSelection()?.toString(),
        statistics: document
          .querySelector(".selection-statistics")
          ?.getAttribute("aria-label"),
      };
      element.addEventListener(
        "beforeinput",
        (event) => {
          element.dataset.selectionInputProof = JSON.stringify({
            data: event.data,
            inputType: event.inputType,
            cancelable: event.cancelable,
            composing: event.isComposing,
            selected: window.getSelection()?.toString(),
            statistics: document
              .querySelector(".selection-statistics")
              ?.getAttribute("aria-label"),
          });
        },
        { once: true, capture: true },
      );
      return before;
    }, editor);
    await editor.addValue("正文");
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "selection-input-proof.json",
      ),
      JSON.stringify(
        {
          beforeSwitch,
          afterSwitch,
          input: await editor.getAttribute("data-selection-input-proof"),
          source: await readEditorSource(editor),
        },
        null,
        2,
      ),
    );
    await waitForSource(editor, "[**AB正文**](one.md)<!---->*GH*");
    await editor.addValue("继续");
    await waitForSource(editor, "[**AB正文继续**](one.md)<!---->*GH*");
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        "，31 字符，",
      ),
    );
    for (const menu of await $$(".editor-toolbar > details[open] > summary"))
      await menu.click();
    await browser.execute((element) => element.focus(), editor);
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "selection-typing-native.png",
      ),
    );
    await browser.keys([primaryModifier, "z"]);
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, text);
  });

  it("replaces a cross-table selection with literal paragraphs and continues its link in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text =
      '[**ABCD**](one.md "title")\n\n| A |\n| --- |\n| B |\n\n[EFGH](two.md)';
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      text.slice(text.indexOf("CD"), text.indexOf("GH")),
      "multiline-selection-hybrid-settled-proof.json",
    );
    await editor.addValue("首*🙂\n末");
    const replacement =
      '[**AB首\\*🙂**](one.md "title")\n\n[**末**](one.md "title")[GH](two.md)';
    await waitForSource(editor, replacement);
    await editor.addValue("继续");
    const expected =
      '[**AB首\\*🙂**](one.md "title")\n\n[**末继续**](one.md "title")[GH](two.md)';
    await waitForSource(editor, expected);
    assert.equal(
      await browser.execute(
        (element) => element.querySelector(".cm-line")?.textContent,
        editor,
      ),
      "AB首*🙂",
    );
    await browser.waitUntil(
      async () =>
        (await $('[data-format-command="link"]').getAttribute(
          "aria-pressed",
        )) === "true",
    );
    const characters = [...expected.replaceAll("\n", "").normalize("NFC")]
      .length;
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        `，${characters} 字符，`,
      ),
    );
    for (const menu of await $$(".editor-toolbar > details[open] > summary"))
      await menu.click();
    await browser.execute((element) => element.focus(), editor);
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "multiline-link-input-native.png",
      ),
    );
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, replacement);
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, text);
  });

  it("replaces a reverse cross-table selection with one line break in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text =
      '[**ABCD**](one.md "title")\n\n| A |\n| --- |\n| B |\n\n[*EFGH*](two.md "other")';
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      text.slice(text.indexOf("CD"), text.indexOf("GH")),
      "line-hybrid-selection-proof.json",
    );
    const prevented = await browser.execute((element) => {
      element.focus();
      let prevented = false;
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, {
          key: "Enter",
          code: "Enter",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperties(event, {
          keyCode: { value: 13 },
          which: { value: 13 },
        });
        element.dispatchEvent(event);
        if (type === "keydown") prevented = event.defaultPrevented;
      }
      return prevented;
    }, editor);
    assert.equal(prevented, true);
    const replacement = '[**AB**](one.md "title")\n[*GH*](two.md "other")';
    await waitForSource(editor, replacement);
    await browser.waitUntil(
      async () => !(await $(".selection-statistics").isExisting()),
    );
    await browser.execute((element) => element.focus(), editor);
    await editor.addValue("正文🙂");
    await waitForSource(
      editor,
      '[**AB**](one.md "title")\n正文🙂[*GH*](two.md "other")',
    );
    assert.equal(await editor.$(".cm-md-strong").getText(), "AB");
    assert.equal(await editor.$(".cm-md-emphasis").getText(), "GH");
    assert.deepEqual(
      await browser.execute(
        (element) => ({
          weight: window.getComputedStyle(
            element.querySelector(".cm-md-strong"),
          ).fontWeight,
          style: window.getComputedStyle(
            element.querySelector(".cm-md-emphasis"),
          ).fontStyle,
        }),
        editor,
      ),
      { weight: "750", style: "italic" },
    );
    for (const menu of await $$(".editor-toolbar > details[open] > summary"))
      await menu.click();
    await browser.execute((element) => element.focus(), editor);
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "selection-line-links-native.png",
      ),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, replacement);
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
  });

  it("continues caret-only multiline code inside its link in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = '[`ABCD`](one.md "title")';
    await replaceEditorSource(editor, text);
    await selectEditorRange(editor, text.indexOf("CD"), text.indexOf("CD") + 1);
    await browser.keys(Key.ArrowLeft);
    await browser.waitUntil(
      async () => !(await $(".selection-statistics").isExisting()),
    );
    await exactButton("混合").then((button) => button.click());
    await browser.execute((element) => element.focus(), editor);
    assert.equal(await $(".selection-statistics").isExisting(), false);
    await editor.addValue("首*🙂\n末`");
    const replacement =
      '[`AB首*🙂`](one.md "title")\n\n[``末`CD``](one.md "title")';
    await waitForSource(editor, replacement);
    await editor.addValue("继续");
    const expected =
      '[`AB首*🙂`](one.md "title")\n\n[``末`继续CD``](one.md "title")';
    await waitForSource(editor, expected);
    for (const command of ["inlineCode", "link"])
      await browser.waitUntil(
        async () =>
          (await $(`[data-format-command="${command}"]`).getAttribute(
            "aria-pressed",
          )) === "true",
      );
    assert.equal(
      await browser.execute(
        (element) => element.querySelector(".cm-md-code")?.textContent,
        editor,
      ),
      "AB首*🙂",
    );
    for (const menu of await $$(".editor-toolbar > details[open] > summary"))
      await menu.click();
    await browser.execute((element) => element.focus(), editor);
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "caret-multiline-code-native.png",
      ),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, replacement);
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
  });

  it("pastes rich Markdown and cuts a selection while retaining both link ends in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "[**ABCD**](one.md)\n\n## selected\n\n[EFGH](two.md)";
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    await exactButton("混合").then((button) => button.click());
    await browser.execute((element) => {
      element.focus();
      const data = new DataTransfer();
      data.setData("text/plain", "code");
      data.setData(
        "text/html",
        '<pre><code class="language-js">code</code></pre>',
      );
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    }, editor);
    await waitForSource(
      editor,
      "[**AB**](one.md)\n\n```js\ncode\n```\n\n[GH](two.md)",
    );
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, text);
    const copied = await browser.execute((element) => {
      element.focus();
      const data = new DataTransfer();
      element.dispatchEvent(
        new ClipboardEvent("cut", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
      return data.getData("text/plain");
    }, editor);
    assert.equal(copied, text.slice(text.indexOf("CD"), text.indexOf("GH")));
    await waitForSource(editor, "[**AB**](one.md)[GH](two.md)");
    await editor.addValue("X");
    await waitForSource(editor, "[**ABX**](one.md)[GH](two.md)");
    await browser.keys([primaryModifier, "z"]);
    await browser.keys([primaryModifier, "z"]);
    await waitForSource(editor, text);
  });

  it("copies a partial shared rich label and pastes its style, destination and title in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = '[**ABCD**][shared]\n\n[shared]: one.md "title"';
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("BC"),
      text.indexOf("BC") + 2,
      true,
    );
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      "BC",
      "clipboard-hybrid-selection-proof.json",
    );
    const copied = await copyEditorClipboard(editor);
    assert.equal(copied.plain, "BC");
    assert.equal(copied.markdown, "BC");
    assert.equal(copied.prevented, true);
    assert.ok(copied.html.includes("<strong>BC</strong>"));
    assert.ok(copied.html.includes('href="one.md"'));
    assert.ok(copied.html.includes('title="title"'));
    assert.ok(!copied.html.includes("[shared]"));
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "selection-clipboard-copy.json",
      ),
      JSON.stringify(copied, null, 2),
    );
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, text);
    await dispatchEditorShortcut(editor, "a");
    await browser.keys(Key.Backspace);
    await waitForSource(editor, "");
    await exactButton("混合").then((button) => button.click());
    await browser.execute(
      (element, html) => {
        element.focus();
        const data = new DataTransfer();
        data.setData("text/html", html);
        element.dispatchEvent(
          new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          }),
        );
      },
      editor,
      copied.html,
    );
    const expected = '[**BC**](<one.md> "title")';
    await waitForSource(editor, expected);
    await browser.waitUntil(() =>
      browser.execute((element) => {
        const strong = element.querySelector(".cm-md-strong");
        return (
          strong?.textContent === "BC" &&
          window.getComputedStyle(strong).fontWeight === "750"
        );
      }, editor),
    );
    await browser.execute((element) => {
      document
        .querySelectorAll("details[open]")
        .forEach((details) => details.removeAttribute("open"));
      element.focus();
    }, editor);
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "selection-clipboard-link-native.png",
      ),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, "");
  });

  it("joins a collapsed caret between styled links and retains typing context and undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = '[**AB**](one.md "first")\n\n[*CD*](two.md "second")';
    await replaceEditorSource(editor, text);
    await selectEditorRange(editor, text.indexOf("CD"), text.indexOf("CD") + 1);
    await browser.keys(Key.ArrowLeft);
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      '[*CD*](two.md "second")',
      "caret-join-hybrid-proof.json",
      true,
    );
    assert.equal(
      await browser.execute(() => window.getSelection()?.isCollapsed),
      true,
    );
    await browser.keys(Key.Backspace);
    const joined = '[**AB**](one.md "first")[*CD*](two.md "second")';
    await waitForSource(editor, joined);
    await editor.addValue("X");
    await waitForSource(
      editor,
      '[**ABX**](one.md "first")[*CD*](two.md "second")',
    );
    assert.equal(await editor.$(".cm-md-strong").getText(), "**ABX**");
    assert.equal(await editor.$(".cm-md-emphasis").getText(), "CD");
    assert.deepEqual(
      await browser.execute(
        (element) => ({
          weight: window.getComputedStyle(
            element.querySelector(".cm-md-strong"),
          ).fontWeight,
          style: window.getComputedStyle(
            element.querySelector(".cm-md-emphasis"),
          ).fontStyle,
        }),
        editor,
      ),
      { weight: "750", style: "italic" },
    );
    for (const menu of await $$(".editor-toolbar > details[open] > summary"))
      await menu.click();
    await browser.execute((element) => element.focus(), editor);
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "caret-block-links-native.png",
      ),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, joined);
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
  });

  it("joins collapsed heading and task boundaries in both directions in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const cases = [
      {
        text: "## **AB** ##\n\n*CD*",
        expected: "## **AB**<!---->*CD*",
        key: Key.Delete,
      },
      {
        text: "- [x] **AB**\n- [ ] *CD*",
        expected: "- [x] **AB**<!---->*CD*",
        key: Key.Backspace,
      },
    ];
    for (const [index, item] of cases.entries()) {
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, item.text);
      const caret =
        item.key === Key.Delete
          ? item.text.indexOf("AB") + 2
          : item.text.indexOf("CD");
      await selectEditorRange(editor, caret, caret + 1);
      await browser.keys(Key.ArrowLeft);
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        item.key === Key.Delete ? "## **AB** ##" : "- [ ] *CD*",
        `caret-join-boundary-${index}-proof.json`,
        true,
      );
      assert.equal(
        await browser.execute(() => window.getSelection()?.isCollapsed),
        true,
      );
      await browser.keys(item.key);
      await waitForSource(editor, item.expected);
      if (item.key === Key.Backspace) {
        assert.equal(
          (await editor.$$('[data-md-task-checkbox="true"]')).length,
          1,
        );
        assert.equal(
          await editor.$('[data-md-task-checkbox="true"]').isSelected(),
          true,
        );
      }
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, item.text);
    }
  });

  it("retains a partial code endpoint, literal multiline input and undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "```js\nABCD\n```\n\n*EFGH*";
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      text.slice(text.indexOf("CD"), text.indexOf("GH")),
      "structural-code-selection-proof.json",
    );
    await browser.keys(Key.Delete);
    await waitForSource(editor, "```js\nAB\n```\n\n*GH*");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
    await confirmHybridSelection(
      editor,
      text.slice(text.indexOf("CD"), text.indexOf("GH")),
      "structural-code-restored-selection-proof.json",
    );
    await editor.addValue("\n```\n*X* | Y");
    await waitForSource(editor, "````js\nAB\n```\n*X* | Y\n````\n\n*GH*");
    await editor.addValue("Q");
    await waitForSource(editor, "````js\nAB\n```\n*X* | YQ\n````\n\n*GH*");
    await browser.waitUntil(
      async () =>
        (await $('[data-format-command="codeBlock"]').getAttribute(
          "aria-pressed",
        )) === "true" &&
        (await $('[data-format-command="italic"]').getAttribute(
          "aria-pressed",
        )) === "false",
    );
    await confirmHybridSelection(
      editor,
      "*X* | YQ",
      "structural-code-caret-proof.json",
      true,
    );
    const characters = [
      ..."````js\nAB\n```\n*X* | YQ\n````\n\n*GH*".replaceAll("\n", ""),
    ].length;
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        `，${characters} 字符，`,
      ),
    );
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "structural-code-input-native.png",
      ),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, "````js\nAB\n```\n*X* | Y\n````\n\n*GH*");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
  });

  it("retains a partial table endpoint, link and cell input in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text =
      '| H | K |\n| :--- | ---: |\n| [**ABCD**](one.md "title") | selected |\n\n*EFGH*';
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      text.slice(text.indexOf("CD"), text.indexOf("GH")),
      "structural-table-selection-proof.json",
    );
    await editor.addValue("X|Z\nY");
    const replacement =
      '| H | K |\n| :--- | ---: |\n| [**ABX\\|Z<br>Y**](one.md "title") |  |\n\n*GH*';
    await waitForSource(editor, replacement);
    await editor.addValue("Q");
    await waitForSource(editor, replacement.replace("Y**", "YQ**"));
    await dispatchEditorShortcut(editor, "End");
    await $(".statusbar").click();
    await browser.waitUntil(
      async () => await editor.$(".cm-md-table-preview td a").isExisting(),
    );
    assert.equal(
      await editor.$(".cm-md-table-preview td a").getAttribute("href"),
      "one.md",
    );
    assert.equal(
      await editor.$(".cm-md-table-preview td a").getText(),
      "ABX|ZYQ",
    );
    assert.deepEqual(
      await browser.execute((element) => {
        const link = element.querySelector(".cm-md-table-preview td a");
        const strong = link.querySelector("strong");
        const br = strong.querySelector("br");
        const range = document.createRange();
        range.selectNodeContents(br.previousSibling);
        const first = range.getBoundingClientRect().top;
        range.selectNodeContents(br.nextSibling);
        return {
          title: link.getAttribute("title"),
          breaks: link.querySelectorAll("br").length,
          weight: window.getComputedStyle(strong).fontWeight,
          lineBelow: range.getBoundingClientRect().top > first,
        };
      }, editor),
      { title: "title", breaks: 1, weight: "700", lineBelow: true },
    );
    const characters = [
      ...replacement.replace("Y**", "YQ**").replaceAll("\n", ""),
    ].length;
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        `，${characters} 字符，`,
      ),
    );
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "structural-table-input-native.png",
      ),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, replacement);
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
  });

  it("splits nested prose links into correct list/quote containers through real WebView Enter handlers", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const label = '[**ABCD**](one.md "first")';
    for (const [id, [prefix, next, continuation]] of [
      ["> > ", "> >\n> > ", "> > "],
      ["> 3. ", "> 4. ", ">    "],
      ["- > ", "  >\n  > ", "  > "],
      ["- - ", "  - ", "    "],
    ].entries())
      for (const shift of [false, true]) {
        const text = prefix + label;
        await exactButton("源码").then((button) => button.click());
        await replaceEditorSource(editor, text);
        await selectEditorRange(
          editor,
          text.indexOf("CD"),
          text.indexOf("CD") + 1,
        );
        await browser.keys(Key.ArrowLeft);
        await exactButton("混合").then((button) => button.click());
        await confirmHybridSelection(
          editor,
          text,
          `nested-caret-${id}-${shift}.json`,
          true,
        );
        await dispatchEnterChord(editor, { shift });
        await waitForSource(
          editor,
          `${prefix}[**AB**](one.md "first")\n${shift ? continuation : next}[**CD**](one.md "first")`,
        );
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        await confirmHybridSelection(
          editor,
          text,
          `nested-caret-undo-${id}-${shift}.json`,
          true,
        );
      }
  });

  it("continues nested quote/list multiline input with retained links and independent undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const [id, [prefix, next]] of [
      ["- > ", "  >\n  > "],
      ["> 3. ", "> 4. "],
    ].entries()) {
      const text = prefix + '[**ABCD**](one.md "first")\n\nEnd';
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(
        editor,
        text.indexOf("CD"),
        text.indexOf("CD") + 1,
      );
      await browser.keys(Key.ArrowLeft);
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        text.split("\n")[0],
        `nested-input-caret-${id}.json`,
        true,
      );
      await editor.addValue("X\nY");
      const replacement = `${prefix}[**ABX**](one.md "first")\n${next}[**YCD**](one.md "first")\n\nEnd`;
      await waitForSource(editor, replacement);
      await editor.addValue("Q");
      await waitForSource(editor, replacement.replace("YCD", "YQCD"));
      await dispatchEditorShortcut(editor, "End");
      await $(".statusbar").click();
      await browser.waitUntil(
        async () => (await editor.$$(".cm-md-link")).length === 2,
      );
      const proof = await browser.execute(
        (element) => ({
          labels: [...element.querySelectorAll(".cm-md-link")].map(
            (node) => node.textContent,
          ),
          weight: window.getComputedStyle(
            element.querySelector(".cm-md-strong"),
          ).fontWeight,
        }),
        editor,
      );
      assert.deepEqual(proof.labels, ["ABX", "YQCD"]);
      assert.equal(proof.weight, "750");
      await writeFile(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          `nested-preview-${id}.json`,
        ),
        JSON.stringify(proof, null, 2),
      );
      await browser.saveScreenshot(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          id === 0 ? "nested-quote-native.png" : "nested-list-native.png",
        ),
      );
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, replacement);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
      await confirmHybridSelection(
        editor,
        text.split("\n")[0],
        `nested-input-undo-${id}.json`,
        true,
      );
    }
    const text = '> 9. [**ABCD**](one.md "first")\n> 10. *EFGH*\n> 12. keep';
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(editor, text);
    await selectEditorRange(editor, text.indexOf("CD"), text.indexOf("CD") + 1);
    await browser.keys(Key.ArrowLeft);
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      text.split("\n")[0],
      "nested-number-caret.json",
      true,
    );
    await editor.addValue("X\nY");
    await waitForSource(
      editor,
      '> 9. [**ABX**](one.md "first")\n> 10. [**YCD**](one.md "first")\n> 11. *EFGH*\n> 12. keep',
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
    await confirmHybridSelection(
      editor,
      text.split("\n")[0],
      "nested-number-undo.json",
      true,
    );
  });

  it("pastes Markdown blocks at nested carets and selections through WebView handlers with continued input and undo", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const label = '[**ABCD**](one.md "first")';
    const value = "```js\nconst z = 1;\n```";
    for (const [id, [prefix, continuation]] of [
      ["> > ", "> > "],
      ["- > ", "  > "],
      ["> 3. ", ">    "],
      ["- - ", "    "],
    ].entries())
      for (const caret of [true, false]) {
        const text = prefix + label + "\n\nEnd";
        await exactButton("源码").then((button) => button.click());
        await replaceEditorSource(editor, text);
        await selectEditorRange(
          editor,
          text.indexOf("CD"),
          text.indexOf("CD") + 1,
          true,
        );
        if (caret) await browser.keys(Key.ArrowLeft);
        await exactButton("混合").then((button) => button.click());
        await confirmHybridSelection(
          editor,
          caret ? text.split("\n")[0] : "C",
          `container-paste-${id}-${caret}.json`,
          caret,
        );
        const right = caret ? "CD" : "D";
        const expected = `${prefix}[**AB**](one.md "first")\n${continuation.trimEnd()}\n${continuation}\`\`\`js\n${continuation}const z = 1;\n${continuation}\`\`\`\n${continuation.trimEnd()}\n${continuation}[**${right}**](one.md "first")\n\nEnd`;
        const proof = await dispatchClipboardPaste(editor, value);
        assert.equal(proof.prevented, true);
        assert.equal(proof.hybrid, true);
        await waitForSource(editor, expected);
        await confirmHybridSelection(
          editor,
          continuation + `[**${right}**](one.md "first")`,
          `container-paste-after-${id}-${caret}.json`,
          true,
        );
        await editor.addValue("Q");
        await waitForSource(
          editor,
          expected.replace(`[**${right}**]`, `Q[**${right}**]`),
        );
        if (caret && (id === 1 || id === 2)) {
          await dispatchEditorShortcut(editor, "End");
          await $(".statusbar").click();
          await browser.waitUntil(
            async () => (await editor.$$(".cm-md-link")).length === 2,
          );
          const shown = await browser.execute(
            (element) => ({
              labels: [...element.querySelectorAll(".cm-md-link")].map(
                (node) => node.textContent,
              ),
              weight: window.getComputedStyle(
                element.querySelector(".cm-md-strong"),
              ).fontWeight,
              text: element.textContent,
            }),
            editor,
          );
          assert.deepEqual(shown.labels, ["AB", right]);
          assert.equal(shown.weight, "750");
          assert.match(shown.text, /const z = 1;/u);
          await writeFile(
            path.join(
              process.env.MDEDITOR_NATIVE_RUN_DIR,
              `container-paste-preview-${id}.json`,
            ),
            JSON.stringify(shown, null, 2),
          );
          await browser.saveScreenshot(
            path.join(
              process.env.MDEDITOR_NATIVE_RUN_DIR,
              id === 1
                ? "container-quote-paste-native.png"
                : "container-list-paste-native.png",
            ),
          );
        }
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, expected);
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        await confirmHybridSelection(
          editor,
          caret ? text.split("\n")[0] : "C",
          `container-paste-undo-${id}-${caret}.json`,
          caret,
        );
      }
  });

  it("chooses rich versus Source plain clipboard payloads while retaining container and undo", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = '- > [**ABCD**](one.md "first")';
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(editor, text);
    await selectEditorRange(editor, text.indexOf("CD"), text.indexOf("CD") + 1);
    await browser.keys(Key.ArrowLeft);
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      text,
      "container-rich-caret.json",
      true,
    );
    const richProof = await dispatchClipboardPaste(
      editor,
      "plain fallback",
      "<table><tr><th>C</th></tr><tr><td>D</td></tr></table>",
    );
    assert.equal(richProof.hybrid, true);
    // A table widget's source-block data starts at its first pipe, after the
    // surrounding container prefix. Verify the complete document in Source.
    const hybridSourceApproximation = await readEditorSource(editor);
    await exactButton("源码").then((button) => button.click());
    await browser.waitUntil(() =>
      browser.execute(
        (element) =>
          !element.closest(".cm-editor").classList.contains("cm-md-hybrid"),
        editor,
      ),
    );
    await waitForSource(
      editor,
      '- > [**AB**](one.md "first")\n  >\n  > | C |\n  > | --- |\n  > | D |\n  >\n  > [**CD**](one.md "first")',
    );
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "container-rich-source-proof.json",
      ),
      JSON.stringify(
        {
          hybridSourceApproximation,
          source: await readEditorSource(editor),
        },
        null,
        2,
      ),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
    await exactButton("源码").then((button) => button.click());
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("CD") + 1,
      true,
    );
    const sourceProof = await dispatchClipboardPaste(
      editor,
      "**literal**\nraw",
      "<h1>rich heading</h1>",
    );
    assert.equal(sourceProof.hybrid, false);
    await waitForSource(editor, text.replace("C", "**literal**\nraw"));
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "container-clipboard-mode-proof.json",
      ),
      JSON.stringify({ richProof, sourceProof }, null, 2),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
  });

  it("edits nested tables, extends their rows and columns, and returns to container prose in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const showSource = async (expected) => {
      await exactButton("源码").then((button) => button.click());
      await browser.waitUntil(() =>
        browser.execute(
          (element) =>
            !element.closest(".cm-editor").classList.contains("cm-md-hybrid"),
          editor,
        ),
      );
      await waitForSource(editor, expected);
    };
    const showTable = async () => {
      await exactButton("混合").then((button) => button.click());
      await dispatchEditorShortcut(editor, "End");
      await browser.waitUntil(
        async () => (await editor.$$(".cm-md-table-preview th")).length === 2,
      );
    };
    for (const [prefix, continuation] of [
      ["> ", "> "],
      ["> > ", "> > "],
      ["- ", "  "],
      ["- > ", "  > "],
      ["> 3. ", ">    "],
      ["- - ", "    "],
      ["> - [x] ", ">   "],
    ]) {
      const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| A | 1 |\n${continuation}| B | 2 |\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
      await replaceEditorSource(editor, text);
      await showTable();
      await editor
        .$('.cm-md-table-preview td[aria-label="B"]')
        .then((cell) => cell.click());
      await editor
        .$(".cm-md-cell-input")
        .then((cell) => cell.setValue("中文|🙂\n行"));
      await showSource(text.replace("| B | 2 |", "| 中文\\|🙂<br>行 | 2 |"));
      await dispatchEditorShortcut(editor, "z");
      await showSource(text);
      await showTable();
      await editor
        .$('.cm-md-table-preview td[aria-label="2"]')
        .then((cell) => cell.click());
      await browser.keys(Key.Tab);
      await browser.waitUntil(
        async () =>
          (await editor.$(".cm-md-cell-input").getAttribute("data-row")) ===
          "3",
      );
      await editor.$(".cm-md-cell-input").then((cell) => cell.addValue("new"));
      const extended = text.replace(
        "| B | 2 |",
        `| B | 2 |\n${continuation}|  |  |`,
      );
      await showSource(
        extended.replace(`${continuation}|  |  |`, `${continuation}| new |  |`),
      );
      await dispatchEditorShortcut(editor, "z");
      await showSource(extended);
      await dispatchEditorShortcut(editor, "z");
      await showSource(text);
      await showTable();
      await editor
        .$('.cm-md-table-preview td[aria-label="A"]')
        .then((cell) => cell.click());
      const menu = await editor.$('[aria-label="表格行列操作"]');
      await menu.waitForEnabled();
      await browser.execute((element) => {
        window.__nestedSelectEvents = [];
        for (const type of ["input", "change"])
          element.addEventListener(type, () =>
            window.__nestedSelectEvents.push({ type, value: element.value }),
          );
      }, menu);
      // Embedded option clicks do not update this native select or dispatch
      // change. Exercise its actual handler with the complete control event.
      await browser.execute((element) => {
        element.value = "addColumnAfter";
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }, menu);
      const menuProof = await browser.execute(
        (element) => ({
          disabled: element.disabled,
          value: element.value,
          events: window.__nestedSelectEvents,
          input: element
            .closest(".cm-md-table-preview")
            .querySelector("textarea")?.value,
          columns: element
            .closest(".cm-md-table-preview")
            .querySelectorAll("th").length,
        }),
        menu,
      );
      await writeFile(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          `nested-select-${prefix.trim().replaceAll(" ", "_").replaceAll(">", "quote")}.json`,
        ),
        JSON.stringify(menuProof, null, 2),
      );
      await showSource(
        text
          .replace("| H | N |", "| H |  | N |")
          .replace("| --- | ---: |", "| --- | --- | ---: |")
          .replace("| A | 1 |", "| A |  | 1 |")
          .replace("| B | 2 |", "| B |  | 2 |"),
      );
      await dispatchEditorShortcut(editor, "z");
      await showSource(text);
      await showTable();
      await editor
        .$('.cm-md-table-preview td[aria-label="2"]')
        .then((cell) => cell.click());
      await browser.keys(Key.ArrowDown);
      await browser.waitUntil(() =>
        browser.execute(
          (element) => document.activeElement === element,
          editor,
        ),
      );
      await editor.addValue("Q");
      await showSource(text.replace("after", "Qafter"));
      await dispatchEditorShortcut(editor, "z");
      await showSource(text);
    }
  });

  it("renders aligned nested code, tables and quote guides and retains literal caret editing in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const [id, [prefix, continuation]] of [
      ["- > ", "  > "],
      ["> > ", "> > "],
    ].entries()) {
      const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}\`\`\`js\n${continuation}  const z = "> literal";\n${continuation}\tkeep\n${continuation}\`\`\`\n${continuation.trimEnd()}\n${continuation}middle\n${continuation.trimEnd()}\n${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| A | 1 |\n${continuation}| B | 2 |\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
      await replaceEditorSource(editor, text);
      await exactButton("混合").then((button) => button.click());
      await dispatchEditorShortcut(editor, "End");
      await $(".statusbar").click();
      await browser.waitUntil(
        async () => (await editor.$$(".cm-md-table-preview td")).length === 4,
      );
      const geometry = await browser.execute(
        (element) =>
          [...element.querySelectorAll(".cm-md-container-line")].map((line) => {
            const bounds = line.getBoundingClientRect();
            const style = window.getComputedStyle(line);
            const guide = window.getComputedStyle(line, "::before");
            return {
              text: line.textContent,
              x: bounds.x,
              y: bounds.y,
              bottom: bounds.bottom,
              guideX:
                bounds.x +
                Number.parseFloat(style.borderLeftWidth) +
                Number.parseFloat(guide.left),
              guideTop:
                bounds.y +
                Number.parseFloat(style.borderTopWidth) +
                Number.parseFloat(guide.top),
              guideBottom:
                bounds.bottom -
                Number.parseFloat(style.borderBottomWidth) -
                Number.parseFloat(guide.bottom),
              depth: Number(line.getAttribute("data-md-container-depth")),
              quotes: Number(line.getAttribute("data-md-quote-depth")),
              guides:
                guide.backgroundImage.match(/linear-gradient/gu)?.length ?? 0,
              code: line.classList.contains("cm-md-code-block-line"),
              table: line.querySelector(".cm-md-table-preview") !== null,
            };
          }),
        editor,
      );
      const before = geometry.find((line) => line.text.includes("before"));
      assert.ok(before);
      const relevant = geometry.filter(
        (line) =>
          line.code ||
          line.table ||
          ["middle", "after"].some((word) => line.text.includes(word)),
      );
      assert.equal(relevant.filter((line) => line.code).length, 4);
      assert.ok(relevant.some((line) => line.table));
      for (const line of [before, ...relevant]) {
        assert.ok(Math.abs(line.x - before.x) < 0.75);
        assert.ok(Math.abs(line.guideX - before.guideX) < 0.75);
        assert.equal(line.depth, 2);
        assert.equal(line.quotes, id === 0 ? 1 : 2);
        assert.equal(line.guides, line.quotes);
        assert.ok(Math.abs(line.guideTop - line.y) < 0.75);
        assert.ok(Math.abs(line.guideBottom - line.bottom) < 0.75);
      }
      await writeFile(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          `container-geometry-${id}.json`,
        ),
        JSON.stringify(geometry, null, 2),
      );
      await browser.saveScreenshot(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          id === 0
            ? "container-layout-quote-native.png"
            : "container-layout-nested-native.png",
        ),
      );
      await exactButton("源码").then((button) => button.click());
      await selectEditorRange(
        editor,
        text.indexOf("const") + 3,
        text.indexOf("const") + 4,
        true,
      );
      await browser.keys(Key.ArrowLeft);
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        `${continuation}  const z = "> literal";`,
        `container-code-caret-${id}.json`,
        true,
      );
      await editor.addValue("X");
      await exactButton("源码").then((button) => button.click());
      await waitForSource(editor, text.replace("const", "conXst"));
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
    }
  });

  it("renders nested formulas and diagrams from all source fragments and activates the exact body in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const containers = [
      ["> ", "> "],
      ["> > ", "> > "],
      ["- ", "  "],
      ["- > ", "  > "],
      ["> 3. ", ">    "],
      ["- - ", "    "],
      ["> - [x] ", ">   "],
    ];
    for (const [id, [prefix, continuation]] of containers.entries())
      for (const kind of ["dollar", "fenced", "mermaid"]) {
        const math = kind !== "mermaid",
          opening =
            kind === "dollar" ? "$$" : "```" + (math ? "latex" : "mermaid"),
          closing = kind === "dollar" ? "$$" : "```";
        const body = math
          ? "  x^2 + y^2\n  = z^2"
          : "graph TD\n  A[开始] --> B[中间]\n  B --> C[完成]";
        const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}${opening}\n${body
          .split("\n")
          .map((line) => continuation + line)
          .join(
            "\n",
          )}\n${continuation}${closing}\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
        await exactButton("源码").then((button) => button.click());
        await replaceEditorSource(editor, text);
        await exactButton("混合").then((button) => button.click());
        await dispatchEditorShortcut(editor, "End");
        await $(".statusbar").click();
        const preview = await editor.$(
          `.cm-md-complex-widget[data-md-complex-widget="${math ? "katex" : "mermaid"}"]`,
        );
        await preview.waitForExist();
        await browser.waitUntil(
          async () =>
            (await preview.getAttribute("data-md-render-state")) === "ready",
        );
        assert.equal((await editor.$$(".cm-md-complex-widget")).length, 1);
        assert.equal(
          await preview.getAttribute("data-md-source-block"),
          text.slice(
            text.indexOf(opening),
            text.lastIndexOf(closing) + closing.length,
          ),
        );
        if (math) {
          assert.equal((await preview.$$(".katex")).length, 1);
          assert.ok((await preview.getText()).includes("z"));
        } else {
          assert.equal((await preview.$$("svg")).length, 1);
          for (const label of ["开始", "中间", "完成"])
            assert.ok((await preview.getText()).includes(label));
        }
        if ([1, 3].includes(id) && kind !== "fenced")
          await browser.saveScreenshot(
            path.join(
              process.env.MDEDITOR_NATIVE_RUN_DIR,
              `nested-complex-${id}-${kind}.png`,
            ),
          );
        await preview.click();
        await confirmHybridSelection(
          editor,
          continuation + body.split("\n")[0],
          `nested-complex-body-${id}-${kind}.json`,
          true,
        );
        await editor.addValue("X");
        await exactButton("源码").then((button) => button.click());
        const at = text.indexOf(body.split("\n")[0]);
        await waitForSource(editor, text.slice(0, at) + "X" + text.slice(at));
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
      }
  });

  it("protects nested formula text and edits formulas at the start of task content in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "> - [x] $$\n>   x + y\n>   $$\n\nEnd";
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(editor, text);
    await exactButton("混合").then((button) => button.click());
    await dispatchEditorShortcut(editor, "End");
    const preview = await editor.$(
      '.cm-md-complex-widget[data-md-complex-widget="katex"]',
    );
    await browser.waitUntil(
      async () =>
        (await preview.getAttribute("data-md-render-state")) === "ready",
    );
    assert.equal((await editor.$$("[data-md-task-checkbox]")).length, 1);
    await preview.click();
    await confirmHybridSelection(
      editor,
      ">   x + y",
      "nested-complex-task-body.json",
      true,
    );
    await editor.addValue("*");
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, text.replace("x + y", "*x + y"));
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
    const styled = "- > before\n  >\n  > $$\n  > **x** + y\n  > $$\n\nEnd";
    await replaceEditorSource(editor, styled);
    await selectEditorRange(
      editor,
      styled.indexOf("**x**") + 2,
      styled.indexOf("**x**") + 3,
    );
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(editor, "x", "nested-complex-protected.json");
    const bold = await exactButton("粗体");
    assert.equal(await bold.getAttribute("aria-pressed"), "false");
    await bold.click();
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, styled);
  });

  it("preserves nested code and math prefixes for multiline replacement, paste and undo in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const containers = [
      ["> ", "> "],
      ["> > ", "> > "],
      ["- ", "  "],
      ["- > ", "  > "],
      ["> 3. ", ">    "],
      ["- - ", "    "],
      ["> - [x] ", ">   "],
    ];
    for (const [id, [prefix, continuation]] of containers.entries())
      for (const math of [false, true]) {
        const mixed = id === 3;
        const text =
          `${prefix}before\n${continuation.trimEnd()}\n${continuation}${math ? "$$" : "```txt"}\n${continuation}  ${math && id === 0 ? "[ABCD](guide.md)" : "ABCD"}\n${continuation}\tEFGH\n${continuation}${math ? "$$" : "```"}\n${continuation.trimEnd()}\n${continuation}after\n\nEnd` +
          (mixed ? "\n\n**IJKL**\n\n*MNOP*" : "");
        const selected =
          text.slice(text.indexOf("CD"), text.indexOf("GH")) +
          (mixed
            ? "\n" + text.slice(text.indexOf("KL"), text.indexOf("OP"))
            : "");
        for (const paste of mixed ? [false, true] : [id % 2 === 1]) {
          await exactButton("源码").then((button) => button.click());
          await replaceEditorSource(editor, text);
          await selectEditorRange(
            editor,
            text.indexOf("CD"),
            text.indexOf("GH"),
            id % 2 === 1,
          );
          if (mixed)
            await addEditorRange(
              editor,
              text.indexOf("OP"),
              text.indexOf("KL"),
              selected,
              `nested-literal-pointer-${math}-${paste}.json`,
            );
          await exactButton("混合").then((button) => button.click());
          await confirmHybridSelection(
            editor,
            selected,
            `nested-literal-selection-${id}-${math}-${paste}.json`,
          );
          const value = mixed ? "X\nY" : "中文**X**\n\tY",
            expected = text
              .replace(
                text.slice(text.indexOf("CD"), text.indexOf("GH")),
                value.replace(/\n/gu, "\n" + continuation),
              )
              .replace(
                "**IJKL**\n\n*MNOP*",
                paste
                  ? "**IJ**\n\nX\nY\n\n*OP*"
                  : "**IJX**\n\n**Y**<!---->*OP*",
              );
          if (paste) {
            const proof = await dispatchClipboardPaste(editor, value);
            assert.equal(proof.prevented, true);
            assert.equal(proof.hybrid, true);
          } else await editor.addValue(value);
          await exactButton("源码").then((button) => button.click());
          await waitForSource(editor, expected);
          await exactButton("混合").then((button) => button.click());
          await confirmHybridSelection(
            editor,
            `${continuation}${mixed ? "YGH" : "\tYGH"}` +
              (mixed ? (paste ? "\n*OP*" : "\n**Y**<!---->*OP*") : ""),
            `nested-literal-caret-${id}-${math}-${paste}.json`,
            true,
          );
          await editor.addValue("Q");
          await exactButton("源码").then((button) => button.click());
          await waitForSource(
            editor,
            expected
              .replace("YGH", "YQGH")
              .replace("**Y**", "**YQ**")
              .replace("\n\n*OP*", "\n\nQ*OP*"),
          );
          await dispatchEditorShortcut(editor, "z");
          await waitForSource(editor, expected);
          await dispatchEditorShortcut(editor, "z");
          await waitForSource(editor, text);
          assert.equal((await copyEditorClipboard(editor)).plain, selected);
          if (math && id === 0) {
            await exactButton("混合").then((button) => button.click());
            await confirmHybridSelection(
              editor,
              selected,
              "nested-literal-math-marker.json",
            );
            await editor.addValue("*");
            await exactButton("源码").then((button) => button.click());
            await waitForSource(
              editor,
              text.slice(0, text.indexOf("CD")) +
                "*" +
                text.slice(text.indexOf("GH")),
            );
            await dispatchEditorShortcut(editor, "z");
            await waitForSource(editor, text);
            assert.equal((await copyEditorClipboard(editor)).plain, selected);
          }
        }
      }
  });

  it("keeps nested literal line breaks, deletion and fence collision inside their containers in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const [id, [prefix, continuation]] of [
      ["- > ", "  > "],
      ["> > ", "> > "],
    ].entries())
      for (const math of [false, true]) {
        const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}${math ? "$$" : "```txt"}\n${continuation}  ABCD\n${continuation}\tEFGH\n${continuation}${math ? "$$" : "```"}\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
        const selected = text.slice(text.indexOf("CD"), text.indexOf("GH"));
        for (const [keyId, key] of [
          Key.Enter,
          "ShiftEnter",
          Key.Backspace,
        ].entries()) {
          await exactButton("源码").then((button) => button.click());
          await replaceEditorSource(editor, text);
          await selectEditorRange(
            editor,
            text.indexOf("CD"),
            text.indexOf("GH"),
            keyId % 2 === 1,
          );
          await exactButton("混合").then((button) => button.click());
          await confirmHybridSelection(
            editor,
            selected,
            `nested-literal-key-${id}-${math}-${keyId}.json`,
          );
          if (key === "ShiftEnter")
            await dispatchEnterChord(editor, { shift: true });
          else await browser.keys(key);
          await exactButton("源码").then((button) => button.click());
          await waitForSource(
            editor,
            text.replace(
              `CD\n${continuation}\tEF`,
              key === Key.Backspace ? "" : `\n${continuation}  `,
            ),
          );
          await dispatchEditorShortcut(editor, "z");
          await waitForSource(editor, text);
          assert.equal((await copyEditorClipboard(editor)).plain, selected);
        }
        if (!math) {
          await exactButton("源码").then((button) => button.click());
          await selectEditorRange(
            editor,
            text.indexOf("CD"),
            text.indexOf("GH"),
            true,
          );
          await exactButton("混合").then((button) => button.click());
          await confirmHybridSelection(
            editor,
            selected,
            `nested-literal-fence-${id}.json`,
          );
          const proof = await dispatchClipboardPaste(editor, "\n```\n");
          assert.equal(proof.prevented, true);
          const expected = text
            .replace("```txt", "````txt")
            .replace(
              `CD\n${continuation}\tEF`,
              `\n${continuation}\`\`\`\n${continuation}`,
            )
            .replace(
              `${continuation}\`\`\`\n${continuation.trimEnd()}\n`,
              `${continuation}\`\`\`\`\n${continuation.trimEnd()}\n`,
            );
          await exactButton("源码").then((button) => button.click());
          await waitForSource(editor, expected);
          await exactButton("混合").then((button) => button.click());
          await dispatchEditorShortcut(editor, "End");
          await $(".statusbar").click();
          await browser.saveScreenshot(
            path.join(
              process.env.MDEDITOR_NATIVE_RUN_DIR,
              `nested-literal-${id}-native.png`,
            ),
          );
          await exactButton("源码").then((button) => button.click());
          await dispatchEditorShortcut(editor, "z");
          await waitForSource(editor, text);
        }
      }
  });

  it("edits literal code/math body selections with prose through real WebView handlers and one undo", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const math of [false, true]) {
      const opening = math ? "$$" : "```txt",
        closing = math ? "$$" : "```";
      const raw = `${opening}\nABCD\nEFGH\n${closing}`;
      const text = raw + "\n\n**IJKL**\n\n*MNOP*";
      const selected =
        text.slice(text.indexOf("CD"), text.indexOf("GH")) +
        "\n" +
        text.slice(text.indexOf("KL"), text.indexOf("OP"));
      for (const [id, key] of [
        Key.Backspace,
        Key.Delete,
        Key.Enter,
        "ShiftEnter",
        "Cut",
      ].entries()) {
        await exactButton("源码").then((button) => button.click());
        await replaceEditorSource(editor, text);
        await selectEditorRange(
          editor,
          text.indexOf("CD"),
          text.indexOf("GH"),
          id % 2 === 1,
        );
        await addEditorRange(
          editor,
          text.indexOf("OP"),
          text.indexOf("KL"),
          selected,
          `literal-body-pointer-${math}-${id}.json`,
        );
        await exactButton("混合").then((button) => button.click());
        await confirmHybridSelection(
          editor,
          selected,
          `literal-body-key-${math}-${id}.json`,
        );
        if (key === "ShiftEnter")
          await dispatchEnterChord(editor, { shift: true });
        else if (key === "Cut")
          assert.equal(
            (await copyEditorClipboard(editor, "cut")).plain,
            selected,
          );
        else await browser.keys(key);
        const breaking = key === Key.Enter || key === "ShiftEnter";
        await waitForSource(
          editor,
          `${opening}\nAB${breaking ? "\n" : ""}GH\n${closing}\n\n**IJ**${breaking ? (key === Key.Enter ? "\n\n" : "\n") : "<!---->"}*OP*`,
        );
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        await confirmHybridSelection(
          editor,
          selected,
          `literal-body-undo-${math}-${id}.json`,
        );
      }
    }
  });

  it("keeps literal multiline replacement, later typing, fence growth and independent undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const math of [false, true]) {
      const opening = math ? "$$" : "```txt",
        closing = math ? "$$" : "```";
      const text = `${opening}\nABCD\nEFGH\n${closing}\n\n**IJKL**\n\n*MNOP*\n\nEnd`;
      const selected =
        text.slice(text.indexOf("CD"), text.indexOf("GH")) +
        "\n" +
        text.slice(text.indexOf("KL"), text.indexOf("OP"));
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(
        editor,
        text.indexOf("CD"),
        text.indexOf("GH"),
        true,
      );
      await addEditorRange(
        editor,
        text.indexOf("OP"),
        text.indexOf("KL"),
        selected,
        `literal-input-pointer-${math}.json`,
      );
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        selected,
        `literal-input-selection-${math}.json`,
      );
      await editor.addValue("X\nY");
      const replacement = `${opening}\nABX\nYGH\n${closing}\n\n**IJX**\n\n**Y**<!---->*OP*\n\nEnd`;
      await waitForSource(editor, replacement);
      await editor.addValue("Q");
      await waitForSource(
        editor,
        replacement.replace("YGH", "YQGH").replace("**Y**", "**YQ**"),
      );
      await dispatchEditorShortcut(editor, "End");
      await $(".statusbar").click();
      await browser.saveScreenshot(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          `literal-${math ? "math" : "code"}-native.png`,
        ),
      );
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, replacement);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
      await confirmHybridSelection(
        editor,
        selected,
        `literal-input-undo-${math}.json`,
      );
    }
    const text = "```js\nABCD\nEFGH\n```";
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      "CD\nEF",
      "literal-fence-input-selection.json",
    );
    await editor.addValue("\n```\n");
    await waitForSource(editor, "````js\nAB\n```\nGH\n````");
    await editor.addValue("Q");
    await waitForSource(editor, "````js\nAB\n```\nQGH\n````");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, "````js\nAB\n```\nGH\n````");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
    await confirmHybridSelection(
      editor,
      "CD\nEF",
      "literal-fence-input-undo.json",
    );
  });

  it("edits mixed table/prose selections with actual handlers and one undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const table = "| H | K |\n| :--- | ---: |\n| **ABCD** | *EFGH* |";
    const text = table + "\n\n**IJKL**\n\n*MNOP*";
    const selected =
      text.slice(text.indexOf("CD"), text.indexOf("GH")) +
      "\n" +
      text.slice(text.indexOf("KL"), text.indexOf("OP"));
    for (const [id, key] of [
      Key.Backspace,
      Key.Delete,
      Key.Enter,
      "ShiftEnter",
      "Cut",
    ].entries()) {
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(
        editor,
        text.indexOf("CD"),
        text.indexOf("GH"),
        id % 2 === 1,
      );
      await addEditorRange(
        editor,
        text.indexOf("OP"),
        text.indexOf("KL"),
        selected,
        `mixed-table-pointer-${id}.json`,
      );
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        selected,
        `mixed-table-key-${id}.json`,
      );
      if (key === "ShiftEnter")
        await dispatchEnterChord(editor, { shift: true });
      else if (key === "Cut")
        assert.equal(
          (await copyEditorClipboard(editor, "cut")).plain,
          selected,
        );
      else await browser.keys(key);
      const breaking = key === Key.Enter || key === "ShiftEnter";
      const expected =
        table
          .replace("ABCD**", "AB**" + (breaking ? "<br>" : ""))
          .replace("EFGH", "GH") +
        "\n\n**IJ**" +
        (breaking ? (key === Key.Enter ? "\n\n" : "\n") : "<!---->") +
        "*OP*";
      await waitForSource(editor, expected);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
      await confirmHybridSelection(
        editor,
        selected,
        `mixed-table-undo-${id}.json`,
      );
    }
  });

  it("types mixed table/prose multiline input with links, continuation and independent undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const table = "| H | K |\n| :--- | ---: |\n| **ABCD** | *EFGH* |";
    for (const code of [false, true]) {
      const marker = code ? "`" : "**";
      const text =
        table
          .replace("**ABCD**", `[${marker}ABCD${marker}](one.md "first")`)
          .replace("*EFGH*", '[*EFGH*](two.md "second")') +
        '\n\n[**IJKL**](three.md "third")\n\n[*MNOP*](four.md "fourth")\n\nEnd';
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(
        editor,
        text.indexOf("CD"),
        text.indexOf("GH"),
        true,
      );
      const selected =
        text.slice(text.indexOf("CD"), text.indexOf("GH")) +
        "\n" +
        text.slice(text.indexOf("KL"), text.indexOf("OP"));
      await addEditorRange(
        editor,
        text.indexOf("OP"),
        text.indexOf("KL"),
        selected,
        `mixed-table-input-pointer-${code}.json`,
      );
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        selected,
        `mixed-table-input-selection-${code}.json`,
      );
      await editor.addValue("X|Z\nY");
      const replacement =
        table
          .replace(
            "**ABCD**",
            `[${code ? "`ABX\\|Z`<br>`Y`" : "**ABX\\|Z<br>Y**"}](one.md "first")`,
          )
          .replace("*EFGH*", '[*GH*](two.md "second")') +
        '\n\n[**IJX\\|Z**](three.md "third")\n\n[**Y**](three.md "third")[*OP*](four.md "fourth")\n\nEnd';
      await waitForSource(editor, replacement);
      await editor.addValue("Q");
      const expected = replacement
        .replace(code ? "`Y`" : "Y**", code ? "`YQ`" : "YQ**")
        .replace("[**Y**]", "[**YQ**]");
      await waitForSource(editor, expected);
      await dispatchEditorShortcut(editor, "End");
      await $(".statusbar").click();
      await browser.waitUntil(() =>
        editor.$('.cm-md-table-preview a[href="one.md"]').isExisting(),
      );
      const proof = await browser.execute((element) => {
        const link = element.querySelector(
          '.cm-md-table-preview a[href="one.md"]',
        );
        const br = link.querySelector("br");
        const range = document.createRange();
        range.selectNodeContents(br.previousSibling);
        const top = range.getBoundingClientRect().top;
        range.selectNodeContents(br.nextSibling);
        const content = (node) => {
          const copy = node.cloneNode(true);
          copy.querySelectorAll("button").forEach((button) => button.remove());
          return copy.textContent;
        };
        return {
          links: [...element.querySelectorAll("a[href]")].map((node) => ({
            text: content(node),
            href: node.getAttribute("href"),
            title: node.getAttribute("title"),
          })),
          breaks: link.querySelectorAll("br").length,
          lineBelow: range.getBoundingClientRect().top > top,
          code: [...link.querySelectorAll("code")].map(content),
          prose: [...element.querySelectorAll(".cm-md-link")].map(content),
          proseWeight: window.getComputedStyle(
            element.querySelector(".cm-md-strong"),
          ).fontWeight,
          proseStyle: window.getComputedStyle(
            element.querySelector(".cm-md-emphasis"),
          ).fontStyle,
        };
      }, editor);
      assert.deepEqual(proof.links, [
        { text: "ABX|ZYQ", href: "one.md", title: "first" },
        { text: "GH", href: "two.md", title: "second" },
      ]);
      assert.deepEqual(proof.prose, ["IJX|Z", "YQ", "OP"]);
      assert.equal(proof.proseWeight, "750");
      assert.equal(proof.proseStyle, "italic");
      assert.equal(proof.breaks, 1);
      assert.equal(proof.lineBelow, true);
      if (code) assert.deepEqual(proof.code, ["ABX|Z", "YQ"]);
      await writeFile(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          `mixed-table-preview-${code}.json`,
        ),
        JSON.stringify(proof, null, 2),
      );
      await browser.saveScreenshot(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          code ? "mixed-table-code-native.png" : "mixed-table-rich-native.png",
        ),
      );
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, replacement);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
      await confirmHybridSelection(
        editor,
        selected,
        `mixed-table-input-undo-${code}.json`,
      );
    }
  });

  it("edits a same-table range with deletion, cell breaks, cut and undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const prefix = "| H | K |\n| :--- | ---: |\n";
    const text = prefix + "| **ABCD** | *EFGH* |\n| keep | row |\n\nEnd";
    for (const [id, key] of [
      Key.Backspace,
      Key.Delete,
      Key.Enter,
      "ShiftEnter",
      "Cut",
    ].entries()) {
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(
        editor,
        text.indexOf("CD"),
        text.indexOf("GH"),
        id % 2 === 1,
      );
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        text.slice(text.indexOf("CD"), text.indexOf("GH")),
        `same-table-key-${id}-proof.json`,
      );
      if (key === "ShiftEnter") {
        await browser.execute((element) => {
          element.focus();
          for (const type of ["keydown", "keyup"]) {
            const event = new KeyboardEvent(type, {
              key: "Enter",
              code: "Enter",
              shiftKey: true,
              bubbles: true,
              cancelable: true,
            });
            Object.defineProperties(event, {
              keyCode: { value: 13 },
              which: { value: 13 },
            });
            element.dispatchEvent(event);
          }
        }, editor);
      } else if (key === "Cut") {
        const copied = await copyEditorClipboard(editor, "cut");
        assert.equal(
          copied.plain,
          text.slice(text.indexOf("CD"), text.indexOf("GH")),
        );
        assert.equal(copied.markdown, copied.plain);
        assert.ok(copied.html.includes("<strong>CD</strong>"));
        assert.ok(copied.html.includes("<em>EF</em>"));
      } else await browser.keys(key);
      const breaking = key === Key.Enter || key === "ShiftEnter";
      const expected =
        prefix +
        "| **AB**" +
        (breaking ? "<br>" : "") +
        " | *GH* |\n| keep | row |\n\nEnd";
      await waitForSource(editor, expected);
      if (breaking) {
        await editor.addValue("X");
        await waitForSource(
          editor,
          expected.replace("**AB**<br>", "**AB**<br>**X**"),
        );
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, expected);
      }
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
      await confirmHybridSelection(
        editor,
        text.slice(text.indexOf("CD"), text.indexOf("GH")),
        `same-table-undo-${id}-proof.json`,
      );
    }
  });

  it("types multiline text within a same-table selection with links, code, continuation and undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const code of [false, true]) {
      await exactButton("源码").then((button) => button.click());
      const marker = code ? "`" : "**";
      const prefix = "| H | K |\n| :--- | ---: |\n";
      const text =
        prefix +
        `| [${marker}ABCD${marker}](one.md "first") | [*EFGH*](two.md "second") |\n| keep | row |\n\nEnd`;
      await replaceEditorSource(editor, text);
      await selectEditorRange(
        editor,
        text.indexOf("CD"),
        text.indexOf("GH"),
        true,
      );
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        text.slice(text.indexOf("CD"), text.indexOf("GH")),
        `same-table-input-${code}-proof.json`,
      );
      await editor.addValue("X|Z\nY");
      const content = code ? "`ABX\\|Z`<br>`Y`" : "**ABX\\|Z<br>Y**";
      const replacement =
        prefix +
        `| [${content}](one.md "first") | [*GH*](two.md "second") |\n| keep | row |\n\nEnd`;
      await waitForSource(editor, replacement);
      await editor.addValue("Q");
      const expected = replacement.replace(
        code ? "`Y`" : "Y**",
        code ? "`YQ`" : "YQ**",
      );
      await waitForSource(editor, expected);
      await confirmHybridSelection(
        editor,
        expected.split("\n")[2],
        `same-table-caret-${code}-proof.json`,
        true,
      );
      await dispatchEditorShortcut(editor, "End");
      await $(".statusbar").click();
      await browser.waitUntil(
        async () =>
          await editor.$(".cm-md-table-preview tbody tr td a").isExisting(),
      );
      const proof = await browser.execute((element) => {
        const row = element.querySelector(".cm-md-table-preview tbody tr");
        const links = [...row.querySelectorAll("a")];
        const br = links[0].querySelector("br");
        const range = document.createRange();
        range.selectNodeContents(br.previousSibling);
        const top = range.getBoundingClientRect().top;
        range.selectNodeContents(br.nextSibling);
        const content = (node) => {
          const copy = node.cloneNode(true);
          copy.querySelectorAll("button").forEach((button) => button.remove());
          return copy.textContent.trim();
        };
        return {
          links: links.map((link) => ({
            text: content(link),
            href: link.getAttribute("href"),
            title: link.getAttribute("title"),
          })),
          breaks: links[0].querySelectorAll("br").length,
          lineBelow: range.getBoundingClientRect().top > top,
          code: [...links[0].querySelectorAll("code")].map(content),
          weight: links[0].querySelector("strong")
            ? window.getComputedStyle(links[0].querySelector("strong"))
                .fontWeight
            : null,
          keep: [
            ...element.querySelectorAll(
              ".cm-md-table-preview tbody tr:last-child td",
            ),
          ].map(content),
        };
      }, editor);
      assert.deepEqual(proof.links, [
        { text: "ABX|ZYQ", href: "one.md", title: "first" },
        { text: "GH", href: "two.md", title: "second" },
      ]);
      assert.equal(proof.breaks, 1);
      assert.equal(proof.lineBelow, true);
      assert.deepEqual(proof.keep, ["keep", "row"]);
      if (code) assert.deepEqual(proof.code, ["ABX|Z", "YQ"]);
      else assert.equal(proof.weight, "700");
      await writeFile(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          `same-table-preview-${code}-proof.json`,
        ),
        JSON.stringify(proof, null, 2),
      );
      const characters = [...expected.replaceAll("\n", "")].length;
      await browser.waitUntil(async () =>
        (await $(".document-statistics").getAttribute("aria-label")).includes(
          `，${characters} 字符，`,
        ),
      );
      await browser.saveScreenshot(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          code ? "same-table-code-native.png" : "same-table-rich-native.png",
        ),
      );
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, replacement);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
    }
  });

  it("cuts two partial rich links around a complete table with exact source clipboard and undo in the real WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text =
      '[**ABCD**](one.md "title")\n\n| H |\n| --- |\n| R |\n\n[*EFGH*](two.md "other")';
    const from = text.indexOf("CD"),
      to = text.indexOf("GH");
    const selected = text.slice(from, to);
    await replaceEditorSource(editor, text);
    await selectEditorRange(editor, from, to, true);
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      selected,
      "clipboard-cut-hybrid-selection-proof.json",
    );
    const copied = await copyEditorClipboard(editor, "cut");
    assert.equal(copied.plain, selected);
    assert.equal(copied.markdown, selected);
    assert.equal(copied.prevented, true);
    assert.ok(copied.html.includes("<strong>CD</strong>"));
    assert.ok(copied.html.includes("<em>EF</em>"));
    assert.ok(copied.html.includes('href="one.md"'));
    assert.ok(copied.html.includes('href="two.md"'));
    assert.ok(copied.html.includes("<table>"));
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "selection-clipboard-cut.json",
      ),
      JSON.stringify(copied, null, 2),
    );
    await waitForSource(
      editor,
      '[**AB**](one.md "title")[*GH*](two.md "other")',
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
  });

  it("keeps nested structural code and math endpoints editable with continued input and undo in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const containers = [
      ["> ", "> ", "\n>\n> "],
      ["> > ", "> > ", "\n> >\n> > "],
      ["- ", "  ", "\n- "],
      ["- > ", "  > ", "\n  >\n  > "],
      ["> 3. ", ">    ", "\n> 4. "],
      ["- - ", "    ", "\n  - "],
      ["> - [x] ", ">   ", "\n> - [ ] "],
    ];
    for (const [id, [prefix, continuation, paragraph]] of containers.entries())
      for (const math of [false, true])
        for (const left of [false, true]) {
          const opening = math ? "$$" : "```js",
            closing = math ? "$$" : "```";
          const text =
            `${prefix}before\n${continuation.trimEnd()}\n` +
            (left
              ? `${continuation}${opening}\n${continuation}ABCD\n${continuation}${closing}\n${continuation.trimEnd()}\n${continuation}*EFGH*`
              : `${continuation}**ABCD**\n${continuation.trimEnd()}\n${continuation}${opening}\n${continuation}EFGH\n${continuation}${closing}`) +
            `\n${continuation.trimEnd()}\n${continuation}tail\n\nEnd`;
          await exactButton("源码").then((button) => button.click());
          await replaceEditorSource(editor, text);
          await selectEditorRange(
            editor,
            text.indexOf("CD"),
            text.indexOf("GH"),
            id % 2 === 1,
          );
          const selected = text.slice(text.indexOf("CD"), text.indexOf("GH"));
          await exactButton("混合").then((button) => button.click());
          await confirmHybridSelection(
            editor,
            selected,
            `nested-structural-${id}-${math}-${left}.json`,
          );
          if (left) {
            const proof = await dispatchClipboardPaste(editor, "X\nY");
            assert.equal(proof.prevented, true);
            assert.equal(proof.hybrid, true);
          } else await editor.addValue("X\nY");
          const expected = left
            ? text
                .replace("ABCD", `ABX\n${continuation}Y`)
                .replace("*EFGH*", "*GH*")
            : text
                .replace("**ABCD**", `**ABX**${paragraph}**Y**`)
                .replace("EFGH", "GH");
          await editor.addValue("Q");
          const continued = expected.replace(
            left ? "Y\n" : "**Y**",
            left ? "YQ\n" : "**YQ**",
          );
          await exactButton("源码").then((button) => button.click());
          await waitForSource(editor, continued);
          await dispatchEditorShortcut(editor, "z");
          await waitForSource(editor, expected);
          await dispatchEditorShortcut(editor, "z");
          await waitForSource(editor, text);
          assert.equal((await copyEditorClipboard(editor)).plain, selected);
          if (id === 3 && left) {
            await exactButton("混合").then((button) => button.click());
            await confirmHybridSelection(
              editor,
              selected,
              `nested-structural-picture-${math}.json`,
            );
            await editor.addValue("X\nY");
            await editor.addValue("Q");
            await dispatchEditorShortcut(editor, "End");
            await confirmHybridSelection(
              editor,
              "End",
              `nested-structural-picture-end-${math}.json`,
              true,
            );
            await $(".statusbar").click();
            if (math)
              await browser.waitUntil(
                async () =>
                  await editor
                    .$(
                      '.cm-md-complex-widget[data-md-complex-widget="katex"] .katex',
                    )
                    .isExisting(),
              );
            await browser.saveScreenshot(
              path.join(
                process.env.MDEDITOR_NATIVE_RUN_DIR,
                `nested-structural-${math ? "math" : "code"}-native.png`,
              ),
            );
            await exactButton("源码").then((button) => button.click());
            await waitForSource(editor, continued);
          }
        }
  });

  it("keeps nested structural mixed table and code ranges with independent break rules in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text =
      "> before\n>\n> | H | N |\n> | --- | ---: |\n> | **ABCD** | 1 |\n>\n> *EFGH*\n\n- before\n\n  ```js\n  IJKL\n  ```\n\n  **MNOP**\n\nEnd";
    const selected =
      text.slice(text.indexOf("CD"), text.indexOf("GH")) +
      "\n" +
      text.slice(text.indexOf("KL"), text.indexOf("OP"));
    for (const shift of [false, true]) {
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(editor, text.indexOf("CD"), text.indexOf("GH"));
      await addEditorRange(
        editor,
        text.indexOf("OP"),
        text.indexOf("KL"),
        selected,
        `nested-structural-mixed-pointer-${shift}.json`,
      );
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        selected,
        `nested-structural-mixed-${shift}.json`,
      );
      if (shift) await dispatchEnterChord(editor, { shift: true });
      else await browser.keys(Key.Enter);
      await editor.addValue("Q");
      const expected =
        "> before\n>\n> | H | N |\n> | --- | ---: |\n> | **AB<br>Q** |  |\n>\n> *GH*\n\n- before\n\n  ```js\n  IJ\n  Q\n  ```\n\n  **OP**\n\nEnd";
      await exactButton("源码").then((button) => button.click());
      await waitForSource(editor, expected);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(
        editor,
        expected.replace("<br>Q", "<br>").replace("  Q\n", "  \n"),
      );
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
      assert.equal((await copyEditorClipboard(editor)).plain, selected);
    }
  });

  it("keeps nested structural task-first formula checkbox and following emphasis in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "> - [x] $$\n>   ABCD\n>   $$\n>\n>   *EFGH*\n\nEnd";
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    const selected = text.slice(text.indexOf("CD"), text.indexOf("GH"));
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      selected,
      "nested-structural-task-first.json",
    );
    await editor.addValue("X\nY");
    await editor.addValue("Q");
    const expected = text
      .replace("ABCD", "ABX\n>   YQ")
      .replace("*EFGH*", "*GH*");
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, expected);
    await exactButton("混合").then((button) => button.click());
    await dispatchEditorShortcut(editor, "End");
    await confirmHybridSelection(
      editor,
      "End",
      "nested-structural-task-first-end.json",
      true,
    );
    await $(".statusbar").click();
    assert.equal(await editor.$(".cm-md-task-checkbox").isSelected(), true);
    assert.equal(await editor.$(".cm-md-emphasis").getText(), "GH");
    assert.equal(
      (await editor.$(".cm-md-emphasis").getCSSProperty("font-style")).value,
      "italic",
    );
    await dispatchEditorShortcut(editor, "z");
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, expected.replace("YQ", "Y"));
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
    assert.equal((await copyEditorClipboard(editor)).plain, selected);
  });

  it("keeps nested structural table breaks, alignment and styles in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const [id, [prefix, continuation]] of [
      ["> > ", "> > "],
      ["- > ", "  > "],
      ["> - [x] ", ">   "],
    ].entries())
      for (const shift of [false, true]) {
        const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| **ABCD** | 1 |\n${continuation.trimEnd()}\n${continuation}*EFGH*\n\nEnd`;
        await exactButton("源码").then((button) => button.click());
        await replaceEditorSource(editor, text);
        await selectEditorRange(
          editor,
          text.indexOf("CD"),
          text.indexOf("GH"),
          shift,
        );
        const selected = text.slice(text.indexOf("CD"), text.indexOf("GH"));
        await exactButton("混合").then((button) => button.click());
        await confirmHybridSelection(
          editor,
          selected,
          `nested-structural-table-${id}-${shift}.json`,
        );
        if (shift) await dispatchEnterChord(editor, { shift: true });
        else await browser.keys(Key.Enter);
        await editor.addValue("Q");
        const expected = text
          .replace("**ABCD** | 1", "**AB<br>Q** | ")
          .replace("*EFGH*", "*GH*");
        await exactButton("源码").then((button) => button.click());
        await waitForSource(editor, expected);
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, expected.replace("<br>Q", "<br>"));
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        assert.equal((await copyEditorClipboard(editor)).plain, selected);
        if (id === 0 && !shift) {
          await exactButton("混合").then((button) => button.click());
          await confirmHybridSelection(
            editor,
            selected,
            "nested-structural-table-picture.json",
          );
          await editor.addValue("X\nY");
          await dispatchEditorShortcut(editor, "End");
          await confirmHybridSelection(
            editor,
            "End",
            "nested-structural-table-end.json",
            true,
          );
          await $(".statusbar").click();
          await browser.waitUntil(
            async () =>
              (await browser.execute(
                (element) =>
                  element.querySelector(".cm-md-table-preview td strong")
                    ?.textContent,
                editor,
              )) === "ABXY",
            {
              timeout: 10000,
              timeoutMsg:
                "Nested table preview must show the retained bold cell",
            },
          );
          assert.equal(
            await browser.execute(
              (element) =>
                element.querySelector(".cm-md-table-preview td strong")
                  ?.textContent,
              editor,
            ),
            "ABXY",
          );
          const cells = await editor.$$(".cm-md-table-preview td");
          assert.equal(
            (await cells[1].getCSSProperty("text-align")).value,
            "right",
          );
          await browser.saveScreenshot(
            path.join(
              process.env.MDEDITOR_NATIVE_RUN_DIR,
              "nested-structural-table-native.png",
            ),
          );
          await exactButton("源码").then((button) => button.click());
          await waitForSource(
            editor,
            text
              .replace("**ABCD** | 1", "**ABX<br>Y** | ")
              .replace("*EFGH*", "*GH*"),
          );
        }
      }
  });

  for (const part of [0, 1])
    it(`keeps cross-container structural endpoints part ${part + 1} and independent undo in the WebView`, async () => {
      await browser.switchToWindow("main");
      await openFileMenu();
      await exactButton("新建").then((button) => button.click());
      const editor = await $(
        '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
      );
      for (const [offset, [name, body, retained]] of crossContainerScenes
        .slice(part * 10, part * 10 + 10)
        .entries())
        for (const type of [false, true]) {
          const id = part * 10 + offset,
            text = body + "\n\nEnd";
          await exactButton("源码").then((button) => button.click());
          await replaceEditorSource(editor, text);
          await selectEditorRange(
            editor,
            text.indexOf("CD"),
            text.indexOf("GH"),
            id % 2 === 1,
          );
          const selected = text.slice(text.indexOf("CD"), text.indexOf("GH"));
          await exactButton("混合").then((button) => button.click());
          await confirmHybridSelection(
            editor,
            selected,
            `cross-container-selection-${id}-${type}.json`,
          );
          if (type) {
            await editor.addValue("X");
            await editor.addValue("Q");
          } else await browser.keys(id % 2 === 1 ? Key.Delete : Key.Backspace);
          const expected =
            (type ? retained.replace("AB", "ABXQ") : retained) + "\n\nEnd";
          await exactButton("源码").then((button) => button.click());
          await waitForSource(editor, expected);
          if (type) {
            await dispatchEditorShortcut(editor, "z");
            await waitForSource(
              editor,
              retained.replace("AB", "ABX") + "\n\nEnd",
            );
          }
          await dispatchEditorShortcut(editor, "z");
          await waitForSource(editor, text);
          assert.equal((await copyEditorClipboard(editor)).plain, selected);
          if (
            type &&
            [
              "root code to later checked task code",
              "quoted code to deeper quoted code",
              "root prose to quoted table",
            ].includes(name)
          ) {
            await exactButton("混合").then((button) => button.click());
            await confirmHybridSelection(
              editor,
              selected,
              `cross-container-picture-${id}.json`,
            );
            await editor.addValue("X");
            await editor.addValue("Q");
            await dispatchEditorShortcut(editor, "End");
            await confirmHybridSelection(
              editor,
              "End",
              `cross-container-picture-end-${id}.json`,
              true,
            );
            await $(".statusbar").click();
            if (name.includes("checked task")) {
              assert.equal((await editor.$$(".cm-md-task-checkbox")).length, 1);
              assert.equal(
                await editor.$(".cm-md-task-checkbox").isSelected(),
                true,
              );
            }
            if (name.includes("table")) {
              await browser.waitUntil(
                async () =>
                  await editor.$(".cm-md-table-preview td em").isExisting(),
              );
              assert.equal(
                await editor.$(".cm-md-table-preview td em").getText(),
                "GH",
              );
              const cells = await editor.$$(".cm-md-table-preview td");
              assert.equal(
                (await cells[1].getCSSProperty("text-align")).value,
                "right",
              );
            }
            await browser.saveScreenshot(
              path.join(
                process.env.MDEDITOR_NATIVE_RUN_DIR,
                `cross-container-${name.includes("table") ? "table" : name.includes("task") ? "task" : "quotes"}-native.png`,
              ),
            );
            await exactButton("源码").then((button) => button.click());
            await waitForSource(editor, expected);
          }
        }
    });

  it("keeps cross-container breaks, literal and prose paste with writing carets in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const mark of ["===", "---"]) {
      const text = `\x60\x60\x60js\nABCD\n\x60\x60\x60\n\n> *EFGH*\n> ${mark}\n\nEnd`;
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(
        editor,
        text.indexOf("CD"),
        text.indexOf("GH"),
        true,
      );
      const selected = text.slice(text.indexOf("CD"), text.indexOf("GH"));
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        selected,
        `cross-container-setext-${mark}.json`,
      );
      await editor.addValue("X\nY");
      await editor.addValue("Q");
      const expected = `\x60\x60\x60js\nABX\nYQ\n\x60\x60\x60\n\n> *GH*\n> ${mark}\n\nEnd`;
      await exactButton("源码").then((button) => button.click());
      await waitForSource(editor, expected);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, expected.replace("YQ", "Y"));
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
      assert.equal((await copyEditorClipboard(editor)).plain, selected);
    }
    for (const kind of ["paragraph", "line", "literal-paste", "prose-paste"]) {
      const prose = kind === "prose-paste";
      const text = prose
        ? "**ABCD**\n\n> - [x] $$\n>   EFGH\n>   $$\n\nEnd"
        : "> ```js\n> ABCD\n> ```\n\n- [x] *EFGH*\n\nEnd";
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(
        editor,
        text.indexOf("CD"),
        text.indexOf("GH"),
        kind !== "paragraph",
      );
      const selected = text.slice(text.indexOf("CD"), text.indexOf("GH"));
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        selected,
        `cross-container-input-${kind}.json`,
      );
      if (kind === "paragraph") await browser.keys(Key.Enter);
      else if (kind === "line")
        await dispatchEnterChord(editor, { shift: true });
      else {
        const proof = await dispatchClipboardPaste(
          editor,
          prose ? "X\nY" : "甲🙂\n```\n\tY",
        );
        assert.equal(proof.prevented, true);
        assert.equal(proof.hybrid, true);
      }
      await editor.addValue("Q");
      const expected = prose
        ? "**AB**\n\nX\nY\n\nQ\n\n> - [x] $$\n>   GH\n>   $$\n\nEnd"
        : kind === "literal-paste"
          ? "> ````js\n> AB甲🙂\n> ```\n> \tYQ\n> ````\n\n- [x] *GH*\n\nEnd"
          : "> ```js\n> AB\n> Q\n> ```\n\n- [x] *GH*\n\nEnd";
      await exactButton("源码").then((button) => button.click());
      await waitForSource(editor, expected);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(
        editor,
        prose
          ? expected.replace("\nQ\n", "\n\n")
          : kind === "literal-paste"
            ? expected.replace("YQ", "Y")
            : expected.replace("> Q\n", "> \n"),
      );
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
      assert.equal((await copyEditorClipboard(editor)).plain, selected);
    }
  });

  it("keeps cross-container mixed ranges with independent styles and undo in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text =
      "```js\nABCD\n```\n\n> - [x] *EFGH*\n\n> | H | N |\n> | --- | ---: |\n> | **IJKL** | 1 |\n\n$$\nMNOP\n$$\n\nEnd";
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(editor, text);
    await selectEditorRange(editor, text.indexOf("CD"), text.indexOf("GH"));
    const selected =
      text.slice(text.indexOf("CD"), text.indexOf("GH")) +
      "\n" +
      text.slice(text.indexOf("KL"), text.indexOf("OP"));
    await addEditorRange(
      editor,
      text.indexOf("OP"),
      text.indexOf("KL"),
      selected,
      "cross-container-mixed-pointer.json",
    );
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      selected,
      "cross-container-mixed-source.json",
    );
    await editor.addValue("X\nY");
    await editor.addValue("Q");
    await browser.waitUntil(
      async () =>
        (await $(
          '.editor-toolbar > button[data-format-command="bold"]',
        ).getAttribute("aria-pressed")) === "mixed",
    );
    const expected =
      "```js\nABX\nYQ\n```\n\n> - [x] *GH*\n\n> | H | N |\n> | --- | ---: |\n> | **IJX<br>YQ** |  |\n\n$$\nOP\n$$\n\nEnd";
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, expected);
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, expected.replaceAll("YQ", "Y"));
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
    assert.equal((await copyEditorClipboard(editor)).plain, selected);
  });

  for (const part of [0, 1, 2])
    it(`keeps indented code part ${part + 1} literal, structured and reversible in the WebView`, async () => {
      await browser.switchToWindow("main");
      await openFileMenu();
      await exactButton("新建").then((button) => button.click());
      const editor = await $(
        '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
      );
      for (const layout of indentedCodeLayouts.slice(part * 3, part * 3 + 3)) {
        const text = indentedCodeFixture(layout);
        await exactButton("源码").then((button) => button.click());
        await replaceEditorSource(editor, text);
        const from = text.indexOf("CD"),
          to = text.indexOf("GH");
        const selected = text.slice(from, to);
        await selectEditorRange(editor, from, to, true);
        await exactButton("混合").then((button) => button.click());
        await confirmHybridSelection(
          editor,
          selected,
          `indented-${layout.name}-paste.json`,
        );
        await dispatchClipboardPaste(editor, "中文**X**\n\tY");
        await editor.addValue("Q");
        const expected = text.replace(
          selected,
          `中文**X**\n${layout.continuation}\tY`,
        );
        await exactButton("源码").then((button) => button.click());
        await waitForSource(editor, expected.replace("YGH", "YQGH"));
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, expected);
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        assert.equal((await copyEditorClipboard(editor)).plain, selected);
        await selectEditorRange(editor, from, to);
        await exactButton("混合").then((button) => button.click());
        await confirmHybridSelection(
          editor,
          selected,
          `indented-${layout.name}-enter.json`,
        );
        await browser.keys(Key.Enter);
        await exactButton("源码").then((button) => button.click());
        await waitForSource(
          editor,
          text.replace(selected, `\n${layout.continuation}`),
        );
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        const at = text.indexOf("ABCD") + 5 + layout.blank.length;
        const codeEnd = text.indexOf("ABCD") + 4;
        await selectEditorRange(editor, codeEnd - 1, codeEnd);
        await browser.keys(Key.ArrowRight);
        for (let offset = codeEnd; offset < at; offset++)
          await browser.keys(Key.ArrowRight);
        await browser.waitUntil(
          async () => !(await $(".selection-statistics").isExisting()),
        );
        await exactButton("混合").then((button) => button.click());
        await confirmHybridSelection(
          editor,
          layout.blank,
          `indented-${layout.name}-blank.json`,
          true,
        );
        await editor.addValue("*X*");
        await exactButton("源码").then((button) => button.click());
        await waitForSource(
          editor,
          text.replace(
            `ABCD\n${layout.blank}\n`,
            `ABCD\n${layout.continuation}*X*\n`,
          ),
        );
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
      }
    });
  it("keeps empty indented code and prose/code endpoints distinct in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (const text of ["    ", "-\n      "]) {
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(editor, text.length - 1, text.length);
      await browser.keys(Key.ArrowRight);
      await browser.waitUntil(
        async () => !(await $(".selection-statistics").isExisting()),
      );
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        text.split("\n").at(-1),
        `indented-empty-${text.length}.json`,
        true,
      );
      await dispatchClipboardPaste(editor, "**X**\nY");
      await exactButton("源码").then((button) => button.click());
      await waitForSource(
        editor,
        text + "**X**\n" + (text.includes("-") ? "      " : "    ") + "Y",
      );
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
    }
    for (const leftCode of [false, true]) {
      const text = leftCode
        ? ">     ABCD\n>\n> *EFGH*"
        : "> **ABCD**\n>\n>     EFGH\n>     tail";
      await replaceEditorSource(editor, text);
      await selectEditorRange(editor, text.indexOf("CD"), text.indexOf("GH"));
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        text.slice(text.indexOf("CD"), text.indexOf("GH")),
        `indented-cross-${leftCode}.json`,
      );
      await editor.addValue("X");
      await exactButton("源码").then((button) => button.click());
      await waitForSource(
        editor,
        leftCode
          ? ">     ABX\n>\n> *GH*"
          : "> **ABX**\n>\n>     GH\n>     tail",
      );
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
    }
  });

  for (const part of [0, 1, 2, 3])
    it(`keeps nested caret joins part ${part + 1} with structure, typing and undo in the WebView`, async () => {
      await browser.switchToWindow("main");
      await openFileMenu();
      await exactButton("新建").then((button) => button.click());
      const editor = await $(
        '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
      );
      for (const [index, [name, text, expected]] of nestedCaretJoinScenes
        .slice(part * 8, part * 8 + 8)
        .entries())
        for (const key of ["Backspace", "Delete"]) {
          await exactButton("源码").then((button) => button.click());
          await replaceEditorSource(editor, text);
          const at =
            key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2;
          await selectEditorRange(editor, at - 1, at);
          await browser.keys(Key.ArrowRight);
          await browser.waitUntil(
            async () => !(await $(".selection-statistics").isExisting()),
          );
          const line = text
            .split("\n")
            .find((row) => row.includes(key === "Backspace" ? "CD" : "AB"));
          assert.equal((await copyEditorClipboard(editor)).plain, line);
          await exactButton("混合").then((button) => button.click());
          await confirmHybridSelection(
            editor,
            line,
            `nested-caret-${part}-${index}-${key}.json`,
            true,
          );
          await browser.keys(key === "Backspace" ? Key.Backspace : Key.Delete);
          await editor.addValue("Q");
          await exactButton("源码").then((button) => button.click());
          await waitForSource(editor, expected.replace("AB", "ABQ"));
          await dispatchEditorShortcut(editor, "z");
          await waitForSource(editor, expected);
          await dispatchEditorShortcut(editor, "z");
          await waitForSource(editor, text);
          assert.equal((await copyEditorClipboard(editor)).plain, line, name);
        }
    });

  it("retains the canonical caret when refocusing source and hybrid after a lost DOM range and busy frame", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "**AB**<!---->*CD*\n- child";
    for (const stale of [false, true])
      for (const mode of ["源码", "混合"]) {
        const source = (stale ? "- " : "") + text;
        const expectedHead = source.indexOf("AB") + 2;
        await exactButton("源码").then((button) => button.click());
        await replaceEditorSource(editor, source);
        await selectEditorRange(editor, expectedHead - 1, expectedHead);
        await browser.keys(Key.ArrowRight);
        await browser.waitUntil(
          async () => !(await $(".selection-statistics").isExisting()),
        );
        await exactButton(mode).then((button) => button.click());
        const snapshot = () =>
          editor.execute((element) => ({
            head: element.cmTile.root.view.state.selection.main.head,
            focused: document.activeElement === element,
            active: document.activeElement?.outerHTML.slice(0, 300),
            scripts: [...document.scripts].map((script) => script.src),
          }));
        const before = await snapshot();
        assert.equal(before.head, expectedHead);
        const focusEvents = await editor.execute((element, staleRange) => {
          const inspect = () => ({
            head: element.cmTile.root.view.state.selection.main.head,
            composing: element.cmTile.root.view.composing,
            anchor: window.getSelection()?.anchorNode?.textContent,
            offset: window.getSelection()?.anchorOffset,
          });
          let eventState = null;
          const onFocus = (event) => {
            eventState = {
              ...inspect(),
              prevented: event.defaultPrevented,
              trusted: event.isTrusted,
              bubbles: event.bubbles,
            };
          };
          element.addEventListener("focus", onFocus, { once: true });
          element.blur();
          window.getSelection()?.removeAllRanges();
          if (staleRange) {
            const walk = document.createTreeWalker(
              element,
              NodeFilter.SHOW_TEXT,
            );
            const range = document.createRange();
            range.setStart(walk.nextNode(), 1);
            range.collapse(true);
            window.getSelection().addRange(range);
          }
          element.focus();
          const afterFocus = inspect();
          const deadline = performance.now() + 250;
          while (performance.now() < deadline) {
            // Let queued native selection events wait behind a busy frame.
          }
          element.removeEventListener("focus", onFocus);
          return { eventState, afterFocus, afterBusy: inspect() };
        }, stale);
        await browser.executeAsync((done) =>
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => done()),
          ),
        );
        const after = await snapshot();
        await writeFile(
          path.join(
            process.env.MDEDITOR_NATIVE_RUN_DIR,
            `native-busy-refocus-${mode}${stale ? "-prefix" : ""}.json`,
          ),
          JSON.stringify({ before, focusEvents, after }, null, 2),
        );
        assert.equal(after.head, expectedHead);
        await editor.addValue("Q");
        await exactButton("源码").then((button) => button.click());
        await waitForSource(editor, source.replace("AB", "ABQ"));
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, source);
      }
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(editor, text);
    await editor.execute((element) => {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await browser.executeAsync((done) =>
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => done()),
      ),
    );
    assert.equal((await copyEditorClipboard(editor)).plain, text);
    await editor.addValue("R");
    await waitForSource(editor, "R");
  });

  it("enters a task-first formula body and keeps quoted empty paragraphs reversible in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "**AB**\n\n> - [x] $$\n>   XY\n>   $$";
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(editor, text);
    await selectEditorRange(
      editor,
      text.indexOf("AB") + 1,
      text.indexOf("AB") + 2,
    );
    await browser.keys(Key.ArrowRight);
    await exactButton("混合").then((button) => button.click());
    await confirmHybridSelection(
      editor,
      "**AB**",
      "nested-caret-task-math.json",
      true,
    );
    await browser.keys(Key.Delete);
    await editor.addValue("P");
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, text.replace("XY", "PXY"));
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
    for (const key of ["Backspace", "Delete"]) {
      const text = "> > **AB**\n> >\n> >\n> >\n> > *CD*";
      await replaceEditorSource(editor, text);
      const at =
        key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2;
      await selectEditorRange(editor, at - 1, at);
      await browser.keys(Key.ArrowRight);
      await exactButton("混合").then((button) => button.click());
      await confirmHybridSelection(
        editor,
        key === "Backspace" ? "> > *CD*" : "> > **AB**",
        `nested-caret-empty-${key}.json`,
        true,
      );
      await browser.keys(key === "Backspace" ? Key.Backspace : Key.Delete);
      await exactButton("源码").then((button) => button.click());
      await waitForSource(editor, "> > **AB**\n> >\n> > *CD*");
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
    }
  });

  it("reports parsed nested heading and nearest task feedback in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    for (let level = 1; level <= 6; level++) {
      const text = `> - ${"#".repeat(level)} Nested`;
      await replaceEditorSource(editor, text);
      await selectEditorRange(editor, text.length - 6, text.length);
      await browser.keys(Key.ArrowRight);
      await browser.waitUntil(() =>
        browser.execute(() => window.getSelection()?.isCollapsed === true),
      );
      await browser.waitUntil(
        async () => !(await $(".selection-statistics").isExisting()),
      );
      assert.equal((await copyEditorClipboard(editor)).plain, text);
      await browser.waitUntil(async () =>
        (await $(".paragraph-menu > summary").getText()).includes(
          `标题 ${level}`,
        ),
      );
      await waitForSource(editor, text);
    }
    for (const [text, heading, task, bullet, caret] of [
      ["> Nested\n> ===", 1, false, false, "Nested"],
      ["> Nested\n> ---", 2, false, false, "Nested"],
      ["> - [x] first\n>\n>   later", 0, true, false, "later"],
      ["- [x] outer\n  - inner", 0, false, true, "inner"],
      [
        "> - [x] first\n>\n>   ```txt\n>   # literal\n>   ```",
        0,
        false,
        false,
        "literal",
      ],
    ]) {
      await replaceEditorSource(editor, text);
      const at = text.indexOf(caret) + caret.length;
      await selectEditorRange(editor, at - caret.length, at);
      await browser.keys(Key.ArrowRight);
      await browser.waitUntil(() =>
        browser.execute(() => window.getSelection()?.isCollapsed === true),
      );
      await browser.waitUntil(
        async () => !(await $(".selection-statistics").isExisting()),
      );
      assert.equal(
        (await copyEditorClipboard(editor)).plain,
        text.split("\n").find((line) => line.includes(caret)),
      );
      await browser.waitUntil(async () =>
        (await $(".paragraph-menu > summary").getText()).includes(
          heading ? `标题 ${heading}` : "正文",
        ),
      );
      await browser.waitUntil(
        async () =>
          (await $('[data-format-command="taskList"]').getAttribute(
            "aria-pressed",
          )) === String(task),
      );
      await browser.waitUntil(
        async () =>
          (await $('[data-format-command="bulletList"]').getAttribute(
            "aria-pressed",
          )) === String(bullet),
      );
      await waitForSource(editor, text);
    }
  });

  it("keeps multipart formula bodies literal on input, paste and breaks in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const containers = [
      ["", ""],
      ["> > ", "> > "],
      ["- > ", "  > "],
      ["> - [x] ", ">   "],
      [">\t- ", ">      "],
      ["  - ", "    "],
    ];
    for (const [id, [prefix, continuation]] of containers.entries()) {
      const body = id % 2 ? "ABCD\n\n- EFGH\n\n    literal" : "ABCD\n\n# EFGH";
      const text =
        `${prefix}$$\n` +
        body
          .split("\n")
          .map((line) => continuation + line)
          .join("\n") +
        `\n${continuation}$$\n\nEnd`;
      const from = text.indexOf("CD"),
        to = text.indexOf("GH"),
        selected = text.slice(from, to);
      for (const operation of [
        "type",
        "paste",
        "delete",
        "paragraph",
        "line",
      ]) {
        await exactButton("源码").then((button) => button.click());
        await replaceEditorSource(editor, text);
        await selectEditorRange(editor, from, to, id % 2 === 1);
        await exactButton("混合").then((button) => button.click());
        await confirmHybridSelection(
          editor,
          selected,
          `multipart-math-${id}-${operation}.json`,
        );
        let value = "";
        if (operation === "type" || operation === "paste") {
          value = "中文X\n" + continuation + "Y";
          if (operation === "type") await editor.addValue("中文X\nY");
          else {
            const proof = await dispatchClipboardPaste(editor, "中文X\nY");
            assert.equal(proof.prevented, true);
            assert.equal(proof.hybrid, true);
          }
        } else if (operation === "delete") await browser.keys(Key.Delete);
        else {
          value = "\n" + continuation;
          if (operation === "line")
            await dispatchEnterChord(editor, { shift: true });
          else await browser.keys(Key.Enter);
        }
        const expected = text.slice(0, from) + value + text.slice(to);
        await editor.addValue("Q");
        await exactButton("源码").then((button) => button.click());
        await waitForSource(
          editor,
          expected.slice(0, from + value.length) +
            "Q" +
            expected.slice(from + value.length),
        );
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, expected);
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        assert.equal((await copyEditorClipboard(editor)).plain, selected);
      }
    }
  });

  it("rejects disabled paragraph disclosure and skips read-only native toolbar controls", async () => {
    await browser.switchToWindow("main");
    const trace = (step) =>
      writeFile(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          "toolbar-read-only-step.json",
        ),
        JSON.stringify({ step, timestamp: new Date().toISOString() }),
      );
    const file = path.join(
      nativeWorkspaceRoot(process.env.MDEDITOR_NATIVE_RUN_DIR),
      "工具栏只读.md",
    );
    const bytes = Buffer.from("Read-only\rtext", "utf8");
    await writeFile(file, bytes);
    await trace("file-written");
    await openFileMenu();
    await trace("file-menu-open");
    await exactButton("打开文件夹").then((button) => button.click());
    await trace("workspace-open");
    const workspace = await $(".workspace-files");
    await workspace.waitForDisplayed();
    await workspace
      .$(
        './/button[contains(@class, "workspace-file-open") and normalize-space(.)="工具栏只读.md"]',
      )
      .click();
    await trace("document-open-dispatched");
    await browser.waitUntil(() =>
      browser.execute(
        () =>
          document
            .querySelector(".paragraph-menu > summary")
            ?.getAttribute("aria-disabled") === "true",
      ),
    );
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "toolbar-read-only-step.json",
      ),
      JSON.stringify({ step: "read-only-loaded" }),
    );
    // Browser regression separately covers a real pointer on this intentionally
    // disabled disclosure. Use DOM activation in the embedded driver.
    const clickResult = await browser.execute(() => {
      const summary = document.querySelector(".paragraph-menu > summary");
      summary.click();
      return {
        disabled: summary.getAttribute("aria-disabled"),
        open: summary.parentElement.open,
      };
    });
    assert.deepEqual(clickResult, { disabled: "true", open: false });
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "toolbar-read-only-step.json",
      ),
      JSON.stringify({ step: "disabled-click-complete" }),
    );
    for (const key of ["Enter", " ", "ArrowDown"]) {
      const result = await browser.execute((pressed) => {
        const element = document.querySelector(".paragraph-menu > summary");
        element.focus();
        const event = new KeyboardEvent("keydown", {
          key: pressed,
          bubbles: true,
          cancelable: true,
        });
        element.dispatchEvent(event);
        return {
          prevented: event.defaultPrevented,
          open: element.parentElement.open,
        };
      }, key);
      assert.deepEqual(result, { prevented: true, open: false });
    }
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "toolbar-read-only-step.json",
      ),
      JSON.stringify({ step: "disabled-keyboard-complete" }),
    );
    const more = await $(".format-menu > summary");
    const navigation = await browser.execute(() => {
      const outline = document.querySelector(
        '.editor-toolbar > button[data-toolbar-index="0"]',
      );
      const more = document.querySelector(".format-menu > summary");
      outline.focus();
      outline.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          cancelable: true,
        }),
      );
      return { focused: document.activeElement === more };
    });
    assert.equal(navigation.focused, true);
    await browser.waitUntil(() =>
      browser.execute(
        () =>
          document
            .querySelector(".format-menu > summary")
            .getAttribute("tabindex") === "0" &&
          document
            .querySelector('.editor-toolbar > button[data-toolbar-index="0"]')
            .getAttribute("tabindex") === "-1",
      ),
    );
    await more.click();
    const focus = await exactButton("专注");
    const before = await focus.getAttribute("aria-pressed");
    await focus.click();
    await browser.waitUntil(
      async () => (await focus.getAttribute("aria-pressed")) !== before,
    );
    await focus.click();
    assert.deepEqual(await readFile(file), bytes);
    await exactButton("源码").then((button) => button.click());
    const readonlyEditor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await selectEditorRange(readonlyEditor, 0, 9);
    await $(".format-menu > summary").click();
    assert.equal(await $('[data-copy-format="markdown"]').isEnabled(), true);
    await browser.execute(
      (element) => element.click(),
      await $('[data-copy-format="markdown"]'),
    );
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("已复制为"),
    );
    let clipboardError;
    try {
      await expectNativeClipboard("Read-only");
    } catch (error) {
      clipboardError = error;
    }
    assert.deepEqual(await readFile(file), bytes);
    await $('[aria-label="关闭 工具栏只读.md"]').click();
    await browser.waitUntil(() =>
      browser.execute(
        () =>
          document
            .querySelector(".paragraph-menu > summary")
            ?.getAttribute("aria-disabled") === "false",
      ),
    );
    if (clipboardError) throw clipboardError;
  });

  it("uses table toolbar availability for native preview cells, boundaries and undo", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    await replaceEditorSource(
      await $(
        '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
      ),
      "| Hidden |\n| --- |\n| old |\n\nOld document",
    );
    await exactButton("混合").then((button) => button.click());
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text =
      "Before\n\n> | A | B |\n> | --- | --- |\n> | one | two |\n> | three | four |\n\nAfter";
    await replaceEditorSource(editor, text);
    await selectEditorRange(editor, 0, 1);
    await browser.keys(Key.ArrowLeft);
    const tableSummary = await $(".table-tools > summary");
    await browser.waitUntil(
      async () => (await tableSummary.getAttribute("aria-disabled")) === "true",
    );
    await $(".format-menu > summary").click();
    await browser.execute((summary) => summary.click(), tableSummary);
    assert.equal(
      await browser.execute(() => document.querySelector(".table-tools").open),
      false,
    );
    await $(".format-menu > summary").click();
    await exactButton("混合").then((button) => button.click());
    assert.equal(
      await browser.execute(
        () =>
          document.querySelectorAll(
            '.editor-document-host[hidden] [data-md-table-preview="true"] th',
          ).length > 0,
      ),
      true,
    );
    await $(
      '.editor-document-host:not([hidden]) [data-md-table-preview="true"] th',
    ).click();
    await browser.waitUntil(
      async () =>
        (await tableSummary.getAttribute("aria-disabled")) === "false",
    );
    const tableTools = await $(".table-tools");
    const tableButton = (label) => {
      const q = JSON.stringify(label);
      return tableTools.$(
        `.//button[normalize-space(.)=${q} or normalize-space(./span[1])=${q}]`,
      );
    };
    await $(".format-menu > summary").click();
    await tableSummary.click();
    assert.equal(await tableButton("删除行").isEnabled(), false);
    assert.equal(await tableButton("左移列").isEnabled(), false);
    assert.equal(await tableButton("右移列").isEnabled(), true);
    await tableSummary.click();
    await $(".format-menu > summary").click();
    await $(
      '.editor-document-host:not([hidden]) [data-md-table-preview="true"] tbody tr:last-child td:last-child',
    ).click();
    await $(".format-menu > summary").click();
    await tableSummary.click();
    await browser.waitUntil(
      async () => !(await tableButton("下移行").isEnabled()),
    );
    assert.equal(await tableButton("上移行").isEnabled(), true);
    assert.equal(await tableButton("右移列").isEnabled(), false);
    await tableButton("下方插入行").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    await waitForSource(
      editor,
      text.replace("\n\nAfter", "\n> |  |  |\n\nAfter"),
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, text);
    await selectEditorRange(editor, 0, 1);
    await browser.keys(Key.ArrowLeft);
    await browser.waitUntil(
      async () => (await tableSummary.getAttribute("aria-disabled")) === "true",
    );
    assert.equal(
      await browser.execute(() => document.querySelector(".table-tools").open),
      false,
    );
  });

  it("keeps toolbar focus and its sole tab stop across native window resizing", async () => {
    await browser.switchToWindow("main");
    const original = await browser.getWindowRect();
    const ratio = await browser.execute(() => window.devicePixelRatio);
    const proof = [];
    try {
      await browser.setWindowRect(
        original.x,
        original.y,
        Math.round(1280 * ratio),
        Math.round(800 * ratio),
      );
      await browser.executeAsync((done) =>
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => done()),
        ),
      );
      await browser.execute(() => {
        document.querySelector(".format-menu > summary").focus();
        return true;
      });
      for (const width of [360, 1100, 360]) {
        await browser.setWindowRect(
          original.x,
          original.y,
          Math.round(width * ratio),
          Math.round(800 * ratio),
        );
        await browser.executeAsync((done) =>
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => done()),
          ),
        );
        await browser.waitUntil(() =>
          browser.execute(() => {
            const more = document.querySelector(".format-menu > summary");
            return document.activeElement === more && more.tabIndex === 0;
          }),
        );
        const state = await browser.execute(() => ({
          width: document.documentElement.clientWidth,
          visibleCommands: document.querySelectorAll(
            ".editor-toolbar > button[data-format-command]",
          ).length,
          tabStops: document.querySelectorAll(
            '.editor-toolbar [data-toolbar-index][tabindex="0"]',
          ).length,
          focused:
            document.activeElement ===
            document.querySelector(".format-menu > summary"),
        }));
        assert.equal(state.tabStops, 1);
        proof.push(state);
      }
      assert.ok(proof[1].visibleCommands > proof[0].visibleCommands);
      await writeFile(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          "toolbar-resize-focus-proof.json",
        ),
        JSON.stringify(proof, null, 2),
      );
    } finally {
      const targetWidth = Math.max(original.width, Math.round(1100 * ratio));
      const targetHeight = Math.max(original.height, Math.round(760 * ratio));
      await browser.setWindowRect(
        original.x,
        original.y,
        targetWidth,
        targetHeight,
      );
      await browser
        .waitUntil(
          async () => {
            const width = await browser.execute(
              () => document.documentElement.clientWidth,
            );
            if (width >= 900) return true;
            await browser.setWindowRect(null, null, targetWidth, targetHeight);
            return false;
          },
          { timeout: 10_000, interval: 250 },
        )
        .catch(() => undefined);
      await browser.executeAsync((done) =>
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => {
            window.focus();
            done();
          }),
        ),
      );
    }
  });

  it("returns from toolbar menus to the native Unicode selection without losing undo", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "Before 中文🙂 after";
    for (const mode of ["源码", "混合"])
      for (const backward of [false, true]) {
        await exactButton("源码").then((button) => button.click());
        await replaceEditorSource(editor, text);
        await selectEditorRange(editor, 7, 11, backward);
        await exactButton(mode).then((button) => button.click());
        await browser.execute(() => {
          document.querySelector(".format-menu > summary").focus();
          return true;
        });
        await browser.keys(Key.ArrowDown);
        await browser.keys(Key.Escape);
        assert.equal(
          await browser.execute(
            () =>
              document.activeElement ===
              document.querySelector(".format-menu > summary"),
          ),
          true,
        );
        await browser.keys(Key.Escape);
        await browser.waitUntil(() =>
          browser.execute(
            (element) => document.activeElement === element,
            editor,
          ),
        );
        await editor.addValue("X");
        await waitForSource(editor, "Before X after");
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        assert.equal((await copyEditorClipboard(editor)).plain, "中文🙂");
      }
  });

  it("replaces inline-boundary selections without extending neighbouring links or changing code in the WebView", async () => {
    await browser.switchToWindow("main");
    for (const text of [
      '[Before ](one.md "title")ABCD after',
      "`Before `ABCD after",
      "Before **ABCD** after",
      'Before [ABCD](one.md "title") after',
    ])
      for (const backward of [false, true]) {
        await openFileMenu();
        await exactButton("新建").then((button) => button.click());
        await exactButton("源码").then((button) => button.click());
        const editor = await $(
          '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
        );
        await replaceEditorSource(editor, text);
        const from = text.indexOf("ABCD");
        await selectEditorRange(editor, from, from + 4, backward);
        await exactButton("混合").then((button) => button.click());
        await editor.addValue("中文🙂");
        await browser.waitUntil(
          async () =>
            (await readEditorSource(editor)).replaceAll(/<!---->/gu, "") ===
            text.replace("ABCD", "中文🙂"),
        );
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        assert.equal((await copyEditorClipboard(editor)).plain, "ABCD");
      }
  });

  it("converts single-line formulas to literal multiline bodies with retained WebView history", async () => {
    await browser.switchToWindow("main");
    for (const [prefix, continuation] of [
      ["", ""],
      ["> - [x] ", ">   "],
      [">\t- ", ">      "],
    ])
      for (const kind of ["Enter", "ShiftEnter", "type", "paste"]) {
        await openFileMenu();
        await exactButton("新建").then((button) => button.click());
        await exactButton("源码").then((button) => button.click());
        const editor = await $(
          '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
        );
        const text = `${prefix}$$ABCD$$\n\nEnd`;
        await replaceEditorSource(editor, text);
        const from = text.indexOf("BC");
        await selectEditorRange(editor, from, from + 2, true);
        await exactButton("混合").then((button) => button.click());
        await editor.execute((element) => element.focus());
        assert.equal((await copyEditorClipboard(editor)).plain, "BC");
        const value = kind === "type" || kind === "paste" ? "X\n\n# Y" : "\n";
        if (kind === "type") await editor.addValue(value);
        else if (kind === "paste") await dispatchClipboardPaste(editor, value);
        else if (kind === "ShiftEnter")
          await dispatchEnterChord(editor, { shift: true });
        else await browser.keys(Key.Enter);
        const expected = `${prefix}$$\n${`A${value}D`
          .split("\n")
          .map((line) => continuation + line)
          .join("\n")}\n${continuation}$$\n\nEnd`;
        await waitForSource(editor, expected);
        await exactButton("源码").then((button) => button.click());
        await exactButton("混合").then((button) => button.click());
        await editor.execute((element) => element.focus());
        await editor.addValue("中文🙂*");
        const at = expected.indexOf("D\n");
        await waitForSource(
          editor,
          expected.slice(0, at) + "中文🙂*" + expected.slice(at),
        );
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, expected);
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
        assert.equal((await copyEditorClipboard(editor)).plain, "BC");
        await dispatchEditorShortcut(
          editor,
          process.platform === "darwin" ? "z" : "y",
          process.platform === "darwin",
        );
        await editor.execute((element) => element.focus());
        await editor.addValue("Q*");
        await waitForSource(
          editor,
          expected.slice(0, at) + "Q*" + expected.slice(at),
        );
        await dispatchEditorShortcut(editor, "z");
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, text);
      }
  });

  it("continues selected deletion with original styles and restores redo carets in the WebView", async () => {
    await browser.switchToWindow("main");
    for (const item of [
      {
        text: '[Before ](one.md "title")ABCD after',
        expected: '[Before ](one.md "title")中文🙂 after',
      },
      { text: "`Before `ABCD after", expected: "`Before `中文🙂 after" },
      { text: "Before **ABCD** after", expected: "Before **中文🙂** after" },
      {
        text: 'Before [ABCD](one.md "title") after',
        expected: "Before 中文🙂 after",
      },
    ])
      for (const key of ["Backspace", "Delete"]) {
        await openFileMenu();
        await exactButton("新建").then((button) => button.click());
        await exactButton("源码").then((button) => button.click());
        const editor = await $(
          '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
        );
        await replaceEditorSource(editor, item.text);
        const from = item.text.indexOf("ABCD");
        await selectEditorRange(editor, from, from + 4, key === "Delete");
        await exactButton("混合").then((button) => button.click());
        const beforeFocus = await browser.execute(() => ({
          tag: document.activeElement?.tagName,
          type: document.activeElement?.getAttribute("type"),
        }));
        await editor.execute((element) => element.focus());
        assert.equal((await copyEditorClipboard(editor)).plain, "ABCD");
        await browser.keys(key === "Backspace" ? Key.Backspace : Key.Delete);
        const deleted = await readEditorSource(editor);
        await writeFile(
          path.join(
            process.env.MDEDITOR_NATIVE_RUN_DIR,
            `selected-deletion-${key}-${from}.json`,
          ),
          JSON.stringify({ beforeFocus, text: item.text, deleted }, null, 2),
        );
        assert.ok(
          !deleted.includes("ABCD"),
          "deletion key must reach the selected editor",
        );
        assert.ok(deleted.length > 0, "unselected content must remain");
        await editor.addValue("中文🙂");
        await browser.waitUntil(
          async () =>
            (await readEditorSource(editor)).replaceAll(/<!---->/gu, "") ===
            item.expected,
        );
        await exactButton("源码").then((button) => button.click());
        await dispatchEditorShortcut(editor, "z");
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, item.text);
        const firstUndoSelection = await copyEditorClipboard(editor);
        assert.equal(firstUndoSelection.plain, "ABCD");
        await dispatchEditorShortcut(
          editor,
          process.platform === "darwin" ? "z" : "y",
          process.platform === "darwin",
        );
        await exactButton("混合").then((button) => button.click());
        // The embedded driver focuses and execCommand-inserts in one script.
        // Return focus in its own event before sending the next input.
        await editor.execute((element) => element.focus());
        await editor.addValue("中文🙂");
        await browser.waitUntil(
          async () =>
            (await readEditorSource(editor)).replaceAll(/<!---->/gu, "") ===
            item.expected,
        );
        await dispatchEditorShortcut(editor, "z");
        const freshUndo = {
          source: await readEditorSource(editor),
          selection: await copyEditorClipboard(editor),
        };
        await dispatchEditorShortcut(editor, "z");
        await waitForSource(editor, item.text);
        const finalSelection = await copyEditorClipboard(editor);
        await browser.waitUntil(
          async () => !(await $(".selection-statistics").isExisting()),
        );
        const finalHasSelection = await $(".selection-statistics").isExisting();
        await writeFile(
          path.join(
            process.env.MDEDITOR_NATIVE_RUN_DIR,
            "selected-deletion-history.json",
          ),
          JSON.stringify(
            {
              firstUndoSelection,
              freshUndo,
              finalSelection,
              finalHasSelection,
            },
            null,
            2,
          ),
        );
        assert.equal(finalHasSelection, false);
      }
  });

  it("dismisses toolbar menus when focus leaves in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await replaceEditorSource(editor, "Before ABCD after");
    await selectEditorRange(editor, 7, 11);
    const paragraph = await $(".editor-toolbar .paragraph-menu > summary");
    await paragraph.click();
    await browser.keys(Key.ArrowRight);
    await browser.waitUntil(
      async () =>
        (await $(".paragraph-menu").getAttribute("open")) === null &&
        (await browser.execute(
          () =>
            document.activeElement?.getAttribute("data-format-command") ===
            "bold",
        )),
    );
    assert.equal((await copyEditorClipboard(editor)).plain, "ABCD");

    const more = await $(".editor-toolbar .format-menu > summary");
    await more.click();
    await browser.keys(Key.ArrowUp);
    assert.equal(
      await browser.execute(() => document.activeElement?.textContent?.trim()),
      "代码块行号",
    );
    const menuBeforeTab = await browser.execute(() => ({
      active: document.activeElement?.outerHTML,
      focused: document.hasFocus(),
    }));
    await browser.keys(Key.Tab);
    await writeFile(
      path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, "toolbar-menu-tab.json"),
      JSON.stringify(
        {
          before: menuBeforeTab,
          after: await browser.execute(() => ({
            active: document.activeElement?.outerHTML,
            focused: document.hasFocus(),
            menuOpen: document
              .querySelector(".format-menu")
              ?.hasAttribute("open"),
          })),
        },
        null,
        2,
      ),
    );
    // The embedded driver dispatches a synthetic Tab without its browser
    // default action. Real Tab order is covered by the Chromium tests; here
    // verify the WebView focus-out behavior with an explicit focus transfer.
    await editor.execute((element) => element.focus());
    await browser.waitUntil(
      async () => (await $(".format-menu").getAttribute("open")) === null,
    );
    assert.equal(await readEditorSource(editor), "Before ABCD after");
    assert.equal((await copyEditorClipboard(editor)).plain, "ABCD");
    await editor.addValue("中文🙂");
    await waitForSource(editor, "Before 中文🙂 after");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, "Before ABCD after");
  });

  it("executes visible undo and redo with retained selection and preview-cell focus in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const undo = () =>
      $('.editor-toolbar > button[data-history-command="undo"]');
    const redo = () =>
      $('.editor-toolbar > button[data-history-command="redo"]');
    // Embedded driver 1.3.0 focuses the clicked button AFTER its click handler,
    // overriding the editor focus returned by the app. Invoke the same actual
    // WebView button without that driver-only post-click focus. Chromium covers
    // real pointer/keyboard activation; retain the exact focus assertions here.
    const activateHistory = async (button) => {
      await browser.execute((element) => element.click(), await button());
    };
    assert.equal(await undo().isEnabled(), false);
    assert.equal(await redo().isEnabled(), false);
    await replaceEditorSource(editor, "中文 ABCD 😀");
    await dispatchEditorShortcut(editor, "a");
    await $('.editor-toolbar > button[data-format-command="bold"]').click();
    await waitForSource(editor, "**中文 ABCD 😀**");
    await activateHistory(undo);
    await waitForSource(editor, "中文 ABCD 😀");
    assert.equal(
      await browser.execute(
        (element) => document.activeElement === element,
        editor,
      ),
      true,
    );
    assert.equal((await copyEditorClipboard(editor)).plain, "中文 ABCD 😀");
    assert.equal(await redo().isEnabled(), true);
    await activateHistory(redo);
    await waitForSource(editor, "**中文 ABCD 😀**");
    assert.equal(await redo().isEnabled(), false);
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        "13 字符",
      ),
    );
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "history-controls-native.png",
      ),
    );
    const source = "Before\n\n| A | B |\n| --- | --- |\n| one | two |\n\nAfter";
    await replaceEditorSource(editor, source);
    await selectEditorRange(editor, source.length - 1, source.length);
    await browser.keys(Key.ArrowRight);
    await exactButton("混合").then((button) => button.click());
    await $(
      '//div[contains(@class,"editor-document-host") and not(@hidden)]//td[normalize-space(.)="two"]',
    ).click();
    const input = await $(
      ".editor-document-host:not([hidden]) .cm-md-cell-input",
    );
    await input.setValue("中文😀");
    await activateHistory(undo);
    await browser.waitUntil(async () => (await input.getValue()) === "two");
    assert.equal(
      await browser.execute(
        (element) => document.activeElement === element,
        input,
      ),
      true,
    );
    await activateHistory(redo);
    await browser.waitUntil(async () => (await input.getValue()) === "中文😀");
    assert.equal(
      await browser.execute(
        (element) => document.activeElement === element,
        input,
      ),
      true,
    );
    await exactButton("源码").then((button) => button.click());
    await waitForSource(editor, source.replace("two", "中文😀"));
    await expectNativeAccessible("visible history controls");
  });

  it("moves list subtrees through keyboard, More and the palette with source and history intact in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const before = "- [x] 调研\n- [ ] 编写方案\n  - 子任务\n- 发布";
    const after = "- [x] 调研\n  - [ ] 编写方案\n    - 子任务\n- 发布";
    const tab = async (shift = false) => {
      await browser.execute(
        (element, shiftKey) => {
          element.focus();
          const event = new KeyboardEvent("keydown", {
            key: "Tab",
            code: "Tab",
            keyCode: 9,
            which: 9,
            shiftKey,
            bubbles: true,
            cancelable: true,
          });
          element.dispatchEvent(event);
        },
        editor,
        shift,
      );
    };
    for (const mode of ["源码", "混合"]) {
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, before);
      const at = before.indexOf("方案");
      await selectEditorRange(editor, at - 1, at);
      await browser.keys(Key.ArrowRight);
      await exactButton(mode).then((button) => button.click());
      await tab();
      await waitForSource(editor, after);
      await editor.addValue("中文😀");
      await waitForSource(editor, after.replace("编写方案", "编写中文😀方案"));
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, after);
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, before);
      await dispatchEditorShortcut(editor, "z", true);
      await waitForSource(editor, after);
      await tab(true);
      await waitForSource(editor, before);
      await $(".format-menu > summary").click();
      await $('[data-format-command="indentList"]').waitForEnabled();
      // Use the actual button click without the embedded driver's post-click focus override.
      await browser.execute(
        (element) => element.click(),
        await $('[data-format-command="indentList"]'),
      );
      await waitForSource(editor, after);
      assert.equal(
        await browser.execute(
          (element) => document.activeElement === element,
          editor,
        ),
        true,
      );
      await exactButton("命令").then((button) => button.click());
      await $('dialog.command-palette input[type="search"]').setValue("上一级");
      const lift = await $(
        'dialog.command-palette button[aria-label="格式：减少缩进"]',
      );
      await browser.execute((element) => element.click(), lift);
      await waitForSource(editor, before);
      assert.equal(
        await browser.execute(
          (element) => document.activeElement === element,
          editor,
        ),
        true,
      );
    }
    await browser.saveScreenshot(
      path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, "list-indent-native.png"),
    );
    await expectNativeAccessible("list level controls");
  });

  it("copies Markdown and HTML code through real OS clipboard writes with selection and history intact", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "**中文** 与 [链接](https://example.com)";
    const clipboardErrors = [];
    for (const mode of ["源码", "混合"]) {
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, text);
      await selectEditorRange(editor, 2, 4);
      await exactButton(mode).then((button) => button.click());
      for (const [format, expected] of [
        ["markdown", mode === "源码" ? "中文" : "**中文**"],
        ["html", "<p><strong>中文</strong></p>"],
      ]) {
        await $(".format-menu > summary").click();
        const button = await $(`[data-copy-format="${format}"]`);
        assert.equal(await button.isEnabled(), true);
        await browser.execute((element) => element.click(), button);
        await browser.waitUntil(async () =>
          (await $(".document-notice").getText()).includes("已复制为"),
        );
        try {
          await expectNativeClipboard(expected);
        } catch (error) {
          clipboardErrors.push({ mode, format, error: error.message });
        }
        await waitForSource(editor, text);
        assert.equal(
          await browser.execute(
            (element) => document.activeElement === element,
            editor,
          ),
          true,
        );
      }
      await editor.addValue("新😀");
      await waitForSource(editor, text.replace("中文", "新😀"));
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
    }
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "copy-commands-native.png",
      ),
    );
    await expectNativeAccessible("copy commands");
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "copy-commands-native-checks.json",
      ),
      JSON.stringify(
        { interfaceChecks: "passed", osClipboardFailures: clipboardErrors },
        null,
        2,
      ) + "\n",
    );
    assert.deepEqual(clipboardErrors, []);
  });

  it("reconfigures the ordinary-copy preference without losing source, selection or history", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const text = "**中文**";
    await replaceEditorSource(editor, text);
    await selectEditorRange(editor, 2, 4);
    await exactButton("混合").then((button) => button.click());
    const setPreference = async (enabled) => {
      const summary = await $(
        '//details[contains(@class,"settings-menu")]/summary[normalize-space(.)="设置"]',
      );
      if (
        !(await browser.execute(
          (element) => element.parentElement.open,
          summary,
        ))
      )
        await summary.click();
      await exactButton("编辑").then((button) => button.click());
      const checkbox = await $('[aria-describedby="copy-markdown-hint"]');
      if ((await checkbox.isSelected()) !== enabled) await checkbox.click();
      assert.equal(await checkbox.isSelected(), enabled);
      await summary.click();
    };
    const original = await copyEditorClipboard(editor);
    assert.equal(original.plain, "中文");
    try {
      await setPreference(true);
      await browser.waitUntil(
        async () => (await copyEditorClipboard(editor)).plain === "**中文**",
      );
      const copied = await copyEditorClipboard(editor);
      assert.equal(copied.markdown, "**中文**");
      assert.equal(copied.html, original.html);
      await waitForSource(editor, text);
      await editor.addValue("新😀");
      await waitForSource(editor, "**新😀**");
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, text);
      await setPreference(false);
      assert.equal((await copyEditorClipboard(editor)).plain, "中文");
      await setPreference(true);
      await $(
        '//details[contains(@class,"settings-menu")]/summary[normalize-space(.)="设置"]',
      ).click();
      await browser.saveScreenshot(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          "copy-preference-native.png",
        ),
      );
      await expectNativeAccessible("ordinary copy preference");
      await $(
        '//details[contains(@class,"settings-menu")]/summary[normalize-space(.)="设置"]',
      ).click();
      const tableText = "| H |\n| --- |\n| **ABCD** |\n\nafter";
      await exactButton("源码").then((button) => button.click());
      await replaceEditorSource(editor, tableText);
      await selectEditorRange(editor, tableText.length - 5, tableText.length);
      await exactButton("混合").then((button) => button.click());
      await $(
        ".editor-document-host:not([hidden]) .cm-md-table-preview td",
      ).click();
      const cellInput = await $(
        ".editor-document-host:not([hidden]) .cm-md-cell-input",
      );
      await cellInput.waitForDisplayed();
      await browser.execute((element) => {
        element.focus();
        element.setSelectionRange(3, 5);
        element.dispatchEvent(new Event("select", { bubbles: true }));
      }, cellInput);
      const cellCopied = await copyEditorClipboard(cellInput);
      assert.equal(cellCopied.plain, "**BC**");
      assert.equal(cellCopied.html, "<p><strong>BC</strong></p>");
      assert.equal(
        (await copyEditorClipboard(cellInput, "cut")).plain,
        "**BC**",
      );
      await exactButton("源码").then((button) => button.click());
      await waitForSource(editor, tableText.replace("ABCD", "A**<!---->**D"));
      await dispatchEditorShortcut(editor, "z");
      await waitForSource(editor, tableText);
      await replaceEditorSource(editor, text);
      await selectEditorRange(editor, 2, 4);
      await exactButton("混合").then((button) => button.click());
      await writeFile(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          "copy-preference-native-proof.json",
        ),
        JSON.stringify(
          {
            syntheticClipboardEvent: true,
            osClipboardEvidence: false,
            ordinaryPlain: original.plain,
            preferredPlain: copied.plain,
            richHtmlUnchanged: copied.html === original.html,
            sourceRestored: true,
            cellPreferredPlain: cellCopied.plain,
            cellCutSourceRestored: true,
          },
          null,
          2,
        ) + "\n",
      );
    } finally {
      await setPreference(false);
    }
  });

  it("clears text styles with retained source, reverse selection and cell input in the WebView", async () => {
    await browser.switchToWindow("main");
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    const source = '# ***中文😀***\n\n[~~`AB`~~](https://example.com "kept")';
    const expected = '# 中文😀\n\n[AB](https://example.com "kept")';
    await replaceEditorSource(editor, source);
    await dispatchEditorShortcut(editor, "a");
    await $(".format-menu > summary").click();
    // Driver Element Click forces focus back to the button after its handler.
    // Use the actual button handler without that post-click focus override.
    await browser.execute(
      (element) => element.click(),
      await $('[data-format-command="clearStyles"]'),
    );
    await waitForSource(editor, expected);
    assert.equal(
      await browser.execute(
        (element) => document.activeElement === element,
        editor,
      ),
      true,
    );
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, source);
    await replaceEditorSource(editor, "***ABCD***");
    await selectEditorRange(editor, 4, 6, true);
    const handled = await browser.execute(
      (element, meta) => {
        const event = new KeyboardEvent("keydown", {
          key: "\\",
          code: "Backslash",
          bubbles: true,
          cancelable: true,
          ctrlKey: !meta,
          metaKey: meta,
        });
        element.dispatchEvent(event);
        return event.defaultPrevented;
      },
      editor,
      process.platform === "darwin",
    );
    assert.equal(handled, true);
    await waitForSource(editor, "***A***BC***D***");
    assert.equal((await copyEditorClipboard(editor)).plain, "BC");
    await dispatchEditorShortcut(editor, "z");
    await waitForSource(editor, "***ABCD***");
    await dispatchEditorShortcut(editor, "z", true);
    await waitForSource(editor, "***A***BC***D***");
    assert.equal((await copyEditorClipboard(editor)).plain, "BC");
    const table =
      "Before\n\n| H | N |\n| :--- | ---: |\n| ***`AB\\|CD`*** | kept |\n\nAfter";
    await replaceEditorSource(editor, table);
    await selectEditorRange(editor, table.length - 1, table.length);
    await browser.keys(Key.ArrowRight);
    await exactButton("混合").then((button) => button.click());
    await $(
      '//div[contains(@class,"editor-document-host") and not(@hidden)]//td[contains(.,"AB|CD")]',
    ).click();
    const input = await $(
      ".editor-document-host:not([hidden]) .cm-md-cell-input",
    );
    await browser.execute((element) => {
      element.focus();
      element.setSelectionRange(0, element.value.length);
      element.dispatchEvent(new Event("select", { bubbles: true }));
    }, input);
    await $(".format-menu > summary").click();
    await browser.execute(
      (element) => element.click(),
      await $('[data-format-command="clearStyles"]'),
    );
    await browser.waitUntil(async () => (await input.getValue()) === "AB\\|CD");
    assert.equal(
      await browser.execute(
        (element) => document.activeElement === element,
        input,
      ),
      true,
    );
    await exactButton("源码").then((button) => button.click());
    const tableExpected = table.replace("***`AB\\|CD`***", "AB\\|CD");
    await waitForSource(editor, tableExpected);
    const characters = [...tableExpected].filter(
      (character) => character !== "\n",
    ).length;
    await browser.waitUntil(async () =>
      (await $(".document-statistics").getAttribute("aria-label")).includes(
        `${characters} 字符`,
      ),
    );
    await browser.saveScreenshot(
      path.join(process.env.MDEDITOR_NATIVE_RUN_DIR, "clear-styles-native.png"),
    );
    await expectNativeAccessible("clear text styles");
  });

  it("preserves the writing caret, reports formats and navigates heading choices", async () => {
    await openFileMenu();
    await exactButton("新建").then((button) => button.click());
    await exactButton("源码").then((button) => button.click());
    const editor = await $(
      '.editor-document-host:not([hidden]) [role="textbox"][aria-label="Markdown 源码编辑器"]',
    );
    await replaceEditorSource(editor, "中文写作");
    await editor.click();
    await browser.keys([primaryModifier, Key.End]);
    await $(".paragraph-menu > summary").click();
    await $('[data-format-command="heading4"]').click();
    await waitForSource(editor, "#### 中文写作");
    await editor.addValue("继续🙂");
    await waitForSource(editor, "#### 中文写作继续🙂");
    await browser.waitUntil(async () =>
      (await $(".paragraph-menu > summary").getText()).includes("标题 4"),
    );
    await dispatchEditorShortcut(editor, "a");
    await $('.editor-toolbar > button[data-format-command="bold"]').click();
    await waitForSource(editor, "#### **中文写作继续🙂**");
    await browser.waitUntil(
      async () =>
        (await $('[data-format-command="bold"]').getAttribute(
          "aria-pressed",
        )) === "true",
    );
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "editing-toolbar-active-native.png",
      ),
    );
    await $('.editor-toolbar > button[data-format-command="bold"]').click();
    await waitForSource(editor, "#### 中文写作继续🙂");
    await editor.click();
    await browser.keys([primaryModifier, "0"]);
    await waitForSource(editor, "中文写作继续🙂");
    await browser.keys([primaryModifier, "6"]);
    await waitForSource(editor, "###### 中文写作继续🙂");
    await $(".paragraph-menu > summary").click();
    await $('[data-format-command="paragraph"]').click();
    await waitForSource(editor, "中文写作继续🙂");
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        "editing-toolbar-native.png",
      ),
    );
    await expectNativeAccessible("writing toolbar");
  });
});
