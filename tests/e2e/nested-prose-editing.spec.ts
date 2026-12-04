import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const label = '[**ABCD**](one.md "first")';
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
async function start(
  page: Page,
  text: string,
  selected = false,
  reverse = false,
  hybrid = true,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  const from = text.indexOf("CD"),
    to = selected ? text.indexOf("GH") : from;
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < (reverse ? to : from); id++)
    await editor(page).press("ArrowRight");
  for (let id = from; id < to; id++)
    await editor(page).press(reverse ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  const expected = selected
    ? text.slice(from, to)
    : text.slice(0, from).split("\n").at(-1)! +
      text.slice(from).split("\n")[0]!;
  await expect.poll(() => copied(page)).toBe(expected);
  if (hybrid) {
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  }
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => copied(page)).toBe(expected);
  return expected;
}
const cases = [
  ["> > ", "> >\n> > ", "> > "],
  ["> 3. ", "> 4. ", ">    "],
  ["- > ", "  >\n  > ", "  > "],
  ["- - ", "  - ", "    "],
];
test("nested ordered Enter renumbers contiguous siblings and preserves two carets", async ({
  page,
}) => {
  const text = '> 9. [**ABCD**](one.md "first")\n> 10. *EFGH*\n> 11. keep';
  await start(page, text, false, false, false);
  const at = text.indexOf("GH");
  const point = await editor(page).evaluate((element, offset) => {
    let remaining = offset;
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
    throw new Error("No inactive caret coordinate");
  }, at);
  await page.keyboard.down("ControlOrMeta");
  try {
    await page.mouse.click(point.x, point.y);
  } finally {
    await page.keyboard.up("ControlOrMeta");
  }
  const selected = text.split("\n").slice(0, 2).join("\n");
  await expect.poll(() => copied(page)).toBe(selected);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor(page).focus();
  await expect.poll(() => copied(page)).toBe(selected);
  await editor(page).press("Enter");
  expect(await source(page)).toBe(
    '> 9. [**AB**](one.md "first")\n> 10. [**CD**](one.md "first")\n> 11. *EF*\n> 12. *GH*\n> 13. keep',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect.poll(() => copied(page)).toBe(selected);
});
for (const [prefix, next, continuation] of cases) {
  for (const key of ["Enter", "Shift+Enter"])
    test(`nested ${prefix} ${key} retains the link and one undo`, async ({
      page,
    }) => {
      const text = prefix + label;
      const selected = await start(page, text);
      await editor(page).press(key);
      expect(await source(page)).toBe(
        `${prefix}[**AB**](one.md "first")\n${key === "Enter" ? next : continuation}[**CD**](one.md "first")`,
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await expect.poll(() => copied(page)).toBe(selected);
    });
  test(`nested ${prefix} multiline input, following input and independent undo`, async ({
    page,
  }, info) => {
    const text = prefix + label + "\n\nEnd";
    await start(page, text);
    await page.keyboard.insertText("X\nY");
    await page.keyboard.insertText("Q");
    const replacement = `${prefix}[**ABX**](one.md "first")\n${next}[**YCD**](one.md "first")\n\nEnd`;
    expect(await source(page)).toBe(replacement.replace("YCD", "YQCD"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(replacement);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
    await expect.poll(() => copied(page)).toBe(text.split("\n")[0]!);
    await editor(page).focus();
    await expect(editor(page)).toBeFocused();
    await expect(page.locator(".cm-editor")).toHaveClass(/cm-focused/u);
    await editor(page).evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect.poll(() => copied(page)).toBe(text.split("\n")[0]!);
    await page.keyboard.insertText("X\nY");
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe(replacement.replace("YCD", "YQCD"));
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
    await editor(page).press("ControlOrMeta+End");
    await expect(editor(page).locator(".cm-md-link")).toHaveCount(2);
    await expect(editor(page).locator(".cm-md-link").nth(0)).toHaveText("ABX");
    await expect(editor(page).locator(".cm-md-link").nth(1)).toHaveText("YQCD");
    expect(
      await editor(page)
        .locator(".cm-md-strong")
        .first()
        .evaluate((element) => getComputedStyle(element).fontWeight),
    ).toBe("750");
    await page.screenshot({
      path: info.outputPath("nested-prose-input.png"),
      fullPage: true,
    });
  });
}
for (const reverse of [false, true])
  for (const key of ["Backspace", "Enter", "Shift+Enter"]) {
    test(`nested quote selection ${key}, reverse=${reverse}, keeps both targets`, async ({
      page,
    }) => {
      const text =
        '- > [**ABCD**](one.md "first")\n  >\n  > [*EFGH*](two.md "second")\n\n- After';
      const selected = await start(page, text, true, reverse);
      await editor(page).press(key);
      const join =
        key === "Backspace" ? "" : key === "Enter" ? "\n  >\n  > " : "\n  > ";
      expect(await source(page)).toBe(
        `- > [**AB**](one.md "first")${join}[*GH*](two.md "second")\n\n- After`,
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await expect.poll(() => copied(page)).toBe(selected);
    });
  }
test("Source still uses literal nested Enter", async ({ page }) => {
  const text = "- > " + label;
  await start(page, text, false, false, false);
  await editor(page).press("Enter");
  expect(await source(page)).toBe('- > [**AB\n  > CD**](one.md "first")');
});
