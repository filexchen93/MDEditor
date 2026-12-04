import { expect, test, type Page } from "@playwright/test";

const nested =
  "前文\n\n> - ~~~js\n>   alpha();  \n>\n>   \tbeta();\n>   ~~~\n\n尾文";
const body = "alpha();  \n\n\tbeta();";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

async function start(page: Page, text: string, mode: "源码" | "混合") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  if (mode === "混合")
    await page.getByRole("radio", { name: mode, exact: true }).click();
}

async function putCaretAfter(page: Page, text: string) {
  await editor(page).locator(".cm-line").filter({ hasText: text }).click();
  await editor(page).press("End");
}

async function clipboardSelection(page: Page, kind: "copy" | "cut" = "copy") {
  return editor(page).evaluate((element, type) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent(type, {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
    return {
      plain: clipboardData.getData("text/plain"),
      html: clipboardData.getData("text/html"),
    };
  }, kind);
}

test("hybrid Select All expands from the nested code body to the document", async ({
  page,
}) => {
  await start(page, nested, "混合");
  await putCaretAfter(page, "beta();");
  await editor(page).press("ControlOrMeta+a");
  expect(await clipboardSelection(page)).toEqual({
    plain: body,
    html: `<pre><code>${body}</code></pre>`,
  });

  await editor(page).evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "a",
        code: "KeyA",
        ctrlKey: true,
        repeat: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect((await clipboardSelection(page)).plain).toBe(body);
  await editor(page).press("ControlOrMeta+a");
  expect((await clipboardSelection(page)).plain).toBe(nested);
});

test("source Select All targets the document and the context command targets the pointed block", async ({
  page,
}) => {
  const text = "开头\n\n    first()\n\n" + nested;
  await start(page, text, "源码");
  await putCaretAfter(page, "first()");
  await editor(page).press("ControlOrMeta+a");
  expect((await clipboardSelection(page)).plain).toBe(text);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page)
    .locator(".cm-line")
    .filter({ hasText: "beta();" })
    .click({ button: "right" });
  await page
    .getByRole("menu", { name: "代码块操作", exact: true })
    .getByRole("menuitem", { name: "选择代码正文", exact: true })
    .click();
  await expect(editor(page)).toBeFocused();
  expect((await clipboardSelection(page)).plain).toBe(body);
});

test("the command palette selects indented code in a quote", async ({
  page,
}) => {
  const text = "开头\n\n>     alpha\n>\n>       delta\n\n结尾";
  await start(page, text, "混合");
  await putCaretAfter(page, "delta");
  const palette = page.getByRole("dialog", { name: "命令面板", exact: true });
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await palette
    .getByRole("combobox", { name: "搜索命令" })
    .fill("选择代码正文");
  await palette
    .getByRole("option", { name: "编辑：选择代码正文", exact: true })
    .click();
  expect((await clipboardSelection(page)).plain).toBe("alpha\n\n  delta");

  await page.getByRole("button", { name: "命令", exact: true }).click();
  await palette.getByRole("combobox", { name: "搜索命令" }).fill("全选文档");
  await palette.getByRole("option", { name: /编辑：全选文档/u }).click();
  expect((await clipboardSelection(page)).plain).toBe(text);
});

test("cutting the selected code preserves both fences and supports undo", async ({
  page,
}) => {
  await start(page, nested, "混合");
  await putCaretAfter(page, "alpha();");
  await editor(page).press("ControlOrMeta+a");
  expect((await clipboardSelection(page, "cut")).plain).toBe(body);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    ["前文", "", "> - ~~~js", ">   ", ">   ~~~", "", "尾文"],
    { useInnerText: true },
  );
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+a");
  expect((await clipboardSelection(page)).plain).toBe(nested);
});

test("pasting over the selected code preserves the list and quote around the code", async ({
  page,
}) => {
  await start(page, nested, "混合");
  await putCaretAfter(page, "alpha();");
  await editor(page).press("ControlOrMeta+a");
  await editor(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "one();\n  two();");
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
  });
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  expect((await clipboardSelection(page)).plain).toBe(
    "前文\n\n> - ~~~js\n>   one();\n>     two();\n>   ~~~\n\n尾文",
  );
  await editor(page).press("ControlOrMeta+z");
  await editor(page).press("ControlOrMeta+a");
  expect((await clipboardSelection(page)).plain).toBe(nested);
});

test("Select All inside unclosed fenced code skips its opening fence", async ({
  page,
}) => {
  const text = "前文\n\n  ~~~js\n  alpha();\n   beta();";
  await start(page, text, "混合");
  await putCaretAfter(page, "beta();");
  await editor(page).press("ControlOrMeta+a");
  expect((await clipboardSelection(page)).plain).toBe("alpha();\n beta();");
  await editor(page).press("ControlOrMeta+a");
  expect((await clipboardSelection(page)).plain).toBe(text);
});
