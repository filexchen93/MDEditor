import { expect, test, type Page } from "@playwright/test";
import { crossContainerScenes } from "../fixtures/cross-container-selection.mjs";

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
async function select(page: Page, text: string, reverse: boolean) {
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
for (const [id, [name, body, retained]] of crossContainerScenes.entries())
  for (const type of [false, true]) {
    test(`cross-container ${name} ${type ? "type and continue" : "delete"}`, async ({
      page,
    }, info) => {
      await page.goto("/");
      const text = body + "\n\nEnd",
        selected = await select(page, text, id % 2 === 1);
      if (type) {
        await page.keyboard.insertText("X");
        await page.keyboard.insertText("Q");
      } else await editor(page).press(id % 2 === 1 ? "Delete" : "Backspace");
      const expected =
        (type ? retained.replace("AB", "ABXQ") : retained) + "\n\nEnd";
      expect(await source(page)).toBe(expected);
      if (type) {
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(
          retained.replace("AB", "ABX") + "\n\nEnd",
        );
      }
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await expect.poll(() => copied(page)).toBe(selected);
      if (
        type &&
        [
          "root code to later checked task code",
          "quoted code to deeper quoted code",
          "root prose to quoted table",
        ].includes(name)
      ) {
        await hybrid(page, selected);
        await page.keyboard.insertText("X");
        await page.keyboard.insertText("Q");
        await editor(page).press("ControlOrMeta+End");
        await expect.poll(() => copied(page)).toBe("End");
        await expect(page.locator(".selection-statistics")).toHaveCount(0);
        await page.locator(".statusbar").click();
        if (name.includes("checked task")) {
          await expect(
            editor(page).locator(".cm-md-task-checkbox"),
          ).toHaveCount(1);
          await expect(
            editor(page).locator(".cm-md-task-checkbox"),
          ).toBeChecked();
        }
        if (name.includes("table")) {
          await expect(
            editor(page).locator(".cm-md-table-preview"),
          ).toHaveCount(1);
          await expect(
            editor(page).locator(".cm-md-table-preview td em"),
          ).toHaveText("GH");
          await expect(
            editor(page).locator(".cm-md-table-preview td").nth(1),
          ).toHaveCSS("text-align", "right");
        }
        await page.screenshot({
          path: info.outputPath(
            `cross-container-${name.includes("table") ? "table" : name.includes("task") ? "task" : "quotes"}.png`,
          ),
          fullPage: true,
        });
        expect(await source(page)).toBe(expected);
      }
    });
  }
for (const key of ["Enter", "Shift+Enter"]) {
  test(`cross-container literal ${key} keeps its original item while right task survives`, async ({
    page,
  }) => {
    await page.goto("/");
    const text = "> ```js\n> ABCD\n> ```\n\n- [x] *EFGH*\n\nEnd",
      selected = await select(page, text, true);
    await editor(page).press(key);
    await page.keyboard.insertText("Q");
    const expected = "> ```js\n> AB\n> Q\n> ```\n\n- [x] *GH*\n\nEnd";
    expect(await source(page)).toBe(expected);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(expected.replace("> Q\n", "> \n"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect.poll(() => copied(page)).toBe(selected);
  });
}
for (const mark of ["===", "---"]) {
  test(`cross-container Setext ${mark} keeps the original underline and editable code caret`, async ({
    page,
  }) => {
    await page.goto("/");
    const text = `\x60\x60\x60js\nABCD\n\x60\x60\x60\n\n> *EFGH*\n> ${mark}\n\nEnd`,
      selected = await select(page, text, true);
    await page.keyboard.insertText("X\nY");
    await page.keyboard.insertText("Q");
    const expected = `\x60\x60\x60js\nABX\nYQ\n\x60\x60\x60\n\n> *GH*\n> ${mark}\n\nEnd`;
    expect(await source(page)).toBe(expected);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(expected.replace("YQ", "Y"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect.poll(() => copied(page)).toBe(selected);
  });
}
test("cross-container system paste into prose before task formula retains one checked task and an independent writing caret", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const text = "**ABCD**\n\n> - [x] $$\n>   EFGH\n>   $$\n\nEnd",
    selected = await select(page, text, true);
  await page.evaluate(() => navigator.clipboard.writeText("X\nY"));
  await editor(page).press("ControlOrMeta+v");
  await page.keyboard.insertText("Q");
  const expected = "**AB**\n\nX\nY\n\nQ\n\n> - [x] $$\n>   GH\n>   $$\n\nEnd";
  expect(await source(page)).toBe(expected);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(expected.replace("\nQ\n", "\n\n"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect.poll(() => copied(page)).toBe(selected);
});
test("cross-container mixed code and table ranges keep independent styles and undo", async ({
  page,
}) => {
  await page.goto("/");
  const text =
    "```js\nABCD\n```\n\n> - [x] *EFGH*\n\n> | H | N |\n> | --- | ---: |\n> | **IJKL** | 1 |\n\n$$\nMNOP\n$$\n\nEnd";
  const first = await select(page, text, false);
  await source(page);
  const point = (offset: number) =>
    editor(page).evaluate((element, at) => {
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
  const a = await point(text.indexOf("OP")),
    b = await point(text.indexOf("KL"));
  await page.keyboard.down("ControlOrMeta");
  try {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
  } finally {
    await page.keyboard.up("ControlOrMeta");
  }
  const selected =
    first + "\n" + text.slice(text.indexOf("KL"), text.indexOf("OP"));
  await expect.poll(() => copied(page)).toBe(selected);
  await hybrid(page, selected);
  await page.keyboard.insertText("X\nY");
  await page.keyboard.insertText("Q");
  await expect(
    page.locator('.editor-toolbar > button[data-format-command="bold"]'),
  ).toHaveAttribute("aria-pressed", "mixed");
  const expected =
    "```js\nABX\nYQ\n```\n\n> - [x] *GH*\n\n> | H | N |\n> | --- | ---: |\n> | **IJX<br>YQ** |  |\n\n$$\nOP\n$$\n\nEnd";
  expect(await source(page)).toBe(expected);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(expected.replaceAll("YQ", "Y"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect.poll(() => copied(page)).toBe(selected);
});
test("cross-container system literal paste keeps Unicode, grows fences and preserves task metadata", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const text = "> ```js\n> ABCD\n> ```\n\n- [x] *EFGH*\n\nEnd",
    selected = await select(page, text, true);
  await page.evaluate(() => navigator.clipboard.writeText("甲🙂\n```\n\tY"));
  await editor(page).press("ControlOrMeta+v");
  await page.keyboard.insertText("Q");
  const expected =
    "> ````js\n> AB甲🙂\n> ```\n> \tYQ\n> ````\n\n- [x] *GH*\n\nEnd";
  expect(await source(page)).toBe(expected);
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(expected.replace("YQ", "Y"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect.poll(() => copied(page)).toBe(selected);
});
