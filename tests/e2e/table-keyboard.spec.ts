import { expect, test, type Page } from "@playwright/test";
const pageErrors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.stack ?? String(error)));
});
test.afterEach(({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});
const tableText =
  "| A | B | C |\n| :--- | ---: | --- |\n| 中文🙂 | **bold** | c1 |\n| next | kept | c2 |";
const original = "Before\n\n" + tableText + "\n\nAfter";
const shortTable = "| A | B | C |\n| :--- | ---: | --- |\n| short |";
const shortOriginal = "Before\n\n" + shortTable + "\n\nAfter";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const table = (page: Page) =>
  page.getByRole("group", { name: "Markdown 表格" });
async function start(page: Page, mode = "混合", mac = false, text = original) {
  await page.addInitScript(
    (platform) =>
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        value: platform,
      }),
    mac ? "MacIntel" : "Win32",
  );
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press(mac ? "Meta+Home" : "Control+Home");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  if (mode === "混合")
    await table(page).getByRole("cell", { name: "bold", exact: true }).click();
  else {
    await editor(page).press(mac ? "Meta+Home" : "Control+Home");
    for (let i = 0; i < 4; i++) await editor(page).press("ArrowDown");
    await editor(page).press("Home");
    for (let i = 0; i < 13; i++) await editor(page).press("ArrowRight");
  }
}
async function key(
  page: Page,
  key: string,
  mac = false,
  extra: Record<string, boolean | number> = {},
) {
  return page.evaluate(
    ({ key, mac, extra }) => {
      const event = new KeyboardEvent("keydown", {
        key,
        ctrlKey: !mac,
        metaKey: mac,
        shiftKey: key === "Backspace",
        bubbles: true,
        cancelable: true,
        ...extra,
      });
      document.activeElement?.dispatchEvent(event);
      return event.defaultPrevented;
    },
    { key, mac, extra },
  );
}
async function source(page: Page, mac = false) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press(mac ? "Meta+a" : "Control+a");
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
test("publicly selects the current table row with the keyboard", async ({
  page,
}) => {
  await start(page);
  expect(await key(page, "l")).toBe(true);
  await expect(table(page).getByRole("status")).toHaveText("已选 1 行 × 3 列");
});

for (const mode of ["源码", "双栏"])
  test(`${mode} row history refreshes formatting feedback after redo`, async ({
    page,
  }) => {
    await start(page, mode);
    await page.keyboard.press("Control+l");
    const bold = page.locator('.editor-toolbar [data-format-command="bold"]');
    await expect(bold).toHaveAttribute("aria-pressed", "mixed");
    await page.keyboard.press("Control+Shift+Backspace");
    await expect(bold).toHaveAttribute("aria-pressed", "false");
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press("Control+z");
      expect(await editor(page).locator(".cm-line").allTextContents()).toEqual(
        original.split("\n"),
      );
      expect(
        await editor(page).evaluate((element) =>
          element.ownerDocument.getSelection()?.toString(),
        ),
      ).toBe(i === 0 ? "| 中文🙂 | **bold** | c1 |" : "");
      await expect(bold).toHaveAttribute(
        "aria-pressed",
        i === 0 ? "mixed" : "false",
      );
      await page.keyboard.press("Control+Shift+z");
      await expect(bold).toHaveAttribute("aria-pressed", "false");
      expect(await editor(page).locator(".cm-line").allTextContents()).toEqual(
        original.replace("| 中文🙂 | **bold** | c1 |\n", "").split("\n"),
      );
    }
  });
