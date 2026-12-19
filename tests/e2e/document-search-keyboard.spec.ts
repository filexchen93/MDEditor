import { expect, test, type Locator, type Page } from "@playwright/test";

const original = "old 中文 old\n\n尾段🙂";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const find = (page: Page) =>
  page.getByRole("textbox", { name: "查找", exact: true });
const replacement = (page: Page) =>
  page.getByRole("textbox", { name: "替换", exact: true });
const matchStatus = (page: Page) =>
  page.getByRole("region", { name: "文档查找替换" }).getByRole("status");
async function start(page: Page, mode = "源码", text = original) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return selectedMarkdown(page);
}
async function selected(input: Locator) {
  return input.evaluate((element: HTMLInputElement) =>
    element.value.slice(element.selectionStart ?? 0, element.selectionEnd ?? 0),
  );
}

async function selectedMarkdown(page: Page) {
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

const caseVariants = "old 中文 OLD\n\n尾段🙂";
const scopeOption = (page: Page) =>
  page.getByRole("checkbox", { name: "仅选区", exact: true });

for (const mode of ["源码", "混合", "双栏"]) {
  test(`scoped search navigation and replace all stay inside the selected paragraphs in ${mode}`, async ({
    page,
  }) => {
    const text = "old outside\n\nold first\nold second\n\nold outside";
    await start(page, "源码", text);
    await editor(page).press("ArrowDown");
    await editor(page).press("ArrowDown");
    await editor(page).press("Shift+ArrowDown");
    await editor(page).press("Shift+End");
    expect(await selectedMarkdown(page)).toBe("old first\nold second");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await editor(page).press("ControlOrMeta+h");
    await find(page).fill("old");
    await expect(matchStatus(page)).toHaveText("共 4 处");
    await scopeOption(page).check();
    await expect(scopeOption(page)).toBeChecked();
    await expect(matchStatus(page)).toHaveText("共 2 处");
    await find(page).press("Enter");
    await expect(matchStatus(page)).toHaveText("第 1 / 2 处");
    await find(page).press("Shift+Enter");
    await expect(matchStatus(page)).toHaveText("第 2 / 2 处");
    await replacement(page).fill("更长🙂");
    await page.getByRole("button", { name: "全部替换", exact: true }).click();
    await expect(matchStatus(page)).toHaveText("无匹配");
    expect(await source(page)).toBe(
      "old outside\n\n更长🙂 first\n更长🙂 second\n\nold outside",
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await expect(matchStatus(page)).toContainText("2 处");
    await scopeOption(page).uncheck();
    await expect(matchStatus(page)).toContainText("4 处");
  });
}

test("scoped search uses surrounding word boundaries and excludes insertions at the range end", async ({
  page,
}) => {
  await start(page, "源码", "foobar foobar");
  for (let i = 0; i < 3; i++) await editor(page).press("Shift+ArrowRight");
  await editor(page).press("ControlOrMeta+h");
  await scopeOption(page).check();
  await expect(matchStatus(page)).toContainText("1 处");
  await page.getByRole("checkbox", { name: "全字匹配" }).check();
  await expect(matchStatus(page)).toHaveText("无匹配");
  await page.getByRole("checkbox", { name: "全字匹配" }).uncheck();
  await page.getByRole("checkbox", { name: "正则表达式" }).check();
  await find(page).fill("(?=bar)");
  await expect(matchStatus(page)).toHaveText("无匹配");
  await replacement(page).fill("!");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  expect(await source(page)).toBe("foobar foobar");
});

test("deleting the scoped text does not widen replace all to the rest of the document", async ({
  page,
}) => {
  await start(page, "源码", "old\n\nold outside");
  await editor(page).press("Shift+End");
  await editor(page).press("ControlOrMeta+h");
  await scopeOption(page).check();
  await expect(matchStatus(page)).toHaveText("第 1 / 1 处");
  await editor(page).press("Delete");
  await expect(scopeOption(page)).toBeChecked();
  await expect(matchStatus(page)).toHaveText("无匹配");
  await replacement(page).fill("different");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  expect(await source(page)).toBe("\n\nold outside");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("old\n\nold outside");
  await expect(matchStatus(page)).toContainText("1 处");
});

test("scoped replace current changes only the selected match", async ({
  page,
}) => {
  await start(page, "源码", "old outside\n\nold\n\nold outside");
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("Shift+End");
  await editor(page).press("ControlOrMeta+h");
  await scopeOption(page).check();
  await expect(matchStatus(page)).toHaveText("第 1 / 1 处");
  await replacement(page).fill("较长🙂");
  await page.getByRole("button", { name: "替换当前", exact: true }).click();
  await expect(matchStatus(page)).toHaveText("无匹配");
  expect(await source(page)).toBe("old outside\n\n较长🙂\n\nold outside");
});

test("deleting across a scope boundary keeps remaining matches out of range", async ({
  page,
}) => {
  await start(page, "源码", "old outside\n\nprefix old\n\nold outside");
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("End");
  for (let i = 0; i < 3; i++) await editor(page).press("Shift+ArrowLeft");
  expect(await selectedMarkdown(page)).toBe("old");
  await editor(page).press("ControlOrMeta+h");
  await scopeOption(page).check();
  await expect(matchStatus(page)).toHaveText("第 1 / 1 处");
  await editor(page).press("End");
  await editor(page).press("Shift+Home");
  await editor(page).press("Delete");
  await expect(scopeOption(page)).toBeChecked();
  await expect(matchStatus(page)).toHaveText("无匹配");
  await replacement(page).fill("different");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  expect(await source(page)).toBe("old outside\n\n\n\nold outside");
});

test("search scope follows its tab across document changes and survives closing the panel", async ({
  page,
}) => {
  await start(page, "源码", "old\n\nold outside");
  await editor(page).press("Shift+End");
  await editor(page).press("ControlOrMeta+f");
  await scopeOption(page).check();
  await expect(matchStatus(page)).toHaveText("第 1 / 1 处");
  await find(page).press("Escape");
  await editor(page).press("F3");
  expect(await selectedMarkdown(page)).toBe("old");
  await editor(page).press("ControlOrMeta+f");
  await expect(scopeOption(page)).toBeChecked();
  await editor(page).press("ControlOrMeta+n");
  await editor(page).fill("old and old and old");
  await expect(scopeOption(page)).not.toBeChecked();
  await expect(matchStatus(page)).toHaveText("共 3 处");
  await page.getByRole("tab", { name: /未命名 1/ }).click();
  await expect(scopeOption(page)).toBeChecked();
  await expect(matchStatus(page)).toContainText("1 处");
});

test("scope cannot take a search highlight as a new editor selection", async ({
  page,
}) => {
  await start(page, "源码", "old outside");
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("old");
  await find(page).press("Enter");
  await scopeOption(page).click();
  await expect(scopeOption(page)).not.toBeChecked();
  await expect(page.locator(".document-notice")).toContainText(
    "请先在正文中选择",
  );
});

for (const mode of ["源码", "混合", "双栏"]) {
  test(`find and replace shortcuts switch controls without losing input in ${mode}`, async ({
    page,
  }) => {
    await start(page, mode);
    await editor(page).press("ControlOrMeta+f");
    await expect(find(page)).toBeFocused();
    await expect(replacement(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "全部替换" })).toBeHidden();
    await find(page).fill("old");
    await find(page).press("ControlOrMeta+h");
    await expect(replacement(page)).toBeFocused();
    await expect(find(page)).toHaveValue("old");
    await replacement(page).fill("新🙂");
    await replacement(page).press("ControlOrMeta+f");
    await expect(find(page)).toBeFocused();
    expect(await selected(find(page))).toBe("old");
    await expect(replacement(page)).toBeHidden();
    await find(page).press("ControlOrMeta+h");
    await expect(replacement(page)).toBeFocused();
    await expect(replacement(page)).toHaveValue("新🙂");
    await replacement(page).press("Escape");
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(original);
  });
}

test("toolbar find expands replacement only on request and reclaims space when collapsed", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 420, height: 640 });
  await start(page);
  await page.getByRole("button", { name: "查找 / 替换", exact: true }).click();
  await find(page).fill("old");
  await expect(matchStatus(page)).toHaveText("共 2 处");
  const panel = page.getByRole("region", { name: "文档查找替换" });
  const compact = (await panel.boundingBox())!.height;
  const expand = page.getByRole("button", { name: "显示替换", exact: true });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await page.screenshot({ path: info.outputPath("find-only.png") });
  await expand.click();
  await expect(replacement(page)).toBeFocused();
  await replacement(page).fill("新");
  const collapse = page.getByRole("button", { name: "收起替换", exact: true });
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  expect((await panel.boundingBox())!.height).toBeGreaterThan(compact);
  await page.screenshot({ path: info.outputPath("find-and-replace.png") });
  await expect(matchStatus(page)).toHaveText("共 2 处");
  await collapse.click();
  await expect(find(page)).toBeFocused();
  await expect(replacement(page)).toBeHidden();
  expect((await panel.boundingBox())!.height).toBe(compact);
  await find(page).press("Enter");
  await expect(matchStatus(page)).toHaveText("第 1 / 2 处");
  await expand.click();
  await expect(replacement(page)).toHaveValue("新");
});

