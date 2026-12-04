import { expect, test, type Page } from "@playwright/test";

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
async function start(page: Page, text: string, reverse = false, mixed = false) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  const a = text.indexOf("CD"),
    b = text.indexOf("GH");
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < (reverse ? b : a); id++)
    await editor(page).press("ArrowRight");
  for (let id = a; id < b; id++)
    await editor(page).press(reverse ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  let selected = text.slice(a, b);
  if (mixed) {
    const c = text.indexOf("KL"),
      d = text.indexOf("OP");
    const anchor = await point(page, d),
      head = await point(page, c);
    await page.keyboard.down("ControlOrMeta");
    try {
      await page.mouse.move(anchor.x, anchor.y);
      await page.mouse.down();
      await page.mouse.move(head.x, head.y, { steps: 4 });
      await page.mouse.up();
    } finally {
      await page.keyboard.up("ControlOrMeta");
    }
    selected += "\n" + text.slice(c, d);
  }
  await expect.poll(() => copied(page)).toBe(selected);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => copied(page)).toBe(selected);
  return selected;
}
for (const math of [false, true]) {
  const opening = math ? "$$" : "```txt",
    closing = math ? "$$" : "```";
  const raw = `${opening}\nABCD\nEFGH\n${closing}`;
  for (const reverse of [false, true])
    for (const key of ["Backspace", "Delete", "Enter", "Shift+Enter"]) {
      test(`literal ${math ? "math" : "code"} ${key}, reverse=${reverse}, preserves body boundaries and one undo`, async ({
        page,
      }) => {
        const selected = await start(page, raw, reverse);
        await editor(page).press(key);
        expect(await source(page)).toBe(
          `${opening}\nAB${key.includes("Enter") ? "\n" : ""}GH\n${closing}`,
        );
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(raw);
        await expect.poll(() => copied(page)).toBe(selected);
      });
    }
  test(`literal ${math ? "math" : "code"} and prose selections retain multiline input, subsequent typing, and undo`, async ({
    page,
  }, info) => {
    const text = raw + "\n\n**IJKL**\n\n*MNOP*\n\nEnd";
    const selected = await start(page, text, true, true);
    await page.keyboard.insertText("X\nY");
    await page.keyboard.insertText("Q");
    const replacement = `${opening}\nABX\nYGH\n${closing}\n\n**IJX**\n\n**Y**<!---->*OP*\n\nEnd`;
    expect(await source(page)).toBe(
      replacement.replace("YGH", "YQGH").replace("**Y**", "**YQ**"),
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(replacement);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect.poll(() => copied(page)).toBe(selected);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
    await expect.poll(() => copied(page)).toBe(selected);
    await editor(page).focus();
    await expect(editor(page)).toBeFocused();
    await editor(page).evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect.poll(() => copied(page)).toBe(selected);
    await page.keyboard.insertText("X\nY");
    await page.keyboard.insertText("Q");
    await editor(page).press("ControlOrMeta+End");
    await expect(editor(page)).toContainText("IJX");
    await page.screenshot({
      path: info.outputPath(`literal-${math ? "math" : "code"}-mixed.png`),
      fullPage: true,
    });
    expect(await source(page)).toBe(
      replacement.replace("YGH", "YQGH").replace("**Y**", "**YQ**"),
    );
  });
}
for (const paste of [false, true]) {
  test(`selected code fence collision uses ${paste ? "system paste" : "multiline typing"} without ending the block`, async ({
    page,
    context,
  }) => {
    const text = "```js\nABCD\nEFGH\n```";
    const selected = await start(page, text, true);
    if (paste) {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.evaluate(() => navigator.clipboard.writeText("\n```\n"));
      await editor(page).press("ControlOrMeta+v");
    } else await page.keyboard.insertText("\n```\n");
    expect(await source(page)).toBe("````js\nAB\n```\nGH\n````");
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe("````js\nAB\n```\nQGH\n````");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("````js\nAB\n```\nGH\n````");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect.poll(() => copied(page)).toBe(selected);
  });
}
test("Source replacement retains literal fence editing", async ({ page }) => {
  const text = "```js\nABCD\nEFGH\n```";
  const selected = await start(page, text);
  await source(page);
  await editor(page).focus();
  await expect.poll(() => copied(page)).toBe(selected);
  await page.keyboard.insertText("\n```\n");
  expect(await source(page)).toBe("```js\nAB\n```\nGH\n```");
});
