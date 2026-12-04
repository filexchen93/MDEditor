import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

type Theme = "paper" | "dark";
const frameSelector = 'iframe[title="Markdown 实时预览"]';
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const textFor = (content: string) =>
  content === "empty" ? "" : "# Canvas\n\nShort 中文🙂 with `literal` text.";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const bodyColor = (theme: Theme) =>
  theme === "dark" ? "rgb(41, 39, 36)" : "rgb(255, 250, 240)";
const schemeFor = (theme: Theme) => (theme === "dark" ? "dark" : "light");

async function setTheme(page: Page, theme: Theme | "system") {
  const summary = page.locator(
    "details.settings-menu:not(.export-menu) > summary",
  );
  await summary.click();
  await page.getByLabel("主题", { exact: true }).selectOption(theme);
  await summary.click();
}
async function start(page: Page, theme: Theme | "system", text: string) {
  await page.goto("/");
  await page.locator("details.file-menu > summary").click();
  await page
    .locator('details.file-menu [data-shortcut-action="newDocument"]')
    .click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor(page)).toBeEditable();
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+End");
  await setTheme(page, theme);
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
async function history(page: Page, original: string) {
  expect(await source(page)).toBe(original);
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.insertText("X");
  expect(await source(page)).toBe(original + "X");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(original);
}
async function appBackground(page: Page) {
  return page
    .locator(".app-shell")
    .evaluate((element) => getComputedStyle(element).backgroundColor);
}
async function metrics(page: Page, preview = true) {
  const root = preview
    ? page.frameLocator(frameSelector).locator("html")
    : page.locator("html");
  return root.evaluate((element) => {
    const doc = element.ownerDocument;
    const view = doc.defaultView;
    if (!view) throw new Error("Missing document view");
    const root = view.getComputedStyle(doc.documentElement),
      body = view.getComputedStyle(doc.body),
      bounds = doc.body.getBoundingClientRect();
    return {
      rootBackground: root.backgroundColor,
      bodyBackground: body.backgroundColor,
      colorScheme: root.colorScheme,
      theme: doc.body.dataset.theme ?? null,
      bodyBottom: bounds.bottom,
      bodyLeft: bounds.left,
      bodyRight: bounds.right,
      viewportHeight: view.innerHeight,
      viewportWidth: view.innerWidth,
      bodyText: doc.body.innerText,
      styleCount: doc.querySelectorAll("style").length,
    };
  });
}

for (const theme of ["paper", "dark"] as const)
  for (const content of ["empty", "short"])
    for (const width of [1280, 2000])
      test(`reading canvas preview ${theme} ${content} ${width}px fills screen and keeps white print`, async ({
        page,
      }, info) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.emulateMedia({ media: "screen", colorScheme: "light" });
        const original = textFor(content);
        await start(page, theme, original);
        await page.getByRole("radio", { name: "双栏", exact: true }).click();
        await expect(
          page.frameLocator(frameSelector).locator("body"),
        ).toHaveAttribute("data-theme", theme);
        const screen = await metrics(page),
          expectedCanvas = await appBackground(page);
        await writeFile(
          info.outputPath("screen-observation.json"),
          JSON.stringify(
            { theme, content, width, expectedCanvas, screen },
            null,
            2,
          ),
        );
        await page.screenshot({ path: info.outputPath("screen.png") });
        expect(screen.bodyBottom).toBeLessThan(screen.viewportHeight - 5);
        if (width === 2000) expect(screen.bodyLeft).toBeGreaterThan(0);
        expect(screen.rootBackground).toBe(expectedCanvas);
        expect(screen.bodyBackground).toBe(bodyColor(theme));
        expect(screen.colorScheme).toBe(schemeFor(theme));
        await page.emulateMedia({ media: "print", colorScheme: "light" });
        const print = await metrics(page);
        expect(print.rootBackground).toBe("rgb(255, 255, 255)");
        expect(print.bodyBackground).toBe("rgb(255, 255, 255)");
        expect(print.colorScheme).toBe("light");
        await page.emulateMedia({ media: "screen", colorScheme: "light" });
        await expect
          .poll(async () => (await metrics(page)).rootBackground)
          .toBe(expectedCanvas);
        await history(page, original);
        await writeFile(
          info.outputPath("theme-proof.json"),
          JSON.stringify(
            {
              family: "preview",
              theme,
              content,
              width,
              sourceSha256: hash(original),
              expectedCanvas,
              screen,
              print,
              historyPreserved: true,
            },
            null,
            2,
          ),
        );
      });