test("document search reports the total and tracks the current match in both directions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 600 });
  await start(page, "源码", "one 🙂 one one");
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("one");
  await expect(matchStatus(page)).toHaveText("共 3 处");
  await find(page).press("Enter");
  await expect(matchStatus(page)).toHaveText("第 1 / 3 处");
  await find(page).press("Enter");
  await expect(matchStatus(page)).toHaveText("第 2 / 3 处");
  await find(page).press("Shift+Enter");
  await expect(matchStatus(page)).toHaveText("第 1 / 3 处");
  await find(page).press("Shift+Enter");
  await expect(matchStatus(page)).toHaveText("第 3 / 3 处");
  await expect(find(page)).toBeFocused();
  expect(
    await page.locator(".document-search").evaluate((el) => el.scrollWidth),
  ).toBeLessThanOrEqual(420);
});

test("document search count respects whole words, case and invalid regular expressions", async ({
  page,
}) => {
  await start(page, "源码", "fox FOX foxes fox");
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("fox");
  await expect(matchStatus(page)).toHaveText("共 4 处");
  await page.getByRole("checkbox", { name: "全字匹配" }).check();
  await expect(matchStatus(page)).toHaveText("共 3 处");
  await page.getByRole("checkbox", { name: "区分大小写" }).check();
  await expect(matchStatus(page)).toHaveText("共 2 处");
  await page.getByRole("checkbox", { name: "正则表达式" }).check();
  await find(page).fill("[");
  await expect(matchStatus(page)).toHaveText("正则表达式无效");
  await expect(find(page)).toHaveAttribute("aria-invalid", "true");
  await find(page).fill("fox[0-9]");
  await expect(matchStatus(page)).toHaveText("无匹配");
  await expect(find(page)).not.toHaveAttribute("aria-invalid");
  await find(page).clear();
  await expect(matchStatus(page)).toBeEmpty();
});

