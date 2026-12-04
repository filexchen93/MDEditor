import { expect, test, type Locator } from "@playwright/test";

async function pointInsideText(editor: Locator, word: string) {
  return editor.evaluate((element, word) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const offset = node.textContent?.indexOf(word) ?? -1;
      if (offset < 0) continue;
      const caret = document.createRange();
      caret.setStart(node, offset + 2);
      caret.collapse(true);
      const bounds = caret.getBoundingClientRect();
      if (bounds.height)
        return { x: bounds.left + 0.1, y: bounds.top + bounds.height / 2 };
    }
    throw new Error(`Cannot find the visible text “${word}”`);
  }, word);
}

const address = `https://example.com/${"destination/".repeat(12)}`;
const reference = `[**BRAVO**](${address})`;
const table = "| 名称 | 数量 |\n| --- | --- |\n| 样例 | 2 |";
const fixtures = [
  {
    label: "long inline link",
    width: 1000,
    text: `前文 ALPHA ${reference} CHARLIE DELTA`,
    reverse: false,
  },
  {
    label: "nested list link",
    width: 740,
    text: `> - **ALPHA** ${reference} CHARLIE DELTA\n\n末行`,
    reverse: false,
  },
  {
    label: "reverse nested list link",
    width: 500,
    text: `> - **ALPHA** ${reference} CHARLIE DELTA\n\n末行`,
    reverse: true,
  },
  {
    label: "wrapped heading link",
    width: 520,
    text: `# **ALPHA** ${reference} CHARLIE DELTA\n\n末行`,
    reverse: false,
  },
  {
    label: "preview table",
    width: 820,
    text: `ALPHA 前文\n\n${table}\n\nCHARLIE 后文\n\n末行`,
    reverse: false,
  },
];

test("clicking rendered text after a long link in a heading types at the clicked character", async ({
  page,
}) => {
  const text = `# **ALPHA** ${reference} CHARLIE DELTA\n\n末行`;
  await page.setViewportSize({ width: 520, height: 670 });
  await page.goto("/");
  const source = page.getByRole("radio", { name: "源码", exact: true });
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await source.click();
  await editor.fill(text);
  await editor.press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const point = await pointInsideText(editor, "CHARLIE");
  await page.mouse.click(point.x, point.y);
  await page.keyboard.insertText("X");
  await source.click();
  await expect(editor.locator(".cm-line")).toHaveText(
    text.replace("CHARLIE", "CHXARLIE").split("\n"),
  );
  await editor.press("ControlOrMeta+z");
  await expect(editor.locator(".cm-line")).toHaveText(text.split("\n"));
});

for (const { label, width, text, reverse } of fixtures) {
  test(`hybrid pointer selection keeps its endpoints across a ${label}`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setViewportSize({ width, height: 670 });
    await page.goto("/");
    const source = page.getByRole("radio", { name: "源码", exact: true });
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await source.click();
    await editor.fill(text);
    await editor.press("ControlOrMeta+End");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const [left, right] = await Promise.all([
      pointInsideText(editor, "ALPHA"),
      pointInsideText(editor, "CHARLIE"),
    ]);
    const [start, end] = reverse ? [right, left] : [left, right];

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 18 });
    const duringDrag = await pointInsideText(editor, "CHARLIE");
    await page.mouse.up();
    expect(duringDrag.x).toBeCloseTo(right.x, 1);
    expect(duringDrag.y).toBeCloseTo(right.y, 1);

    if (label === "preview table") {
      await expect(
        editor.getByRole("group", { name: "Markdown 表格" }),
      ).toHaveCount(0);
    } else {
      await expect(
        editor
          .locator(".cm-md-syntax-active")
          .filter({ hasText: address })
          .first(),
      ).toBeVisible();
    }

    const from = text.indexOf("ALPHA") + 2;
    const to = text.indexOf("CHARLIE") + 2;
    await source.click();
    await editor.focus();
    const selected = await editor.evaluate(() => {
      const selection = document.getSelection();
      if (!selection?.anchorNode || !selection.focusNode) return null;
      const anchor = document.createRange();
      anchor.setStart(selection.anchorNode, selection.anchorOffset);
      const head = document.createRange();
      head.setStart(selection.focusNode, selection.focusOffset);
      return {
        text: selection.toString(),
        reverse: anchor.compareBoundaryPoints(Range.START_TO_START, head) > 0,
      };
    });
    expect(selected).toEqual({ text: text.slice(from, to), reverse });
    await editor.press("Backspace");
    await expect(editor.locator(".cm-line")).toHaveText(
      (text.slice(0, from) + text.slice(to)).split("\n"),
    );
    await editor.press("ControlOrMeta+z");
    await expect(editor.locator(".cm-line")).toHaveText(text.split("\n"));
    expect(errors).toEqual([]);
  });
}
