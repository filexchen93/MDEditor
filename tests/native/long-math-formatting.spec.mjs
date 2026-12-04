/* global before, describe, it, window, KeyboardEvent, ClipboardEvent, DataTransfer */
import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";

const active = () => $(".editor-document-host:not([hidden]) .cm-content");
const button = (name) =>
  $(`//button[normalize-space(.)=${JSON.stringify(name)}]`);
// The embedded default click() forcibly focuses the button after its handler
// and omits mousedown. Offset clicks use its pointer actions event sequence.
const mode = async (name) => (await button(name)).click({ x: 0, y: 0 });
const bold = () => $('[role="toolbar"] button[aria-label="粗体（Ctrl/⌘ B）"]');
// The embedded driver's special keys are incomplete. Exercise the real WebView
// handlers with complete key events, without reading or injecting EditorState.
async function key(name, ctrl = false, shift = false) {
  await browser.execute(
    (element, name, ctrl, shift) => {
      element.focus();
      const code =
        { Home: 36, End: 35, ArrowLeft: 37, ArrowRight: 39 }[name] ??
        name.toUpperCase().charCodeAt(0);
      for (const type of ["keydown", "keyup"]) {
        const event = new KeyboardEvent(type, {
          key: name,
          code: name.length === 1 ? `Key${name.toUpperCase()}` : name,
          ctrlKey: ctrl,
          shiftKey: shift,
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperties(event, {
          keyCode: { value: code },
          which: { value: code },
        });
        element.dispatchEvent(event);
      }
    },
    await active(),
    name,
    ctrl,
    shift,
  );
  await browser.executeAsync((done) =>
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => done()),
    ),
  );
}
async function copied(all = false) {
  if (all) {
    await mode("源码");
    await key("a", true);
  }
  return browser.execute(
    (element) => {
      const data = new DataTransfer();
      element.dispatchEvent(
        new ClipboardEvent("copy", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
      return data.getData("text/plain").replaceAll("\r\n", "\n");
    },
    await active(),
  );
}
async function seed(text) {
  await mode("源码");
  await key("a", true);
  await browser.execute(
    (element, text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    await active(),
    text,
  );
  await browser.waitUntil(async () => (await copied(true)) === text);
  assert.equal(await copied(true), text);
  await key("End", true);
}
const padding = "普通中文正文 ".repeat(5000);
const cases = [
  ["currency", padding + "cost $5 目标"],
  ["formula", padding + "公式 $x+1$ 目标"],
  [
    "quote-lines",
    "> " +
      ("引用正文\n".repeat(7000) + "公式 $x+1$ 目标").replaceAll("\n", "\n> "),
  ],
  ["quoted-task", "> - [x] " + padding + "公式 $x+1$ 目标"],
];
describe("Long prose formatting in the native WebView", () => {
  before(async () => {
    await browser.switchToWindow("main");
    await $("details.file-menu > summary").click();
    await (await button("新建")).click();
  });
  for (const layout of ["源码", "混合"]) {
    it(`focused ${layout} restores a missing native range and retains the canonical styled caret`, async () => {
      const text = "**AB**<!---->*CD*\n- child";
      await seed(text);
      await key("Home", true);
      for (let index = 0; index < 4; index++) await key("ArrowRight");
      await mode(layout);
      await browser.waitUntil(async () =>
        browser.execute(
          (element) => element.ownerDocument.activeElement === element,
          await active(),
        ),
      );
      assert.equal(
        await browser.execute(
          (element) => {
            element.ownerDocument.getSelection()?.removeAllRanges();
            const deadline = performance.now() + 250;
            while (performance.now() < deadline) {
              /* preserve the busy-frame recovery case */
            }
            return element.ownerDocument.getSelection()?.rangeCount;
          },
          await active(),
        ),
        0,
      );
      await browser.waitUntil(async () =>
        browser.execute(
          (element) => element.ownerDocument.getSelection()?.rangeCount === 1,
          await active(),
        ),
      );
      await (await active()).addValue("Q");
      assert.equal(await copied(true), text.replace("AB", "ABQ"));
      await key("z", true);
      assert.equal(await copied(true), text);
    });
  }
  for (const layout of ["源码", "混合"])
    for (const prefix of ["", "> "])
      for (const location of ["before", "after"]) {
        it(`long block ${prefix || "root"} ${location} ${layout} preserves literal math and typing undo`, async () => {
          const body =
            "x".repeat(33000) +
            (location === "before" ? "TARGET\n\nx\n$$" : "\n\nTARGET\n$$");
          const text = prefix + ("$$\n" + body).replaceAll("\n", "\n" + prefix);
          const tail = text.length - text.indexOf("TARGET") - 6;
          const selectTarget = async () => {
            await mode("源码");
            await key("End", true);
            for (let index = 0; index < tail; index++) await key("ArrowLeft");
            for (let index = 0; index < 6; index++)
              await key("ArrowLeft", false, true);
            await mode(layout);
            await browser.waitUntil(async () =>
              browser.execute(
                (element) => element.ownerDocument.activeElement === element,
                await active(),
              ),
            );
            assert.equal(await copied(), "TARGET");
          };
          await seed(text);
          await selectTarget();
          assert.equal(await copied(), "TARGET");
          await (await bold()).click();
          assert.equal(await copied(true), text);
          await selectTarget();
          await key("b", true);
          assert.equal(await copied(true), text);
          await selectTarget();
          await (await active()).addValue("中文*");
          assert.equal(await copied(true), text.replace("TARGET", "中文*"));
          await key("z", true);
          assert.equal(await copied(true), text);
        });
      }
  for (const layout of ["源码", "混合"]) {
    for (const [name, text] of cases) {
      it(`${name} ${layout} preserves source, selection, replacement and two undo steps`, async () => {
        await seed(text);
        await key("ArrowLeft", false, true);
        await key("ArrowLeft", false, true);
        await mode(layout);
        assert.equal(await copied(), "目标", "selection before toolbar click");
        assert.equal(await (await bold()).isEnabled(), true);
        await (await bold()).click();
        await browser.waitUntil(
          async () =>
            (await (await bold()).getAttribute("aria-pressed")) === "true",
          {
            timeout: 5000,
            interval: 100,
            timeoutMsg: "Bold toolbar state did not reflect the single click",
          },
        );
        assert.equal(await (await bold()).getAttribute("aria-pressed"), "true");
        assert.equal(await copied(), "目标");
        await (await active()).addValue("替换🙂");
        assert.equal(await copied(true), text.slice(0, -2) + "**替换🙂**");
        await key("z", true);
        assert.equal(await copied(true), text.slice(0, -2) + "**目标**");
        await key("z", true);
        assert.equal(await copied(true), text);
        await appendFile(
          path.join(
            process.env.MDEDITOR_NATIVE_RUN_DIR,
            "formatting-proof.jsonl",
          ),
          JSON.stringify({
            name,
            layout,
            length: text.length,
            sourcePreserved: true,
            selectionPreserved: true,
            undoSteps: 2,
          }) + "\n",
        );
      });
    }
    it(`actual formula ${layout} remains protected`, async () => {
      const text = padding + "$x+1$";
      await seed(text);
      await key("ArrowLeft");
      for (let index = 0; index < 3; index++)
        await key("ArrowLeft", false, true);
      await mode(layout);
      await (await bold()).click();
      assert.equal(await copied(true), text);
      await key("End", true);
      await key("ArrowLeft");
      for (let index = 0; index < 3; index++)
        await key("ArrowLeft", false, true);
      await key("b", true);
      assert.equal(await copied(true), text);
    });
  }
});
