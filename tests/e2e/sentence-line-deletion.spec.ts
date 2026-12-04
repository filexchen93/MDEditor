import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const shortcut = "ControlOrMeta+Alt+Shift+l";
const label = "删除当前句或行";

async function start(page: Page, text: string, prefix: string, mode = "源码") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  const offset = Array.from(prefix).length;
  for (let index = 0; index < offset; index++)
    await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await editor(page).focus();
}

async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return data.getData("text/plain");
  });
}

async function choose(page: Page, entry: "toolbar" | "palette") {
  if (entry === "toolbar") {
    await page.getByText("更多格式", { exact: true }).click();
    const action = page.getByRole("button", { name: label, exact: true });
    await expect(action).toBeVisible();
    await action.click();
  } else {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill("删句");
    const action = page.getByRole("option", {
      name: "编辑：" + label,
      exact: true,
    });
    await expect(action).toBeVisible();
    await action.click();
  }
}

for (const mode of ["源码", "混合", "双栏"])
  test(`deletes the whole sentence across a soft line break in ${mode}`, async ({
    page,
  }) => {
    const text = "第一句。想移除的内容\n继续到此句末。保留末句。";
    await start(page, text, "第一句。想移除的内容\n继续", mode);
    await page.keyboard.press(shortcut);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("接着写。");
    expect(await source(page)).toBe("第一句。接着写。保留末句。");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("第一句。保留末句。");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });

test("toolbar deletes the intended formatted sentence", async ({ page }) => {
  const text = "Keep. **Remove me.** Keep [the link](notes.md).";
  await start(page, text, "Keep. **Remove", "混合");
  await choose(page, "toolbar");
  expect(await source(page)).toBe("Keep. Keep [the link](notes.md).");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("an explicit period protects the preceding sentence before a lowercase start", async ({
  page,
}) => {
  const text = "First. lowercase starts here. Final.";
  await start(page, text, "First. lower");
  await page.keyboard.press(shortcut);
  expect(await source(page)).toBe("First. Final.");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("palette deletes a physical code line and protects the fences", async ({
  page,
}) => {
  const text = "```js\nfirst. last.\nkeep();\n```\n\nAfter.";
  await start(page, text, "```js\nfirst");
  await choose(page, "palette");
  expect(await source(page)).toBe("```js\nkeep();\n```\n\nAfter.");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("the shortcut removes a display-math source line", async ({ page }) => {
  const text = "$$\nx + y\na + b\n$$";
  await start(page, text, "$$\nx + y\na");
  await page.keyboard.press(shortcut);
  expect(await source(page)).toBe("$$\nx + y\n$$");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("using the shortcut in a hybrid table cell removes only its data row", async ({
  page,
}) => {
  const text = "| A | B |\n| --- | --- |\n| first | value |\n| next | keep |";
  await start(page, text, "", "混合");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "value", exact: true }).click();
  await expect(table.getByRole("textbox")).toBeFocused();
  await page.keyboard.press(shortcut);
  await expect(table.getByRole("textbox")).toHaveValue("keep");
  expect(await source(page)).toBe("| A | B |\n| --- | --- |\n| next | keep |");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("processed composition and search keep ownership of the keyboard chord", async ({
  page,
}) => {
  const text = "First. Second. Third.";
  const prefix = "First. Sec";
  await start(page, text, prefix);
  await editor(page).evaluate((element) =>
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "KeyL",
        key: "L",
        ctrlKey: true,
        altKey: true,
        shiftKey: true,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await page.keyboard.press("ControlOrMeta+f");
  const search = page.getByRole("textbox", { name: "查找", exact: true });
  await expect(search).toBeFocused();
  await page.keyboard.press(shortcut);
  await expect(search).toBeFocused();
  await search.press("Escape");
  expect(await source(page)).toBe(text);
});

test("macOS uses the physical L key when Option changes the typed character", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      value: "MacIntel",
      configurable: true,
    }),
  );
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const text = "First. Second. Third.";
  await editor(page).fill(text);
  await editor(page).press("Meta+Home");
  for (let index = 0; index < 9; index++)
    await editor(page).press("ArrowRight");
  await editor(page).evaluate((element) =>
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        code: "KeyL",
        key: "Ò",
        metaKey: true,
        altKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await expect(editor(page)).toHaveText("First. Third.");
  await editor(page).press("Meta+z");
  await expect(editor(page)).toHaveText(text);
});

test("the full shortcut fits inside the narrow formatting menu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await page.getByText("更多格式", { exact: true }).click();
  const action = page.getByRole("button", { name: label, exact: true });
  await action.scrollIntoViewIfNeeded();
  const fit = await action.evaluate((element) => {
    const panel = element.closest(".format-panel")!;
    const bounds = element.getBoundingClientRect();
    const key = element.querySelector("kbd")!.getBoundingClientRect();
    return {
      menu: panel.scrollWidth <= panel.clientWidth,
      shortcut: key.right <= bounds.right && key.left >= bounds.left,
    };
  });
  expect(fit).toEqual({ menu: true, shortcut: true });
});
