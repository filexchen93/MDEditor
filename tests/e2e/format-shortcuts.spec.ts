import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const original = "中文🙂 value";
const actions = [
  {
    command: "inlineCode",
    key: "`",
    label: "行内代码",
    expected: "中文🙂 `value`",
  },
  {
    command: "codeBlock",
    key: "K",
    label: "围栏代码块",
    expected: "```\n中文🙂 value\n```",
  },
  {
    command: "blockquote",
    key: "Q",
    label: "引用块",
    expected: "> 中文🙂 value",
  },
] as const;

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
async function start(page: Page, mode: string, text = original, select = true) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+End");
  if (select)
    for (let index = 0; index < 5; index++)
      await editor(page).press("Shift+ArrowLeft");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await expect(editor(page)).toBeFocused();
}

for (const mode of ["源码", "混合", "双栏"])
  for (const action of actions)
    test(`${mode} ${action.command} shortcut preserves selected source and one undo`, async ({
      page,
    }) => {
      await start(page, mode);
      expect(
        await editor(page).evaluate((element) =>
          element.ownerDocument.getSelection()?.toString(),
        ),
      ).toBe("value");
      await editor(page).press(
        action.command === "blockquote" && process.platform === "darwin"
          ? "Meta+Alt+q"
          : "ControlOrMeta+Shift+" + action.key,
      );
      await expect(editor(page)).toBeFocused();
      expect(await source(page)).toBe(action.expected);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(action.expected);
    });

for (const mode of ["源码", "混合", "双栏"])
  test(`${mode} inline-code shortcut changes future typing and returns to plain text`, async ({
    page,
  }) => {
    await start(page, mode, "AB", false);
    await editor(page).press("ArrowLeft");
    await editor(page).press("ControlOrMeta+Shift+`");
    await page.keyboard.insertText("中🙂");
    await editor(page).press("ControlOrMeta+Shift+`");
    await page.keyboard.insertText("tail");
    expect(await source(page)).toBe("A`中🙂`<!---->tail<!---->B");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("A`中🙂`<!---->B");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("AB");
  });

