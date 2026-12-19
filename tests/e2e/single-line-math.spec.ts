import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines.map((line) => line.textContent ?? "").join("\n"),
    );
}
for (const [prefix, continuation] of [
  ["", ""],
  ["> ", "> "],
  ["- ", "  "],
  ["> 7. ", ">    "],
  ["> - [x] ", ">   "],
  [">\t- ", ">      "],
])
  for (const kind of ["Enter", "Shift+Enter", "type", "paste"])
    test(`single-line formula ${prefix} ${kind} retains body, target caret and history`, async ({
      page,
    }) => {
      const text = `${prefix}$$ABCD$$\n\nEnd`;
      await page.goto("/");
      await source(page);
      await editor(page).fill(text);
      const from = text.indexOf("BC");
      await editor(page).press("ControlOrMeta+Home");
      for (let index = 0; index < from + 2; index++)
        await editor(page).press("ArrowRight");
      for (let index = 0; index < 2; index++)
        await editor(page).press("Shift+ArrowLeft");
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      await editor(page).focus();
      const value =
        kind === "type" || kind === "paste" ? "X\n\n# Y\n- Z\n    T" : "\n";
      if (kind === "type") await page.keyboard.insertText(value);
      else if (kind === "paste") {
        await page
          .context()
          .grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.evaluate(
          (value) => navigator.clipboard.writeText(value),
          value,
        );
        await editor(page).press("ControlOrMeta+v");
      } else await editor(page).press(kind);
      const body = `A${value}D`;
      const expected = `${prefix}$$\n${body
        .split("\n")
        .map((line) => continuation + line)
        .join("\n")}\n${continuation}$$\n\nEnd`;
      expect(await source(page)).toBe(expected);
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      await editor(page).focus();
      await page.keyboard.insertText("中文🙂*");
      const at = expected.indexOf("D\n");
      expect(await source(page)).toBe(
        expected.slice(0, at) + "中文🙂*" + expected.slice(at),
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(expected);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await editor(page).press(
        process.platform === "darwin" ? "Meta+Shift+z" : "Control+y",
      );
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      await editor(page).focus();
      await page.keyboard.insertText("Q*");
      expect(await source(page)).toBe(
        expected.slice(0, at) + "Q*" + expected.slice(at),
      );
      await editor(page).press("ControlOrMeta+z");
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });
