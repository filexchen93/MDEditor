import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const fixture =
  "开头段落\n\n# 重复\n\n正文\n\n```md\n# 代码字面标题\n```\n\n> ## 引用标题\n\n重复\n====\n\n末尾正文";
const currentLine = (page: Page) =>
  editor(page).evaluate((element) => {
    const anchor = getSelection()?.anchorNode;
    return (
      (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest(
        ".cm-line",
      )?.textContent ?? element.ownerDocument.activeElement?.nodeName
    );
  });
const atLine = (page: Page, text: string) =>
  expect.poll(() => currentLine(page)).toBe(text);

async function start(page: Page) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(fixture);
  await editor(page).press("ControlOrMeta+Home");
}

test("adjacent heading shortcuts work without the outline and skip code literals", async ({
  page,
}) => {
  await start(page);
  await expect(page.getByRole("navigation", { name: "文档大纲" })).toHaveCount(
    0,
  );
  await editor(page).press("Alt+PageDown");
  await atLine(page, "# 重复");
  await editor(page).press("Alt+PageDown");
  await atLine(page, "> ## 引用标题");
  await editor(page).press("Alt+PageDown");
  await atLine(page, "重复");
  await editor(page).press("ArrowDown");
  await atLine(page, "====");
  await editor(page).press("Alt+PageDown");
  await expect(page.getByText("下方没有标题。", { exact: true })).toBeVisible();
  await atLine(page, "====");
  await editor(page).press("Alt+PageUp");
  await atLine(page, "> ## 引用标题");
  await editor(page).press("Alt+PageUp");
  await atLine(page, "# 重复");
  await editor(page).press("Alt+PageUp");
  await expect(page.getByText("上方没有标题。", { exact: true })).toBeVisible();
  await atLine(page, "# 重复");
});

test("toolbar and palette heading jumps keep the text and its undo history in a narrow window", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page);
  await page.locator(".format-menu > summary").click();
  const next = page.getByRole("button", { name: "下一标题", exact: true });
  await next.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: info.outputPath("heading-navigation-narrow.png"),
  });
  await next.click();
  await atLine(page, "# 重复");
  await expect(editor(page)).toBeFocused();

  await editor(page).press("End");
  await page.keyboard.insertText("修改🙂");
  await atLine(page, "# 重复修改🙂");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("下一标题");
  await page
    .getByRole("option", { name: "导航：下一标题", exact: true })
    .click();
  await atLine(page, "> ## 引用标题");
  await editor(page).press("ControlOrMeta+z");
  await expect(editor(page).locator(".cm-line")).toHaveText(
    fixture.split("\n"),
  );
});

test("a subsequent caret movement supersedes outline parsing and IME keys leave the caret in place", async ({
  page,
}) => {
  await start(page);
  await editor(page).evaluate((content) => {
    content.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "PageDown",
        altKey: true,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await atLine(page, "开头段落");
  await editor(page).evaluate((content) => {
    content.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "PageDown",
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    content.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await atLine(page, "开头段落");
  await editor(page).press("Alt+PageDown");
  await atLine(page, "# 重复");
});