test("inline-code shortcut uses the current table-cell selection and keeps adjacent cells", async ({
  page,
}) => {
  const text =
    "Before\n\n| H | N |\n| :--- | ---: |\n| value | kept |\n\nAfter";
  await start(page, "混合", text, false);
  await page.getByRole("cell", { name: "value", exact: true }).click();
  const input = page.locator(
    ".editor-document-host:not([hidden]) .cm-md-cell-input",
  );
  await input.press("ControlOrMeta+a");
  await input.press("ControlOrMeta+Shift+`");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("`value`");
  await input.press("Escape");
  expect(await source(page)).toBe(text.replace("| value |", "| `value` |"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

for (const action of actions)
  test(`${action.command} shortcut is ignored inside the command-search dialog`, async ({
    page,
  }) => {
    await start(page, "混合");
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "命令面板" });
    const input = palette.getByRole("combobox", { name: "搜索命令" });
    await input.fill("not a command");
    await input.press("ControlOrMeta+Shift+" + action.key);
    await expect(palette).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("not a command");
    await input.press("Escape");
    expect(await source(page)).toBe(original);
  });

for (const state of ["composing", "boundary229", "repeat"] as const)
  test(`format shortcuts preserve ${state} input without a format transaction`, async ({
    page,
  }) => {
    await start(page, "混合");
    const result = await editor(page).evaluate((element, kind) => {
      let bubbled = false;
      const listener = () => {
        bubbled = true;
      };
      element.ownerDocument.addEventListener("keydown", listener);
      const apple = /Mac|iPhone|iPad|iPod/u.test(navigator.platform);
      const event = new KeyboardEvent("keydown", {
        key: "K",
        code: "KeyK",
        ctrlKey: !apple,
        metaKey: apple,
        shiftKey: true,
        isComposing: kind === "composing",
        keyCode: kind === "boundary229" ? 229 : 75,
        repeat: kind === "repeat",
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      element.ownerDocument.removeEventListener("keydown", listener);
      return { prevented: event.defaultPrevented, bubbled };
    }, state);
    expect(result).toEqual({ prevented: state === "repeat", bubbled: false });
    expect(await source(page)).toBe(original);
  });

for (const width of [1280, 420])
  test(`shortcut hints and exact chord search work at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page, "混合");
    const mac = process.platform === "darwin";
    for (const action of actions) {
      const control = page.locator(`[data-format-command="${action.command}"]`);
      const pattern =
        action.command === "blockquote"
          ? mac
            ? "⌘ Alt Q"
            : "Ctrl Shift Q"
          : action.command === "codeBlock" && mac
            ? "⌘ Alt C"
            : "Ctrl/⌘ Shift";
      await expect(control).toHaveAttribute("title", new RegExp(pattern, "u"));
    }
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "命令面板" });
    const input = palette.getByRole("combobox", { name: "搜索命令" });
    for (const [query, label] of [
      [mac ? "Cmd B" : "Ctrl B", "格式：粗体"],
      [mac ? "Cmd K" : "Ctrl K", "格式：链接"],
      [mac ? "Cmd+Shift+K" : "Ctrl+Shift+K", "格式：代码块"],
      ["Cmd+Shift+`", "格式：行内代码"],
      [mac ? "⌘ Alt Q" : "Ctrl Shift Q", "格式：引用"],
    ]) {
      await input.fill(query!);
      await expect(palette.getByRole("option")).toHaveCount(1);
      await expect(palette.getByRole("option")).toHaveAccessibleName(label!);
    }
    await input.fill(mac ? "Cmd+Shift+K" : "Ctrl+Shift+K");
    await input.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(actions[1].expected);
  });

test("format shortcuts do not claim a configurable mode-switch chord", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ shortcuts: { toggleMode: "Mod-Shift-m" } }),
    ),
  );
  await start(page, "源码");
  await editor(page).press("ControlOrMeta+Shift+m");
  await expect(
    page.getByRole("radio", { name: "混合", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  expect(await source(page)).toBe(original);
});

test("inline-code shortcut retains a backward partial table-cell selection", async ({
  page,
}) => {
  const text =
    "Before\n\n| H | N |\n| :--- | ---: |\n| 中文 value | kept |\n\nAfter";
  await start(page, "混合", text, false);
  await page.getByRole("cell", { name: "中文 value", exact: true }).click();
  const input = page.locator(
    ".editor-document-host:not([hidden]) .cm-md-cell-input",
  );
  await input.press(
    process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End",
  );
  for (let index = 0; index < 3; index++) await input.press("Shift+ArrowLeft");
  expect(
    await input.evaluate((element) => {
      const field = element as HTMLTextAreaElement;
      return {
        text: field.value.slice(field.selectionStart, field.selectionEnd),
        direction: field.selectionDirection,
      };
    }),
  ).toEqual({ text: "lue", direction: "backward" });
  await input.press("ControlOrMeta+Shift+`");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("中文 va`lue`");
  await input.press("Escape");
  expect(await source(page)).toBe(text.replace("中文 value", "中文 va`lue`"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("ordinary writing keys avoid dialog eligibility queries", async ({
  page,
}) => {
  await start(page, "混合");
  const counts = await editor(page).evaluate((element) => {
    const doc = element.ownerDocument;
    const originalQuery = doc.querySelector.bind(doc);
    const counts: number[] = [];
    try {
      for (const key of ["a", "ArrowLeft"]) {
        let calls = 0;
        doc.querySelector = (selector: string) => {
          if (selector === "dialog[open]") calls++;
          return originalQuery(selector);
        };
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
          }),
        );
        counts.push(calls);
      }
    } finally {
      doc.querySelector = originalQuery;
    }
    return counts;
  });
  expect(counts).toEqual([0, 0]);
  expect(await source(page)).toBe(original);
});

for (const width of [1280, 420])
  test(`macOS quote hint and routing avoid the system logout chord at ${width}px`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        value: "MacIntel",
      });
    });
    await page.setViewportSize({ width, height: 800 });
    await start(page, "混合");
    await expect(
      page.locator('[data-format-command="blockquote"]'),
    ).toHaveAttribute("title", "引用（⌘ Alt Q）");
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "命令面板" });
    const input = palette.getByRole("combobox", { name: "搜索命令" });
    await input.fill("Cmd Shift Q");
    await expect(palette.getByRole("option")).toHaveCount(0);
    await input.fill("Cmd Alt Q");
    await expect(palette.getByRole("option")).toHaveCount(1);
    await expect(palette.getByRole("option")).toHaveAccessibleName(
      "格式：引用",
    );
    await expect(palette.getByRole("option").locator("kbd")).toHaveText(
      "⌘ Alt Q",
    );
    await input.press("Escape");
    const unsafe = await editor(page).evaluate((element) => {
      const event = new KeyboardEvent("keydown", {
        key: "Q",
        code: "KeyQ",
        metaKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(unsafe).toBe(false);
    await expect(editor(page).locator(".cm-line")).toHaveText(original);
    const safe = await editor(page).evaluate((element) => {
      const event = new KeyboardEvent("keydown", {
        key: "œ",
        code: "KeyQ",
        metaKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(safe).toBe(true);
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor(page).locator(".cm-line")).toHaveText("> " + original);
    await editor(page).press("Meta+z");
    await expect(editor(page).locator(".cm-line")).toHaveText(original);
  });
