import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import ts from "typescript";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const plain = "Before\n\nprefix target suffix\n\nAfter";
const styled = "Before\n\nprefix **first target last** suffix\n\nAfter";
async function copy(page: Page) {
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
async function source(page: Page, mac = false) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press(mac ? "Meta+a" : "Control+a");
  return copy(page);
}
async function start(
  page: Page,
  mode: string,
  text: string,
  mac = false,
  word = "target",
) {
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
  for (let i = 0; i < text.indexOf(word) + 2; i++)
    await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await editor(page).focus();
}
async function invoke(page: Page, entry: string, mac = false) {
  if (entry === "keyboard")
    await page.keyboard.press(mac ? "Meta+Shift+d" : "Control+Shift+d");
  else {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill("删除当前单词");
    await page
      .getByRole("option", { name: "编辑：删除当前单词", exact: true })
      .click();
  }
}
for (const mode of ["源码", "混合", "双栏"])
  for (const entry of ["keyboard", "palette"])
    for (const [kind, original] of [
      ["plain", plain],
      ["styled", styled],
    ])
      test(`word deletion ${kind} ${mode} via ${entry} retains source and independent undo`, async ({
        page,
      }) => {
        const afterDeletion =
          mode === "混合" && kind === "styled"
            ? original!.replace("**first target last**", "**first**  **last**")
            : original!.replace("target", "");
        const afterTyping =
          mode === "混合" && kind === "styled"
            ? original!.replace(
                "**first target last**",
                "**first** **next** **last**",
              )
            : original!.replace("target", "next");
        await start(page, mode, original!);
        await invoke(page, entry);
        await expect(editor(page)).toBeFocused();
        expect(await source(page)).toBe(afterDeletion);
        await editor(page).press("Control+z");
        expect(await source(page)).toBe(original);
        await editor(page).press("Control+Shift+z");
        // Redo restores the deletion caret, so a following edit stays local.
        await page.getByRole("radio", { name: mode, exact: true }).click();
        await editor(page).focus();
        await page.keyboard.insertText("next");
        expect(await source(page)).toBe(afterTyping);
        await editor(page).press("Control+z");
        expect(await source(page)).toBe(afterDeletion);
        await editor(page).press("Control+z");
        expect(await source(page)).toBe(original);
      });
for (const entry of ["keyboard", "palette"])
  test(`word deletion table via ${entry} retains cell and independent undo`, async ({
    page,
  }) => {
    const original =
      "Before\n\n| A | B |\n| --- | --- |\n| first target last | other |\n\nAfter";
    await start(page, "源码", original);
    await editor(page).press("Control+End");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const table = page.getByRole("group", { name: "Markdown 表格" });
    await table
      .getByRole("cell", { name: "first target last", exact: true })
      .click();
    const input = table.locator("textarea");
    await input.press("Home");
    for (let i = 0; i < 8; i++) await input.press("ArrowRight");
    await invoke(page, entry);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("first  last");
    await page.keyboard.insertText("next");
    expect(await source(page)).toBe(original.replace("target", "next"));
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(original.replace("target", ""));
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(original);
  });
for (const mac of [false, true])
  test(`word selection keeps existing next occurrence behavior mac=${mac}`, async ({
    page,
  }) => {
    const original = "Before\n\nprefix target suffix target end\n\nAfter";
    await start(page, "源码", original, mac);
    await editor(page).press(mac ? "Meta+d" : "Control+d");
    expect(await copy(page)).toBe("target");
    await editor(page).press(mac ? "Meta+d" : "Control+d");
    await page.keyboard.insertText("next");
    expect(await source(page, mac)).toBe(original.replaceAll("target", "next"));
  });

for (const mode of ["源码", "混合", "双栏"])
  test(`word deletion uses Command on mac in ${mode}`, async ({ page }) => {
    await start(page, mode, plain, true);
    await invoke(page, "keyboard", true);
    expect(await source(page, true)).toBe(plain.replace("target", ""));
    await editor(page).press("Meta+z");
    expect(await source(page, true)).toBe(plain);
  });