for (const mode of ["源码", "混合", "双栏"])
  for (const mac of [false, true])
    test(`${mac ? "Mac" : "Windows"} ${mode} cell selection, row selection and deletion preserve history`, async ({
      page,
    }) => {
      await start(page, mode, mac);
      expect(await key(page, "e", mac)).toBe(true);
      if (mode === "混合") {
        const input = table(page).getByRole("textbox");
        await expect(input).toBeFocused();
        expect(
          await input.evaluate((el) => {
            const field = el as HTMLTextAreaElement;
            return field.value.slice(field.selectionStart, field.selectionEnd);
          }),
        ).toBe("**bold**");
      }
      expect(await key(page, "l", mac)).toBe(true);
      if (mode === "混合") {
        await expect(table(page).getByRole("status")).toHaveText(
          "已选 1 行 × 3 列",
        );
        await expect(table(page).locator('[data-selected="true"]')).toHaveCount(
          3,
        );
      }
      expect(await key(page, "Backspace", mac)).toBe(true);
      expect(await source(page, mac)).toBe(
        original.replace("| 中文🙂 | **bold** | c1 |\n", ""),
      );
      await editor(page).press(mac ? "Meta+z" : "Control+z");
      expect(await source(page, mac)).toBe(original);
      await editor(page).press(mac ? "Meta+Shift+z" : "Control+Shift+z");
      expect(await source(page, mac)).toBe(
        original.replace("| 中文🙂 | **bold** | c1 |\n", ""),
      );
    });

