import { expect, test, type Page } from "@playwright/test";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return editor(page).evaluate((el) => {
    const clipboardData = new DataTransfer();
    el.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
    return clipboardData.getData("text/plain");
  });
}
for (const mode of ["源码", "混合", "双栏"])
  for (const prefix of ["", "> "])
    test(`${mode} completes a selected nested task without its parent prefix=${JSON.stringify(prefix)}`, async ({
      page,
    }) => {
      const parent = prefix + "- [ ] 父任务",
        child = prefix + "  - [ ] 子任务";
      const original = parent + "\n" + child;
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(original);
      await editor(page).press("ControlOrMeta+Home");
      await editor(page).press("ArrowDown");
      await editor(page).press("Shift+End");
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await toolbar(page).locator(".format-menu > summary").click();
      await toolbar(page)
        .getByRole("button", { name: "标记任务完成", exact: true })
        .click();
      expect(await source(page)).toBe(
        parent + "\n" + child.replace("[ ]", "[x]"),
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
    });
for (const mode of ["源码", "混合", "双栏"])
  test(`${mode} marks selected tasks complete and incomplete with one undo`, async ({
    page,
  }) => {
    const original = "> - [ ] 中文🙂 **一**\n> - [X] 二\n> - 普通\n\n外部";
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill(original);
    await editor(page).press("ControlOrMeta+a");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const more = toolbar(page).locator(".format-menu > summary");
    await more.click();
    await toolbar(page)
      .getByRole("button", { name: "标记任务完成", exact: true })
      .click();
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(original.replace("[ ]", "[x]"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
    await more.click();
    await toolbar(page)
      .getByRole("button", { name: "标记任务未完成", exact: true })
      .click();
    expect(await source(page)).toBe(original.replace("[X]", "[ ]"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });

test("task status is unavailable on literal checkbox text", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("```\n- [ ] 代码\n```");
  await editor(page).press("ControlOrMeta+a");
  await toolbar(page).locator(".format-menu > summary").click();
  for (const name of ["标记任务完成", "标记任务未完成"])
    await expect(
      toolbar(page).getByRole("button", { name, exact: true }),
    ).toBeDisabled();
});

for (const mode of ["源码", "混合", "双栏"])
  test(`${mode} searches both task status actions and undoes them independently`, async ({
    page,
  }) => {
    const original = "> - [ ] 中文🙂 **一**\n> - [X] 二\n> - 普通";
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill(original);
    await editor(page).press("ControlOrMeta+a");
    async function command(label: string) {
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await page.getByRole("button", { name: "命令", exact: true }).click();
      const palette = page.getByRole("dialog", { name: "命令面板" });
      const input = palette.locator('input[aria-label="搜索命令"]');
      await input.fill(label);
      await expect(
        palette.getByRole("option", { name: `格式：${label}`, exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await input.press("Enter");
      await expect(palette).toHaveCount(0);
      await expect(editor(page)).toBeFocused();
    }
    await command("标记任务完成");
    const done = original.replace("[ ]", "[x]");
    expect(await source(page)).toBe(done);
    await command("标记任务未完成");
    expect(await source(page)).toBe(original.replace("[X]", "[ ]"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(done);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
  });