for (const kind of ["composing", "boundary229", "repeat"])
  test(`word deletion respects ${kind} event ownership`, async ({ page }) => {
    await start(page, "混合", plain);
    const prevented = await editor(page).evaluate((element, kind) => {
      const event = new KeyboardEvent("keydown", {
        key: "D",
        code: "KeyD",
        ctrlKey: true,
        shiftKey: true,
        isComposing: kind === "composing",
        keyCode: kind === "boundary229" ? 229 : 68,
        repeat: kind === "repeat",
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    }, kind);
    expect(prevented).toBe(kind === "repeat");
    expect(await source(page)).toBe(plain);
  });
test("word deletion protects the composition ending handoff", async ({
  page,
}) => {
  await start(page, "混合", plain);
  const prevented = await editor(page).evaluate(async (element) => {
    element.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "" }),
    );
    element.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "" }),
    );
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    const event = new KeyboardEvent("keydown", {
      key: "D",
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await page.waitForTimeout(100);
  expect(await source(page)).toBe(plain);
});
test("word deletion protects a composing table cell", async ({ page }) => {
  const original =
    "Before\n\n| A | B |\n| --- | --- |\n| target | other |\n\nAfter";
  await start(page, "源码", original);
  await editor(page).press("Control+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "target", exact: true }).click();
  const input = table.locator("textarea");
  const prevented = await input.evaluate((element) => {
    element.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "" }),
    );
    const event = new KeyboardEvent("keydown", {
      key: "D",
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    element.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "" }),
    );
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await expect(input).toHaveValue("target");
  expect(await source(page)).toBe(original);
});
async function readonlyWorkspace(page: Page, text: string) {
  const file = await readFile(
    new URL("./desktop.spec.ts", import.meta.url),
    "utf8",
  );
  const ast = ts.createSourceFile(
    "desktop.spec.ts",
    file,
    ts.ScriptTarget.Latest,
    true,
  );
  const declaration = ast.statements.find(
    (node) =>
      ts.isFunctionDeclaration(node) &&
      node.name?.text === "installNativeAdapterMock",
  );
  if (!declaration) throw Error("Missing existing native workspace fixture");
  const compiled = ts.transpileModule(declaration.getText(ast), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  }).outputText;
  const install = new Script(
    'const nativeMockStateKey = "mdeditor.e2e.native-mock.v1";\n' +
      compiled +
      "\ninstallNativeAdapterMock;",
  ).runInNewContext() as (
    page: Page,
    options: { startupMarkdown: string },
  ) => Promise<void>;
  await install(page, { startupMarkdown: text });
}
test("word deletion keeps readonly source and disables its palette entry", async ({
  page,
}) => {
  const original = plain + "\r只读";
  await readonlyWorkspace(page, original);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      value: "Win32",
    }),
  );
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await editor(page).focus();
  await page.keyboard.press("Control+Home");
  await invoke(page, "keyboard");
  expect(await source(page)).toBe(original);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("删除当前单词");
  await expect(
    page.getByRole("option", { name: "编辑：删除当前单词", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "命令面板" })).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await source(page)).toBe(original);
});
test("word deletion from focused toolbar returns to the original caret", async ({
  page,
}) => {
  await start(page, "混合", plain);
  await page.locator(".editor-toolbar button").first().focus();
  await invoke(page, "keyboard");
  await expect(editor(page)).toBeFocused();
  expect(await source(page)).toBe(plain.replace("target", ""));
});
test("word deletion respects an existing backward partial selection", async ({
  page,
}) => {
  await start(page, "混合", plain);
  await editor(page).press("ArrowRight");
  await editor(page).press("Shift+ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
  await invoke(page, "keyboard");
  expect(await source(page)).toBe(plain.replace("target", "tget"));
  await editor(page).press("Control+z");
  expect(await source(page)).toBe(plain);
});
test("word deletion uses the existing Chinese word boundary in the app", async ({
  page,
}) => {
  const original = "Before\n\nprefix 目标 suffix\n\nAfter";
  await start(page, "混合", original, false, "目标");
  await invoke(page, "keyboard");
  expect(await source(page)).toBe(original.replace("目标", ""));
  await editor(page).press("Control+z");
  expect(await source(page)).toBe(original);
});
for (const [from, to] of [
  ["源码", "混合"],
  ["混合", "源码"],
])
  test(`word deletion follows same-task mode ${from} to ${to}`, async ({
    page,
  }) => {
    await start(page, from!, styled);
    await page
      .getByRole("radio", { name: to!, exact: true })
      .evaluate((element) => {
        (element as HTMLElement).click();
        const target = document.querySelector<HTMLElement>(
          ".editor-document-host:not([hidden]) .cm-content",
        )!;
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "D",
            ctrlKey: true,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
    expect(await source(page)).toBe(
      to === "混合"
        ? styled.replace("**first target last**", "**first**  **last**")
        : styled.replace("target", ""),
    );
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(styled);
  });
for (const later of [
  "complete",
  "repeat",
  "input",
  "home",
  "search",
  "wheel",
  "mode",
  "mode-cycle",
  "layout-cycle",
])
  test(`word deletion after unparsed paste respects ${later}`, async ({
    page,
  }) => {
    const original = "Paragraph plain text.\n\n".repeat(90000) + "target";
    await start(page, "源码", "");
    const immediate = await editor(page).evaluate(
      (element, { original, later }) => {
        const paste = (value: string) => {
          const data = new DataTransfer();
          data.setData("text/plain", value);
          element.dispatchEvent(
            new ClipboardEvent("paste", {
              clipboardData: data,
              bubbles: true,
              cancelable: true,
            }),
          );
        };
        paste(original);
        [
          ...document.querySelectorAll<HTMLButtonElement>(
            'button[role="radio"]',
          ),
        ]
          .find((button) => button.textContent === "混合")!
          .click();
        const key = (
          key: string,
          ctrlKey = false,
          shiftKey = false,
          repeat = false,
        ) => {
          const event = new KeyboardEvent("keydown", {
            key,
            ctrlKey,
            shiftKey,
            repeat,
            bubbles: true,
            cancelable: true,
          });
          element.dispatchEvent(event);
          return event.defaultPrevented;
        };
        const prevented = key("D", true, true);
        const data = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
        const beforeLater = data.getData("text/plain");
        if (later === "repeat") key("D", true, true, true);
        if (later === "input") paste("X");
        if (later === "home") key("Home");
        if (later === "search") key("f", true);
        if (later === "wheel")
          element
            .closest(".cm-scroller")!
            .dispatchEvent(
              new WheelEvent("wheel", { deltaY: 100, bubbles: true }),
            );
        if (later === "mode" || later === "mode-cycle")
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              'button[role="radio"]',
            ),
          ]
            .find((button) => button.textContent === "源码")!
            .click();
        if (later === "layout-cycle")
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              'button[role="radio"]',
            ),
          ]
            .find((button) => button.textContent === "双栏")!
            .click();
        if (later === "mode-cycle" || later === "layout-cycle")
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              'button[role="radio"]',
            ),
          ]
            .find((button) => button.textContent === "混合")!
            .click();
        return { prevented, beforeLater };
      },
      { original, later },
    );
    expect(immediate).toEqual({ prevented: true, beforeLater: "target" });
    if (later === "complete" || later === "repeat") {
      await expect.poll(() => copy(page)).not.toContain("target");
      expect(await source(page)).toBe(original.slice(0, -6));
      await editor(page).press("Control+z");
      expect(await source(page)).toBe(original);
    } else {
      await page.waitForTimeout(1000);
      if (["mode", "mode-cycle", "layout-cycle"].includes(later)) {
        await expect(
          page.getByRole("radio", {
            name: later === "mode" ? "源码" : "混合",
            exact: true,
          }),
        ).toHaveAttribute("aria-checked", "true");
        expect(
          await editor(page).evaluate((element) =>
            element.closest(".cm-editor")!.classList.contains("cm-md-hybrid"),
          ),
        ).toBe(later !== "mode");
      }
      if (later === "search") {
        await expect(
          page.getByRole("textbox", { name: "查找", exact: true }),
        ).toBeFocused();
        await page
          .getByRole("textbox", { name: "查找", exact: true })
          .press("Escape");
      }
      expect(await source(page)).toBe(
        later === "input" ? original + "X" : original,
      );
    }
  });
test("word deletion leaves command-search input owned by the dialog", async ({
  page,
}) => {
  await start(page, "混合", plain);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const input = page.getByRole("combobox", { name: "搜索命令" });
  await input.fill("draft");
  const prevented = await input.evaluate((element) => {
    const event = new KeyboardEvent("keydown", {
      key: "D",
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await expect(input).toHaveValue("draft");
  await expect(input).toBeFocused();
  await input.press("Escape");
  expect(await source(page)).toBe(plain);
});
test("word deletion protects a rectangular table row selection", async ({
  page,
}) => {
  const original =
    "Before\n\n| A | B |\n| --- | --- |\n| target | other |\n\nAfter";
  await start(page, "源码", original);
  await editor(page).press("Control+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: "target", exact: true }).click();
  await page.keyboard.press("Control+l");
  await expect(table.getByRole("status")).toHaveText("已选 1 行 × 2 列");
  await invoke(page, "keyboard");
  await expect(table.getByRole("status")).toHaveText("已选 1 行 × 2 列");
  expect(await source(page)).toBe(original);
});
