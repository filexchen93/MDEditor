import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { expect, test, type Page, type Route } from "@playwright/test";

const frameSelector = 'iframe[title="Markdown 实时预览"]';
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function markdown(kind: "inline" | "block", value: string) {
  return `# Revision\n\n${kind === "inline" ? `\`${value}\`` : `\`\`\`js\n${value}\n\`\`\``}\n\n![等待](https://preview-identity.invalid/pending.png)`;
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
async function color(page: Page) {
  return page.locator(frameSelector).evaluate((element: HTMLIFrameElement) => {
    const doc = element.contentDocument,
      view = element.contentWindow;
    if (!doc?.body || !view) throw new Error("Preview document is not ready");
    return view.getComputedStyle(doc.body).color;
  });
}

for (const kind of ["inline", "block"] as const)
  for (const change of ["source", "theme"] as const)
    test(`preview identity ${kind} ${change} connects the actual new document before images finish`, async ({
      page,
    }, info) => {
      const routes: Route[] = [];
      await page.route(
        "https://preview-identity.invalid/pending.png",
        (route) => {
          routes.push(route);
        },
      );
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: (text: string) => {
              sessionStorage.setItem("preview-identity-copy", text);
              return Promise.resolve();
            },
          },
        });
      });
      const first = markdown(kind, "first 中文🙂"),
        latest = change === "source" ? markdown(kind, "latest 中文🙂") : first;
      try {
        await page.goto("/");
        await page.getByRole("radio", { name: "源码", exact: true }).click();
        await editor(page).fill(first);
        await page.getByRole("radio", { name: "双栏", exact: true }).click();
        const iframe = page.locator(frameSelector),
          frame = page.frameLocator(frameSelector);
        const copy = frame.locator(
          kind === "inline"
            ? ".md-code-copy:not(.md-code-copy-block)"
            : ".md-code-copy-block",
        );
        await expect(copy).toHaveCount(1);
        await expect(copy).toBeVisible();
        const oldDocument = await iframe.evaluateHandle(
          (element: HTMLIFrameElement) => element.contentDocument,
        );
        const beforeColor = await color(page);
        if (change === "source") {
          await editor(page).fill(markdown(kind, "intermediate 中文🙂"));
          await editor(page).fill(latest);
        } else {
          const settings = page
            .locator("details.settings-menu > summary")
            .filter({ hasText: /^设置$/u });
          await settings.click();
          await page.getByLabel("主题", { exact: true }).selectOption("dark");
          await settings.click();
        }
        await expect
          .poll(() =>
            iframe.evaluate(
              (element: HTMLIFrameElement, previous) =>
                element.contentDocument !== previous,
              oldDocument,
            ),
          )
          .toBe(true);
        await expect(copy).toHaveCount(1);
        await expect(copy).toBeVisible();
        await expect(frame.locator("code").first()).toHaveText(
          change === "source" ? "latest 中文🙂" : "first 中文🙂",
        );
        expect(
          await frame
            .locator("body")
            .evaluate((body) => body.ownerDocument.readyState),
        ).toBe("interactive");
        if (change === "theme") expect(await color(page)).not.toBe(beforeColor);
        await copy.focus();
        await page.keyboard.press("Enter");
        await expect
          .poll(() =>
            page.evaluate(() =>
              sessionStorage.getItem("preview-identity-copy"),
            ),
          )
          .toBe(change === "source" ? "latest 中文🙂" : "first 中文🙂");
        await expect(copy).toBeFocused();
        await page.screenshot({ path: info.outputPath("connected.png") });
        expect(await source(page)).toBe(latest);
        await editor(page).press("ControlOrMeta+End");
        await page.keyboard.insertText("X");
        expect(await source(page)).toBe(latest + "X");
        await editor(page).press("ControlOrMeta+z");
        expect(await source(page)).toBe(latest);
        await writeFile(
          info.outputPath("identity-proof.json"),
          JSON.stringify(
            {
              kind,
              change,
              documentReplaced: true,
              pendingImageState: "interactive",
              controlCount: 1,
              copied: change === "source" ? "latest 中文🙂" : "first 中文🙂",
              sourceSha256: hash(latest),
              typedSha256: hash(latest + "X"),
              undoneSha256: hash(latest),
              historyPreserved: true,
            },
            null,
            2,
          ),
        );
        await oldDocument.dispose();
      } finally {
        for (const route of routes) await route.abort();
      }
    });
