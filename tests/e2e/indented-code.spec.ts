import { expect, test, type Page } from "@playwright/test";
import {
  indentedCodeFixture,
  indentedCodeLayouts,
} from "../fixtures/indented-code.mjs";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function copy(page: Page) {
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
async function hybrid(page: Page, copied: string, collapsed: boolean) {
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
  await expect.poll(() => copy(page)).toBe(copied);
  await expect
    .poll(() => editor(page).evaluate(() => window.getSelection()?.isCollapsed))
    .toBe(collapsed);
}
async function start(
  page: Page,
  text: string,
  from: number,
  to = from,
  reverse = false,
) {
  await page.goto("/");
  await source(page);
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  const anchor = reverse ? to : from;
  for (let index = 0; index < anchor; index++)
    await editor(page).press("ArrowRight");
  for (let index = from; index < to; index++)
    await editor(page).press(reverse ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  const copied =
    from === to
      ? text.slice(0, from).split("\n").at(-1)! +
        text.slice(from).split("\n")[0]!
      : text.slice(from, to);
  await expect.poll(() => copy(page)).toBe(copied);
  await hybrid(page, copied, from === to);
  return copied;
}
async function undo(page: Page, expected: string) {
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(expected);
}

for (const layout of indentedCodeLayouts) {
  const text = indentedCodeFixture(layout);
  const selected = `CD\n${layout.blank}\n${layout.continuation}\tEF`;
  test(`indented ${layout.name} reverse system paste keeps code, continued typing and undo`, async ({
    page,
    context,
  }) => {
    const copied = await start(
      page,
      text,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.evaluate(() => navigator.clipboard.writeText("中文**X**\n\tY"));
    await editor(page).press("ControlOrMeta+v");
    const expected = text.replace(
      selected,
      `中文**X**\n${layout.continuation}\tY`,
    );
    expect(await source(page)).toBe(expected);
    await hybrid(
      page,
      expected.split("\n").find((line) => line.includes("YGH"))!,
      true,
    );
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe(expected.replace("YGH", "YQGH"));
    await undo(page, expected);
    await undo(page, text);
    await expect.poll(() => copy(page)).toBe(copied);
  });
  test(`indented ${layout.name} selected Enter retains structure and one undo`, async ({
    page,
  }) => {
    const copied = await start(
      page,
      text,
      text.indexOf("CD"),
      text.indexOf("GH"),
    );
    await editor(page).press("Enter");
    expect(await source(page)).toBe(
      text.replace(selected, `\n${layout.continuation}`),
    );
    await undo(page, text);
    await expect.poll(() => copy(page)).toBe(copied);
  });
  test(`indented ${layout.name} physically empty middle row stays code while typing`, async ({
    page,
  }) => {
    const at = text.indexOf("ABCD") + 5 + layout.blank.length;
    await start(page, text, at);
    await page.keyboard.insertText("*X*");
    expect(await source(page)).toBe(
      text.replace(
        `ABCD\n${layout.blank}\n`,
        `ABCD\n${layout.continuation}*X*\n`,
      ),
    );
    await undo(page, text);
  });
  for (const leftCode of [false, true])
    test(`indented ${layout.name} cross-block ${leftCode ? "code to prose" : "prose to code"} keeps both structures`, async ({
      page,
    }) => {
      const text = leftCode
        ? `${layout.intro}${layout.first}ABCD\n${layout.blank}\n${layout.outer}*EFGH*\n\nEnd`
        : `${layout.intro}${layout.proseFirst}**ABCD**\n${layout.blank}\n${layout.continuation}EFGH\n${layout.continuation}tail\n\nEnd`;
      const copied = await start(
        page,
        text,
        text.indexOf("CD"),
        text.indexOf("GH"),
      );
      await page.keyboard.insertText("X");
      const expected = leftCode
        ? `${layout.intro}${layout.first}ABX\n${layout.blank}\n${layout.outer}*GH*\n\nEnd`
        : `${layout.intro}${layout.proseFirst}**ABX**\n${layout.blank}\n${layout.continuation}GH\n${layout.continuation}tail\n\nEnd`;
      expect(await source(page)).toBe(expected);
      await undo(page, text);
      await expect.poll(() => copy(page)).toBe(copied);
    });
}
test("indented trailing code row remains literal after Enter and marker typing", async ({
  page,
}) => {
  const text = "    ABCD";
  await start(page, text, text.length);
  await editor(page).press("Enter");
  await editor(page).press("*");
  expect(await source(page)).toBe("    ABCD\n    *");
  await undo(page, "    ABCD\n    ");
  await undo(page, text);
});
for (const text of ["    ", "-\n      "])
  test(`indented empty source ${JSON.stringify(text)} creates literal multiline code`, async ({
    page,
  }) => {
    await start(page, text, text.length);
    await page.keyboard.insertText("**X**\nY");
    expect(await source(page)).toBe(
      text + "**X**\n" + (text.includes("-") ? "      " : "    ") + "Y",
    );
    await undo(page, text);
  });
test("indented Source multiline replacement stays byte-exact", async ({
  page,
}) => {
  const text = "    ABCD\n    EFGH";
  await start(page, text, text.indexOf("CD"), text.indexOf("GH"));
  expect(await source(page)).toBe(text);
  await editor(page).focus();
  await expect.poll(() => copy(page)).toBe("CD\n    EF");
  await page.keyboard.insertText("X\nY");
  expect(await source(page)).toBe("    ABX\nYGH");
});
