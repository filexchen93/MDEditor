import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { expect, test, type Page, type Route } from "@playwright/test";

const frameSelector = 'iframe[title="Markdown 实时预览"]';
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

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

test("resource preview preserves an empty document on first entry and reentry", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("");
  const proof: Record<string, unknown> = {
    originalSha256: hash(""),
    observations: [],
  };
  for (const phase of ["initial", "reentry"]) {
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const iframe = page.locator(frameSelector);
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute("sandbox", "allow-same-origin");
    await expect(page.frameLocator(frameSelector).locator("body")).toHaveText(
      "",
    );
    const geometry = await iframe.boundingBox();
    expect(geometry?.height).toBeGreaterThan(100);
    (proof.observations as unknown[]).push({ phase, geometry, visible: true });
    await page.screenshot({ path: info.outputPath(phase + ".png") });
    expect(await source(page)).toBe("");
  }
  await editor(page).press("ControlOrMeta+Home");
  await page.keyboard.insertText("X");
  expect(await source(page)).toBe("X");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe("");
  proof.typedSha256 = hash("X");
  proof.undoneSha256 = hash("");
  await writeFile(
    info.outputPath("resource-proof.json"),
    JSON.stringify(proof, null, 2),
  );
});

test("resource preview preserves the latest revision and copy controls before images finish", async ({
  page,
}, info) => {
  const routes: Route[] = [],
    handled = new Set<Route>();
  await page.route(
    "https://preview-resource.invalid/pending.png?*",
    (route) => {
      routes.push(route);
    },
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (value: string) => {
          sessionStorage.setItem("preview-resource-copy", value);
          return Promise.resolve();
        },
      },
    });
  });
  const initial =
    "# First\n\n`first`\n\n![等待](https://preview-resource.invalid/pending.png?v=1)";
  const intermediate =
    "# Intermediate\n\n`middle`\n\n![等待](https://preview-resource.invalid/pending.png?v=2)";
  const latest =
    "# Latest\n\n`latest 中文🙂`\n\n![等待](https://preview-resource.invalid/pending.png?v=3)";
  try {
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill(initial);
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const iframe = page.locator(frameSelector),
      frame = page.frameLocator(frameSelector);
    await expect(iframe).toBeVisible();
    await expect(
      frame.getByRole("button", { name: "复制行内代码", exact: true }),
    ).toBeVisible();
    await editor(page).fill(intermediate);
    await editor(page).fill(latest);
    await expect(
      frame.getByRole("heading", { name: "Latest", exact: true }),
    ).toBeVisible();
    const copy = frame.getByRole("button", {
      name: "复制行内代码",
      exact: true,
    });
    await expect(copy).toHaveCount(1);
    await expect(copy).toBeVisible();
    expect(
      await frame
        .locator("body")
        .evaluate((body) => body.ownerDocument.readyState),
    ).toBe("interactive");
    await copy.press("Enter");
    await expect
      .poll(() =>
        page.evaluate(() => sessionStorage.getItem("preview-resource-copy")),
      )
      .toBe("latest 中文🙂");
    await expect(copy).toBeEnabled();
    await copy.focus();
    await expect(copy).toBeFocused();
    const focusedCopy = await copy.elementHandle();
    expect(focusedCopy).toBeTruthy();
    await expect
      .poll(() => routes.some((r) => r.request().url().endsWith("?v=3")))
      .toBe(true);
    const currentImage = routes.find((r) =>
      r.request().url().endsWith("?v=3"),
    )!;
    await currentImage.fulfill({
      status: 200,
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    handled.add(currentImage);
    await expect
      .poll(() =>
        frame.locator("body").evaluate((body) => body.ownerDocument.readyState),
      )
      .toBe("complete");
    expect(await focusedCopy.evaluate((button) => button.isConnected)).toBe(
      true,
    );
    await expect(copy).toBeFocused();
    await expect(copy).toHaveCount(1);
    await page.screenshot({ path: info.outputPath("settled.png") });
    expect(await source(page)).toBe(latest);
    await editor(page).press("ControlOrMeta+End");
    await page.keyboard.insertText("X");
    expect(await source(page)).toBe(latest + "X");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(latest);
    await writeFile(
      info.outputPath("resource-proof.json"),
      JSON.stringify(
        {
          originalSha256: hash(latest),
          typedSha256: hash(latest + "X"),
          undoneSha256: hash(latest),
          copied: "latest 中文🙂",
          pendingDocumentState: "interactive",
          loadedDocumentState: "complete",
          focusRetained: true,
        },
        null,
        2,
      ),
    );
  } finally {
    for (const route of routes) if (!handled.has(route)) await route.abort();
  }
});

test("resource preview resolves real formulas, diagrams and images without changing source or history", async ({
  page,
}, info) => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  const text = [
    "# Resources 中文🙂",
    "",
    "Inline $x^2$ and `copy 中文🙂`.",
    "",
    "$$",
    "y = 2x",
    "$$",
    "",
    "```mermaid",
    "flowchart LR",
    "A[Start] --> B[End]",
    "```",
    "",
    `![original image](${png})`,
  ].join("\n");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  const observations = [];
  for (const phase of ["initial", "reentry"]) {
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const frame = page.frameLocator(frameSelector);
    await expect(
      frame.getByRole("heading", { name: "Resources 中文🙂", exact: true }),
    ).toBeVisible();
    await expect(frame.locator(".katex math")).toHaveCount(2);
    await expect(frame.locator(".md-math > code")).toHaveCount(0);
    await expect(frame.locator("pre.md-diagram-mermaid")).toHaveCount(0);
    await expect(frame.locator("img.md-diagram-image")).toHaveCount(1);
    const diagram = frame.locator("img.md-diagram-image");
    await expect(diagram).toHaveAttribute(
      "src",
      /^data:image\/svg\+xml;base64,/u,
    );
    await expect
      .poll(() =>
        diagram.evaluate(
          (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
        ),
      )
      .toBe(true);
    const original = frame.getByRole("img", {
      name: "original image",
      exact: true,
    });
    await expect(original).toHaveAttribute("src", png);
    await expect
      .poll(() =>
        original.evaluate(
          (image: HTMLImageElement) =>
            image.complete && image.naturalWidth === 1,
        ),
      )
      .toBe(true);
    await expect(
      frame.getByRole("button", { name: "复制行内代码", exact: true }),
    ).toBeVisible();
    observations.push({
      phase,
      mathCount: await frame.locator(".katex math").count(),
      diagramLoaded: true,
      originalImageLoaded: true,
    });
    await page.screenshot({ path: info.outputPath(phase + ".png") });
    expect(await source(page)).toBe(text);
  }
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.insertText("X");
  expect(await source(page)).toBe(text + "X");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  expect(errors).toEqual([]);
  await writeFile(
    info.outputPath("resource-proof.json"),
    JSON.stringify(
      {
        observations,
        sourceSha256: hash(text),
        typedSha256: hash(text + "X"),
        undoneSha256: hash(text),
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
});
