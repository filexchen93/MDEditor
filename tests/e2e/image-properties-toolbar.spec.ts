import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Markdown 格式与插入工具" });
const properties = (page: Page) =>
  toolbar(page).getByRole("button", { name: "图片属性", exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "图片操作", exact: true });
const description = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "图片描述", exact: true });
const width = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "图片宽度", exact: true });

async function start(page: Page, source: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(source);
  await editor(page).press("ControlOrMeta+Home");
}

async function enterImageLine(page: Page) {
  await editor(page).press("ControlOrMeta+Home");
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  await expect(properties(page)).toBeVisible();
}

test("image properties are keyboard accessible and apply description, size and layout in one edit", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const original = '前言\n\n![原图](./diagram.png "标题")\n\n后文';
  await start(page, original);
  await expect(properties(page)).toBeHidden();
  await enterImageLine(page);
  await editor(page).press("F10");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(properties(page)).toBeFocused();
  await expect(properties(page)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(description(page)).toBeFocused();
  await width(page).fill("240");
  await dialog(page)
    .getByRole("combobox", { name: "图片对齐" })
    .selectOption("center");
  await description(page).fill("步骤图");
  await page.screenshot({
    path: info.outputPath("narrow-image-properties.png"),
  });
  await description(page).press("Enter");
  await expect(dialog(page)).toBeHidden();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText([
    "前言",
    "",
    '<p align="center"><img src="./diagram.png" alt="步骤图" title="标题" width="240"></p>',
    "",
    "后文",
  ]);
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("the image dialog waits for Chinese composition before Enter or Escape acts", async ({
  page,
}) => {
  const original = "前言\n\n![原图](./diagram.png)\n\n后文";
  await start(page, original);
  await enterImageLine(page);
  await properties(page).click();
  await expect(description(page)).toBeFocused();
  await description(page).dispatchEvent("compositionstart", { data: "" });
  await description(page).fill("中文说明");
  await dialog(page)
    .locator("form")
    .evaluate((form) => (form as HTMLFormElement).requestSubmit());
  await dialog(page).dispatchEvent("cancel", { cancelable: true });
  await expect(dialog(page)).toBeVisible();
  await expect(description(page)).toHaveValue("中文说明");
  await expect(editor(page).locator(".cm-line").nth(2)).toHaveText(
    "![原图](./diagram.png)",
  );
  await description(page).dispatchEvent("compositionend", { data: "中文说明" });
  await description(page).press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.split("\n"),
  );
});

test("clicking a hybrid image exposes its properties and preserves its shared reference", async ({
  page,
}) => {
  const original =
    "前言\n\n![原图][shared]\n\n![另一张图][shared]\n\n[shared]: ./diagram.png";
  await start(page, original);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page)
    .getByRole("button", { name: "编辑图片源码", exact: true })
    .first()
    .click();
  await properties(page).click();
  await expect(description(page)).toHaveValue("原图");
  await expect(
    dialog(page).getByRole("textbox", { name: "图片地址" }),
  ).toHaveValue("./diagram.png");
  await description(page).fill("步骤图");
  await description(page).press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.replace("![原图]", "![步骤图]").split("\n"),
  );
});

test("split view properties recognize the authored HTML image and load its current width and alignment", async ({
  page,
}) => {
  const original =
    '前言\n\n<p align="right"><img src="./diagram.png" alt="原图" width="25%"></p>\n\n后文';
  await start(page, original);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await enterImageLine(page);
  await properties(page).click();
  await expect(width(page)).toHaveValue("25");
  await expect(
    dialog(page).getByRole("combobox", { name: "图片宽度单位" }),
  ).toHaveValue("%");
  await expect(
    dialog(page).getByRole("combobox", { name: "图片对齐" }),
  ).toHaveValue("right");
  await width(page).fill("50");
  await width(page).press("Enter");
  await expect(editor(page)).toBeFocused();
  await expect(editor(page).locator(".cm-line")).toHaveText(
    original.replace('width="25%"', 'width="50%"').split("\n"),
  );
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator('img[alt="原图"]')).toHaveAttribute(
    "width",
    "50%",
  );
});

test("a backward selection edits the selected image when two images touch", async ({
  page,
}) => {
  const first = "![第一张](./a.png)";
  const second = "![第二张](./b.png)";
  await start(page, first + second);
  await editor(page).press("End");
  for (let index = 0; index < second.length; index++) {
    await editor(page).press("Shift+ArrowLeft");
  }
  await properties(page).click();
  await expect(description(page)).toHaveValue("第二张");
  await description(page).fill("新说明");
  await description(page).press("Enter");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    first + "![新说明](./b.png)",
  );
  await editor(page).press("End");
  await editor(page).press("Shift+Home");
  await expect(properties(page)).toBeHidden();
});

test("moving from image markup to literal code restores the pinned image insertion command", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 760 });
  await page.addInitScript(() => {
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: ["image"] }),
    );
  });
  const original =
    "前言\n\n![原图](./diagram.png)\n\n~~~markdown\n![示例](./example.png)\n~~~";
  await start(page, original);
  const pinned = toolbar(page).locator(
    ':scope > button[data-format-command="image"]:not([data-toolbar-context])',
  );
  await expect(pinned).toBeVisible();
  await enterImageLine(page);
  await expect(pinned).toHaveCount(0);
  await expect(
    toolbar(page).locator('[data-format-command="image"]'),
  ).toHaveCount(1);
  await editor(page).locator(".cm-line").filter({ hasText: "示例" }).click();
  await expect(properties(page)).toBeHidden();
  await expect(pinned).toBeVisible();
});