test("document search count refreshes after replacement and undo", async ({
  page,
}) => {
  await start(page, "混合", "one and one");
  await editor(page).press("ControlOrMeta+h");
  await find(page).fill("one");
  await expect(matchStatus(page)).toHaveText("共 2 处");
  await replacement(page).fill("two");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  await expect(matchStatus(page)).toHaveText("无匹配");
  await editor(page).press("ControlOrMeta+z");
  await expect(matchStatus(page)).toContainText("2 处");
  expect(await source(page)).toBe("one and one");
});

test("search batch tools replace full matches with $0 and keep escaped and numbered references", async ({
  page,
}, info) => {
  const text = "item1 then item2";
  await start(page, "源码", text);
  await editor(page).press("ControlOrMeta+h");
  const regex = page.getByRole("checkbox", { name: "正则表达式", exact: true });
  await regex.check();
  await find(page).fill("item(\\d)");
  await expect(matchStatus(page)).toHaveText("共 2 处");
  await page.screenshot({ path: info.outputPath("regex-replacement.png") });
  await replacement(page).fill("[$0/$1/$&/$$0/$$$0/$01]");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  expect(await source(page)).toBe(
    "[item1/1/item1/$0/$item1/1] then [item2/2/item2/$0/$item2/2]",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await expect(replacement(page)).toHaveAttribute("placeholder", "例如 [$0]");
  await regex.uncheck();
  await expect(replacement(page)).not.toHaveAttribute("placeholder");
  await find(page).fill("item1");
  await replacement(page).fill("$0");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  expect(await source(page)).toBe("$0 then item2");
});

test("search batch tools select all matches in the scope for one edit and one undo", async ({
  page,
}) => {
  const text = "old outside\n\nold first\nold second\n\nold outside";
  await start(page, "源码", text);
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("Shift+ArrowDown");
  await editor(page).press("Shift+End");
  expect(await selectedMarkdown(page)).toBe("old first\nold second");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("old");
  await scopeOption(page).check();
  await expect(matchStatus(page)).toHaveText("共 2 处");
  await page.getByRole("button", { name: "选中全部匹配", exact: true }).click();
  await expect(find(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("新");
  expect(await source(page)).toBe(
    "old outside\n\n新 first\n新 second\n\nold outside",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("search batch tools can be reached from the palette and handle more than a thousand matches", async ({
  page,
}) => {
  const text = "old ".repeat(1001) + "rare other rare";
  await start(page, "源码", text);
  const selectFromPalette = async () => {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "命令面板" });
    await palette
      .getByRole("combobox", { name: "搜索命令" })
      .fill("选中全部匹配");
    await palette
      .getByRole("option", { name: "选中全部匹配", exact: true })
      .click();
  };
  await selectFromPalette();
  await expect(find(page)).toBeFocused();
  await find(page).fill("old");
  await expect(matchStatus(page)).toHaveText("共 1,001 处");
  await page.getByRole("button", { name: "选中全部匹配", exact: true }).click();
  await expect(page.locator(".document-notice")).toContainText(
    "匹配项超过 1,000 处",
  );
  await expect(find(page)).toBeVisible();
  expect(await source(page)).toBe(text);
  await find(page).fill("rare");
  await expect(matchStatus(page)).toHaveText("共 2 处");
  await selectFromPalette();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.insertText("pick");
  expect(await source(page)).toBe(text.replaceAll("rare", "pick"));
});

test("document search counts multiline regex matches and updates when switching tabs", async ({
  page,
}) => {
  const original = "第一\n第二\n\n第一\n第二";
  await start(page, "源码", original);
  await editor(page).press("ControlOrMeta+f");
  await page.getByRole("checkbox", { name: "正则表达式" }).check();
  await find(page).fill("第一\\n第二");
  await expect(matchStatus(page)).toHaveText("共 2 处");
  await editor(page).press("ControlOrMeta+n");
  await expect(page.getByRole("tab", { name: /未命名 2/ })).toBeVisible();
  await editor(page).fill("第一\n第二");
  await editor(page).press("ControlOrMeta+Home");
  await expect(matchStatus(page)).toHaveText("共 1 处");
  await page.getByRole("tab", { name: /未命名 1/ }).click();
  await expect(matchStatus(page)).toHaveText("共 2 处");
});

test("document search labels a capped count and keeps navigation available", async ({
  page,
}) => {
  await start(page, "源码", "x".repeat(10_001));
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("x");
  await expect(matchStatus(page)).toHaveText("共 10,000+ 处");
  await find(page).press("Enter");
  await expect(matchStatus(page)).toHaveText("第 1 / 10,000+ 处");
});

test("document search cancels counting when a newer query arrives", async ({
  page,
}) => {
  let firstWorkerStarted = false;
  let release: () => void = () => undefined;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/document-search-worker(?:-[^/]+)?\.js/, async (route) => {
    if (firstWorkerStarted) await route.continue();
    else {
      firstWorkerStarted = true;
      await blocked;
      await route.abort().catch(() => undefined);
    }
  });
  try {
    await start(page, "源码", "one one one two");
    await editor(page).press("ControlOrMeta+f");
    await find(page).fill("one");
    await expect.poll(() => firstWorkerStarted).toBe(true);
    await find(page).fill("two");
    await expect(matchStatus(page)).toHaveText("共 1 处");
    await find(page).press("Enter");
    await expect(matchStatus(page)).toHaveText("第 1 / 1 处");
  } finally {
    release();
  }
});

test("document search still navigates when the counting worker cannot load", async ({
  page,
}) => {
  await page.route(/document-search-worker(?:-[^/]+)?\.js/, (route) =>
    route.abort(),
  );
  await start(page, "源码", "one two one");
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("one");
  await expect(matchStatus(page)).toHaveText("暂无法统计匹配数");
  await find(page).press("Enter");
  await expect.poll(() => selectedMarkdown(page)).toBe("one");
});

const selectedPhrase = "中文🙂";
for (const [mode, entry] of [
  ["源码", "shortcut"],
  ["混合", "toolbar"],
  ["双栏", "palette"],
]) {
  test(`find from the ${entry} starts with the selection in ${mode}`, async ({
    page,
  }) => {
    const text = `${selectedPhrase} 中间 ${selectedPhrase}`;
    await start(page, mode, text);
    const characters = Array.from(selectedPhrase).length;
    for (let index = 0; index < characters; index++)
      await editor(page).press("Shift+ArrowRight");
    if (entry === "shortcut") await editor(page).press("ControlOrMeta+f");
    else if (entry === "toolbar")
      await page
        .getByRole("button", { name: "查找 / 替换", exact: true })
        .click();
    else {
      await page.getByRole("button", { name: "命令", exact: true }).click();
      const palette = page.getByRole("dialog", { name: "命令面板" });
      await palette.getByRole("combobox", { name: "搜索命令" }).fill("查找");
      await palette
        .getByRole("option", { name: "查找 / 替换", exact: true })
        .click();
    }
    await expect(find(page)).toBeFocused();
    await expect(find(page)).toHaveValue(selectedPhrase);
    expect(await selected(find(page))).toBe(selectedPhrase);
    await find(page).press("Enter");
    await expect.poll(() => selectedMarkdown(page)).toBe(selectedPhrase);
    await find(page).press("Escape");
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(text);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("");
  });
}

test("replace seeds a literal selection with backslashes while keeping replacement escapes", async ({
  page,
}) => {
  const needle = "X[1]\\n🙂";
  const text = `${needle} and ${needle}\n\nX1🙂`;
  await start(page, "源码", text);
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("old");
  await page.getByRole("checkbox", { name: "正则表达式" }).check();
  await page.getByRole("checkbox", { name: "全字匹配" }).check();
  await find(page).press("Escape");
  const characters = Array.from(needle).length;
  for (let index = 0; index < characters; index++)
    await editor(page).press("Shift+ArrowRight");
  await editor(page).press("ControlOrMeta+h");
  await expect(replacement(page)).toBeFocused();
  await expect(find(page)).toHaveValue(needle);
  await expect(
    page.getByRole("checkbox", { name: "正则表达式" }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "全字匹配" }),
  ).not.toBeChecked();
  await replacement(page).fill("A\\tB");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  await expect.poll(() => source(page)).toBe("A\tB and A\tB\n\nX1🙂");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("reopening find keeps the regex when the editor still selects a previous match", async ({
  page,
}) => {
  await start(page, "源码", "one1 and one2");
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("one\\d");
  const regex = page.getByRole("checkbox", { name: "正则表达式" });
  await regex.check();
  await find(page).press("Enter");
  await expect.poll(() => selectedMarkdown(page)).toBe("one1");
  await find(page).press("Escape");
  await editor(page).press("ControlOrMeta+f");
  await expect(find(page)).toHaveValue("one\\d");
  await expect(regex).toBeChecked();
});

for (const [kind, text] of [
  ["multi-line", "multi\nline"],
  ["long", "a".repeat(1025)],
]) {
  test(`a ${kind} selection keeps the previous search query`, async ({
    page,
  }) => {
    await start(page, "源码", text);
    await editor(page).press("ControlOrMeta+f");
    await find(page).fill("保留");
    await find(page).press("Escape");
    await editor(page).press("ControlOrMeta+a");
    await editor(page).press("ControlOrMeta+f");
    await expect(find(page)).toHaveValue("保留");
  });
}

test("find uses the active preview cell's text selection", async ({ page }) => {
  await start(
    page,
    "混合",
    "| A | B |\n| --- | --- |\n| 中文🙂 | 相邻 |\n\n中文🙂",
  );
  await editor(page).press("ControlOrMeta+End");
  const table = page.getByRole("group", { name: "Markdown 表格" });
  await table.getByRole("cell", { name: selectedPhrase, exact: true }).click();
  const input = table.getByRole("textbox");
  await expect(input).toBeFocused();
  await input.press("End");
  await input.press("Shift+Home");
  await input.press("ControlOrMeta+f");
  await expect(find(page)).toHaveValue(selectedPhrase);
  await expect(find(page)).toBeFocused();
});

for (const mode of ["源码", "混合", "双栏"]) {
  test(`F3 repeats document search without reopening the panel in ${mode}`, async ({
    page,
  }) => {
    await start(page, mode, caseVariants);
    await editor(page).press("F3");
    await expect(find(page)).toBeFocused();
    await find(page).fill("old");
    await find(page).press("F3");
    await expect(find(page)).toBeFocused();
    await expect.poll(() => selectedMarkdown(page)).toBe("old");
    await find(page).press("Shift+F3");
    await expect.poll(() => selectedMarkdown(page)).toBe("OLD");
    await find(page).press("Escape");

    await editor(page).press("F3");
    await expect(find(page)).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => selectedMarkdown(page)).toBe("old");
    await editor(page).press("Shift+F3");
    await expect.poll(() => selectedMarkdown(page)).toBe("OLD");
    expect(await source(page)).toBe(caseVariants);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("");
  });
}

test("the search commands expose F3 bindings and reuse the case filter", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "Win32" });
  });
  await start(page, "源码", "OLD 中文 Old 随后 old 再次 old");
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("old");
  const next = page.getByRole("button", { name: "下一个", exact: true });
  await expect(next).toHaveAttribute("aria-keyshortcuts", "F3 Control+G");
  await page.getByRole("checkbox", { name: "区分大小写" }).check();
  await find(page).press("Escape");

  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  const query = palette.getByRole("combobox", { name: "搜索命令" });
  await query.fill("F3");
  await query.press("F3");
  await expect(query).toBeFocused();
  expect(await selectedMarkdown(page)).toBe("");
  await palette.getByRole("option", { name: /查找下一个/ }).click();
  await expect(find(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => selectedMarkdown(page)).toBe("old");
});

