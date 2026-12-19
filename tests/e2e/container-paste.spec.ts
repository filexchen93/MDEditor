import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const label = '[**ABCD**](one.md "first")';
const code = "```js\nconst z = 1;\n```";
async function copied(page: Page) {
  return editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
    return data.getData("text/plain");
  });
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(page.locator(".cm-editor")).not.toHaveClass(/cm-md-hybrid/u);
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const clone = line.cloneNode(true) as HTMLElement;
          clone
            .querySelectorAll(".cm-placeholder")
            .forEach((node) => node.remove());
          return clone.textContent ?? "";
        })
        .join("\n"),
    );
}
async function hybrid(page: Page, selection: string) {
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-focused/u);
  await editor(page).evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect.poll(() => copied(page)).toBe(selection);
}
async function start(
  page: Page,
  text: string,
  role = "caret",
  useHybrid = true,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  const from = text.indexOf("CD"),
    to = from + (role === "caret" ? 0 : 1);
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < (role === "reverse" ? to : from); id++)
    await editor(page).press("ArrowRight");
  for (let id = from; id < to; id++)
    await editor(page).press(
      role === "reverse" ? "Shift+ArrowLeft" : "Shift+ArrowRight",
    );
  const selection = role === "caret" ? text.split("\n")[0]! : "C";
  await expect.poll(() => copied(page)).toBe(selection);
  if (useHybrid) await hybrid(page, selection);
  return selection;
}
async function clipboard(page: Page, plain: string, html = "") {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(
    async ({ plain, html }) => {
      if (!html) await navigator.clipboard.writeText(plain);
      else
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": new Blob([plain], { type: "text/plain" }),
            "text/html": new Blob([html], { type: "text/html" }),
          }),
        ]);
    },
    { plain, html },
  );
}

async function pasteFromToolbar(page: Page) {
  await page.locator(".format-menu > summary").click();
  await page.getByRole("button", { name: "粘贴为纯文本", exact: true }).click();
}
const cases = [
  ["> > ", "> > "],
  ["- > ", "  > "],
  ["> 3. ", ">    "],
  ["- - ", "    "],
] as const;
for (const [prefix, continuation] of cases)
  for (const role of ["caret", "forward", "reverse"])
    test(`container system block paste ${prefix} ${role} retains links, continued input and undo`, async ({
      page,
    }, info) => {
      const text = prefix + label + "\n\nEnd";
      const selection = await start(page, text, role);
      const right = role === "caret" ? "CD" : "D";
      const expected = `${prefix}[**AB**](one.md "first")\n${continuation.trimEnd()}\n${continuation}\`\`\`js\n${continuation}const z = 1;\n${continuation}\`\`\`\n${continuation.trimEnd()}\n${continuation}[**${right}**](one.md "first")\n\nEnd`;
      await clipboard(page, code);
      await editor(page).press("ControlOrMeta+v");
      expect(await source(page)).toBe(expected);
      await hybrid(page, continuation + `[**${right}**](one.md "first")`);
      await page.keyboard.insertText("Q");
      expect(await source(page)).toBe(
        expected.replace(`[**${right}**]`, `Q[**${right}**]`),
      );
      if (role === "caret" && ["- > ", "> 3. "].includes(prefix)) {
        await page.getByRole("radio", { name: "混合", exact: true }).click();
        await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
        await editor(page).press("ControlOrMeta+End");
        await expect(editor(page).locator(".cm-md-link")).toHaveCount(2);
        await expect(editor(page).locator(".cm-md-link").nth(0)).toHaveText(
          "AB",
        );
        await expect(editor(page).locator(".cm-md-link").nth(1)).toHaveText(
          right,
        );
        await expect(editor(page)).toContainText("const z = 1;");
        await page.screenshot({
          path: info.outputPath(
            prefix === "- > "
              ? "quote-block-paste.png"
              : "list-block-paste.png",
          ),
          fullPage: true,
        });
      }
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(expected);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await expect.poll(() => copied(page)).toBe(selection);
    });

