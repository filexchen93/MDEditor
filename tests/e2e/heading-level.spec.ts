import { expect, test, type Page } from "@playwright/test";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const original =
  "## 甲🙂\n\n正文 **保留**\n\n> ### 乙\n\n- [ ] 任务\n\n```md\n## 字面\n```\n";
const promoted = original
  .replace("## 甲", "# 甲")
  .replace("> ### 乙", "> ## 乙");
const demoted = original
  .replace("## 甲", "### 甲")
  .replace("> ### 乙", "> #### 乙");
async function start(page: Page, text: string, mode = "源码", select = true) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  if (select) await editor(page).press("ControlOrMeta+a");
  else await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return (await editor(page).locator(".cm-line").allTextContents()).join("\n");
}
async function action(page: Page, entry: string, promote = true) {
  const label = promote ? "提升标题级别" : "降低标题级别";
  if (entry === "shortcut")
    await editor(page).press(promote ? "ControlOrMeta+=" : "ControlOrMeta+-");
  else if (entry === "menu") {
    await page.locator(".paragraph-menu > summary").click();
    await page
      .locator(".paragraph-menu")
      .getByRole("button", { name: label, exact: true })
      .click();
  } else {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const input = page.getByRole("combobox", { name: "搜索命令" });
    await input.fill(promote ? "标题升一级" : "标题降一级");
    await expect(
      page.getByRole("option", { name: "格式：" + label, exact: true }),
    ).toBeVisible();
    await input.press("Enter");
  }
  await expect(editor(page)).toBeFocused();
}
for (const mode of ["源码", "混合", "双栏"])
  for (const entry of ["menu", "shortcut", "palette"])
    test(`relative headings via ${entry} in ${mode} preserve prose, structure and history`, async ({
      page,
    }, info) => {
      await start(page, original, mode);
      await action(page, entry);
      expect(await source(page)).toBe(promoted);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
      await editor(page).press("ControlOrMeta+Shift+z");
      expect(await source(page)).toBe(promoted);
      await page.getByRole("radio", { name: mode, exact: true }).click();
      if (mode === "混合" && entry === "menu")
        await page.screenshot({
          path: info.outputPath("mixed-headings-promoted.png"),
        });
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await action(page, entry, false);
      expect(await source(page)).toBe(demoted);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(original);
    });
for (const [text, key] of [
  ["# 最大🙂", "="],
  ["###### 最小🙂", "-"],
  ["正文🙂", "="],
  ["```md\n## 字面\n```", "-"],
] as const)
  test(`relative ${key} no-op preserves boundary or non-heading ${JSON.stringify(text)}`, async ({
    page,
  }) => {
    await start(page, text);
    await editor(page).press("ControlOrMeta+" + key);
    expect(await source(page)).toBe(text);
    await editor(page).press("ControlOrMeta+z");
    await expect(editor(page).locator(".cm-placeholder")).toBeVisible();
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(text);
  });
for (const key of ["=", "-"])
  test(`macOS Meta ${key} routes relative heading without Control`, async ({
    page,
  }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }),
    );
    await start(page, "### 中文🙂");
    await editor(page).press("Meta+" + key);
    expect(await source(page)).toBe(key === "=" ? "## 中文🙂" : "#### 中文🙂");
  });
test("relative headings retain a reverse selection and later typed text has its own undo", async ({
  page,
}) => {
  await start(page, "> ### 中文🙂\n\n尾段", "混合", false);
  await editor(page).press("ControlOrMeta+End");
  await editor(page).press("ControlOrMeta+Shift+Home");
  await action(page, "menu");
  expect(await source(page)).toBe("> ## 中文🙂\n\n尾段");
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.insertText("续写🙂");
  expect(await source(page)).toBe("> ## 中文🙂\n\n尾段续写🙂");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("> ## 中文🙂\n\n尾段");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("> ### 中文🙂\n\n尾段");
});
test("relative headings are reachable in a narrow paragraph menu", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await start(page, "### 中文🙂", "混合");
  await page.locator(".paragraph-menu > summary").click();
  const button = page
    .locator(".paragraph-menu")
    .getByRole("button", { name: "提升标题级别", exact: true });
  await expect(button).toBeInViewport();
  await page.screenshot({
    path: info.outputPath("narrow-heading-actions.png"),
  });
  await button.click();
  expect(await source(page)).toBe("## 中文🙂");
});
test("relative heading shortcuts leave command-search input and shifted zoom chords alone", async ({
  page,
}) => {
  await start(page, "### 中文🙂");
  await editor(page).press("ControlOrMeta+Shift+=");
  expect(await source(page)).toBe("### 中文🙂");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const input = page.getByRole("combobox", { name: "搜索命令" });
  await input.fill("标题");
  await input.press("ControlOrMeta+=");
  await expect(input).toHaveValue("标题");
  await input.press("Escape");
  expect(await source(page)).toBe("### 中文🙂");
});

