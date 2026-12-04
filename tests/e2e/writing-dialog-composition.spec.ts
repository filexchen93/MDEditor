import { expect, test, type Locator, type Page } from "@playwright/test";

const prose = "前文 中文 后文\n\n尾段";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const cases = [
  {
    name: "link",
    command: "格式：链接",
    dialog: "插入链接",
    field: "链接文字",
    value: "资料中文",
    submit: "插入链接",
    fragment: "[资料中文]",
    original: prose,
  },
  {
    name: "footnote",
    command: "格式：脚注",
    dialog: "插入脚注",
    field: "脚注内容",
    value: "脚注中文🙂",
    submit: "插入脚注",
    fragment: "[^1]: 脚注中文🙂",
    original: prose,
  },
  {
    name: "information",
    command: "格式：文档信息",
    dialog: "文档信息",
    field: "文档副标题",
    value: "项目中文🙂",
    submit: "保存文档信息",
    fragment: 'subtitle: "项目中文🙂"',
    original: prose,
  },
  {
    name: "table",
    command: "格式：表格",
    dialog: "插入表格",
    field: "表格列数",
    value: "4",
    submit: "插入表格",
    fragment: "| 列 1 | 列 2 | 列 3 | 列 4 |",
    original: prose,
  },
  {
    name: "resize",
    command: "表格：调整行列尺寸",
    dialog: "调整表格尺寸",
    field: "调整表格列数",
    value: "3",
    submit: "调整表格",
    fragment: "| 中文 | 列二 |  |",
    original: "| 中文 | 列二 |\n| --- | --- |\n| 甲 | 乙 |\n\n尾段",
  },
  {
    name: "code",
    command: "代码块：设置语言",
    dialog: "设置代码块语言",
    field: "代码语言和附加信息",
    value: 'typescript title="中文"',
    submit: "应用语言",
    fragment: '```typescript title="中文"',
    original: "```javascript\n中文代码\n```\n\n尾段",
  },
] as const;
type Scenario = (typeof cases)[number];
type Signal = "lifecycle" | "composing-key" | "boundary229";

async function start(page: Page, scenario: Scenario, mode: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(scenario.original);
  await editor(page).press("ControlOrMeta+Home");
  for (let n = 0; n < scenario.original.indexOf("中文"); n++)
    await editor(page).press("ArrowRight");
  await editor(page).press("Shift+ArrowRight");
  await editor(page).press("Shift+ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const search = page.getByRole("combobox", { name: "搜索命令" });
  await search.fill(scenario.command);
  const command = page.getByRole("option", {
    name: scenario.command,
    exact: true,
  });
  await expect(command).toBeEnabled();
  await command.click();
  const dialog = page.getByRole("dialog", {
    name: scenario.dialog,
    exact: true,
  });
  await expect(dialog).toBeVisible();
  const field = dialog.getByLabel(scenario.field, { exact: true });
  await field.fill(scenario.value);
  if (scenario.name === "link")
    await dialog
      .getByLabel("链接地址", { exact: true })
      .fill("https://example.com/中文");
  await field.focus();
  return { dialog, field };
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

async function pendingAction(
  field: Locator,
  signal: Signal,
  action: "submit" | "cancel",
) {
  return field.evaluate(
    (element, scenario) => {
      const dialog = element.closest("dialog")!;
      let keyPrevented: boolean | null = null;
      if (scenario.signal === "lifecycle")
        element.dispatchEvent(
          new CompositionEvent("compositionstart", {
            bubbles: true,
            data: "中文",
          }),
        );
      else {
        const key = new KeyboardEvent("keydown", {
          key: scenario.action === "submit" ? "Enter" : "Escape",
          bubbles: true,
          cancelable: true,
          isComposing: scenario.signal === "composing-key",
          keyCode: scenario.signal === "boundary229" ? 229 : 0,
        });
        element.dispatchEvent(key);
        keyPrevented = key.defaultPrevented;
      }
      if (scenario.action === "submit")
        dialog.querySelector("form")!.requestSubmit();
      else dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
      return { keyPrevented };
    },
    { signal, action },
  );
}

for (const scenario of cases)
  for (const mode of ["源码", "混合"])
    for (const signal of mode === "源码"
      ? (["lifecycle", "composing-key", "boundary229"] as const)
      : (["lifecycle"] as const))
      for (const action of ["submit", "cancel"] as const)
        test(`writing IME ${scenario.name} ${signal} ${action} in ${mode} keeps draft and later ordinary action`, async ({
          page,
        }) => {
          const { dialog, field } = await start(page, scenario, mode);
          const event = await pendingAction(field, signal, action);
          // Synthetic key events have no native default action. The explicit
          // submit/cancel models the form handoff and does not claim system IME.
          expect(event.keyPrevented).toBe(
            signal === "lifecycle" ? null : false,
          );
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => resolve()),
              ),
          );
          expect(await dialog.count()).toBe(1);
          await expect(dialog).toBeVisible();
          await expect(field).toBeFocused();
          await expect(field).toHaveValue(scenario.value);
          await expect(dialog.getByRole("alert")).toBeEmpty();
          if (signal === "lifecycle")
            await field.evaluate((element) =>
              element.dispatchEvent(
                new CompositionEvent("compositionend", {
                  bubbles: true,
                  data: "中文",
                }),
              ),
            );
          if (action === "cancel") {
            await field.press("Escape");
            await expect(dialog).toHaveCount(0);
            await expect(editor(page)).toBeFocused();
            await page.keyboard.insertText("替");
            expect(await source(page)).toBe(
              scenario.original.replace("中文", "替"),
            );
          } else {
            if (
              scenario.name === "link" ||
              scenario.name === "code" ||
              scenario.name === "information"
            )
              await field.press("Enter");
            else
              await dialog
                .getByRole("button", { name: scenario.submit, exact: true })
                .click();
            await expect(dialog).toHaveCount(0);
            const changed = await source(page);
            expect(changed).toContain(scenario.fragment);
            expect(changed).not.toBe(scenario.original);
            expect(changed).toContain("尾段");
          }
          await editor(page).press("ControlOrMeta+z");
          expect(await source(page)).toBe(scenario.original);
        });

test("writing IME explicitly closing one composing dialog does not block the next dialog", async ({
  page,
}) => {
  const { dialog, field } = await start(page, cases[0], "源码");
  await field.evaluate((element) =>
    element.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    ),
  );
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("格式：脚注");
  await page.getByRole("option", { name: "格式：脚注", exact: true }).click();
  const next = page.getByRole("dialog", { name: "插入脚注", exact: true });
  const content = next.getByLabel("脚注内容");
  await content.fill("第一行");
  await content.press("End");
  await content.press("Enter");
  await page.keyboard.insertText("第二行");
  await expect(content).toHaveValue("第一行\n第二行");
  await next.getByRole("button", { name: "插入脚注", exact: true }).click();
  await expect(next).toHaveCount(0);
  expect(await source(page)).toContain("[^1]: 第一行\n    第二行");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(prose);
});
