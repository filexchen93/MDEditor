import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
async function source(page: Page) {
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const copy = line.cloneNode(true) as HTMLElement;
          copy
            .querySelectorAll(".cm-placeholder")
            .forEach((node) => node.remove());
          return copy.textContent ?? "";
        })
        .join("\n"),
    );
}
async function clearFromMenu(page: Page) {
  await toolbar(page).locator(".format-menu > summary").click();
  await toolbar(page)
    .getByRole("button", { name: "清除文字样式", exact: true })
    .click();
}

for (const mode of ["源码", "混合"])
  test(`clear styles keeps headings, links and one undo in ${mode}`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const original = '# ***中文😀***\n\n[~~`AB`~~](https://example.com "kept")';
    const expected = '# 中文😀\n\n[AB](https://example.com "kept")';
    await editor(page).fill(original);
    await editor(page).press("ControlOrMeta+a");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await clearFromMenu(page);
    await expect(editor(page)).toBeFocused();
    await expect(toolbar(page).locator(".format-menu")).not.toHaveAttribute(
      "open",
    );
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect.poll(() => source(page)).toBe(expected);
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe(original);
    await editor(page).press("ControlOrMeta+Shift+z");
    await expect.poll(() => source(page)).toBe(expected);
  });

test("clear shortcut keeps a reverse partial selection valid after undo/redo and replacement", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("***ABCD***");
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowLeft");
  await expect
    .poll(() =>
      editor(page).evaluate((element) => {
        const data = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
        return data.getData("text/plain");
      }),
    )
    .toBe("BC");
  await editor(page).press("ControlOrMeta+Backslash");
  await expect.poll(() => source(page)).toBe("***A***BC***D***");
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("***ABCD***");
  await editor(page).press("ControlOrMeta+Shift+z");
  await expect.poll(() => source(page)).toBe("***A***BC***D***");
  await page.keyboard.insertText("X");
  await expect.poll(() => source(page)).toBe("***A***X***D***");
});

test("clear at a styled caret affects only future typing and keeps old text", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const original = "~~***`ABCD`***~~";
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < original.indexOf("CD"); i++)
    await page.keyboard.press("ArrowRight");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await clearFromMenu(page);
  await page.keyboard.insertText("X");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect
    .poll(() =>
      preview.locator("p").evaluate((element) => {
        const copy = element.cloneNode(true) as HTMLElement;
        copy.querySelectorAll("button").forEach((button) => button.remove());
        return copy.textContent;
      }),
    )
    .toBe("ABXCD");
  await expect
    .poll(() =>
      preview.locator("p").evaluate((element) =>
        [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent)
          .join(""),
      ),
    )
    .toBe("X");
  await expect(preview.locator("code")).toHaveText(["AB", "CD"]);
});

test("clear is searchable in a narrow window and preserves the selected text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("***中文😀***");
  await editor(page).press("ControlOrMeta+a");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "命令面板" });
  await dialog.getByRole("combobox").fill("清除格式");
  await dialog
    .getByRole("option", { name: "格式：清除样式", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe("中文😀");
  await page.keyboard.insertText("继续");
  await expect.poll(() => source(page)).toBe("继续");
});

test("clear shortcut in a preview cell keeps its pipe and adjacent columns", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const original =
    "Before\n\n| H | N |\n| :--- | ---: |\n| ***`AB\\|CD`*** | kept |\n\nAfter";
  await editor(page).fill(original);
  await editor(page).press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.getByRole("cell", { name: /AB\|CD/u }).click();
  const input = page.locator(
    ".editor-document-host:not([hidden]) .cm-md-cell-input",
  );
  await input.press("ControlOrMeta+a");
  await input.press("ControlOrMeta+Backslash");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("AB\\|CD");
  await input.press("Escape");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => source(page))
    .toBe(original.replace("***`AB\\|CD`***", "AB\\|CD"));
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe(original);
});

test("clearing at an unstyled caret keeps Markdown marker pairing", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("AB");
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("ControlOrMeta+Backslash");
  await editor(page).press("*");
  await expect.poll(() => source(page)).toBe("AB**");
});