for (const width of [320, 420, 1280])
  test(`table selection menu and row-delete hint fit at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page);
    const actions = table(page).getByRole("combobox", { name: "表格行列操作" });
    await actions.selectOption("selectRow");
    await expect(table(page).getByRole("status")).toHaveText(
      "已选 1 行 × 3 列",
    );
    await actions.selectOption("selectCell");
    const input = table(page).getByRole("textbox");
    await expect(input).toBeFocused();
    expect(
      await input.evaluate((el) => {
        const field = el as HTMLTextAreaElement;
        return field.value.slice(field.selectionStart, field.selectionEnd);
      }),
    ).toBe("中文🙂");
    const geometry = await table(page)
      .locator(".cm-md-table-tools")
      .evaluate((el) => ({ width: el.clientWidth, content: el.scrollWidth }));
    expect(geometry.content).toBeLessThanOrEqual(geometry.width + 1);
    await page.locator(".editor-toolbar .format-menu > summary").click();
    await page.getByText("表格结构操作", { exact: true }).click();
    await expect(
      page.getByRole("button", { name: "删除行", exact: true }),
    ).toHaveAttribute("title", "删除行（Ctrl/⌘ Shift Backspace）");
  });

test("a keyboard-selected row copies all columns and clears in one undo", async ({
  page,
}) => {
  await start(page);
  expect(await key(page, "l")).toBe(true);
  const copied = await table(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    return {
      text: data.getData("text/plain"),
      html: data.getData("text/html"),
    };
  });
  expect(copied.text).toBe("中文🙂\tbold\tc1");
  expect(copied.html).toContain("<strong>bold</strong>");
  await table(page).getByRole("button", { name: "清空所选单元格" }).click();
  await expect(table(page)).toHaveAttribute(
    "data-md-source-block",
    tableText.replace("| 中文🙂 | **bold** | c1 |", "|  |  |  |"),
  );
  await table(page).getByRole("cell", { name: "kept", exact: true }).click();
  await table(page).getByRole("textbox").press("Control+z");
  expect(await source(page)).toBe(original);
});

test("selected cell replacement remains independently undoable", async ({
  page,
}) => {
  await start(page);
  expect(await key(page, "e")).toBe(true);
  await page.keyboard.insertText("替换🙂");
  await expect(table(page)).toHaveAttribute(
    "data-md-source-block",
    tableText.replace("**bold**", "替换🙂"),
  );
  await table(page).getByRole("textbox").press("Control+z");
  expect(await source(page)).toBe(original);
});

test("row-delete shortcut protects the table header without deleting text", async ({
  page,
}) => {
  await start(page);
  await table(page)
    .getByRole("columnheader", { name: "A", exact: true })
    .click();
  expect(await key(page, "Backspace")).toBe(true);
  expect(await source(page)).toBe(original);
});

for (const mode of ["源码", "混合"])
  for (const name of ["composing", "boundary229", "repeat"])
    for (const value of ["e", "l", "Backspace"])
      test(`${mode} table ${value} preserves ${name} input`, async ({
        page,
      }) => {
        await start(page, mode);
        expect(
          await key(page, value, false, {
            isComposing: name === "composing",
            keyCode: name === "boundary229" ? 229 : 0,
            repeat: name === "repeat",
          }),
        ).toBe(name === "repeat");
        expect(await source(page)).toBe(original);
      });

for (const value of ["e", "l", "Backspace"])
  test(`cell composition lifecycle protects ${value}`, async ({ page }) => {
    await start(page);
    const input = table(page).getByRole("textbox");
    await input.dispatchEvent("compositionstart", { data: "" });
    expect(await key(page, value)).toBe(false);
    await input.dispatchEvent("compositionend", { data: "" });
    expect(await source(page)).toBe(original);
  });

for (const prefix of ["> ", "- ", "> - ", "> > "])
  test(`nested ${prefix} row selection and deletion preserve containers`, async ({
    page,
  }) => {
    const text =
      "Before\n\n" +
      tableText
        .split("\n")
        .map(
          (line, i) => (i === 0 ? prefix : prefix.replace("- ", "  ")) + line,
        )
        .join("\n") +
      "\n\nAfter";
    await start(page, "混合", false, text);
    expect(await key(page, "l")).toBe(true);
    await expect(table(page).getByRole("status")).toHaveText(
      "已选 1 行 × 3 列",
    );
    expect(await key(page, "Backspace")).toBe(true);
    expect(await source(page)).toBe(text.replace(/^.*中文🙂.*\n/mu, ""));
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(text);
  });

test("same-frame cell, row and cell selection retains the new input selection", async ({
  page,
}) => {
  await start(page);
  const prevented = await table(page).evaluate((element) => {
    const send = (target: Element, key: string) => {
      const event = new KeyboardEvent("keydown", {
        key,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const input = element.querySelector("textarea")!;
    return [send(input, "e"), send(input, "l"), send(element, "e")];
  });
  expect(prevented).toEqual([true, true, true]);
  const input = table(page).getByRole("textbox");
  await expect(input).toBeFocused();
  expect(
    await input.evaluate((element) => {
      const field = element as HTMLTextAreaElement;
      return field.value.slice(field.selectionStart, field.selectionEnd);
    }),
  ).toBe("中文🙂");
  await page.keyboard.insertText("新🙂");
  await expect(table(page)).toHaveAttribute(
    "data-md-source-block",
    tableText.replace("中文🙂", "新🙂"),
  );
});

for (const mac of [false, true])
  test(`${mac ? "Mac" : "Windows"} omitted cell selection and input retain the chosen column`, async ({
    page,
  }) => {
    await start(page, "源码", mac, shortOriginal);
    await editor(page).press(mac ? "Meta+Home" : "Control+Home");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await table(page).locator('td[data-row="1"][data-column="2"]').click();
    const input = table(page).getByRole("textbox");
    await expect(input).toHaveValue("");
    expect(await key(page, "e", mac)).toBe(true);
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute("data-column", "2");
    await expect(input).toHaveValue("");
    await page.keyboard.insertText("补🙂");
    await expect(table(page)).toHaveAttribute(
      "data-md-source-block",
      shortTable.replace("| short |", "| short |  | 补🙂 |"),
    );
    await input.press(mac ? "Meta+z" : "Control+z");
    await expect(table(page)).toHaveAttribute(
      "data-md-source-block",
      shortTable,
    );
    expect(await key(page, "Backspace", mac)).toBe(true);
    await expect(input).toHaveAttribute("data-column", "2");
    await expect(input).toHaveValue("C");
    await input.press(mac ? "Meta+z" : "Control+z");
    await expect(input).toHaveAttribute("data-row", "1");
    await expect(input).toHaveAttribute("data-column", "2");
    await expect(input).toHaveValue("");
    expect(await key(page, "l", mac)).toBe(true);
    await expect(table(page).getByRole("status")).toHaveText(
      "已选 1 行 × 3 列",
    );
    expect(await key(page, "Backspace", mac)).toBe(true);
    await expect(table(page)).toHaveAttribute(
      "data-md-source-block",
      shortTable.replace("\n| short |", ""),
    );
    await expect(table(page).getByRole("textbox")).toHaveAttribute(
      "data-column",
      "0",
    );
    await table(page)
      .getByRole("textbox")
      .press(mac ? "Meta+z" : "Control+z");
    expect(await source(page, mac)).toBe(shortOriginal);
  });

for (const mode of ["源码", "双栏"])
  for (const mac of [false, true])
    test(`${mac ? "Mac" : "Windows"} ${mode} last-pipe row selection and deletion are handled`, async ({
      page,
    }) => {
      await start(page, mode, mac, shortOriginal);
      await editor(page).press(mac ? "Meta+Home" : "Control+Home");
      for (let i = 0; i < 4; i++) await editor(page).press("ArrowDown");
      await editor(page).press("End");
      expect(
        await editor(page).evaluate((element) => {
          const node = element.ownerDocument.getSelection()?.focusNode;
          const parent = node instanceof Element ? node : node?.parentElement;
          return parent?.closest(".cm-line")?.textContent;
        }),
      ).toBe("| short |");
      expect(await key(page, "l", mac)).toBe(true);
      expect(
        await editor(page).evaluate((el) =>
          el.ownerDocument.getSelection()?.toString(),
        ),
      ).toBe("| short |");
      expect(await key(page, "Backspace", mac)).toBe(true);
      expect(await source(page, mac)).toBe(
        shortOriginal.replace("| short |\n", ""),
      );
      await editor(page).press(mac ? "Meta+z" : "Control+z");
      expect(await source(page, mac)).toBe(shortOriginal);
    });

test("stale cell keyup and select events after undo or row deletion never throw out-of-range selection errors", async ({
  page,
}) => {
  await start(page, "源码", false, shortTable);
  await editor(page).press("Control+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await table(page).locator('td[data-row="1"][data-column="2"]').click();
  const input = table(page).getByRole("textbox");
  await expect(input).toBeFocused();
  await page.keyboard.insertText("扩展到文档末尾的较长文本🙂");
  await expect(table(page)).toHaveAttribute(
    "data-md-source-block",
    shortTable.replace(
      "| short |",
      "| short |  | 扩展到文档末尾的较长文本🙂 |",
    ),
  );
  // Trigger undo and immediately fire keyup/select on the textarea reference in
  // the same tick, before any deferred DOM sync can refresh cached ranges.
  await input.evaluate((element) => {
    const field = element as HTMLTextAreaElement;
    field.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "z",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    field.dispatchEvent(
      new KeyboardEvent("keyup", {
        key: "z",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    field.dispatchEvent(new Event("select", { bubbles: true }));
  });
  await expect(table(page)).toHaveAttribute("data-md-source-block", shortTable);
  // Now delete the row and fire keyup/select on the detached textarea.
  await table(page).locator('td[data-row="1"][data-column="0"]').click();
  const rowInput = table(page).getByRole("textbox");
  await rowInput.evaluate((element) => {
    const field = element as HTMLTextAreaElement;
    field.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Backspace",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    field.dispatchEvent(
      new KeyboardEvent("keyup", {
        key: "Backspace",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    field.dispatchEvent(new Event("select", { bubbles: true }));
  });
  await expect(table(page)).toHaveAttribute(
    "data-md-source-block",
    shortTable.replace("\n| short |", ""),
  );
});
