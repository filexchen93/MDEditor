import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import ts from "typescript";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return copy(page);
}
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
async function start(page: Page, text: string, mode: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < text.indexOf("target") + 2; i++)
    await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await editor(page).focus();
}
async function invoke(page: Page, entry: string, label: string) {
  if (entry === "palette") {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill(label);
    const option = page.getByRole("option", {
      name: `编辑：${label}`,
      exact: true,
    });
    await expect(option).toBeVisible({ timeout: 3000 });
    await option.click();
  } else {
    await page.locator(".editor-toolbar .format-menu > summary").click();
    const button = page
      .getByRole("group", { name: "更多格式命令", exact: true })
      .getByRole("button", { name: label, exact: true });
    await expect(button).toBeVisible({ timeout: 3000 });
    await button.click();
  }
}
const examples = [
  [
    "plain",
    "Before\n\nfirst target line\nsecond line\n\nAfter",
    "Before\n\nAfter",
  ],
  ["heading", "Before\n\n## target **heading**\n\nAfter", "Before\n\nAfter"],
  [
    "styled body",
    "Before\n\nprefix **first target last** suffix\n\nAfter",
    "Before\n\nAfter",
  ],
  [
    "inline code body",
    "Before\n\nprefix `first target last` suffix\n\nAfter",
    "Before\n\nAfter",
  ],
  [
    "code",
    "Before\n\n```js\nconst target = 1;\n```\n\nAfter",
    "Before\n\nAfter",
  ],
  ["math", "Before\n\n$$\nx + target\n$$\n\nAfter", "Before\n\nAfter"],
  [
    "item",
    "Before\n\n- target item\n  - child\n- kept\n\nAfter",
    "Before\n\n- kept\n\nAfter",
  ],
  [
    "quote",
    "> Before\n>\n> target paragraph\n> continuation\n>\n> After",
    "> Before\n>\n> After",
  ],
] as const;
for (const mode of ["源码", "混合", "双栏"])
  for (const entry of ["palette", "toolbar"])
    for (const [kind, original, expected] of examples)
      test(`paragraph removal ${kind} via ${entry} in ${mode} keeps neighbors and independent undo`, async ({
        page,
      }) => {
        await start(page, original, mode);
        await invoke(page, entry, "删除段落/块");
        await expect(editor(page)).toBeFocused();
        const position = expected.indexOf(kind === "item" ? "kept" : "After");
        const typed =
          expected.slice(0, position) + "追加" + expected.slice(position);
        await page.keyboard.insertText("追加");
        expect(await source(page)).toBe(typed);
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(expected);
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(original);
        await editor(page).press("ControlOrMeta+Shift+z");
        expect(await source(page)).toBe(expected);
        await editor(page).press("ControlOrMeta+Shift+z");
        expect(await source(page)).toBe(typed);
      });
