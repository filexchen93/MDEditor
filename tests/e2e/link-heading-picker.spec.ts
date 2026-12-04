import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const source = async (page: Page) =>
  (await editor(page).locator(".cm-line").allTextContents()).join("\n");

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
}

async function openPicker(page: Page) {
  await editor(page).press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "插入链接", exact: true });
  await dialog
    .getByRole("button", { name: "选择文内标题" })
    .click({ timeout: 5000 });
  return {
    dialog,
    filter: dialog.getByRole("searchbox", { name: "筛选文内标题" }),
    address: dialog.getByRole("textbox", { name: "链接地址" }),
    label: dialog.getByRole("textbox", { name: "链接文字" }),
  };
}

test("creating a link offers the clipboard URL without changing an existing destination", async ({
  page,
}, info) => {
  const url = "https://example.com/a(b)?x=1&y=2";
  await page.context().grantPermissions(["clipboard-read"]);
  await page.addInitScript((address) => {
    let reads = 0;
    Object.defineProperty(navigator, "clipboard", {
      value: {
        readText: () => {
          document.documentElement.dataset.linkClipboardReads = String(++reads);
          return Promise.resolve(address);
        },
      },
    });
  }, url);
  await start(page, "**参考**");
  await editor(page).press("Shift+End");
  await editor(page).press("ControlOrMeta+k");
  const insert = page.getByRole("dialog", { name: "插入链接", exact: true });
  const address = insert.getByRole("textbox", { name: "链接地址" });
  await expect(address).toHaveValue(url);
  await expect(address).toBeFocused();
  expect(
    await address.evaluate((input: HTMLInputElement) => [
      input.selectionStart,
      input.selectionEnd,
    ]),
  ).toEqual([0, url.length]);
  await page.screenshot({
    path: info.outputPath("clipboard-link-address.png"),
  });
  await address.press("Enter");
  await expect(insert).toBeHidden();
  const linked = "[**参考**](<https://example.com/a(b)?x=1&amp;y=2>)";
  expect(await source(page)).toBe(linked);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("ControlOrMeta+k");
  const edit = page.getByRole("dialog", { name: "编辑链接", exact: true });
  await expect(edit.getByRole("textbox", { name: "链接地址" })).toHaveValue(
    url,
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-link-clipboard-reads",
    "1",
  );
  await edit.getByRole("button", { name: "取消", exact: true }).click();
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("**参考**");
});

test("a delayed clipboard address leaves manual address changes intact", async ({
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read"]);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        readText: () =>
          new Promise<string>((resolve) => {
            document.documentElement.dataset.linkClipboardPending = "true";
            document.addEventListener(
              "resolve-test-clipboard",
              () => resolve("https://example.com/clipboard"),
              { once: true },
            );
          }),
      },
    });
  });
  await start(page, "参考");
  await editor(page).press("Shift+End");
  await editor(page).press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "插入链接", exact: true });
  const address = dialog.getByRole("textbox", { name: "链接地址" });
  await expect(page.locator("html")).toHaveAttribute(
    "data-link-clipboard-pending",
    "true",
  );
  await address.fill("https://example.com/manual");
  await address.clear();
  await page.evaluate(() => {
    document.dispatchEvent(new Event("resolve-test-clipboard"));
    return new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await expect(address).toHaveValue("");
  await address.fill("https://example.com/manual");
  await address.press("Enter");
  await expect(dialog).toBeHidden();
  expect(await source(page)).toBe("[参考](https://example.com/manual)");
});