for (const theme of ["paper", "dark"] as const)
  for (const style of ["styled", "unstyled"] as const)
    for (const content of ["empty", "short"])
      test(`reading canvas export ${theme} ${style} ${content} preserves document and print`, async ({
        page,
      }, info) => {
        const original = textFor(content);
        await page.emulateMedia({ media: "screen", colorScheme: "light" });
        await start(page, theme, original);
        const expectedCanvas = await appBackground(page);
        await page.getByText("导出", { exact: true }).click();
        const waiting = page.waitForEvent("download");
        await page
          .getByRole("button", {
            name: style === "styled" ? "导出带样式 HTML" : "导出无样式 HTML",
            exact: true,
          })
          .click();
        const download = await waiting;
        await download.saveAs(info.outputPath("document.html"));
        const html = await readFile(info.outputPath("document.html"), "utf8");
        const output = await page.context().newPage();
        await output.setViewportSize({ width: 1200, height: 900 });
        await output.emulateMedia({ media: "screen", colorScheme: "light" });
        await output.setContent(html);
        const screen = await metrics(output, false);
        await writeFile(
          info.outputPath("screen-observation.json"),
          JSON.stringify(
            {
              theme,
              style,
              content,
              expectedCanvas,
              htmlSha256: hash(html),
              screen,
            },
            null,
            2,
          ),
        );
        await output.screenshot({ path: info.outputPath("screen.png") });
        if (style === "styled") {
          expect(screen.rootBackground).toBe(expectedCanvas);
          expect(screen.bodyBackground).toBe(bodyColor(theme));
          expect(screen.colorScheme).toBe(schemeFor(theme));
        } else {
          expect(screen.styleCount).toBe(0);
          expect(screen.theme).toBeNull();
          expect(screen.rootBackground).toBe("rgba(0, 0, 0, 0)");
          expect(screen.bodyBackground).toBe("rgba(0, 0, 0, 0)");
          expect(html).toContain("style-src 'none'");
        }
        if (content === "short")
          await expect(
            output.getByRole("heading", { name: "Canvas", exact: true }),
          ).toBeVisible();
        else expect(screen.bodyText.trim()).toBe("");
        await output.emulateMedia({ media: "print", colorScheme: "light" });
        const print = await metrics(output, false);
        if (style === "styled") {
          expect(print.rootBackground).toBe("rgb(255, 255, 255)");
          expect(print.bodyBackground).toBe("rgb(255, 255, 255)");
          expect(print.colorScheme).toBe("light");
        }
        await output.close();
        await history(page, original);
        await writeFile(
          info.outputPath("theme-proof.json"),
          JSON.stringify(
            {
              family: "export",
              theme,
              style,
              content,
              sourceSha256: hash(original),
              htmlSha256: hash(html),
              expectedCanvas,
              screen,
              print,
              historyPreserved: true,
            },
            null,
            2,
          ),
        );
      });

for (const initial of ["light", "dark"] as const)
  test(`reading canvas system ${initial} updates a focused editor on preference changes`, async ({
    page,
  }, info) => {
    const original = textFor("short");
    await page.emulateMedia({ media: "screen", colorScheme: initial });
    await start(page, "system", original);
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const body = page.frameLocator(frameSelector).locator("body"),
      steps = [];
    await expect(body).toHaveAttribute(
      "data-theme",
      initial === "dark" ? "dark" : "paper",
    );
    await editor(page).focus();
    for (const colorScheme of [
      initial === "dark" ? "light" : "dark",
      initial,
    ] as const) {
      await page.emulateMedia({ media: "screen", colorScheme });
      try {
        await expect(body).toHaveAttribute(
          "data-theme",
          colorScheme === "dark" ? "dark" : "paper",
        );
      } catch (error) {
        await writeFile(
          info.outputPath("system-observation.json"),
          JSON.stringify(
            {
              initial,
              colorScheme,
              appBackground: await appBackground(page),
              observed: await metrics(page),
            },
            null,
            2,
          ),
        );
        await page.screenshot({ path: info.outputPath("mismatch.png") });
        throw error;
      }
      const observed = await metrics(page),
        expectedCanvas = await appBackground(page);
      expect(observed.rootBackground).toBe(expectedCanvas);
      expect(observed.colorScheme).toBe(colorScheme);
      await expect(editor(page)).toBeFocused();
      steps.push({ colorScheme, expectedCanvas, observed });
      await page.screenshot({ path: info.outputPath(colorScheme + ".png") });
    }
    await history(page, original);
    await writeFile(
      info.outputPath("theme-proof.json"),
      JSON.stringify(
        {
          family: "system",
          initial,
          sourceSha256: hash(original),
          steps,
          editorFocusRetained: true,
          historyPreserved: true,
        },
        null,
        2,
      ),
    );
  });

for (const theme of ["paper", "dark"] as const)
  test(`reading canvas explicit ${theme} ignores system changes without replacing the focused preview`, async ({
    page,
  }, info) => {
    const original = textFor("short");
    await page.emulateMedia({
      media: "screen",
      colorScheme: theme === "dark" ? "light" : "dark",
    });
    await start(page, theme, original);
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const frame = page.frameLocator(frameSelector),
      copy = frame.locator(".md-code-copy");
    await expect(copy).toHaveCount(1);
    const originalDocument = await page
      .locator(frameSelector)
      .evaluateHandle((element: HTMLIFrameElement) => element.contentDocument);
    await copy.focus();
    await page.emulateMedia({
      media: "screen",
      colorScheme: theme === "dark" ? "dark" : "light",
    });
    const stableNavigation = await page.locator(frameSelector).evaluate(
      (element) =>
        new Promise<boolean>((resolve) => {
          const observer = new MutationObserver(() => finish(false));
          const finish = (stable: boolean) => {
            observer.disconnect();
            clearTimeout(timer);
            resolve(stable);
          };
          const timer = setTimeout(() => finish(true), 600);
          observer.observe(element, {
            attributes: true,
            attributeFilter: ["srcdoc"],
          });
        }),
    );
    expect(stableNavigation).toBe(true);
    const observed = await metrics(page);
    expect(observed.theme).toBe(theme);
    expect(observed.rootBackground).toBe(await appBackground(page));
    expect(
      await page
        .locator(frameSelector)
        .evaluate(
          (element: HTMLIFrameElement, previous) =>
            element.contentDocument === previous,
          originalDocument,
        ),
    ).toBe(true);
    await expect(copy).toBeFocused();
    await page.screenshot({ path: info.outputPath("stable.png") });
    await originalDocument.dispose();
    await history(page, original);
    await writeFile(
      info.outputPath("theme-proof.json"),
      JSON.stringify(
        {
          family: "explicit",
          theme,
          sourceSha256: hash(original),
          observed,
          documentPreserved: true,
          focusPreserved: true,
          historyPreserved: true,
        },
        null,
        2,
      ),
    );
  });