test("F3 uses the last query in a new tab while the search panel is closed", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "Win32" });
  });
  await start(page, "源码", caseVariants);
  await editor(page).press("ControlOrMeta+f");
  await find(page).fill("old");
  await find(page).press("Escape");
  await editor(page).press("ControlOrMeta+n");
  await editor(page).fill("第二篇 OLD 和 old");
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("F3");
  await expect(find(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => selectedMarkdown(page)).toBe("OLD");
  await editor(page).press("Control+g");
  await expect.poll(() => selectedMarkdown(page)).toBe("old");
  expect(await source(page)).toBe("第二篇 OLD 和 old");
});

test("macOS next and previous search honors Command G and ignores composing keys", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
  });
  await start(page, "源码", caseVariants);
  await editor(page).press("Meta+g");
  await expect(find(page)).toBeFocused();
  await find(page).fill("old");
  await expect(
    page.getByRole("button", { name: "下一个", exact: true }),
  ).toHaveAttribute("aria-keyshortcuts", "Meta+G F3");
  await find(page).press("Meta+g");
  await expect.poll(() => selectedMarkdown(page)).toBe("old");
  await find(page).press("Meta+Shift+g");
  await expect.poll(() => selectedMarkdown(page)).toBe("OLD");
  await expect(find(page)).toBeFocused();
  await find(page).press("Escape");
  await editor(page).press("Meta+g");
  await expect.poll(() => selectedMarkdown(page)).toBe("old");
  for (const event of [
    { key: "G", metaKey: true, shiftKey: true, isComposing: true },
    { key: "F3", shiftKey: true, keyCode: 229 },
  ]) {
    const prevented = await editor(page).evaluate((element, event) => {
      const keydown = new KeyboardEvent("keydown", {
        ...event,
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(keydown);
      return keydown.defaultPrevented;
    }, event);
    expect(prevented).toBe(false);
    expect(await selectedMarkdown(page)).toBe("old");
  }
  await editor(page).press("Meta+Shift+g");
  await expect.poll(() => selectedMarkdown(page)).toBe("OLD");
  await expect(find(page)).toHaveCount(0);
});

