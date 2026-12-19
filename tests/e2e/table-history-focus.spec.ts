import { expect, test, type Page } from "@playwright/test";

const original =
  "Before 中文🙂\n\n| A | B | C |\n| --- | --- | --- |\n| short |\n| next-a | next-b | next-c |\n\nAfter";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const table = (page: Page) =>
  page.getByRole("group", { name: "Markdown 表格" });
const input = (page: Page) => table(page).getByRole("textbox");
const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const collected: string[] = [];
  errors.set(page, collected);
  page.on("pageerror", (error) => collected.push(error.stack ?? String(error)));
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

async function start(page: Page, text = original, mac = false) {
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
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await table(page).locator('td[data-row="1"][data-column="2"]').click();
  await cell(page, 1, 2, "");
}
async function cell(page: Page, row: number, column: number, value: string) {
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveAttribute("data-row", String(row));
  await expect(input(page)).toHaveAttribute("data-column", String(column));
  await expect(input(page)).toHaveValue(value);
}
async function command(page: Page, label: string) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "命令面板" });
  await dialog.getByRole("combobox", { name: "搜索命令" }).fill(label);
  await expect(
    dialog.getByRole("option", { name: `表格：${label}`, exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}

for (const tall of [false, true])
  for (const rectangular of [false, true])
    test(`offscreen ${tall ? "tall" : "short"} table history reveals the restored ${rectangular ? "row selection" : "cell"}`, async ({
      page,
    }, info) => {
      const text = original.replace(
        "\n\nAfter",
        (tall ? "\n| filler | spare | text |".repeat(20) : "") +
          "\n\nAfter\n\n" +
          "Gap\n\n".repeat(100) +
          "| Later | R |\n| --- | --- |\n| destination | keep |\n\nEnd",
      );
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "platform", {
          configurable: true,
          value: "Win32",
        }),
      );
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(text);
      await editor(page).press("Control+Home");
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      const first = table(page).first();
      await first.locator('td[data-row="1"][data-column="2"]').click();
      if (tall) {
        const sizes = await first.locator("table").evaluate((element) => ({
          table: element.getBoundingClientRect().height,
          viewport: element.closest(".cm-scroller")!.clientHeight,
        }));
        expect(sizes.table).toBeGreaterThan(sizes.viewport);
      }
      if (rectangular) await page.keyboard.press("Control+l");
      await command(page, rectangular ? "删除行" : "左移列");
      await editor(page).press("Control+End");
      await table(page)
        .last()
        .getByRole("cell", { name: "destination", exact: true })
        .click();
      await expect(table(page).last().getByRole("textbox")).toBeFocused();
      await page.keyboard.press("Control+z");
      const restored = first.locator('td[data-row="1"][data-column="2"]');
      await expect(restored).toBeInViewport({ ratio: 1 });
      if (rectangular) {
        await expect(first).toBeFocused();
        await expect(first.getByRole("status")).toHaveText("已选 1 行 × 3 列");
      } else {
        await expect(first.getByRole("textbox")).toBeFocused();
        await expect(first.getByRole("textbox")).toHaveAttribute(
          "data-column",
          "2",
        );
        await expect(first.getByRole("textbox")).toHaveValue("");
      }
      await page.screenshot({ path: info.outputPath("undo-visible-cell.png") });
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).press("Control+a");
      const copied = await editor(page).evaluate((element) => {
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
      expect(copied).toBe(text);
    });

for (const mac of [false, true])
  for (const [label, row, column, value, rows, columns] of [
    ["左移列", 1, 1, "", 3, 3],
    ["删除列", 1, 1, "", 3, 2],
    ["右侧插入列", 1, 3, "", 3, 4],
    ["下移行", 2, 2, "", 3, 3],
    ["删除行", 1, 2, "next-c", 2, 3],
    ["上方插入行", 1, 2, "", 4, 3],
    ["居中对齐", 1, 2, "", 3, 3],
  ] as const)
    test(`${mac ? "Mac" : "Windows"} ${label} restores omitted logical cell focus before subsequent input`, async ({
      page,
    }, info) => {
      await start(page, original, mac);
      await command(page, label);
      await cell(page, row, column, value);
      const mod = mac ? "Meta" : "Control";
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press(`${mod}+z`);
        await cell(page, 1, 2, "");
        await expect(table(page).locator("table tr")).toHaveCount(3);
        await expect(
          table(page).locator("table tr").first().locator("th"),
        ).toHaveCount(3);
        if (label === "左移列" && !mac && i === 0)
          await page.screenshot({
            path: info.outputPath("undo-omitted-cell.png"),
          });
        await page.keyboard.press(`${mod}+Shift+z`);
        await cell(page, row, column, value);
        await expect(table(page).locator("table tr")).toHaveCount(rows);
        await expect(
          table(page).locator("table tr").first().locator("th"),
        ).toHaveCount(columns);
      }
      await page.keyboard.press(`${mod}+z`);
      await cell(page, 1, 2, "");
      await input(page).fill("继续🙂");
      expect(await source(page)).toBe(
        original.replace("| short |", "| short |  | 继续🙂 |"),
      );
    });