test("the link dialog resolves duplicate headings and preserves formatted link text and undo", async ({
  page,
}) => {
  const text =
    "**详述**\n\n# 同名\n\n# 说明\n\n## **同名**\n\n## 同名-2\n\n收尾";
  await start(page, text);
  await editor(page).press("Shift+End");
  const { dialog, filter, address, label } = await openPicker(page);
  await expect(filter).toBeFocused();
  await filter.fill("同名");
  const first = dialog.getByRole("button", {
    name: "同名 第 3 行",
    exact: true,
  });
  const duplicate = dialog.getByRole("button", {
    name: "同名 第 7 行",
    exact: true,
  });
  await expect(first).toBeVisible();
  await filter.press("ArrowDown");
  await expect(first).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(duplicate).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(address).toBeFocused();
  await expect(address).toHaveValue("#md-heading-同名-3");
  await expect(label).toHaveValue("详述");
  await address.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toBeFocused();
  const changed = text.replace("**详述**", "[**详述**](#md-heading-同名-3)");
  expect(await source(page)).toBe(changed);

  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await preview.getByRole("link", { name: "详述", exact: true }).click();
  await expect(
    preview.getByRole("heading", { name: "同名", exact: true, level: 2 }),
  ).toBeFocused();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("the narrow link dialog searches beyond the first headings and uses the full Setext label", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 670 });
  const front = "# 前文章节\n\n".repeat(64);
  const text = "正文\n\n" + front + "甲 & \\[乙\\]\n第二行\n---";
  await start(page, text);
  const { dialog, filter, address, label } = await openPicker(page);
  await expect(dialog.getByRole("status")).toHaveText(/显示前 60 个匹配/);
  await filter.fill("前文章节");
  const laterDuplicate = dialog.getByRole("button", {
    name: "前文章节 第 123 行",
    exact: true,
  });
  await expect(laterDuplicate).toHaveCount(0);
  await dialog.getByRole("button", { name: "显示更多标题" }).click();
  await expect(laterDuplicate).toBeFocused();
  await filter.fill("第二行");
  const target = dialog.getByRole("button", { name: /^甲 & \[乙\] 第二行 第/ });
  await expect(target).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("heading-picker.png") });
  await filter.press("Enter");
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(label).toHaveValue("甲 & [乙] 第二行");
  await expect(address).toHaveValue("#md-heading-甲-乙-第二行");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toBeFocused();
  await editor(page).press("ControlOrMeta+k");
  await expect(address).toHaveValue("");
});

test("compact link dialog actions stay visible while browsing and correcting an address", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 520 });
  const text =
    "参考\n\n" +
    Array.from({ length: 65 }, (_, index) => `# 章节 ${index + 1}`).join(
      "\n\n",
    );
  await start(page, text);
  await editor(page).press("Shift+End");
  const { dialog, filter, address } = await openPicker(page);
  await expect(dialog.getByRole("status")).toHaveText(/显示前 60 个匹配/);
  const insert = dialog.getByRole("button", { name: "插入链接", exact: true });
  const cancel = dialog.getByRole("button", { name: "取消", exact: true });
  await expect(insert).toBeInViewport({ ratio: 1 });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await filter.press("ArrowDown");
  const first = dialog.getByRole("button", {
    name: "章节 1 第 3 行",
    exact: true,
  });
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(insert).toBeInViewport({ ratio: 1 });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("link-actions-compact.png") });

  await insert.click();
  const error = dialog.getByRole("alert");
  await expect(error).toHaveText("请输入链接地址。");
  await expect(error).toBeInViewport({ ratio: 1 });
  await expect(address).toBeFocused();
  await expect(address).toHaveAttribute("aria-invalid", "true");
  await expect(address).toBeInViewport({ ratio: 1 });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toBeFocused();
  await editor(page).press("ControlOrMeta+Home");
  await expect(editor(page).locator(".cm-line").first()).toHaveText("参考");
});

test("a document without headings keeps manual link entry available", async ({
  page,
}) => {
  await start(page, "链接正文");
  const { dialog, address, label } = await openPicker(page);
  await expect(dialog.getByRole("status")).toHaveText("当前文档没有标题。");
  await expect(
    dialog.getByRole("button", { name: "选择工作区文档" }),
  ).toHaveCount(0);
  await label.fill("手动链接");
  await address.fill("notes.md");
  await dialog.getByRole("button", { name: "插入链接", exact: true }).click();
  expect(await source(page)).toBe("[手动链接](notes.md)链接正文");
});

