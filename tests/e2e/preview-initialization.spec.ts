import {
  expect,
  test,
  type FrameLocator,
  type Page,
  type Route,
} from "@playwright/test";

const frameSelector = 'iframe[title="Markdown 实时预览"]';
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const copyStyles = (frame: FrameLocator) =>
  frame
    .locator("style")
    .evaluateAll(
      (styles) =>
        styles.filter((style) =>
          style.textContent?.includes(".md-code-copy-host"),
        ).length,
    );

async function start(page: Page, text: string, waitForLoad = true) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (value: string) => {
          sessionStorage.setItem("preview-init-copy", value);
          return Promise.resolve();
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const iframe = page.locator(frameSelector);
  await iframe.waitFor();
  const handle = await iframe.elementHandle();
  const frame = await handle?.contentFrame();
  expect(frame).toBeTruthy();
  await frame!.waitForURL("about:srcdoc", {
    waitUntil: waitForLoad ? "load" : "domcontentloaded",
  });
  return page.frameLocator(frameSelector);
}

test("code controls are ready while an unrelated image is pending", async ({
  page,
}) => {
  const routes: Route[] = [];
  await page.route("https://preview-init.invalid/pending.png", (route) => {
    routes.push(route);
  });
  try {
    const frame = await start(
      page,
      "`复制文本🙂`\n\n![等待图片](https://preview-init.invalid/pending.png)",
      false,
    );
    await expect.poll(() => routes.length).toBeGreaterThan(0);
    const button = frame.getByRole("button", {
      name: "复制行内代码",
      exact: true,
    });
    await expect(button).toBeVisible();
    expect(
      await frame
        .locator("body")
        .evaluate((body) => body.ownerDocument.readyState),
    ).toBe("interactive");
    await button.press("Enter");
    await expect
      .poll(() =>
        page.evaluate(() => sessionStorage.getItem("preview-init-copy")),
      )
      .toBe("复制文本🙂");
  } finally {
    for (const route of routes) await route.abort();
  }
});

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

for (const [name, text] of [
  ["prose", "# 标题\n\n没有代码的正文🙂"],
  ["table", "| A | B |\n| --- | --- |\n| 中文 | value |"],
  ["math", "正文 $x^2$\n\n$$\ny = 2x\n$$"],
]) {
  test(`code-free ${name} preview keeps its original stylesheets`, async ({
    page,
  }) => {
    const frame = await start(page, text!);
    await expect(frame.locator(".md-code-copy")).toHaveCount(0);
    expect(await copyStyles(frame)).toBe(0);
    expect(await source(page)).toBe(text);
  });
}

for (const [name, text, label] of [
  ["inline", "前文 `复制文本🙂` 尾段", "复制行内代码"],
  ["block", "<pre><code>复制文本🙂</code></pre>", "复制代码块"],
]) {
  test(`duplicate load retains the focused ${name} copy control`, async ({
    page,
  }) => {
    const frame = await start(page, text!);
    const button = frame.getByRole("button", { name: label, exact: true });
    await expect(button).toHaveCount(1);
    const original = await button.elementHandle();
    expect(original).toBeTruthy();
    await button.focus();
    await page.locator(frameSelector).evaluate((element) => {
      element.dispatchEvent(new Event("load"));
      element.dispatchEvent(new Event("load"));
    });
    expect(await original.evaluate((element) => element.isConnected)).toBe(
      true,
    );
    await expect(button).toBeFocused();
    expect(await copyStyles(frame)).toBe(1);
    await button.press("Enter");
    await expect
      .poll(() =>
        page.evaluate(() => sessionStorage.getItem("preview-init-copy")),
      )
      .toBe("复制文本🙂");
    expect(await source(page)).toBe(text);
  });
}