for (const prefix of ["> ", "- ", "> - ", "> > "])
  test(`nested ${prefix} omitted cell focus survives row and column history`, async ({
    page,
  }) => {
    const continuation = prefix.replace("- ", "  ");
    const text = original.replace(/\| A \|[\s\S]*\| next-c \|/u, (match) =>
      match
        .split("\n")
        .map((line, index) => (index ? continuation : prefix) + line)
        .join("\n"),
    );
    await start(page, text);
    await command(page, "左移列");
    await cell(page, 1, 1, "");
    await page.keyboard.press("Control+z");
    await cell(page, 1, 2, "");
    await page.keyboard.press("Control+Shift+z");
    await cell(page, 1, 1, "");
    await page.keyboard.press("Control+z");
    await cell(page, 1, 2, "");
    expect(await source(page)).toBe(text);
  });

test("source-mode undo and mixed-mode redo retain logical inverse positions", async ({
  page,
}) => {
  await start(page);
  await command(page, "左移列");
  await cell(page, 1, 1, "");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("Control+z");
  await expect
    .poll(() => editor(page).locator(".cm-line").allTextContents())
    .toEqual(original.split("\n"));
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("Control+Shift+z");
  await cell(page, 1, 1, "");
  await page.keyboard.press("Control+z");
  await cell(page, 1, 2, "");
  await input(page).fill("回到C");
  expect(await source(page)).toBe(
    original.replace("| short |", "| short |  | 回到C |"),
  );
});

test("undo restores row selection for rectangular copy and clear", async ({
  page,
}) => {
  await start(page);
  await page.keyboard.press("Control+l");
  await expect(table(page).getByRole("status")).toHaveText("已选 1 行 × 3 列");
  await command(page, "删除行");
  await page.keyboard.press("Control+z");
  await expect(table(page)).toBeFocused();
  await expect(table(page).getByRole("status")).toHaveText("已选 1 行 × 3 列");
  const copy = () =>
    table(page).evaluate((el) => {
      const data = new DataTransfer();
      el.dispatchEvent(
        new ClipboardEvent("copy", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
      return data.getData("text/plain");
    });
  expect(await copy()).toBe("short\t\t");
  await page.keyboard.press("Control+Shift+z");
  await cell(page, 1, 0, "next-a");
  await page.keyboard.press("Control+z");
  await expect(table(page)).toBeFocused();
  await expect(table(page).getByRole("status")).toHaveText("已选 1 行 × 3 列");
  await page.keyboard.press("Control+y");
  await cell(page, 1, 0, "next-a");
  await page.keyboard.press("Control+z");
  await expect(table(page)).toBeFocused();
  expect(await copy()).toBe("short\t\t");
  await table(page).getByRole("button", { name: "清空所选单元格" }).click();
  await expect(table(page)).toBeFocused();
  expect(await copy()).toBe("\t\t");
  await page.keyboard.press("Control+z");
  await expect(table(page)).toBeFocused();
  expect(await copy()).toBe("short\t\t");
  expect(await source(page)).toBe(original);
});

test("an authored backward selection survives the first undo and its logical column survives repeated history", async ({
  page,
}) => {
  await start(page);
  await table(page).locator('td[data-row="2"][data-column="2"]').click();
  await input(page).evaluate((el) => {
    const field = el as HTMLTextAreaElement;
    field.setSelectionRange(1, 5, "backward");
    field.dispatchEvent(new Event("select", { bubbles: true }));
  });
  await command(page, "左移列");
  await page.keyboard.press("Control+z");
  await cell(page, 2, 2, "next-c");
  expect(
    await input(page).evaluate((el) => {
      const f = el as HTMLTextAreaElement;
      return [
        f.value.slice(f.selectionStart, f.selectionEnd),
        f.selectionDirection,
      ];
    }),
  ).toEqual(["ext-", "backward"]);
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("Control+Shift+z");
    await cell(page, 2, 1, "next-c");
    await page.keyboard.press("Control+z");
    await cell(page, 2, 2, "next-c");
  }
  await input(page).fill("第三列");
  expect(await source(page)).toBe(original.replace("next-c", "第三列"));
});

test("composition suppresses undo until composition ends without moving the logical cell", async ({
  page,
}) => {
  await start(page);
  await command(page, "左移列");
  const handled = await input(page).evaluate((el) => {
    el.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    const event = new KeyboardEvent("keydown", {
      key: "z",
      ctrlKey: true,
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    el.dispatchEvent(event);
    el.dispatchEvent(
      new CompositionEvent("compositionend", { data: "", bubbles: true }),
    );
    return event.defaultPrevented;
  });
  expect(handled).toBe(false);
  await cell(page, 1, 1, "");
  await page.keyboard.press("Control+z");
  await cell(page, 1, 2, "");
  expect(await source(page)).toBe(original);
});
