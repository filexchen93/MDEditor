import { expect, test, type Page } from "@playwright/test";

for (const [prefix, continuation] of [
  ["", ""],
  ["> > ", "> > "],
  ["- > ", "  > "],
  ["> - [x] ", ">   "],
  [">\t- ", ">      "],
  ["  - ", "    "],
] as const)
  for (const body of ["ABCD\n\n# EFGH", "ABCD\n\n- EFGH\n\n    literal"]) {
    test(`multipart formula ${prefix} with ${body.includes("#") ? "heading" : "list/code"} edits Markdown-shaped body and restores source/selection`, async ({
      page,
      context,
    }) => {
      await page.goto("/");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const text =
        `${prefix}$$\n` +
        body
          .split("\n")
          .map((line) => continuation + line)
          .join("\n") +
        `\n${continuation}$$\n\nEnd`;
      const from = text.indexOf("CD"),
        to = text.indexOf("GH");
      for (const [id, operation] of [
        "type",
        "paste",
        "*",
        "Delete",
        "Enter",
        "Shift+Enter",
      ].entries()) {
        const selected = await select(page, text, id % 2 === 1);
        let value: string;
        if (operation === "type" || operation === "paste") {
          value = "中文X\n" + continuation + "Y";
          if (operation === "type") await page.keyboard.insertText("中文X\nY");
          else {
            await page.evaluate(() =>
              navigator.clipboard.writeText("中文X\nY"),
            );
            await editor(page).press("ControlOrMeta+v");
          }
        } else {
          value = operation.includes("Enter")
            ? "\n" + continuation
            : operation === "*"
              ? "*"
              : "";
          await editor(page).press(operation);
        }
        expect(await source(page)).toBe(
          text.slice(0, from) + value + text.slice(to),
        );
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(text);
        await expect.poll(() => copied(page)).toBe(selected);
      }
    });
  }

