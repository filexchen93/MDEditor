import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Script } from "node:vm";
import { expect, test, type Page } from "@playwright/test";
import ts from "typescript";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

async function installLocationWorkspace(page: Page) {
  const source = await readFile(
    new URL("./desktop.spec.ts", import.meta.url),
    "utf8",
  );
  const ast = ts.createSourceFile(
    "desktop.spec.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const declaration = ast.statements.find(
    (node) =>
      ts.isFunctionDeclaration(node) &&
      node.name?.text === "installNativeAdapterMock",
  );
  if (!declaration)
    throw new Error("Existing native workspace fixture is missing");
  const original = declaration.getText(ast);
  const searchMatch =
    /relativePath:\s*"指南\/开始\.md",\s*line:\s*3,\s*column:\s*1,\s*preview:\s*`\$\{query\} 位于工作区文档`,/gu;
  expect([...original.matchAll(searchMatch)]).toHaveLength(1);
  const adapted = original.replace(
    searchMatch,
    'relativePath: "指南/开始.md", line: 5, column: 3, preview: `${query} 位于工作区文档`,',
  );
  const compiled = ts.transpileModule(adapted, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  }).outputText;
  const install = new Script(
    'const nativeMockStateKey = "mdeditor.e2e.native-mock.v1";\n' +
      compiled +
      "\ninstallNativeAdapterMock;",
  ).runInNewContext() as (
    page: Page,
    options: { workspaceMarkdown: string },
  ) => Promise<void>;
  // Persist only a small native fixture; the opened-document response below
  // carries the real large source, as a native adapter would over its wire.
  await install(page, { workspaceMarkdown: "# Placeholder\n\nNative fixture" });
  return { originalSha256: hash(original), adaptedSha256: hash(adapted) };
}

async function readSource(page: Page) {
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

for (const mib of [1, 10])
  for (const [fromMode, toMode] of [
    ["源码", "混合"],
    ["混合", "源码"],
  ] as const) {
    test(`location navigation ${mib} MiB ${fromMode} to ${toMode} keeps workspace search and outline targets visible`, async ({
      page,
    }, info) => {
      const prefix = "Before 中文🙂\n\n",
        tail = "\n\n# Target 中文🙂\n\nEnd";
      const source =
        prefix +
        "a".repeat(mib * 1048576 - Buffer.byteLength(prefix + tail)) +
        tail;
      const position = source.indexOf("Target"),
        typed = source.slice(0, position) + "X" + source.slice(position);
      const fixture = await installLocationWorkspace(page);
      const cases: {
        name: string;
        typedSha256: string;
        undoneSha256: string;
        targetBounds: {
          x: number;
          y: number;
          width: number;
          height: number;
        } | null;
      }[] = [];
      await page.goto("/");
      await page.evaluate(
        ({ source }) => {
          const runtime = window as typeof window & {
            __TAURI_INTERNALS__: {
              invoke: (command: string, payload?: unknown) => Promise<unknown>;
            };
          };
          const invoke = runtime.__TAURI_INTERNALS__.invoke;
          runtime.__TAURI_INTERNALS__.invoke = async (command, payload) => {
            const result = await invoke(command, payload);
            if (command !== "open_workspace_document") return result;
            if (!result || typeof result !== "object" || !("bytes" in result))
              throw new Error("Invalid opened-document fixture");
            const bytes = new TextEncoder().encode(source),
              chunks: string[] = [];
            for (let i = 0; i < bytes.length; i += 24000)
              chunks.push(String.fromCharCode(...bytes.subarray(i, i + 24000)));
            return { ...result, bytes: btoa(chunks.join("")) };
          };
        },
        { source },
      );
      await page.getByRole("radio", { name: fromMode, exact: true }).click();
      await page.locator("details.file-menu > summary").click();
      await page
        .locator("details.file-menu")
        .getByRole("button", { name: "打开文件夹", exact: true })
        .click();
      const workspace = page.getByRole("complementary", { name: "工作区文件" });
      await workspace
        .getByRole("button", { name: "全局搜索", exact: true })
        .click();
      await workspace
        .getByRole("textbox", { name: "搜索工作区内容" })
        .fill("Target");
      await workspace
        .getByRole("button", { name: "搜索", exact: true })
        .click();
      const result = workspace.getByRole("button", {
        name: /指南\/开始\.md:5:3/u,
      });
      await expect(result).toBeVisible();
      const targetLine = () =>
        page
          .locator(".editor-document-host:not([hidden]) .cm-line")
          .filter({ hasText: "Target 中文🙂" })
          .first();
      const verifyTarget = async (name: string) => {
        await expect(editor(page)).toBeFocused();
        await expect(targetLine()).toBeInViewport();
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        await expect(targetLine()).toBeInViewport();
        const targetBounds = await targetLine().boundingBox();
        await page.screenshot({ path: info.outputPath(name + ".png") });
        await page.keyboard.insertText("X");
        const actual = await readSource(page);
        expect(actual === typed).toBe(true);
        await editor(page).press("ControlOrMeta+z");
        const undone = await readSource(page);
        expect(undone === source).toBe(true);
        cases.push({
          name,
          targetBounds,
          typedSha256: hash(actual),
          undoneSha256: hash(undone),
        });
      };
      try {
        await result.click();
        await verifyTarget("fresh-search");
        // Keep the target editor cached in its original mode while changing the
        // global mode in another tab, then navigate directly to a search match.
        await editor(page).press("ControlOrMeta+End");
        await page.getByRole("radio", { name: fromMode, exact: true }).click();
        await page.locator("details.file-menu > summary").click();
        await page
          .locator("details.file-menu")
          .getByRole("button", { name: "新建", exact: true })
          .click();
        await expect(
          page.getByRole("tab", { name: /未命名/u }),
        ).toHaveAttribute("aria-selected", "true");
        await expect(editor(page)).toBeFocused();
        await editor(page).fill("Other");
        await page.getByRole("radio", { name: toMode, exact: true }).click();
        await result.click();
        await verifyTarget("cached-search");
        await editor(page).press("ControlOrMeta+Home");
        await page.getByRole("radio", { name: toMode, exact: true }).click();
        await page.getByRole("button", { name: "大纲", exact: true }).click();
        await page
          .getByRole("navigation", { name: "文档大纲" })
          .getByRole("button", { name: "Target 中文🙂", exact: true })
          .click();
        await verifyTarget("outline");
      } finally {
        if (!page.isClosed()) {
          await page.screenshot({ path: info.outputPath("final.png") });
          await writeFile(
            info.outputPath("location-proof.json"),
            JSON.stringify(
              {
                mib,
                fromMode,
                toMode,
                bytes: Buffer.byteLength(source),
                expectedPosition: position,
                originalSha256: hash(source),
                expectedTypedSha256: hash(typed),
                fixture,
                cases,
                notices: await page.getByRole("status").allTextContents(),
              },
              null,
              2,
            ),
          );
        }
      }
    });
  }
