/* global before, afterEach, describe, it, document, window, KeyboardEvent, ClipboardEvent, DataTransfer, CompositionEvent */
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { browser, $ } from "@wdio/globals";

const button = (name) =>
  $(`//button[normalize-space(.)=${JSON.stringify(name)}]`);
const field = (name) => $(`[aria-label=${JSON.stringify(name)}]`);
const active = () => $(".editor-document-host:not([hidden]) .cm-content");
const token =
  ".cm-code-keyword,.cm-code-string,.cm-code-literal,.cm-code-comment,.cm-code-definition,.cm-code-function";
const samples = [
  ["javascript", 'const 消息 = "你好🙂"; // 注释\nconsole.log(消息);'],
  ["typescript", 'const 消息: string = "你好🙂"; // 注释'],
  ["json", '{"消息": "你好🙂", "启用": true}'],
  ["jsonc", '{"消息": "你好🙂", // 注释\n "启用": true}'],
  ["html", '<div title="你好🙂">中文 &amp; 标签</div><!-- 注释 -->'],
  ["css", '.示例 { color: red; content: "你好🙂"; } /* 注释 */'],
  ["python", 'def 问候(名字):\n    # 注释\n    return "你好🙂" + 名字'],
  ["bash", '# 注释\nif true; then\n  echo "你好🙂"\nfi'],
  ["sql", "-- 注释\nSELECT 名字 FROM 成员 WHERE 状态 = '你好🙂';"],
  ["yaml", '消息: "你好🙂"\n启用: true # 注释'],
  ["rust", 'fn main() { let 消息 = "你好🙂"; // 注释\n}'],
  ["markdown", "# 中文标题\n\n**正文**与[链接](https://example.com/)"],
];
const fixture = (language, body) =>
  `前文\n\n\x60\x60\x60${language} title="中文"\n${body}\n\x60\x60\x60\n\n尾段`;

// The embedded driver does not preserve modifiers/special keys. Dispatch the
// complete event to the real WebView handler; never read or inject EditorState.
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
      } else if (mac && !primary && name === "End") {
        mappedKey = "ArrowRight";
        useMeta = true;
      }
      const code =
        {
          Home: 36,
          End: 35,
          ArrowUp: 38,
          ArrowDown: 40,
          ArrowRight: 39,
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
  const editor = await active();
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
async function seed(text, layout = "源码") {
  await mode("源码");
  const editor = await active();
  await editor.waitForDisplayed();
  await key(editor, "a", true);
  await editor.addValue(text);
  await browser.waitUntil(async () => (await copiedSource()) === text);
  await key(await active(), "Home", true);
  for (let n = 0; n < 3; n++) await key(await active(), "ArrowDown");
  await mode(layout);
  return active();
}
async function undo(expected) {
  await key(await active(), "z", true);
  await browser.waitUntil(async () => (await copiedSource()) === expected);
}
async function command(name) {
  await (await button("命令")).click();
  await (await field("搜索命令")).setValue(name);
  await $(
    `.command-results button[aria-label=${JSON.stringify(name)}]`,
  ).click();
  await $("dialog[open].writing-insertion").waitForDisplayed();
}
async function select(element, value) {
  // The embedded driver's option click omits change; exercise the actual select.
  await browser.execute(
    (e, value) => {
      e.value = value;
      e.dispatchEvent(new Event("change", { bubbles: true }));
    },
    element,
    value,
  );
}
async function theme(name) {
  const menu = await $("details.settings-menu > summary");
  await menu.click();
  await select(await field("主题"), name);
  await menu.click();
}
const luminance = (color) =>
  color
    .match(/\d+/gu)
    .map(Number)
    .map((c) => c / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index], 0);

