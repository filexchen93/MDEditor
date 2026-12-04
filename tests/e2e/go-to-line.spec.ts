import { expect, test, type Page } from "@playwright/test";

const original = "# 标题\n\n前😀后\n\n## 段落\n\n内容";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "跳转到行", exact: true });
const coordinate = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "行或行:列" });

async function start(page: Page, mode = "源码") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}

async function selectedMarkdown(page: Page) {
  return editor(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
    return clipboardData.getData("text/plain");
  });
}

async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return selectedMarkdown(page);
}

for (const mode of ["源码", "混合", "双栏"]) {
  test(`jump to a UTF-16 source coordinate in ${mode} and resume editing`, async ({
    page,
  }) => {
    await start(page, mode);
    await editor(page).press("ControlOrMeta+Alt+g");
    const input = coordinate(page);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("1:1");
    expect(
      await input.evaluate((element: HTMLInputElement) =>
        element.value.slice(
          element.selectionStart ?? 0,
          element.selectionEnd ?? 0,
        ),
      ),
    ).toBe("1:1");
    await input.fill("３：４");
    await input.press("Enter");
    await expect(dialog(page)).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("甲");
    expect(await source(page)).toBe(original.replace("😀后", "😀甲后"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });
}

test("empty, out-of-range and surrogate-interior locations keep the form open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 520 });
  await start(page);
  const entry = page.getByRole("button", { name: "跳转到行", exact: true });
  await entry.click();
  const input = coordinate(page);
  for (const [value, error] of [
    ["", /正整数/],
    ["99", /1–7/],
    ["3:10", /1–5/],
    ["3:3", /字符内部/],
  ] as const) {
    await input.fill(value);
    await input.press("Enter");
    await expect(dialog(page).getByRole("alert")).toHaveText(error);
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toBeFocused();
  }
  await input.fill("2");
  await input.press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("甲");
  expect(await source(page)).toBe(original.replace("\n\n前", "\n甲\n前"));
});

test("line jump from the command palette keeps the selection when cancelled", async ({
  page,
}) => {
  await start(page);
  await editor(page).press("End");
  await editor(page).press("Shift+ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
  expect(await selectedMarkdown(page)).toBe("标题");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox", { name: "搜索命令" }).fill("跳转到行");
  await palette
    .getByRole("option", { name: "编辑：跳转到行", exact: true })
    .click();
  await expect(coordinate(page)).toHaveValue("1:3");
  await coordinate(page).press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  expect(await selectedMarkdown(page)).toBe("标题");
});

test("a processed Enter cannot submit a composing line coordinate", async ({
  page,
}) => {
  await start(page);
  const altGraphWasHandled = await editor(page).evaluate((element) => {
    const event = new KeyboardEvent("keydown", {
      key: "g",
      code: "KeyG",
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
      bubbles: true,
      cancelable: true,
    });
    if (!event.getModifierState("AltGraph"))
      throw new Error("AltGraph signal missing from browser fixture");
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(altGraphWasHandled).toBe(false);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Go to line:" })).toHaveCount(
    0,
  );
  await editor(page).press("ControlOrMeta+Alt+g");
  const input = coordinate(page);
  await input.fill("3:4");
  await input.evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      }),
    );
    element.closest("form")?.requestSubmit();
  });
  await expect(dialog(page)).toBeVisible();
  await expect(input).toHaveValue("3:4");
  await input.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
});

test("macOS line jump recognizes the physical G key with Command and Option", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
  });
  await start(page);
  await editor(page).dispatchEvent("keydown", {
    key: "©",
    code: "KeyG",
    metaKey: true,
    altKey: true,
    bubbles: true,
    cancelable: true,
  });
  await expect(coordinate(page)).toBeFocused();
  await coordinate(page).press("Escape");
  await expect(editor(page)).toBeFocused();
});

test("rebinding line jump removes the old editor fallback shortcut", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ shortcuts: { jumpToLine: "Mod-Alt-l" } }),
    );
  });
  await start(page);
  await editor(page).press("ControlOrMeta+Alt+g");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Go to line:" })).toHaveCount(
    0,
  );
  await editor(page).press("ControlOrMeta+Alt+l");
  await expect(coordinate(page)).toBeFocused();
});

test("relative offsets, current-line columns and percentages retain their navigation", async ({
  page,
}) => {
  await start(page);
  const input = coordinate(page);
  for (const [query, expected] of [
    ["+2", "3:1"],
    [":4", "3:4"],
    ["50%", "4:1"],
    ["-50%", "1:1"],
  ] as const) {
    await editor(page).press("ControlOrMeta+Alt+g");
    await input.fill(query);
    await input.press("Enter");
    await expect(editor(page)).toBeFocused();
    await editor(page).press("ControlOrMeta+Alt+g");
    await expect(input).toHaveValue(expected);
    await input.press("Escape");
  }
  expect(await source(page)).toBe(original);
});

test("line jump reveals a distant location in a document over 1 MiB", async ({
  page,
}) => {
  const line = "A long Markdown document line for navigation verification.\n";
  const repetitions = 22000;
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).focus();
  await editor(page).evaluate(
    (element, { line, repetitions }) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData(
        "text/plain",
        line.repeat(repetitions) + "定位末行",
      );
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { line, repetitions },
  );
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ControlOrMeta+Alt+g");
  await coordinate(page).fill(`${repetitions + 1}:3`);
  await coordinate(page).press("Enter");
  const last = editor(page).locator(".cm-line").filter({ hasText: "定位末行" });
  await expect(last).toBeInViewport();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("甲");
  await expect(
    editor(page).getByText("定位甲末行", { exact: true }),
  ).toBeVisible();
});
