import { expect, test, type Page } from "@playwright/test";

const containers = [
  ["> ", "> ", "\n>\n> "],
  ["> > ", "> > ", "\n> >\n> > "],
  ["- ", "  ", "\n- "],
  ["- > ", "  > ", "\n  >\n  > "],
  ["> 3. ", ">    ", "\n> 4. "],
  ["- - ", "    ", "\n  - "],
  ["> - [x] ", ">   ", "\n> - [ ] "],
] as const;
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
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
async function hybrid(page: Page, selected: string) {
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  await editor(page).evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect.poll(() => copied(page)).toBe(selected);
}
async function start(page: Page, text: string, reverse: boolean) {
  await source(page);
  await editor(page).fill(text);
  const a = text.indexOf("CD"),
    b = text.indexOf("GH");
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < (reverse ? b : a); i++)
    await editor(page).press("ArrowRight");
  for (let i = a; i < b; i++)
    await editor(page).press(reverse ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  const selected = text.slice(a, b);
  await expect.poll(() => copied(page)).toBe(selected);
  await hybrid(page, selected);
  return selected;
}
function rawFixture(
  prefix: string,
  continuation: string,
  math: boolean,
  left: boolean,
  body = "ABCD",
) {
  const open = math ? "$$" : "```js",
    close = math ? "$$" : "```";
  return (
    `${prefix}before\n${continuation.trimEnd()}\n` +
    (left
      ? `${continuation}${open}\n${continuation}${body}\n${continuation}${close}\n${continuation.trimEnd()}\n${continuation}*EFGH*`
      : `${continuation}**ABCD**\n${continuation.trimEnd()}\n${continuation}${open}\n${continuation}EFGH\n${continuation}${close}`) +
    `\n${continuation.trimEnd()}\n${continuation}tail\n\nEnd`
  );
}
test("nested structural mixed table and code ranges retain both break rules and subsequent input", async ({
  page,
}) => {
  await page.goto("/");
  const text =
    "> before\n>\n> | H | N |\n> | --- | ---: |\n> | **ABCD** | 1 |\n>\n> *EFGH*\n\n- before\n\n  ```js\n  IJKL\n  ```\n\n  **MNOP**\n\nEnd";
  for (const key of ["Enter", "Shift+Enter"]) {
    const first = await start(page, text, false);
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
    const selected =
      first + "\n" + text.slice(text.indexOf("KL"), text.indexOf("OP"));
    await expect.poll(() => copied(page)).toBe(selected);
    await hybrid(page, selected);
    await editor(page).press(key);
    await page.keyboard.insertText("Q");
    const expected =
      "> before\n>\n> | H | N |\n> | --- | ---: |\n> | **AB<br>Q** |  |\n>\n> *GH*\n\n- before\n\n  ```js\n  IJ\n  Q\n  ```\n\n  **OP**\n\nEnd";
    expect(await source(page)).toBe(expected);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(
      expected.replace("<br>Q", "<br>").replace("  Q\n", "  \n"),
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect.poll(() => copied(page)).toBe(selected);
  }
});
test("nested structural task-first formula retains its checkbox and following emphasis", async ({
  page,
}) => {
  await page.goto("/");
  const text = "> - [x] $$\n>   ABCD\n>   $$\n>\n>   *EFGH*\n\nEnd";
  const selected = await start(page, text, true);
  await page.keyboard.insertText("X\nY");
  await page.keyboard.insertText("Q");
  const expected = text
    .replace("ABCD", "ABX\n>   YQ")
    .replace("*EFGH*", "*GH*");
  expect(await source(page)).toBe(expected);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("ControlOrMeta+End");
  await page.locator(".statusbar").click();
  await expect(editor(page).locator(".cm-md-task-checkbox")).toBeChecked();
  await expect(editor(page).locator(".cm-md-emphasis")).toHaveText("GH");
  await expect(editor(page).locator(".cm-md-emphasis")).toHaveCSS(
    "font-style",
    "italic",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(expected.replace("YQ", "Y"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect.poll(() => copied(page)).toBe(selected);
});
for (const [id, [prefix, continuation, paragraph]] of containers.entries())
  for (const math of [false, true])
    for (const left of [false, true]) {
      test(`nested structural ${id} ${math ? "math" : "code"} ${left ? "left" : "right"} multiline and continued input`, async ({
        page,
        context,
      }, info) => {
        await page.goto("/");
        const text = rawFixture(prefix, continuation, math, left);
        const selected = await start(page, text, id % 2 === 1);
        if (left) {
          await context.grantPermissions(["clipboard-read", "clipboard-write"]);
          await page.evaluate(() => navigator.clipboard.writeText("X\nY"));
          await editor(page).press("ControlOrMeta+v");
        } else await page.keyboard.insertText("X\nY");
        const expected = left
          ? text
              .replace("ABCD", `ABX\n${continuation}Y`)
              .replace("*EFGH*", "*GH*")
          : text
              .replace("**ABCD**", `**ABX**${paragraph}**Y**`)
              .replace("EFGH", "GH");
        // Continue before changing mode, so the caret and style intent are tested.
        await page.keyboard.insertText("Q");
        const continued = expected.replace(
          left ? "Y\n" : "**Y**",
          left ? "YQ\n" : "**YQ**",
        );
        expect(await source(page)).toBe(continued);
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(expected);
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(text);
        await expect.poll(() => copied(page)).toBe(selected);
        if (id === 3 && left) {
          await hybrid(page, selected);
          await page.keyboard.insertText("X\nY");
          await page.keyboard.insertText("Q");
          await editor(page).press("ControlOrMeta+End");
          await expect.poll(() => copied(page)).toBe("End");
          await expect(page.locator(".selection-statistics")).toHaveCount(0);
          await page.locator(".statusbar").click();
          await page.screenshot({
            path: info.outputPath(
              `nested-structural-${math ? "math" : "code"}.png`,
            ),
            fullPage: true,
          });
          expect(await source(page)).toBe(continued);
        }
      });
    }
for (const [id, [prefix, continuation, paragraph]] of [
  containers[1],
  containers[3],
].entries())
  for (const left of [false, true])
    for (const key of ["Backspace", "Delete", "Enter", "Shift+Enter"]) {
      test(`nested structural key ${id} ${left ? "left" : "right"} ${key}`, async ({
        page,
      }) => {
        await page.goto("/");
        const text = rawFixture(prefix, continuation, id === 1, left);
        const selected = await start(
          page,
          text,
          key === "Delete" || key === "Shift+Enter",
        );
        await editor(page).press(key);
        const breakText = key.includes("Enter") ? "\n" + continuation : "";
        const prose =
          key === "Enter"
            ? "**AB**" + paragraph
            : key === "Shift+Enter"
              ? "**AB**\n" + continuation
              : "**AB**";
        const expected = left
          ? text.replace("ABCD", "AB" + breakText).replace("*EFGH*", "*GH*")
          : text.replace("**ABCD**", prose).replace("EFGH", "GH");
        expect(await source(page)).toBe(expected);
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(text);
        await expect.poll(() => copied(page)).toBe(selected);
      });
    }
for (const [id, [prefix, continuation]] of containers.entries()) {
  test(`nested structural table ${id} Enter preserves alignment, style and subsequent input`, async ({
    page,
  }, info) => {
    await page.goto("/");
    const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| **ABCD** | 1 |\n${continuation.trimEnd()}\n${continuation}*EFGH*\n\nEnd`;
    const selected = await start(page, text, id % 2 === 1);
    await editor(page).press(id % 2 === 1 ? "Shift+Enter" : "Enter");
    await page.keyboard.insertText("Q");
    const expected = text
      .replace("**ABCD** | 1", "**AB<br>Q** | ")
      .replace("*EFGH*", "*GH*");
    expect(await source(page)).toBe(expected);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(expected.replace("<br>Q", "<br>"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect.poll(() => copied(page)).toBe(selected);
    if (id === 1) {
      await hybrid(page, selected);
      await page.keyboard.insertText("X\nY");
      await editor(page).press("ControlOrMeta+End");
      await expect.poll(() => copied(page)).toBe("End");
      await expect(page.locator(".selection-statistics")).toHaveCount(0);
      await page.locator(".statusbar").click();
      await expect(page.locator(".cm-md-table-preview td strong")).toHaveText(
        "ABXY",
      );
      await expect(page.locator(".cm-md-table-preview td").nth(1)).toHaveCSS(
        "text-align",
        "right",
      );
      await page.screenshot({
        path: info.outputPath("nested-structural-table.png"),
        fullPage: true,
      });
      expect(await source(page)).toBe(
        text
          .replace("**ABCD** | 1", "**ABX<br>Y** | ")
          .replace("*EFGH*", "*GH*"),
      );
    }
  });
}