for (const mode of ["源码", "混合", "双栏"]) {
  test(`find reentry selects the retained query without editing source in ${mode}`, async ({
    page,
  }) => {
    await start(page, mode);
    await editor(page).press("ControlOrMeta+f");
    await find(page).fill("old");
    await editor(page).focus();
    await editor(page).press("ControlOrMeta+f");
    await expect(find(page)).toBeFocused();
    expect(await selected(find(page))).toBe("old");
    await page.keyboard.insertText("中文");
    await expect(find(page)).toHaveValue("中文");
    await find(page).press("Escape");
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(original);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe("");
  });
  test(`replace shortcut and Enter perform one undoable replacement in ${mode}`, async ({
    page,
  }) => {
    await start(page, mode);
    await editor(page).press("ControlOrMeta+h");
    await expect(replacement(page)).toBeFocused();
    await find(page).fill("old");
    await find(page).press("Enter");
    await find(page).press("ControlOrMeta+h");
    await expect(replacement(page)).toBeFocused();
    await replacement(page).fill("新🙂");
    await replacement(page).press("Enter");
    await expect(replacement(page)).toBeFocused();
    await replacement(page).press("Escape");
    await expect(editor(page)).toBeFocused();
    expect(await source(page)).toBe(original.replace("old", "新🙂"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(original);
    await editor(page).press("ControlOrMeta+Shift+z");
    expect(await source(page)).toBe(original.replace("old", "新🙂"));
  });
}
test("command palette opens and refocuses the replacement field with retained values", async ({
  page,
}) => {
  await start(page);
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "命令面板" });
    await palette.getByRole("combobox", { name: "搜索命令" }).fill("替换文本");
    await palette
      .getByRole("option", { name: "替换文本", exact: true })
      .click();
    await expect(replacement(page)).toBeFocused();
    if (!attempt) {
      await find(page).fill("old");
      await replacement(page).fill("新");
    }
  }
  await expect(find(page)).toHaveValue("old");
  await expect(replacement(page)).toHaveValue("新");
  await replacement(page).press("ControlOrMeta+f");
  await expect(find(page)).toBeFocused();
  expect(await selected(find(page))).toBe("old");
  expect(await source(page)).toBe(original);
});
test("closing from search options returns to the editor and preserves the next query", async ({
  page,
}) => {
  await start(page);
  await page.getByRole("button", { name: "查找 / 替换", exact: true }).click();
  await find(page).fill("old");
  const option = page.getByRole("checkbox", { name: "区分大小写" });
  await option.check();
  await option.press("Escape");
  await expect(page.getByRole("region", { name: "文档查找替换" })).toHaveCount(
    0,
  );
  await expect(editor(page)).toBeFocused();
  await editor(page).press("ControlOrMeta+f");
  await expect(find(page)).toHaveValue("old");
  await expect(option).toBeChecked();
  expect(await selected(find(page))).toBe("old");
  expect(await source(page)).toBe(original);
});
for (const state of [
  { name: "composition", isComposing: true, keyCode: 0 },
  { name: "boundary229", isComposing: false, keyCode: 229 },
]) {
  for (const key of ["Enter", "Escape"])
    test(`replace ${key} ${state.name} defers action until ordinary input`, async ({
      page,
    }) => {
      await start(page);
      await page
        .getByRole("button", { name: "查找 / 替换", exact: true })
        .click();
      await find(page).fill("old");
      await find(page).press("Enter");
      await page.getByRole("button", { name: "显示替换", exact: true }).click();
      await replacement(page).fill("新🙂");
      const prevented = await replacement(page).evaluate(
        (element, event) => {
          const keydown = new KeyboardEvent("keydown", {
            ...event,
            bubbles: true,
            cancelable: true,
          });
          element.dispatchEvent(keydown);
          return keydown.defaultPrevented;
        },
        { key, isComposing: state.isComposing, keyCode: state.keyCode },
      );
      expect(prevented).toBe(false);
      await expect(replacement(page)).toBeFocused();
      await expect(replacement(page)).toHaveValue("新🙂");
      await expect(editor(page)).toContainText("old 中文 old");
      await replacement(page).press("Enter");
      await replacement(page).press("Escape");
      await expect(editor(page)).toBeFocused();
      expect(await source(page)).toBe(original.replace("old", "新🙂"));
    });
  for (const key of ["f", "h"])
    test(`search shortcut ${key} ${state.name} leaves composing editor untouched`, async ({
      page,
    }) => {
      await start(page);
      await editor(page).focus();
      const prevented = await editor(page).evaluate(
        (element, event) => {
          const keydown = new KeyboardEvent("keydown", {
            ...event,
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          });
          element.dispatchEvent(keydown);
          return keydown.defaultPrevented;
        },
        { key, isComposing: state.isComposing, keyCode: state.keyCode },
      );
      expect(prevented).toBe(false);
      await expect(find(page)).toHaveCount(0);
      await expect(editor(page)).toBeFocused();
      expect(await source(page)).toBe(original);
    });
}
for (const key of ["f", "h"])
  test(`search shortcut ${key} does not take focus from a writing dialog`, async ({
    page,
  }) => {
    await start(page);
    await editor(page).press("ControlOrMeta+k");
    const dialog = page
      .getByRole("dialog")
      .filter({ has: page.getByRole("textbox", { name: "链接地址" }) });
    const input = dialog.getByRole("textbox", { name: "链接地址" });
    await input.focus();
    await input.press(`ControlOrMeta+${key}`);
    await expect(dialog).toBeVisible();
    await expect(input).toBeFocused();
    await expect(find(page)).toHaveCount(0);
  });