test("list demotion search skips an unavailable heading command and preserves list editing", async ({
  page,
}) => {
  await start(page, "- A\n- B", "源码", false);
  await editor(page).press("ControlOrMeta+End");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const input = page.getByRole("combobox", { name: "搜索命令" });
  await input.fill("降级");
  const heading = page.getByRole("option", {
    name: "格式：降低标题级别",
    exact: true,
  });
  await expect(heading).toBeDisabled();
  await expect(heading).toContainText("先选择可降低的标题");
  await expect(input).toHaveAttribute(
    "aria-activedescendant",
    (await page
      .getByRole("option", { name: "格式：增加缩进", exact: true })
      .getAttribute("id")) ?? "",
  );
  await input.press("Enter");
  expect(await source(page)).toBe("- A\n  - B");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("- A\n- B");
});
for (const [text, label, disabled] of [
  ["# H1", "提升标题级别", true],
  ["###### H6", "降低标题级别", true],
  ["> ##\t标题🙂", "提升标题级别", false],
  ["$$\n## 字面\n$$", "降低标题级别", true],
] as const)
  test(`paragraph menu eligibility ${JSON.stringify(text)} ${label}`, async ({
    page,
  }) => {
    await start(page, text);
    await page.locator(".paragraph-menu > summary").click();
    const button = page
      .locator(".paragraph-menu")
      .getByRole("button", { name: label, exact: true });
    if (disabled) await expect(button).toBeDisabled();
    else await expect(button).toBeEnabled();
  });

test("shared promotion search explains both unavailable actions without changing source", async ({
  page,
}) => {
  await start(page, "正文🙂");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  const input = palette.getByRole("combobox", { name: "搜索命令" });
  await input.fill("提升");
  const heading = palette.getByRole("option", {
    name: "格式：提升标题级别",
    exact: true,
  });
  const list = palette.getByRole("option", {
    name: "格式：减少缩进",
    exact: true,
  });
  await expect(palette.getByRole("option")).toHaveCount(2);
  await expect(heading).toBeDisabled();
  await expect(list).toBeDisabled();
  await expect(heading.locator("small")).toHaveText(
    "先选择可提升的标题（H2–H6）",
  );
  await expect(list.locator("small")).toHaveText("先将光标放入嵌套列表正文");
  await expect(palette.getByRole("status")).toHaveText(
    "匹配的命令当前均不可用，请查看各项说明",
  );
  await input.press("Enter");
  await expect(palette).toBeVisible();
  await expect(input).toBeFocused();
  await input.press("Escape");
  expect(await source(page)).toBe("正文🙂");
});

for (const key of ["=", "-"])
  test(`a ${key} shortcut immediately after paste uses current text before toolbar feedback commits`, async ({
    page,
  }) => {
    await start(page, "");
    await editor(page).focus();
    const command = key === "=" ? "promoteHeading" : "demoteHeading";
    await expect(
      page.locator(`[data-format-command="${command}"]`),
    ).toBeDisabled();
    const result = await editor(page).evaluate(
      (el, { key, command }) => {
        const transfer = new DataTransfer();
        transfer.setData("text/plain", "### 中文🙂");
        el.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: transfer,
            bubbles: true,
            cancelable: true,
          }),
        );
        const disabledAtKey = (
          document.querySelector(
            `[data-format-command="${command}"]`,
          ) as HTMLButtonElement
        ).disabled;
        const apple = /Mac|iPhone|iPad|iPod/u.test(navigator.platform);
        const event = new KeyboardEvent("keydown", {
          key,
          code: key === "=" ? "Equal" : "Minus",
          ctrlKey: !apple,
          metaKey: apple,
          bubbles: true,
          cancelable: true,
        });
        el.dispatchEvent(event);
        return { disabledAtKey, defaultPrevented: event.defaultPrevented };
      },
      { key, command },
    );
    expect(result).toEqual({ disabledAtKey: true, defaultPrevented: true });
    expect(await source(page)).toBe(key === "=" ? "## 中文🙂" : "#### 中文🙂");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("### 中文🙂");
    await editor(page).press("ControlOrMeta+z");
    await expect(editor(page).locator(".cm-placeholder")).toBeVisible();
  });
