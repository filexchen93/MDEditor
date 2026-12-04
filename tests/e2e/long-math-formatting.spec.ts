import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const bold = (page: Page) =>
  page
    .getByRole("toolbar", { name: "Markdown 格式与插入工具" })
    .getByRole("button", { name: "粗体（Ctrl/⌘ B）", exact: true });
async function copied(page: Page, all = false) {
  if (all) {
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).press("ControlOrMeta+a");
  }
  return editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain").replaceAll("\r\n", "\n");
  });
}
const padding = "普通中文正文 ".repeat(5000);
const cases = [
  ["currency", padding + "cost $5 目标"],
  ["formula", padding + "公式 $x+1$ 目标"],
  [
    "quote-lines",
    "> " +
      ("引用正文\n".repeat(7000) + "公式 $x+1$ 目标").replaceAll("\n", "\n> "),
  ],
  ["quoted-task", "> - [x] " + padding + "公式 $x+1$ 目标"],
] as const;
for (const mode of ["源码", "混合"])
  for (const [name, text, at, value, expected] of [
    ["unicode", "ABCD", 2, "中🙂", "AB中🙂CD"],
    ["bold", "**AB**", 4, "Q", "**ABQ**"],
    ["code", "`AB`", 3, "Q", "`ABQ`"],
    ["link", '[AB](target "title")', 3, "Q", '[ABQ](target "title")'],
    ["pair", "", 0, "*", "**"],
  ] as const) {
    test(`focused ${mode} recovers an absent native range for ${name} and one undo`, async ({
      page,
    }) => {
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(text);
      await editor(page).press("ControlOrMeta+Home");
      for (let index = 0; index < at; index++)
        await editor(page).press("ArrowRight");
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await expect(editor(page)).toBeFocused();
      expect(
        await editor(page).evaluate((element) => {
          if (element.ownerDocument.activeElement !== element)
            throw new Error("Editor must already be focused");
          element.ownerDocument.getSelection()?.removeAllRanges();
          const deadline = performance.now() + 250;
          while (performance.now() < deadline) {
            /* busy frame before queued selection events */
          }
          return element.ownerDocument.getSelection()?.rangeCount;
        }),
      ).toBe(0);
      await expect
        .poll(() =>
          editor(page).evaluate(
            (element) => element.ownerDocument.getSelection()?.rangeCount,
          ),
        )
        .toBe(1);
      await page.keyboard.insertText(value);
      expect(await copied(page, true)).toBe(expected);
      await editor(page).press("ControlOrMeta+z");
      expect(await copied(page, true)).toBe(text);
    });
  }
test("mouse layout controls retain the writing selection and keyboard activation retains button focus", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("ABCD");
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("Shift+ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
  for (const name of ["混合", "源码", "双栏", "源码"]) {
    await page.getByRole("radio", { name, exact: true }).click();
    await expect(editor(page)).toBeFocused();
    expect(await copied(page)).toBe("CD");
  }
  const control = page.getByRole("radio", { name: "混合", exact: true });
  await control.focus();
  await control.press("Space");
  await expect(control).toHaveAttribute("aria-checked", "true");
  await expect(control).toBeFocused();
  expect(await copied(page)).toBe("CD");
});
for (const mode of ["源码", "混合"])
  for (const prefix of ["", "> "])
    for (const location of ["before", "after"]) {
      test(`long block formula ${prefix || "root"} ${location} in ${mode} keeps literal source and typing undo`, async ({
        page,
      }) => {
        const body =
          "x".repeat(33000) +
          (location === "before" ? "TARGET\n\nx\n$$" : "\n\nTARGET\n$$");
        const text = prefix + ("$$\n" + body).replaceAll("\n", "\n" + prefix);
        const tail = text.length - text.indexOf("TARGET") - 6;
        const selectTarget = async () => {
          await page.getByRole("radio", { name: "源码", exact: true }).click();
          await editor(page).press("ControlOrMeta+End");
          for (let index = 0; index < tail; index++)
            await editor(page).press("ArrowLeft");
          for (let index = 0; index < 6; index++)
            await editor(page).press("Shift+ArrowLeft");
          await page.getByRole("radio", { name: mode, exact: true }).click();
          await expect(editor(page)).toBeFocused();
          expect(await copied(page)).toBe("TARGET");
        };
        await page.goto("/");
        await page.getByRole("radio", { name: "源码", exact: true }).click();
        await editor(page).fill(text);
        await selectTarget();
        expect(await copied(page)).toBe("TARGET");
        await bold(page).click();
        expect(await copied(page, true)).toBe(text);
        await selectTarget();
        await editor(page).press("ControlOrMeta+b");
        expect(await copied(page, true)).toBe(text);
        await selectTarget();
        await page.keyboard.insertText("中文*");
        expect(await copied(page, true)).toBe(text.replace("TARGET", "中文*"));
        await editor(page).press("ControlOrMeta+z");
        expect(await copied(page, true)).toBe(text);
      });
    }
for (const mode of ["源码", "混合"]) {
  for (const [name, text] of cases) {
    test(`long dollar prose ${name} in ${mode} keeps toolbar selection, replacement and undo`, async ({
      page,
    }) => {
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).press("ControlOrMeta+a");
      await editor(page).evaluate((element, text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        element.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      }, text);
      await expect.poll(() => copied(page, true)).toBe(text);
      await editor(page).press("ControlOrMeta+End");
      await editor(page).press("Shift+ArrowLeft");
      await editor(page).press("Shift+ArrowLeft");
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await expect(bold(page)).toBeEnabled();
      await bold(page).click();
      await expect(editor(page)).toBeFocused();
      await expect(bold(page)).toHaveAttribute("aria-pressed", "true");
      expect(await copied(page)).toBe("目标");
      await page.keyboard.insertText("替换🙂");
      expect(await copied(page, true)).toBe(text.slice(0, -2) + "**替换🙂**");
      await editor(page).press("ControlOrMeta+z");
      expect(await copied(page, true)).toBe(text.slice(0, -2) + "**目标**");
      await editor(page).press("ControlOrMeta+z");
      expect(await copied(page, true)).toBe(text);
    });
  }
  test(`long formula remains protected in ${mode}`, async ({ page }) => {
    const text = padding + "$x+1$";
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill(text);
    await editor(page).press("ControlOrMeta+End");
    await editor(page).press("ArrowLeft");
    for (let index = 0; index < 3; index++)
      await editor(page).press("Shift+ArrowLeft");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await bold(page).click();
    expect(await copied(page, true)).toBe(text);
    await editor(page).press("ControlOrMeta+End");
    await editor(page).press("ArrowLeft");
    for (let index = 0; index < 3; index++)
      await editor(page).press("Shift+ArrowLeft");
    await editor(page).press("ControlOrMeta+b");
    expect(await copied(page, true)).toBe(text);
  });
}