const containers = [
  ["> ", "> "],
  ["> > ", "> > "],
  ["- ", "  "],
  ["- > ", "  > "],
  ["> 3. ", ">    "],
  ["- - ", "    "],
  ["> - [x] ", ">   "],
] as const;
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
function fixture(prefix: string, continuation: string, math = false) {
  return `${prefix}before\n${continuation.trimEnd()}\n${continuation}${math ? "$$" : "```txt"}\n${continuation}  ABCD\n${continuation}\tEFGH\n${continuation}${math ? "$$" : "```"}\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
}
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
async function hybrid(page: Page, selected: string, collapsed = false) {
  const snapshot = async () => ({
    clipboard: await copied(page),
    dom: await editor(page).evaluate(() => {
      const selection = window.getSelection();
      return {
        text: selection?.toString(),
        anchorOffset: selection?.anchorOffset,
        focusOffset: selection?.focusOffset,
        anchorText: selection?.anchorNode?.textContent,
        focusText: selection?.focusNode?.textContent,
        anchorLine:
          selection?.anchorNode?.parentElement?.closest(".cm-line")?.outerHTML,
        focusLine:
          selection?.focusNode?.parentElement?.closest(".cm-line")?.outerHTML,
        active: document.activeElement?.className,
      };
    }),
  });
  const before = await snapshot();
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  const clicked = await snapshot();
  expect(before.clipboard).toBe(selected);
  expect(clicked.clipboard).toBe(selected);
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  await editor(page).evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  const proof = {
    expected: selected,
    collapsed,
    before,
    clicked,
    focused: await snapshot(),
  };
  await test.info().attach("literal-mode-selection", {
    body: JSON.stringify(proof, null, 2),
    contentType: "application/json",
  });
  await expect.poll(() => copied(page)).toBe(selected);
  if (collapsed) {
    await expect
      .poll(() =>
        editor(page).evaluate(() => window.getSelection()?.isCollapsed),
      )
      .toBe(true);
    await expect(page.locator(".selection-statistics")).toHaveCount(0);
  }
}
async function select(
  page: Page,
  text: string,
  reverse = false,
  collapsed = false,
) {
  await source(page);
  await editor(page).fill(text);
  const a = text.indexOf("CD"),
    b = collapsed ? a : text.indexOf("GH");
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < (reverse ? b : a); id++)
    await editor(page).press("ArrowRight");
  for (let id = a; id < b; id++)
    await editor(page).press(reverse ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  const selected = text.slice(a, b);
  const clipboard = collapsed
    ? text.split("\n").find((line) => line.includes("ABCD"))!
    : selected;
  await expect.poll(() => copied(page)).toBe(clipboard);
  await hybrid(page, clipboard, collapsed);
  return selected;
}
async function point(page: Page, offset: number) {
  return editor(page).evaluate((element, at) => {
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
    throw new Error(`No source coordinate at ${at}`);
  }, offset);
}
test("nested formula input keeps Markdown-shaped link characters literal and undo exact", async ({
  page,
}) => {
  await page.goto("/");
  const text = fixture("- > ", "  > ", true).replace(
    "ABCD",
    "[ABCD](guide.md)",
  );
  const selected = await select(page, text, true);
  await page.keyboard.insertText("X\nY");
  const expected =
    text.slice(0, text.indexOf("CD")) +
    "X\n  > Y" +
    text.slice(text.indexOf("GH"));
  expect(await source(page)).toBe(expected);
  await hybrid(page, "  > YGH", true);
  await page.keyboard.insertText("Q");
  expect(await source(page)).toBe(expected.replace("YGH", "YQGH"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(expected);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect.poll(() => copied(page)).toBe(selected);
  await hybrid(page, selected);
  await page.keyboard.insertText("*");
  expect(await source(page)).toBe(
    text.slice(0, text.indexOf("CD")) + "*" + text.slice(text.indexOf("GH")),
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect.poll(() => copied(page)).toBe(selected);
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < text.indexOf("[ABCD]"); id++)
    await editor(page).press("ArrowRight");
  await hybrid(
    page,
    text.split("\n").find((line) => line.includes("[ABCD]"))!,
    true,
  );
  await page.keyboard.insertText("*");
  expect(await source(page)).toBe(text.replace("[ABCD]", "*[ABCD]"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
for (const math of [false, true])
  for (const paste of [false, true])
    test(`nested ${math ? "math" : "code"} and independent prose selections keep their own multiline ${paste ? "system paste" : "typing"} and undo`, async ({
      page,
      context,
    }) => {
      await page.setViewportSize({ width: 1280, height: 1000 });
      await page.goto("/");
      const text = fixture("- > ", "  > ", math) + "\n\n**IJKL**\n\n*MNOP*";
      const selected = await select(page, text, true);
      await source(page);
      const anchor = await point(page, text.indexOf("OP")),
        head = await point(page, text.indexOf("KL"));
      await page.keyboard.down("ControlOrMeta");
      try {
        await page.mouse.move(anchor.x, anchor.y);
        await page.mouse.down();
        await page.mouse.move(head.x, head.y, { steps: 4 });
        await page.mouse.up();
      } finally {
        await page.keyboard.up("ControlOrMeta");
      }
      const combined =
        selected + "\n" + text.slice(text.indexOf("KL"), text.indexOf("OP"));
      await expect.poll(() => copied(page)).toBe(combined);
      await hybrid(page, combined);
      if (paste) {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.evaluate(() => navigator.clipboard.writeText("X\nY"));
        await editor(page).press("ControlOrMeta+v");
      } else await page.keyboard.insertText("X\nY");
      const expected = text
        .replace("CD\n  > \tEF", "X\n  > Y")
        .replace(
          "**IJKL**\n\n*MNOP*",
          paste ? "**IJ**\n\nX\nY\n\n*OP*" : "**IJX**\n\n**Y**<!---->*OP*",
        );
      expect(await source(page)).toBe(expected);
      // Multi-caret copy joins the two linewise payloads.
      await hybrid(page, paste ? "  > YGH\n*OP*" : "  > YGH\n**Y**<!---->*OP*");
      await page.keyboard.insertText("Q");
      expect(await source(page)).toBe(
        expected
          .replace("YGH", "YQGH")
          .replace("**Y**", "**YQ**")
          .replace("\n\n*OP*", "\n\nQ*OP*"),
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(expected);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await expect.poll(() => copied(page)).toBe(combined);
    });
for (const [prefix, continuation] of containers)
  for (const math of [false, true]) {
    test(`nested ${math ? "math" : "code"} ${prefix} deletes and breaks selections with preserved prefixes and undo`, async ({
      page,
    }) => {
      await page.goto("/");
      const text = fixture(prefix, continuation, math);
      for (const [id, key] of [
        "Backspace",
        "Delete",
        "Enter",
        "Shift+Enter",
      ].entries()) {
        const selected = await select(page, text, id % 2 === 1);
        await editor(page).press(key);
        const expected = text.replace(
          `CD\n${continuation}\tEF`,
          key.includes("Enter") ? `\n${continuation}  ` : "",
        );
        expect(await source(page)).toBe(expected);
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(text);
        await expect.poll(() => copied(page)).toBe(selected);
      }
      for (const key of ["Enter", "Shift+Enter"]) {
        await select(page, text, false, true);
        await editor(page).press(key);
        expect(await source(page)).toBe(
          text.replace("CD", `\n${continuation}  CD`),
        );
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(text);
      }
    });
    test(`nested ${math ? "math" : "code"} ${prefix} retains multiline typing, system paste, subsequent input and separate undo`, async ({
      page,
      context,
    }, info) => {
      await page.goto("/");
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const text = fixture(prefix, continuation, math),
        value = "中文**X**\n\tY";
      const expected = text.replace(
        `CD\n${continuation}\tEF`,
        `中文**X**\n${continuation}\tY`,
      );
      for (const paste of [false, true]) {
        const selected = await select(page, text, paste);
        if (paste) {
          await page.evaluate(
            (value) => navigator.clipboard.writeText(value),
            value,
          );
          await editor(page).press("ControlOrMeta+v");
        } else await page.keyboard.insertText(value);
        expect(await source(page)).toBe(expected);
        await hybrid(page, `${continuation}\tYGH`, true);
        await page.keyboard.insertText("Q");
        expect(await source(page)).toBe(expected.replace("YGH", "YQGH"));
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(expected);
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(text);
        await expect.poll(() => copied(page)).toBe(selected);
      }
      await select(page, text, false, true);
      await page.keyboard.insertText("X\n  > literal\n\tZ");
      const collapsed = text.replace(
        "CD",
        `X\n${continuation}  > literal\n${continuation}\tZCD`,
      );
      expect(await source(page)).toBe(collapsed);
      if (["- > ", "> > "].includes(prefix) && !math) {
        await hybrid(page, `${continuation}\tZCD`, true);
        await editor(page).press("ControlOrMeta+End");
        await page.screenshot({
          path: info.outputPath("nested-literal-body.png"),
          fullPage: true,
        });
        expect(await source(page)).toBe(collapsed);
      }
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });
  }
for (const [prefix, continuation] of [
  ["- > ", "  > "],
  ["> > ", "> > "],
] as const) {
  test(`nested fence collision in ${prefix} grows both delimiters without editing the pasted body`, async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const text = fixture(prefix, continuation),
      selected = await select(page, text, true);
    await page.evaluate(() => navigator.clipboard.writeText("\n```\n"));
    await editor(page).press("ControlOrMeta+v");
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
    expect(await source(page)).toBe(expected);
    await hybrid(page, `${continuation}GH`, true);
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe(expected.replace("GH", "QGH"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(expected);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect.poll(() => copied(page)).toBe(selected);
  });
}
