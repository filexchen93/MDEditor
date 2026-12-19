import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const shell = (page: Page) => page.locator(".app-shell");
const exit = (page: Page) =>
  page
    .locator(".titlebar-actions")
    .getByRole("button", { name: "退出全屏", exact: true });
const source = "首行 中文🙂\n\n# 第二章\n\n正文引用 [下一节](#第二章)";

async function start(page: Page) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(source);
  const apple = await page.evaluate(() =>
    /Mac|iPhone|iPad|iPod/u.test(navigator.platform),
  );
  await editor(page).press(apple ? "Meta+Home" : "Control+Home");
}

async function active(page: Page, enabled: boolean) {
  await expect(shell(page)).toHaveAttribute("data-fullscreen", String(enabled));
  await expect
    .poll(() =>
      page.evaluate(
        () => document.fullscreenElement === document.documentElement,
      ),
    )
    .toBe(enabled);
}

test("fullscreen from the toolbar and visible exit keep a reverse selection and undo", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await start(page);
  await editor(page).press("End");
  await editor(page).press("Shift+Home");
  const selection = () =>
    page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]);
  expect(await selection()).toEqual(["首行 中文🙂", "backward"]);
  await page.locator(".format-menu > summary").click();
  await page.getByRole("button", { name: /^全屏/ }).click();
  await active(page, true);
  await expect(exit(page)).toBeVisible();
  await page.screenshot({
    path: info.outputPath("fullscreen-exit-narrow.png"),
  });
  expect(await selection()).toEqual(["首行 中文🙂", "backward"]);
  await exit(page).click();
  await active(page, false);
  await expect(editor(page)).toBeFocused();
  expect(await selection()).toEqual(["首行 中文🙂", "backward"]);
  await page.keyboard.insertText("续写😀");
  await editor(page).press("ControlOrMeta+z");
  expect(
    (await editor(page).locator(".cm-line").allTextContents()).join("\n"),
  ).toBe(source);
});

test("fullscreen supports the palette, dismissals outside the app and a macOS chord", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }),
  );
  await start(page);
  await editor(page).press("Meta+Alt+f");
  await active(page, true);
  await page.evaluate(() => document.exitFullscreen());
  await active(page, false);
  await expect(exit(page)).toHaveCount(0);

  await page.getByRole("button", { name: "命令", exact: true }).click();
  const query = page.getByRole("combobox", { name: "搜索命令" });
  await query.fill("全屏");
  await query.press("Meta+Alt+f");
  await active(page, false);
  await expect(query).toBeFocused();
  await page
    .getByRole("option", { name: "视图：进入全屏", exact: true })
    .click();
  await active(page, true);
  await editor(page).press("Meta+Alt+f");
  await active(page, false);
});

test("fullscreen F11 works while reading the split preview and ignores composing keys", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      get: () => "Win32",
    }),
  );
  await start(page);
  await editor(page).evaluate((node) => {
    node.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "F11",
        bubbles: true,
        cancelable: true,
        isComposing: true,
      }),
    );
  });
  await active(page, false);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  const link = preview.getByRole("link", { name: "下一节" });
  await link.focus();
  await link.press("F11");
  await active(page, true);
  await expect(
    page.getByRole("radio", { name: "双栏", exact: true }),
  ).toBeChecked();
  await expect(preview.getByRole("heading", { name: "第二章" })).toBeVisible();
  await link.press("F11");
  await active(page, false);
});