for (const [fragment, converted] of [
  ['<pre><code class="language-js">const z = 1;</code></pre>', code],
  [
    "<table><tr><th>C</th></tr><tr><td>D</td></tr></table>",
    "| C |\n| --- |\n| D |",
  ],
])
  test(`container rich system paste retains ${converted} independently`, async ({
    page,
  }) => {
    const text = "- > " + label;
    const selection = await start(page, text);
    await clipboard(page, "plain fallback", fragment);
    await editor(page).press("ControlOrMeta+v");
    const body = converted!.split("\n").join("\n  > ");
    expect(await source(page)).toBe(
      `- > [**AB**](one.md "first")\n  >\n  > ${body}\n  >\n  > [**CD**](one.md "first")`,
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect.poll(() => copied(page)).toBe(selection);
  });

test("Source system paste always chooses the exact plain payload when HTML is also present", async ({
  page,
}) => {
  const text = "- > " + label;
  const selection = await start(page, text, "reverse", false);
  await clipboard(page, "**literal**\nraw", "<h1>rich heading</h1>");
  await editor(page).press("ControlOrMeta+v");
  expect(await source(page)).toBe(text.replace("C", "**literal**\nraw"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect.poll(() => copied(page)).toBe(selection);
});

test("hybrid system plain-paste shortcut chooses Markdown source over competing rich HTML", async ({
  page,
}) => {
  const text = "- > " + label;
  await start(page, text);
  await clipboard(page, "## source", "<h1>rich heading</h1>");
  await editor(page).press(
    process.platform === "darwin" ? "Meta+Alt+Shift+v" : "Control+Shift+v",
  );
  expect(await source(page)).toBe(
    '- > [**AB**](one.md "first")\n  >\n  > ## source\n  >\n  > [**CD**](one.md "first")',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

for (const entry of ["toolbar", "palette"]) {
  test(`explicit plain paste from the ${entry} preserves the Markdown selection and undo`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 420, height: 600 });
    const text = "- > " + label;
    await start(page, text, "reverse");
    await clipboard(page, "## 中文🙂", "<h1>rich heading</h1>");
    if (entry === "toolbar") await pasteFromToolbar(page);
    else {
      await page.getByRole("button", { name: "命令", exact: true }).click();
      const palette = page.getByRole("dialog", { name: "命令面板" });
      await palette
        .getByRole("combobox", { name: "搜索命令" })
        .fill("无格式粘贴");
      await palette
        .getByRole("option", { name: "编辑：粘贴为纯文本", exact: true })
        .click();
    }
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(
      '- > [**AB**](one.md "first")\n  >\n  > ## 中文🙂\n  >\n  > [**D**](one.md "first")',
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect.poll(() => copied(page)).toBe("C");
  });
}

for (const [selection, entry] of [
  ["cell", "toolbar"],
  ["row", "toolbar"],
  ["row", "shortcut"],
] as const) {
  test(`${entry} plain paste in a table ${selection} uses literal text and one undo`, async ({
    page,
  }) => {
    const text = "| A | B |\n| --- | --- |\n| alpha | beta |\n\nCD";
    await start(page, text, "forward");
    const table = page.getByRole("group", { name: "Markdown 表格" });
    await table.getByRole("cell", { name: "alpha", exact: true }).click();
    const input = table.getByRole("textbox");
    await expect(input).toBeFocused();
    await input.press("End");
    if (selection === "row") {
      await input.press("ControlOrMeta+l");
      await expect(table).toBeFocused();
    }
    await clipboard(
      page,
      "X\tY",
      "<table><tr><td>rich</td><td>table</td></tr></table>",
    );
    if (entry === "toolbar") await pasteFromToolbar(page);
    else await page.keyboard.press("ControlOrMeta+Shift+v");
    if (selection === "cell") await expect(input).toBeFocused();
    else await expect(table).toBeFocused();
    expect(await source(page)).toBe(
      text.replace(
        "| alpha | beta |",
        selection === "cell" ? "| alphaX\tY | beta |" : "| X\tY | X\tY |",
      ),
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}

for (const action of ["brief focus transfer", "new text input"]) {
  test(`delayed plain paste is discarded after ${action}`, async ({ page }) => {
    const text = "- > " + label;
    await start(page, text, "reverse", false);
    await page.evaluate(() => {
      let complete: ((value: string) => void) | undefined;
      Object.defineProperty(window, "resolvePlainPaste", {
        get: () => complete,
        set: (value: string) => complete?.(value),
      });
      Object.defineProperty(navigator, "clipboard", {
        value: {
          readText: () =>
            new Promise<string>((resolve) => {
              complete = resolve;
            }),
        },
      });
    });
    await pasteFromToolbar(page);
    await expect
      .poll(() =>
        page.evaluate(() => typeof Reflect.get(window, "resolvePlainPaste")),
      )
      .toBe("function");
    if (action === "brief focus transfer") {
      await page
        .getByRole("button", { name: "查找 / 替换", exact: true })
        .click();
      await expect(
        page.getByRole("textbox", { name: "查找", exact: true }),
      ).toBeFocused();
      await editor(page).focus();
      await expect.poll(() => copied(page)).toBe("C");
    } else await page.keyboard.insertText("新");
    await page.evaluate(() => Reflect.set(window, "resolvePlainPaste", "late"));
    expect(await source(page)).toBe(
      action === "brief focus transfer" ? text : text.replace("C", "新"),
    );
  });
}

for (const failure of ["empty", "denied"] as const) {
  test(`plain paste reports ${failure} clipboard access without changing the selection`, async ({
    page,
  }) => {
    const text = "- > " + label;
    await start(page, text, "reverse", false);
    await page.evaluate((failure) => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          readText: () =>
            failure === "denied"
              ? Promise.reject(new DOMException("Denied", "NotAllowedError"))
              : Promise.resolve(""),
        },
      });
    }, failure);
    await pasteFromToolbar(page);
    await expect(page.locator(".document-notice")).toContainText(
      failure === "denied" ? "无法读取剪贴板" : "剪贴板没有纯文本",
    );
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => copied(page)).toBe("C");
    expect(await source(page)).toBe(text);
  });
}

test("system block paste retains two container carets created by modifier click", async ({
  page,
}) => {
  const text = "- > " + label + '\n\n> 3. [*EFGH*](two.md "second")';
  await start(page, text, "caret", false);
  const offset = text.indexOf("GH");
  const point = await editor(page).evaluate((element, at) => {
    let remaining = at;
    for (const line of element.querySelectorAll(".cm-line")) {
      if (remaining > (line.textContent ?? "").length) {
        remaining -= (line.textContent ?? "").length + 1;
        continue;
      }
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (remaining > (node.textContent ?? "").length) {
          remaining -= (node.textContent ?? "").length;
          continue;
        }
        const range = document.createRange();
        range.setStart(node, remaining);
        range.collapse(true);
        const rect = range.getBoundingClientRect();
        return { x: rect.left + 0.1, y: rect.top + rect.height / 2 };
      }
    }
    throw new Error("No second caret coordinate");
  }, offset);
  await page.keyboard.down("ControlOrMeta");
  try {
    await page.mouse.click(point.x, point.y);
  } finally {
    await page.keyboard.up("ControlOrMeta");
  }
  const originalLines = text.split("\n").filter(Boolean).join("\n");
  await expect.poll(() => copied(page)).toBe(originalLines);
  await hybrid(page, originalLines);
  await clipboard(page, "## pasted");
  await editor(page).press("ControlOrMeta+v");
  const expected =
    '- > [**AB**](one.md "first")\n  >\n  > ## pasted\n  >\n  > [**CD**](one.md "first")\n\n> 3. [*EF*](two.md "second")\n>\n>    ## pasted\n>\n>    [*GH*](two.md "second")';
  expect(await source(page)).toBe(expected);
  await expect
    .poll(() => copied(page))
    .toBe('  > [**CD**](one.md "first")\n>    [*GH*](two.md "second")');
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect.poll(() => copied(page)).toBe(originalLines);
});