describe("Recent editing in the native WebView", () => {
  before(async () => {
    await browser.switchToWindow("main");
    await $("details.file-menu > summary").click();
    await (await button("新建")).click();
    await mode("源码");
    await theme("paper");
  });
  afterEach(async function () {
    if (this.currentTest?.state !== "failed") return;
    const name = this.currentTest.title.replaceAll(/[^a-zA-Z0-9-]/gu, "-");
    await writeFile(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        `recent-failure-${name}.html`,
      ),
      await browser.getPageSource(),
    );
    await browser.saveScreenshot(
      path.join(
        process.env.MDEDITOR_NATIVE_RUN_DIR,
        `recent-failure-${name}.png`,
      ),
    );
    const close = await $('//dialog[@open]//button[normalize-space(.)="关闭"]');
    if (await close.isExisting()) await close.click();
  });
  for (const [language, body] of samples)
    for (const layout of ["源码", "混合"]) {
      it(`${language} ${layout} highlights literal text and preserves input plus one undo`, async () => {
        const original = fixture(language, body),
          editor = await seed(original, layout);
        await browser.waitUntil(() =>
          browser.execute(
            (e, selector) => e.querySelectorAll(selector).length > 0,
            editor,
            token,
          ),
        );
        assert.equal(
          await editor.$$(".cm-md-table-preview,.cm-md-heading-1").length,
          0,
        );
        await key(editor, "End");
        await editor.addValue("续");
        assert.equal(
          await copiedSource(),
          original.replace(
            body,
            body.replace(body.split("\n")[0], body.split("\n")[0] + "续"),
          ),
        );
        await undo(original);
      });
    }
  for (const colorTheme of ["paper", "dark"]) {
    it(`${colorTheme} reading retains twelve languages, copy data and comment contrast`, async () => {
      const original = samples
        .map(([language, body]) => fixture(language, body))
        .join("\n\n");
      await seed(original);
      await theme(colorTheme);
      await mode("双栏");
      await browser.waitUntil(() =>
        browser.execute((colorTheme) => {
          const doc = document.querySelector(
              'iframe[title="Markdown 实时预览"]',
            )?.contentDocument,
            pre = doc?.querySelector("pre");
          return (
            doc?.querySelectorAll("pre code.md-code-highlight").length === 12 &&
            pre &&
            doc.defaultView.getComputedStyle(pre).backgroundColor ===
              (colorTheme === "paper"
                ? "rgb(247, 239, 228)"
                : "rgb(33, 31, 29)")
          );
        }, colorTheme),
      );
      const actual = await browser.execute(() => {
        const doc = document.querySelector(
            'iframe[title="Markdown 实时预览"]',
          ).contentDocument,
          comment = doc.querySelector(".cm-code-comment"),
          style = doc.defaultView.getComputedStyle.bind(doc.defaultView);
        return {
          blocks: [...doc.querySelectorAll("pre code")].map((code) => ({
            text: code.textContent,
            copy: code.dataset.mdCodeText,
            highlighted: code.classList.contains("md-code-highlight"),
          })),
          foreground: style(comment).color,
          background: style(comment.closest("pre")).backgroundColor,
          codeBackground: style(comment.closest("code")).backgroundColor,
        };
      });
      assert.deepEqual(
        actual.blocks,
        samples.map(([, body]) => ({
          text: body + "\n",
          copy: body,
          highlighted: true,
        })),
      );
      assert.equal(actual.codeBackground, "rgba(0, 0, 0, 0)");
      const copyLayout = await browser.execute(() => {
        const doc = document.querySelector(
            'iframe[title="Markdown 实时预览"]',
          ).contentDocument,
          pre = doc.querySelector("pre"),
          button = doc.querySelector(".md-code-copy-block");
        // A long, large-font row stresses the real WebView's horizontal scroller.
        pre.style.fontSize = "24px";
        pre.style.maxWidth = "280px";
        const before = button.getBoundingClientRect();
        pre.scrollLeft = pre.scrollWidth;
        const after = button.getBoundingClientRect();
        return {
          buttonBottom: after.bottom,
          codeTop: pre.getBoundingClientRect().top,
          scrollLeft: pre.scrollLeft,
          buttonLeftBefore: before.left,
          buttonLeftAfter: after.left,
          preText: pre.textContent,
        };
      });
      assert.ok(copyLayout.buttonBottom <= copyLayout.codeTop);
      assert.ok(copyLayout.scrollLeft > 0);
      assert.equal(copyLayout.buttonLeftBefore, copyLayout.buttonLeftAfter);
      assert.equal(copyLayout.preText, samples[0][1] + "\n");
      actual.copyLayout = copyLayout;
      const a = luminance(actual.foreground),
        b = luminance(actual.background);
      assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5);
      await writeFile(
        path.join(
          process.env.MDEDITOR_NATIVE_RUN_DIR,
          `recent-reading-${colorTheme}.json`,
        ),
        JSON.stringify(actual, null, 2),
      );
      if (colorTheme === "dark")
        await browser.saveScreenshot(
          path.join(
            process.env.MDEDITOR_NATIVE_RUN_DIR,
            "recent-reading-dark.png",
          ),
        );
      assert.equal(await copiedSource(), original);
      await theme("paper");
    });
  }
  for (const layout of ["源码", "混合"]) {
    it(`language choices in ${layout} preserve metadata and one undo`, async () => {
      const original = fixture("javascript", samples[3][1]);
      await seed(original, layout);
      await command("代码块：设置语言");
      const choices = await field("选择常用代码语言");
      assert.equal(await choices.$$("option").length, 14);
      await select(choices, "jsonc");
      assert.equal(
        await (await field("代码语言和附加信息")).getValue(),
        'jsonc title="中文"',
      );
      if (layout === "混合")
        await browser.saveScreenshot(
          path.join(
            process.env.MDEDITOR_NATIVE_RUN_DIR,
            "recent-code-language.png",
          ),
        );
      await (await button("应用语言")).click();
      assert.equal(
        await copiedSource(),
        original.replace("```javascript", "```jsonc"),
      );
      await undo(original);
    });
  }
  const prose = "前文 中文 后文\n\n尾段";
  const dialogs = [
    [
      "link",
      "格式：链接",
      "链接文字",
      "资料中文",
      "插入链接",
      "[资料中文]",
      prose,
    ],
    [
      "footnote",
      "格式：脚注",
      "脚注内容",
      "脚注中文🙂",
      "插入脚注",
      "[^1]: 脚注中文🙂",
      prose,
    ],
    [
      "information",
      "格式：文档信息",
      "文档副标题",
      "项目中文🙂",
      "保存文档信息",
      'subtitle: "项目中文🙂"',
      prose,
    ],
    [
      "table",
      "格式：表格",
      "表格列数",
      "4",
      "插入表格",
      "| 列 1 | 列 2 | 列 3 | 列 4 |",
      prose,
    ],
    [
      "resize",
      "表格：调整行列尺寸",
      "调整表格列数",
      "3",
      "调整表格",
      "| 中文 | 列二 |  |",
      "| 中文 | 列二 |\n| --- | --- |\n| 甲 | 乙 |\n\n尾段",
    ],
    [
      "code",
      "代码块：设置语言",
      "代码语言和附加信息",
      'typescript title="中文"',
      "应用语言",
      '```typescript title="中文"',
      "```javascript\n中文代码\n```\n\n尾段",
    ],
  ];
  for (const [
    name,
    action,
    label,
    value,
    submit,
    fragment,
    original,
  ] of dialogs) {
    it(`${name} dialog protects composition submit/cancel then applies one undoable change`, async () => {
      await seed(original);
      const editor = await active();
      await key(editor, "Home", true);
      for (
        let n = 0;
        n < [...original.slice(0, original.indexOf("中文"))].length;
        n++
      ) {
        await key(editor, "ArrowRight");
      }
      await key(editor, "ArrowRight", false, true);
      await key(editor, "ArrowRight", false, true);
      await command(action);
      const input = await field(label);
      await input.setValue(value);
      if (name === "link")
        await (await field("链接地址")).setValue("https://example.com/中文");
      const blocked = await browser.execute((e) => {
        e.focus();
        e.dispatchEvent(
          new CompositionEvent("compositionstart", { bubbles: true }),
        );
        const event = new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          keyCode: 229,
          which: 229,
          isComposing: true,
          bubbles: true,
          cancelable: true,
        });
        e.dispatchEvent(event);
        e.closest("form").requestSubmit();
        const cancel = new Event("cancel", { cancelable: true });
        e.closest("dialog").dispatchEvent(cancel);
        return {
          cancelPrevented: cancel.defaultPrevented,
          open: e.closest("dialog").open,
          value: e.value,
        };
      }, input);
      assert.deepEqual(blocked, { cancelPrevented: true, open: true, value });
      await browser.execute(
        (e) =>
          e.dispatchEvent(
            new CompositionEvent("compositionend", {
              bubbles: true,
              data: "中文",
            }),
          ),
        input,
      );
      await key(input, "ArrowRight");
      await (await button(submit)).click();
      await browser.waitUntil(
        async () => !(await $("dialog[open].writing-insertion").isExisting()),
      );
      const changed = await copiedSource();
      assert.ok(changed.includes(fragment), changed);
      assert.ok(changed.includes("尾段"));
      await undo(original);
    });
  }
  for (const prefix of ["", "> "]) {
    it(`${prefix ? "quoted" : "root"} table alignment and dimensions remain locally undoable`, async () => {
      const tableSource = [
          "| 名称 | 数量 |",
          "| :--- | ---: |",
          "| 中文🙂 | 12 |",
        ]
          .map((line) => prefix + line)
          .join("\n"),
        original = tableSource + "\n\n尾段";
      await seed(original, "混合");
      let table = await $(
        '.editor-document-host:not([hidden]) [data-md-table-preview="true"]',
      );
      await table.waitForDisplayed();
      await (await table.$("td")).click();
      await (await table.$('[aria-label="当前列居中对齐"]')).click();
      assert.equal(await copiedSource(), original.replace(":---", ":---:"));
      await undo(original);
      await key(await active(), "End", true);
      await mode("混合");
      table = await $(
        '.editor-document-host:not([hidden]) [data-md-table-preview="true"]',
      );
      await table.waitForDisplayed();
      await (await table.$("td")).click();
      await command("表格：调整行列尺寸");
      await (await field("调整表格列数")).setValue("3");
      await (await field("调整表格数据行数")).setValue("2");
      await (await button("调整表格")).click();
      table = await $(
        '.editor-document-host:not([hidden]) [data-md-table-preview="true"]',
      );
      await browser.waitUntil(
        async () =>
          (await table.$$("thead th").length) === 3 &&
          (await table.$$("tbody tr").length) === 2,
      );
      if (!prefix)
        await browser.saveScreenshot(
          path.join(
            process.env.MDEDITOR_NATIVE_RUN_DIR,
            "recent-table-resize.png",
          ),
        );
      const changed = await copiedSource();
      assert.ok(changed.includes(prefix + "| 中文🙂 | 12 |"));
      assert.ok(changed.endsWith("\n\n尾段"));
      await undo(original);
    });
  }
});
