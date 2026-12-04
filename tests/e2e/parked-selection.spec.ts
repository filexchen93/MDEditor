import { expect, test, type Page } from "@playwright/test";

const text = "**abcdefghijklmnop AB tail**";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}

for (const [from, to] of [
  [2, 5],
  [3, 7],
  [20, 27],
  [23, 26],
]) {
  test(`mixed source carets ${from}..${to} retain typing, undo and redo in Hybrid`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill(text);
    await editor(page).press("ControlOrMeta+Home");
    for (let i = 0; i < from!; i++) await page.keyboard.press("ArrowRight");
    for (let i = from!; i < to!; i++)
      await page.keyboard.press("Shift+ArrowRight");
    const parked = [...new Set([0, Math.floor(from! / 2), text.length])].filter(
      (at) => at < from! || at > to!,
    );
    const modifier = (await page.evaluate(() =>
      /Mac/u.test(navigator.platform),
    ))
      ? "Meta"
      : "Control";
    for (const at of parked) {
      // Read rendered source geometry; establish every range with public input.
      const point = await editor(page)
        .locator(".cm-line")
        .first()
        .evaluate((line, at) => {
          const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
          let node: Node | null;
          let remaining = at;
          while ((node = walker.nextNode())) {
            const size = node.textContent?.length ?? 0;
            if (remaining <= size) {
              const range = document.createRange();
              range.setStart(node, remaining);
              range.collapse(true);
              const rect = range.getBoundingClientRect();
              return { x: rect.x, y: rect.y + rect.height / 2 };
            }
            remaining -= size;
          }
          throw new Error("Source position is not rendered");
        }, at);
      await page.keyboard.down(modifier);
      await page.mouse.click(point.x, point.y);
      await page.keyboard.up(modifier);
    }
    await expect(page.locator(".cm-editor .cm-cursor")).toHaveCount(
      parked.length + 1,
    );
    await expect(
      page.locator(".cm-editor .cm-selectionBackground"),
    ).toHaveCount(1);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await editor(page).focus();
    const ranges = [
      ...parked.map((at) => ({ from: at, to: at })),
      { from: from!, to: to! },
    ].sort((a, b) => a.from - b.from);
    let expected = text;
    for (const range of [...ranges].reverse())
      expected =
        expected.slice(0, range.from) + "甲🙂" + expected.slice(range.to);
    await page.keyboard.insertText("甲🙂");
    expect(await source(page)).toBe(expected);
    await editor(page).focus();
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect(page.locator(".cm-editor .cm-cursor")).toHaveCount(
      parked.length + 1,
    );
    await expect(
      page.locator(".cm-editor .cm-selectionBackground"),
    ).toHaveCount(1);
    await editor(page).focus();
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(expected);
    expect(errors).toEqual([]);
  });
}
