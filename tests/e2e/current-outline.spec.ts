import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const panel = (page: Page) =>
  page.getByRole("navigation", { name: "文档大纲" });
const currentHeading = (page: Page) =>
  panel(page).locator('.outline-jump[aria-current="location"]');

async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
}

async function openOutline(page: Page) {
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  await expect(panel(page)).toBeVisible();
}

test("reveal exposes the current heading through filtering and collapsed ancestors", async ({
  page,
}) => {
  const fillers = Array.from(
    { length: 36 },
    (_, index) => `# 第 ${index + 1} 节\n\n正文`,
  ).join("\n\n");
  await start(
    page,
    `${fillers}\n\n# 主章\n\n## 子章\n\n### 当前标题\n\n当前正文\n\n# 其他\n\n## 保持折叠\n\n尾段`,
  );
  await openOutline(page);
  const heading = panel(page).getByRole("button", {
    name: "当前标题",
    exact: true,
  });
  await heading.click();
  await expect(currentHeading(page)).toHaveText("H3当前标题");
  await editor(page).press("Shift+ArrowRight");
  await panel(page)
    .getByRole("button", { name: "折叠：其他", exact: true })
    .click();
  await panel(page)
    .getByRole("button", { name: "折叠：子章", exact: true })
    .click();
  await panel(page)
    .getByRole("button", { name: "折叠：主章", exact: true })
    .click();
  const filter = panel(page).getByRole("searchbox", { name: "筛选大纲" });
  await filter.fill("其他");
  await expect(heading).toHaveCount(0);
  const scroller = page.locator(
    ".editor-document-host:not([hidden]) .cm-scroller",
  );
  const before = await scroller.evaluate((node) => node.scrollTop);

  await panel(page)
    .getByRole("button", { name: "定位当前标题", exact: true })
    .click();
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAttribute("aria-current", "location");
  await expect(filter).toHaveValue("");
  await expect(
    panel(page).getByRole("button", { name: "展开：其他", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  expect(
    await heading.evaluate((node) => {
      const nav = node.closest("nav")!;
      return (
        node.getBoundingClientRect().top >=
          nav.querySelector(".outline-controls")!.getBoundingClientRect()
            .bottom -
            1 &&
        node.getBoundingClientRect().bottom <=
          nav.getBoundingClientRect().bottom + 1
      );
    }),
  ).toBe(true);
  expect(
    Math.abs((await scroller.evaluate((node) => node.scrollTop)) - before),
  ).toBeLessThanOrEqual(1);
  await editor(page).focus();
  await page.keyboard.insertText("原");
  await expect(
    panel(page).getByRole("button", { name: "原前标题", exact: true }),
  ).toHaveAttribute("aria-current", "location");
});

test("command opens the outline and identifies the correct occurrence of duplicate titles", async ({
  page,
}) => {
  await page.setViewportSize({ width: 420, height: 780 });
  await start(page, "序言\n\n# 重复\n\n第一段\n\n# 重复\n\n第二段");
  await editor(page).press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.getByRole("combobox", { name: "搜索命令" }).fill("定位当前标题");
  await page
    .getByRole("option", { name: "视图：定位当前标题", exact: true })
    .click();
  const duplicates = panel(page).getByRole("button", {
    name: "重复",
    exact: true,
  });
  await expect(duplicates).toHaveCount(2);
  await expect(duplicates.nth(1)).toBeFocused();
  await expect(duplicates.nth(1)).toHaveAttribute("aria-current", "location");
  await expect(duplicates.first()).not.toHaveAttribute(
    "aria-current",
    "location",
  );
  await editor(page).press("ControlOrMeta+Home");
  await expect(currentHeading(page)).toHaveCount(0);
  await expect(
    panel(page).getByRole("button", { name: "定位当前标题", exact: true }),
  ).toBeDisabled();
});

test("the outline tracks source scrolling and independent preview reading", async ({
  page,
}) => {
  const section = (title: string) =>
    `# ${title}\n\n${Array.from({ length: 46 }, (_, index) => `正文 ${index + 1}`).join("\n\n")}`;
  await start(
    page,
    [section("首节"), section("中节"), section("末节")].join("\n\n"),
  );
  await editor(page).press("ControlOrMeta+Home");
  await openOutline(page);
  await expect(currentHeading(page)).toHaveText("H1首节");
  const scroller = page.locator(
    ".editor-document-host:not([hidden]) .cm-scroller",
  );
  await scroller.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(currentHeading(page)).toHaveText("H1末节");
  await scroller.evaluate((node) => (node.scrollTop = 0));
  await expect(currentHeading(page)).toHaveText("H1首节");

  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const iframe = page.locator('iframe[title="Markdown 实时预览"]');
  const middle = page
    .frameLocator('iframe[title="Markdown 实时预览"]')
    .getByRole("heading", { name: "中节", exact: true });
  await expect(middle).toBeVisible();
  await page.getByRole("checkbox", { name: "同步滚动" }).uncheck();
  await iframe.evaluate((node: HTMLIFrameElement) => {
    const doc = node.contentDocument!;
    const middle = [...doc.querySelectorAll("h1")].find(
      (heading) => heading.textContent === "中节",
    )!;
    const scroller = doc.scrollingElement!;
    scroller.scrollTop += middle.getBoundingClientRect().top + 3;
  });
  await expect(currentHeading(page)).toHaveText("H1中节");
  expect(await scroller.evaluate((node) => node.scrollTop)).toBeLessThan(4);
  await editor(page).press("ControlOrMeta+Home");
  await expect(currentHeading(page)).toHaveText("H1首节");
});