for (const mode of ["源码", "混合", "双栏"])
  for (const label of ["选择当前行", "选择样式范围", "删除当前单词"])
    test(`editing toolbar ${label} in ${mode} preserves the existing command`, async ({
      page,
    }) => {
      const original = "Before\n\nprefix **first target last** suffix\n\nAfter";
      await start(page, original, mode);
      await invoke(page, "toolbar", label);
      await expect(editor(page)).toBeFocused();
      if (label === "删除当前单词") {
        const next = await source(page);
        expect(next).not.toContain("target");
        await editor(page).press("ControlOrMeta+z");
      } else {
        const selected = await editor(page).evaluate((element) => {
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
        expect(selected).toBe(
          label === "选择当前行"
            ? "prefix **first target last** suffix\n"
            : "**first target last**",
        );
      }
      expect(await source(page)).toBe(original);
    });

for (const entry of ["palette", "toolbar"])
  for (const rectangle of [false, true])
    test(`paragraph removal table from ${rectangle ? "rectangle" : "cell"} via ${entry} removes only the table`, async ({
      page,
    }) => {
      const original =
        "Before\n\n| H | K |\n| --- | --- |\n| target | kept |\n\nAfter";
      await start(page, original, "源码");
      await editor(page).press("ControlOrMeta+End");
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      const table = page.getByRole("group", {
        name: "Markdown 表格",
        exact: true,
      });
      await table.locator('[data-row="1"][data-column="0"]').click();
      if (rectangle)
        await table
          .locator('[data-row="1"][data-column="1"]')
          .click({ modifiers: ["Shift"] });
      await invoke(page, entry, "删除段落/块");
      await expect(editor(page)).toBeFocused();
      expect(await source(page)).toBe("Before\n\nAfter");
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe("Before\n\nAfter");
    });

test("paragraph removal toolbar protects a composing editor", async ({
  page,
}) => {
  const original = "Before\n\ntarget paragraph\n\nAfter";
  await start(page, original, "混合");
  await editor(page).evaluate((element) => {
    element.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "" }),
    );
    document
      .querySelector<HTMLButtonElement>(
        '.editor-toolbar button[aria-label="删除段落/块"]',
      )!
      .click();
    element.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "" }),
    );
  });
  expect(await source(page)).toBe(original);
});

test("paragraph removal readonly entries are disabled while selection remains available", async ({
  page,
}) => {
  const original = "Before\n\ntarget paragraph\n\nAfter\r只读";
  const text = await readFile(
    new URL("./desktop.spec.ts", import.meta.url),
    "utf8",
  );
  const ast = ts.createSourceFile(
    "desktop.spec.ts",
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const declaration = ast.statements.find(
    (node) =>
      ts.isFunctionDeclaration(node) &&
      node.name?.text === "installNativeAdapterMock",
  );
  if (!declaration) throw Error("Missing existing workspace fixture");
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
  await install(page, { startupMarkdown: original });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await page.locator(".editor-toolbar .format-menu > summary").click();
  const operations = page.getByRole("region", {
    name: "编辑操作",
    exact: true,
  });
  await expect(
    operations.getByRole("button", { name: "删除段落/块", exact: true }),
  ).toBeDisabled();
  await expect(
    operations.getByRole("button", { name: "选择当前行", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("删除段落/块");
  await expect(
    page.getByRole("option", { name: "编辑：删除段落/块", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(await source(page)).toBe(original);
});

for (const later of ["complete", "mode-cycle"])
  test(`paragraph removal after unparsed paste respects ${later}`, async ({
    page,
  }) => {
    const original = "Paragraph plain text.\n\n".repeat(90000) + "target";
    await start(page, "seed target", "源码");
    await expect(
      page.locator('.editor-toolbar button[aria-label="删除段落/块"]'),
    ).toBeEnabled();
    await editor(page).press("ControlOrMeta+a");
    const beforeLater = await editor(page).evaluate(
      (element, { original, later }) => {
        const data = new DataTransfer();
        data.setData("text/plain", original);
        element.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
        const mode = (name: string) =>
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              'button[role="radio"]',
            ),
          ]
            .find((button) => button.textContent === name)!
            .click();
        mode("混合");
        const button = document.querySelector<HTMLButtonElement>(
          '.editor-toolbar button[aria-label="删除段落/块"]',
        )!;
        const disabled = button.disabled;
        button.click();
        const copied = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            clipboardData: copied,
            bubbles: true,
            cancelable: true,
          }),
        );
        if (later === "mode-cycle") {
          mode("源码");
          mode("混合");
        }
        return { copied: copied.getData("text/plain"), disabled };
      },
      { original, later },
    );
    expect(beforeLater).toEqual({ copied: "target", disabled: false });
    if (later === "complete") {
      await expect.poll(() => copy(page)).not.toContain("target");
      expect(await source(page)).toBe(original.slice(0, -7));
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
    } else {
      await page.waitForTimeout(1000);
      expect(await source(page)).toBe(original);
    }
  });