test("editing a document fragment identifies the heading reached by the existing link", async ({
  page,
}) => {
  const text = "[回顾](#%E5%90%8C%E5%90%8D-2)\n\n# 同名\n\n## 同名";
  await start(page, text);
  await editor(page).press("ArrowRight");
  await editor(page).press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "编辑链接", exact: true });
  await dialog
    .getByRole("button", { name: "选择文内标题", exact: true })
    .click();
  const current = dialog.getByRole("button", {
    name: "同名 第 5 行",
    exact: true,
  });
  await expect(current).toHaveAttribute("aria-current", "location");
  await current.click();
  const address = dialog.getByRole("textbox", { name: "链接地址" });
  await expect(address).toHaveValue("#%E5%90%8C%E5%90%8D-2");
  await address.press("Enter");
  await expect(dialog).toBeHidden();
  expect(await source(page)).toBe(text);
});

test("editing the selected link within its own title keeps that title as the destination", async ({
  page,
}) => {
  const text = "# [回顾](#%E5%9B%9E%E9%A1%BE)";
  await start(page, text);
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  await editor(page).press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "编辑链接", exact: true });
  await dialog.getByRole("button", { name: "选择文内标题" }).click();
  const current = dialog.getByRole("button", {
    name: "回顾 第 1 行",
    exact: true,
  });
  await expect(current).toHaveAttribute("aria-current", "location");
  await current.click();
  const label = dialog.getByRole("textbox", { name: "链接文字" });
  await label.fill("回顾新版");
  await label.press("Enter");
  await expect(dialog).toBeHidden();
  expect(await source(page)).toBe("# [回顾新版](#md-heading-回顾新版)");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("a link added inside its own title uses the title after editing", async ({
  page,
}) => {
  const text = "# 原题\n\n内容";
  await start(page, text);
  await editor(page).press("End");
  await editor(page).press("Shift+ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
  const { dialog, address, label } = await openPicker(page);
  await dialog.getByRole("button", { name: "原题 第 1 行" }).click();
  await expect(address).toHaveValue("#md-heading-原题");
  await label.fill("新题");
  await dialog.getByRole("button", { name: "插入链接", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await source(page)).toBe("# [新题](#md-heading-新题)\n\n内容");

  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("End");
  await editor(page).press("Shift+ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
  const edit = await openPicker(page);
  await edit.dialog.getByRole("button", { name: "原题 第 1 行" }).click();
  await edit.label.fill("新题");
  await edit.address.fill("#explicit");
  await edit.dialog
    .getByRole("button", { name: "插入链接", exact: true })
    .click();
  expect(await source(page)).toBe("# [新题](#explicit)\n\n内容");
});

test("renaming a title keeps the selected duplicate target when suffixes shift", async ({
  page,
}) => {
  const text = "# 初稿\n\n# 同名\n\n# 同名\n\n# 同名-2";
  await start(page, text);
  await editor(page).press("End");
  await editor(page).press("Shift+ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
  const { dialog, address, label } = await openPicker(page);
  await dialog.getByRole("button", { name: "同名 第 5 行" }).click();
  await expect(address).toHaveValue("#md-heading-同名-3");
  await label.fill("同名");
  await address.press("Enter");
  await expect(dialog).toBeHidden();
  expect(await source(page)).toBe(
    "# [同名](#md-heading-同名-4)\n\n# 同名\n\n# 同名\n\n# 同名-2",
  );

  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await preview.getByRole("link", { name: "同名", exact: true }).click();
  await expect(
    preview.getByRole("heading", { name: "同名", exact: true }).last(),
  ).toBeFocused();
});

test("cancelling a pending heading-link confirmation preserves the document and the selection", async ({
  page,
}) => {
  const text = "# 原题\n\n内容";
  await start(page, text);
  await editor(page).press("End");
  await editor(page).press("Shift+ArrowLeft");
  await editor(page).press("Shift+ArrowLeft");
  const { dialog, label } = await openPicker(page);
  await dialog.getByRole("button", { name: "原题 第 1 行" }).click();
  await label.fill("新题");
  await dialog.evaluate((element) => {
    element.querySelector("form")?.requestSubmit();
    element.dispatchEvent(
      new Event("cancel", { bubbles: true, cancelable: true }),
    );
  });
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toBeFocused();
  expect(await source(page)).toBe(text);
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString()))
    .toBe("原题");
});
