import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const graph = "flowchart LR\nA[需求] --> B[发布]";
const markdown =
  "前文\n\n> ~~~mermaid\n> " +
  graph.replaceAll("\n", "\n> ") +
  "\n> ~~~\n\n后文";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const mode = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });
const sourceLines = (page: Page) => editor(page).locator(".cm-line");

async function start(page: Page, source = markdown) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        write: async (items: ClipboardItem[]) => {
          document.body.dataset.diagramClipboardAttempted = "true";
          const blob = await items[0]!.getType("image/png");
          const bitmap = await createImageBitmap(blob);
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const context = canvas.getContext("2d")!;
          context.drawImage(bitmap, 0, 0);
          const hasPaint = context
            .getImageData(0, 0, canvas.width, canvas.height)
            .data.some((value, index) => index % 4 === 3 && value > 0);
          const { width, height } = bitmap;
          bitmap.close();
          document.body.dataset.diagramClipboard = JSON.stringify({
            width,
            height,
            hasPaint,
          });
        },
      },
    });
  });
  await page.goto("/");
  await mode(page, "源码").click();
  await editor(page).fill(source);
  await editor(page).press("ControlOrMeta+Home");
}

async function paletteAction(page: Page, label: string) {
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill(label);
  await palette
    .getByRole("option", { name: "图表：" + label, exact: true })
    .click();
}

test("copies the pointed rendered diagram as a PNG image with its native aspect ratio", async ({
  page,
}) => {
  const other = "\n\n~~~mermaid\nflowchart TD\nA --> B\nB --> C\n~~~";
  await start(page, markdown + other);
  await mode(page, "混合").click();
  await editor(page).press("ControlOrMeta+Home");
  const diagram = page
    .locator('[data-md-complex-widget="mermaid"] svg')
    .first();
  await expect(diagram).toBeVisible();
  expect(await diagram.textContent()).toContain("发布");
  const size = await diagram.evaluate((svg: SVGSVGElement) => {
    const { width, height } = svg.viewBox.baseVal;
    return {
      width: Math.ceil(width * 2),
      height: Math.ceil(height * 2),
      hasPaint: true,
    };
  });
  await diagram.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "图表操作" });
  await menu.getByRole("menuitem", { name: "复制图表为图片" }).click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-diagram-clipboard",
    JSON.stringify(size),
  );
  await expect(editor(page)).toBeFocused();
  await mode(page, "源码").click();
  await expect(sourceLines(page)).toHaveText((markdown + other).split("\n"));
});

test("saves only the selected diagram from the narrow toolbar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await start(page);
  await sourceLines(page).filter({ hasText: "flowchart LR" }).click();
  await page.locator(".format-menu > summary").click();
  const downloadReady = page.waitForEvent("download");
  await page
    .getByRole("region", { name: "图表", exact: true })
    .getByRole("button", { name: "另存图表为 PNG…" })
    .click();
  const download = await downloadReady;
  expect(download.suggestedFilename()).toMatch(/-图表\.png$/u);
  const bytes = await readFile(await download.path());
  expect(bytes.subarray(0, 8)).toEqual(
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );
  expect(bytes.readUInt32BE(16)).toBeGreaterThan(bytes.readUInt32BE(20));
  await expect(editor(page)).toBeFocused();
  await expect(sourceLines(page)).toHaveText(markdown.split("\n"));
});

test("a malformed Mermaid block leaves clipboard and document unchanged", async ({
  page,
}) => {
  const broken = "~~~mermaid\nflowchart LR\nA[遗失结尾\n~~~";
  await start(page, broken);
  await sourceLines(page).filter({ hasText: "A[遗失结尾" }).click();
  await paletteAction(page, "复制图表为图片");
  await expect(page.getByText(/无法生成图表图片/u)).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-diagram-clipboard",
    /.+/u,
  );
  await expect(editor(page)).toBeFocused();
  await expect(sourceLines(page)).toHaveText(broken.split("\n"));
});

test("a slow image render cannot copy after the caret leaves the diagram", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const decode = Object.getOwnPropertyDescriptor(
      HTMLImageElement.prototype,
      "decode",
    )!.value as HTMLImageElement["decode"];
    HTMLImageElement.prototype.decode = async function () {
      await decode.call(this);
      if (!this.src.startsWith("data:image/svg+xml;base64,")) return;
      document.body.dataset.diagramRendering = "pending";
      await new Promise<void>((resolve) => {
        document.addEventListener("finish-diagram-image", () => resolve(), {
          once: true,
        });
      });
    };
    const toBlob = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      "toBlob",
    )!.value as HTMLCanvasElement["toBlob"];
    HTMLCanvasElement.prototype.toBlob = function (callback, ...options) {
      toBlob.call(
        this,
        (blob) => {
          callback(blob);
          document.body.dataset.diagramRendering = "finished";
        },
        ...options,
      );
    };
  });
  await start(page);
  await sourceLines(page).filter({ hasText: "flowchart LR" }).click();
  await paletteAction(page, "复制图表为图片");
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-diagram-rendering", "pending");
  await editor(page).press("ControlOrMeta+Home");
  await page.evaluate(() => {
    document.dispatchEvent(new Event("finish-diagram-image"));
  });
  await expect(body).toHaveAttribute("data-diagram-rendering", "finished");
  await expect(body).not.toHaveAttribute(
    "data-diagram-clipboard-attempted",
    "true",
  );
  await expect(sourceLines(page)).toHaveText(markdown.split("\n"));
});
