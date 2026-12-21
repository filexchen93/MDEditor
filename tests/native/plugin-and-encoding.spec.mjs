/* global before, afterEach, describe, it, document, window, KeyboardEvent, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { browser, $, $$ } from "@wdio/globals";
import {
  encodeUtf16LeFixture,
  nativeGb18030Bytes,
  nativeGb18030Path,
  nativeGb18030Source,
  nativeUtf16LePath,
  nativeUtf16LeSource,
} from "./fixtures.mjs";

const button = (name) =>
  $(`//button[normalize-space(.)=${JSON.stringify(name)}]`);
const field = (name) => $(`[aria-label=${JSON.stringify(name)}]`);
const activeEditor = () => $(".editor-document-host:not([hidden]) .cm-content");

async function key(element, name, primary = false, shift = false) {
  await browser.execute(
    (e, name, primary, shift, mac) => {
      e.focus();
      let mappedKey = name;
      let useMeta = primary && mac;
      const useCtrl = primary && !mac;
      if (mac && primary && name === "Home") {
        mappedKey = "ArrowUp";
        useMeta = true;
      } else if (mac && primary && name === "End") {
        mappedKey = "ArrowDown";
        useMeta = true;
      }
      const code =
        {
          Home: 36,
          End: 35,
          ArrowUp: 38,
          ArrowDown: 40,
        }[mappedKey] ?? mappedKey.toUpperCase().charCodeAt(0);
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, {
          key: mappedKey,
          code:
            mappedKey.length === 1
              ? `Key${mappedKey.toUpperCase()}`
              : mappedKey,
          ctrlKey: useCtrl,
          metaKey: useMeta,
          shiftKey: shift,
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperties(event, {
          keyCode: { value: code },
          which: { value: code },
        });
        e.dispatchEvent(event);
      }
    },
    element,
    name,
    primary,
    shift,
    process.platform === "darwin",
  );
  await browser.executeAsync((done) =>
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    ),
  );
}

async function mode(name) {
  await (await button(name)).click();
  await browser.waitUntil(() =>
    browser.execute(
      (value) =>
        document.querySelector('[role="radio"][aria-checked="true"]')
          ?.textContent === value &&
        Boolean(
          document
            .querySelector(".editor-document-host:not([hidden]) .cm-editor")
            ?.classList.contains("cm-md-hybrid"),
        ) ===
          (value === "混合"),
      name,
    ),
  );
}

async function copiedSource() {
  await mode("源码");
  const editor = await activeEditor();
  await key(editor, "a", true);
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

async function replaceSource(text) {
  await mode("源码");
  const editor = await activeEditor();
  await editor.waitForDisplayed();
  await key(editor, "a", true);
  await browser.execute(
    (e, value) => {
      const data = new DataTransfer();
      data.setData("text/plain", value);
      e.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    editor,
    text,
  );
  await browser.waitUntil(async () => (await copiedSource()) === text);
}

async function ensureRecentFixtures(runDirectory) {
  const recentFile = path.join(
    runDirectory,
    "app-data",
    "state",
    "recent.json",
  );
  let existing = [];
  try {
    const parsed = JSON.parse(await readFile(recentFile, "utf8"));
    if (Array.isArray(parsed)) existing = parsed;
  } catch {
    existing = [];
  }
  const required = [
    nativeUtf16LePath(runDirectory),
    nativeGb18030Path(runDirectory),
  ];
  const merged = [
    ...required,
    ...existing.filter((item) => !required.includes(item)),
  ].slice(0, 10);
  await writeFile(recentFile, JSON.stringify(merged));
}

async function openRecentFile(filePath, expectedTabFragment) {
  await browser.executeAsync((done) => {
    const menu = document.querySelector("details.file-menu");
    if (!menu) {
      done();
      return;
    }
    if (menu.open) {
      menu.open = false;
      window.setTimeout(() => {
        menu.open = true;
        done();
      }, 0);
    } else {
      menu.open = true;
      done();
    }
  });
  await browser.waitUntil(() =>
    browser.execute((selectedPath) => {
      const select = document.querySelector('[aria-label="最近文件"]');
      if (!select) return false;
      return Array.from(select.options).some(
        (option) => option.value === selectedPath,
      );
    }, filePath),
  );
  await browser.execute((selectedPath) => {
    const select = document.querySelector('[aria-label="最近文件"]');
    select.value = selectedPath;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }, filePath);
  await browser.waitUntil(async () =>
    (
      await $(
        '[role="tablist"][aria-label="文档标签页"] [role="tab"][aria-selected="true"]',
      ).getText()
    ).includes(expectedTabFragment),
  );
}

async function runCommand(label) {
  await (await button("命令")).click();
  await (await field("搜索命令")).setValue(label);
  const item = $(
    `.command-results button[aria-label=${JSON.stringify(label)}]`,
  );
  await item.waitForDisplayed();
  await item.click();
}

function makePluginBundle(source, overrides = {}) {
  const integrity =
    overrides.integrity ??
    `sha256-${createHash("sha256").update(source, "utf8").digest("hex")}`;
  return JSON.stringify({
    manifest: {
      manifestVersion: 1,
      id: overrides.id ?? "org.mdeditor.native-check",
      name: overrides.name ?? "原生测试插件",
      version: overrides.version ?? "1.0.0",
      entry: "dist/index.mjs",
      permissions: overrides.permissions ?? ["document:read", "document:edit"],
    },
    source,
    integrity,
  });
}

async function uploadPluginBundle(fileName, jsonText) {
  await browser.execute(
    (name, text) => {
      const input = document.querySelector(
        "dialog[open].plugin-manager-dialog input.plugin-file-input",
      );
      if (!input) throw new Error("Missing plugin file input");
      const transfer = new DataTransfer();
      transfer.items.add(new File([text], name, { type: "application/json" }));
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    },
    fileName,
    jsonText,
  );
}

describe("Native legacy encodings and isolated plugin host", () => {
  before(async () => {
    await browser.switchToWindow("main");
    await ensureRecentFixtures(process.env.MDEDITOR_NATIVE_RUN_DIR);
  });

  afterEach(async function () {
    if (this.currentTest?.state !== "failed") return;
    const name = this.currentTest.title.replaceAll(/[^a-zA-Z0-9-]/gu, "-");
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        `plugin-encoding-failure-${name}.html`,
      ),
      await browser.getPageSource(),
    );
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        `plugin-encoding-failure-${name}.png`,
      ),
    );
  });

  it("opens UTF-16 LE BOM from disk and saves edited bytes back with UTF-16 LE BOM and CRLF", async () => {
    const utf16Path = nativeUtf16LePath(process.env.MDEDITOR_NATIVE_RUN_DIR);
    await openRecentFile(utf16Path, "UTF16原文.md");
    await browser.waitUntil(async () =>
      (await $(".statusbar").getText()).includes("UTF-16LE-BOM"),
    );
    const statusText = await $(".statusbar").getText();
    assert.ok(statusText.includes("UTF-16LE-BOM"), statusText);
    assert.ok(statusText.includes("CRLF"), statusText);
    assert.equal(await $(".statusbar-readonly").isExisting(), false);
    assert.equal(await copiedSource(), nativeUtf16LeSource);

    const edited = "# 标题\nUTF-16 原文已保存\n";
    await replaceSource(edited);
    await (await button("保存")).click();
    await browser.waitUntil(async () =>
      (await $(".document-notice").getText()).includes("已安全保存"),
    );
    assert.deepEqual(await readFile(utf16Path), encodeUtf16LeFixture(edited));
  });

  it("opens GB18030 read-only from disk and creates an editable UTF-8 copy without altering disk bytes", async () => {
    const gbPath = nativeGb18030Path(process.env.MDEDITOR_NATIVE_RUN_DIR);
    await openRecentFile(gbPath, "遗留编码.md");
    await browser.waitUntil(async () =>
      (await $(".statusbar").getText()).includes("GB18030"),
    );
    assert.equal(await $(".statusbar-readonly").isExisting(), true);
    assert.equal(await (await button("保存")).isEnabled(), false);
    assert.equal(await copiedSource(), nativeGb18030Source);

    const copyButton = await $("button.statusbar-action");
    await copyButton.waitForDisplayed();
    await copyButton.click();

    await browser.waitUntil(async () => {
      const text = await $(".statusbar").getText();
      return (
        text.includes("UTF-8") && !(await $(".statusbar-readonly").isExisting())
      );
    });
    assert.equal(await copiedSource(), nativeGb18030Source);
    assert.deepEqual(await readFile(gbPath), nativeGb18030Bytes);
  });

  it("runs an isolated Worker plugin under desktop CSP with integrity checks, explicit grants, and single undo", async () => {
    const original = "# 原生插件\n\n正文";
    await browser.execute(() => {
      const menu = document.querySelector("details.file-menu");
      if (menu) menu.open = true;
    });
    await (await button("新建")).click();
    await replaceSource(original);

    await runCommand("插件：管理插件与权限");
    const dialog = await $("dialog[open].plugin-manager-dialog");
    await dialog.waitForDisplayed();

    // 1. Reject tampered digest on import.
    const tampered = makePluginBundle(
      'export async function run() { return { notice: "tampered" }; }',
      { integrity: `sha256-${"0".repeat(64)}` },
    );
    await uploadPluginBundle("tampered.json", tampered);
    await browser.waitUntil(async () =>
      (await dialog.$('[role="alert"]').getText()).includes(
        "integrity mismatch",
      ),
    );
    assert.equal((await dialog.$$(".plugin-card")).length, 0);

    // 2. Import valid SHA-256 package; permissions default to zero.
    const pluginSource = `
export async function run(api) {
  const isolated =
    typeof document === "undefined" &&
    typeof window === "undefined" &&
    typeof fetch === "undefined" &&
    typeof XMLHttpRequest === "undefined" &&
    typeof indexedDB === "undefined";
  if (!isolated) throw new Error("isolation-failed");
  if (!api.document.readActive) {
    throw new Error("missing-read-permission");
  }
  const doc = await api.document.readActive();
  if (!doc) throw new Error("no-active-doc");
  if (!api.document.applyEdits) {
    return { notice: "只读摘要：" + doc.text.length + " 字符（原生隔离通过）" };
  }
  const suffix = "\\n\\n> 原生插件标记";
  const next = await api.document.applyEdits({
    expectedRevision: doc.revision,
    edits: [{ from: doc.text.length, to: doc.text.length, insert: suffix }],
  });
  return { notice: "插件已更新至修订 " + next.revision };
}
`;
    await uploadPluginBundle(
      "native-check.json",
      makePluginBundle(pluginSource),
    );
    await browser.waitUntil(
      async () => (await dialog.$$(".plugin-card")).length === 1,
    );

    const checkboxes = await dialog.$$(
      '.plugin-permissions input[type="checkbox"]',
    );
    assert.equal(checkboxes.length, 2);
    assert.equal(await checkboxes[0].isSelected(), false);
    assert.equal(await checkboxes[1].isSelected(), false);

    // 3. Running with zero permissions fails explicitly.
    await (await dialog.$('.//button[normalize-space(.)="运行插件"]')).click();
    await browser.waitUntil(async () =>
      (await dialog.$('[role="alert"]').getText()).includes(
        "missing-read-permission",
      ),
    );

    // 4. Grant read-only permission and execute in real Worker under Tauri CSP.
    await checkboxes[0].click();
    await browser.waitUntil(async () => checkboxes[0].isSelected());
    await (await dialog.$('.//button[normalize-space(.)="运行插件"]')).click();
    await browser.waitUntil(
      async () =>
        (await dialog.$('[role="status"]').getText()).includes(
          "只读摘要：10 字符（原生隔离通过）",
        ),
      {
        timeoutMsg: "Expected Worker plugin read-only summary under Tauri CSP",
      },
    );

    // 5. Grant edit permission, close dialog, run via Command Palette, and undo cleanly.
    await checkboxes[1].click();
    await browser.waitUntil(async () => checkboxes[1].isSelected());
    await (await dialog.$('.//button[normalize-space(.)="关闭"]')).click();
    await dialog.waitForDisplayed({ reverse: true });

    await runCommand("插件：运行 原生测试插件");
    await browser.waitUntil(
      async () =>
        (await $(".document-notice").getText()).includes("插件已更新至修订"),
      { timeoutMsg: "Expected plugin edit notice after Command Palette run" },
    );
    assert.equal(await copiedSource(), `${original}\n\n> 原生插件标记`);

    await key(await activeEditor(), "z", true);
    await browser.waitUntil(async () => (await copiedSource()) === original);

    // 6. Uninstall cleanly to leave native profile storage spotless.
    await runCommand("插件：管理插件与权限");
    const reopened = await $("dialog[open].plugin-manager-dialog");
    await reopened.waitForDisplayed();
    await (await reopened.$('.//button[normalize-space(.)="卸载"]')).click();
    await (
      await reopened.$('.//button[normalize-space(.)="确认卸载"]')
    ).click();
    await browser.waitUntil(
      async () => (await reopened.$$(".plugin-card")).length === 0,
    );
    await (await reopened.$('.//button[normalize-space(.)="关闭"]')).click();
    await reopened.waitForDisplayed({ reverse: true });
    assert.equal((await $$("dialog[open].plugin-manager-dialog")).length, 0);
  });
});
