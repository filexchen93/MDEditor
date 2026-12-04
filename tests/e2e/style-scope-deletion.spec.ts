import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

async function start(
  page: Page,
  content: string,
  before: string,
  mode: string,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(content);
  await editor(page).press("ControlOrMeta+Home");
  const offset = Array.from(before).length;
  for (let index = 0; index < offset; index++)
    await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}

async function invoke(page: Page, entry: "toolbar" | "palette") {
  if (entry === "toolbar") {
    await page.getByText("更多格式", { exact: true }).click();
    const button = page.getByRole("button", {
      name: "删除样式范围",
      exact: true,
    });
    await expect(button).toBeVisible();
    await button.click();
  } else {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill("删除样式范围");
    const option = page.getByRole("option", {
      name: "编辑：删除样式范围",
      exact: true,
    });
    await expect(option).toBeVisible();
    await option.click();
  }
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

for (const mode of ["源码", "混合", "双栏"])
  for (const entry of ["toolbar", "palette"] as const)
    test(`deleting a styled scope in ${mode} via ${entry} preserves surrounding prose and undo`, async ({
      page,
    }) => {
      const text = "before *left **中文🙂** right* after";
      await start(page, text, "before *left **中", mode);
      await invoke(page, entry);
      await expect(editor(page)).toBeFocused();
      expect(await source(page)).toBe("before *left  right* after");
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe("before *left  right* after");
    });

test("a plain selection survives the style deletion command", async ({
  page,
}) => {
  const text = "plain **style** remains";
  await start(page, text, "", "源码");
  await editor(page).press("Shift+ArrowRight");
  await invoke(page, "toolbar");
  await expect(page.locator(".document-notice")).toContainText("行内样式");
  await page.keyboard.insertText("P");
  expect(await source(page)).toBe("Plain **style** remains");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("deleting an inline link in a table cell retains the GFM row", async ({
  page,
}) => {
  const header = "| a | b |\n| --- | --- |\n";
  const text = header + "| [link](file.md) tail | next |";
  await start(page, text, header + "| [li", "源码");
  await invoke(page, "palette");
  expect(await source(page)).toBe(header + "|  tail | next |");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("bracketed text without a link definition survives the command", async ({
  page,
}) => {
  const text = "before [literal][missing] after";
  await start(page, text, "before [lit", "混合");
  await invoke(page, "palette");
  await expect(page.locator(".document-notice")).toContainText("行内样式");
  expect(await source(page)).toBe(text);
});
