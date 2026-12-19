import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Script } from "node:vm";
import { expect, test, type Page } from "@playwright/test";
import ts from "typescript";

const source = "Before 中文🙂\n\nTarget 中文🙂\n\nEnd";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

async function installWorkspace(page: Page) {
  const text = await readFile(
    new URL("./desktop.spec.ts", import.meta.url),
    "utf8",
  );
  const ast = ts.createSourceFile(
    "desktop.spec.ts",
    text,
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
  const compiled = ts.transpileModule(original, {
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
  await install(page, { workspaceMarkdown: source });
  return { fileSha256: hash(text), functionSha256: hash(original) };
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

for (const mode of ["源码", "混合", "双栏"])
  for (const intent of ["caret", "selection", "search-focus"] as const) {
    test(`navigation intent ${mode} preserves later ${intent} after active-document search`, async ({
      page,
    }, info) => {
      const fixture = await installWorkspace(page);
      const proof: Record<string, unknown> = {
        mode,
        intent,
        fixture,
        originalSha256: hash(source),
      };
      await page.goto("/");
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await page.locator("details.file-menu > summary").click();
      await page
        .locator("details.file-menu")
        .getByRole("button", { name: "打开文件夹", exact: true })
        .click();
      const workspace = page.getByRole("complementary", { name: "工作区文件" });
      await workspace
        .getByRole("button", { name: "全局搜索", exact: true })
        .click();
      const query = workspace.getByRole("textbox", { name: "搜索工作区内容" });
      await query.fill("Target");
      await workspace
        .getByRole("button", { name: "搜索", exact: true })
        .click();
      const result = workspace.getByRole("button", {
        name: /指南\/开始\.md:3:1/u,
      });
      await expect(result).toBeVisible();
      await result.click();
      await expect(editor(page)).toBeFocused();
      const snapshot = () =>
        page.evaluate(() => {
          const selection = getSelection();
          const element =
            selection?.anchorNode instanceof Element
              ? selection.anchorNode
              : selection?.anchorNode?.parentElement;
          return {
            line: element?.closest(".cm-line")?.textContent ?? null,
            selected: selection?.toString() ?? "",
            focused:
              (document.activeElement instanceof HTMLInputElement
                ? document.activeElement.labels?.[0]?.textContent?.trim()
                : null) ??
              document.activeElement?.getAttribute("aria-label") ??
              document.activeElement?.tagName,
          };
        });
      const initial = await snapshot();
      expect(initial.line).toBe("Target 中文🙂");
      proof.initial = initial;
      try {
        // These public events share one task so later intent precedes any
        // deferred reveal; animation clocks and editor state stay untouched.
        const immediate = await page.evaluate((intent) => {
          const result = [...document.querySelectorAll("button")].find((e) =>
            e.textContent?.includes("指南/开始.md:3:1"),
          );
          if (!result) throw new Error("Search result missing");
          result.click();
          if (intent === "search-focus") {
            const input = [...document.querySelectorAll("input")].find(
              (element) =>
                element.labels?.[0]?.textContent?.trim() === "搜索工作区内容",
            );
            if (!(input instanceof HTMLInputElement))
              throw new Error("Workspace search field missing");
            input.focus();
            input.setSelectionRange(0, 0);
          } else {
            const content = document.querySelector(
              ".editor-document-host:not([hidden]) .cm-content",
            );
            if (!(content instanceof HTMLElement))
              throw new Error("Active editor missing");
            content.focus();
            const apple = /Mac|iPhone|iPad|iPod/u.test(navigator.platform);
            content.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: apple ? "ArrowUp" : "Home",
                code: apple ? "ArrowUp" : "Home",
                ctrlKey: !apple,
                metaKey: apple,
                bubbles: true,
                cancelable: true,
              }),
            );
            if (intent === "selection")
              content.dispatchEvent(
                new KeyboardEvent("keydown", {
                  key: apple ? "ArrowRight" : "End",
                  code: apple ? "ArrowRight" : "End",
                  metaKey: apple,
                  shiftKey: true,
                  bubbles: true,
                  cancelable: true,
                }),
              );
          }
          const selection = getSelection();
          const element =
            selection?.anchorNode instanceof Element
              ? selection.anchorNode
              : selection?.anchorNode?.parentElement;
          return {
            line: element?.closest(".cm-line")?.textContent ?? null,
            selected: selection?.toString() ?? "",
            focused:
              (document.activeElement instanceof HTMLInputElement
                ? document.activeElement.labels?.[0]?.textContent?.trim()
                : null) ??
              document.activeElement?.getAttribute("aria-label") ??
              document.activeElement?.tagName,
          };
        }, intent);
        proof.immediate = immediate;
        if (intent === "search-focus") {
          expect(immediate.focused).toBe("搜索工作区内容");
        } else {
          expect(immediate.line).toBe("Before 中文🙂");
          expect(immediate.selected).toBe(
            intent === "selection" ? "Before 中文🙂" : "",
          );
        }
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        const settled = await snapshot();
        proof.settled = settled;
        await page.screenshot({ path: info.outputPath("settled.png") });
        await page.keyboard.insertText("X");
        const queryValue = await query.inputValue();
        const typed = await readSource(page);
        proof.queryValue = queryValue;
        proof.typedSha256 = hash(typed);
        const expected =
          intent === "caret"
            ? "X" + source
            : intent === "selection"
              ? "X\n\nTarget 中文🙂\n\nEnd"
              : source;
        proof.expectedTypedSha256 = hash(expected);
        expect(typed).toBe(expected);
        if (intent === "search-focus") {
          expect(settled.focused).toBe("搜索工作区内容");
          expect(queryValue).toBe("XTarget");
        } else {
          expect(settled.line).toBe("Before 中文🙂");
          expect(settled.selected).toBe(
            intent === "selection" ? "Before 中文🙂" : "",
          );
          await editor(page).press("ControlOrMeta+z");
          const undone = await readSource(page);
          proof.undoneSha256 = hash(undone);
          expect(undone).toBe(source);
        }
      } finally {
        if (!page.isClosed()) {
          await page.screenshot({ path: info.outputPath("final.png") });
          await writeFile(
            info.outputPath("intent-proof.json"),
            JSON.stringify(proof, null, 2),
          );
        }
      }
    });
  }

async function installModeWorkspace(page: Page, markdown: string) {
  const fixture = await readFile(
    new URL("./desktop.spec.ts", import.meta.url),
    "utf8",
  );
  const ast = ts.createSourceFile(
    "desktop.spec.ts",
    fixture,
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
  const match =
    /relativePath:\s*"指南\/开始\.md",\s*line:\s*3,\s*column:\s*1,\s*preview:\s*`\$\{query\} 位于工作区文档`,/gu;
  expect([...original.matchAll(match)]).toHaveLength(1);
  const adapted = original.replace(
    match,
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
  await install(page, { workspaceMarkdown: "# Placeholder\n\nNative fixture" });
  await page.goto("/");
  await page.evaluate(
    ({ markdown }) => {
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
        const bytes = new TextEncoder().encode(markdown),
          chunks: string[] = [];
        for (let i = 0; i < bytes.length; i += 24000)
          chunks.push(String.fromCharCode(...bytes.subarray(i, i + 24000)));
        return { ...result, bytes: btoa(chunks.join("")) };
      };
    },
    { markdown },
  );
  return { originalSha256: hash(original), adaptedSha256: hash(adapted) };
}

const layouts = ["源码", "混合", "双栏"] as const;
for (const mib of [1, 10])
  for (const fromMode of layouts)
    for (const toMode of layouts) {
      if (fromMode === toMode) continue;
      test(`navigation intent ${mib} MiB ${fromMode} to ${toMode} keeps same-task mode and search visible`, async ({
        page,
      }, info) => {
        const prefix = "Before 中文🙂\n\n",
          tail = "\n\n# Target 中文🙂\n\nEnd";
        const markdown =
          prefix +
          "a".repeat(mib * 1048576 - Buffer.byteLength(prefix + tail)) +
          tail;
        const position = markdown.indexOf("Target"),
          typed = markdown.slice(0, position) + "X" + markdown.slice(position);
        const fixture = await installModeWorkspace(page, markdown);
        const proof: Record<string, unknown> = {
          mib,
          fromMode,
          toMode,
          bytes: Buffer.byteLength(markdown),
          originalSha256: hash(markdown),
          expectedTypedSha256: hash(typed),
          fixture,
        };
        await page.getByRole("radio", { name: fromMode, exact: true }).click();
        await page.locator("details.file-menu > summary").click();
        await page
          .locator("details.file-menu")
          .getByRole("button", { name: "打开文件夹", exact: true })
          .click();
        const workspace = page.getByRole("complementary", {
          name: "工作区文件",
        });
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
        const target = () =>
          page
            .locator(".editor-document-host:not([hidden]) .cm-line")
            .filter({ hasText: "Target 中文🙂" })
            .first();
        await expect(result).toBeVisible();
        await result.click();
        await expect(editor(page)).toBeFocused();
        await expect(target()).toBeInViewport();
        proof.freshVisible = true;
        await editor(page).press("ControlOrMeta+Home");
        await expect(
          page
            .locator(".editor-document-host:not([hidden]) .cm-line")
            .filter({ hasText: "Before 中文🙂" })
            .first(),
        ).toBeInViewport();
        try {
          await page
            .getByRole("radio", { name: toMode, exact: true })
            .evaluate((button) => {
              if (!(button instanceof HTMLElement))
                throw new Error("Mode button missing");
              button.click();
              const result = [...document.querySelectorAll("button")].find(
                (element) => element.textContent?.includes("指南/开始.md:5:3"),
              );
              if (!result) throw new Error("Search result missing");
              result.click();
            });
          for (let sample = 0; sample < 3; sample++) {
            await page.evaluate(
              () =>
                new Promise<void>((resolve) =>
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => resolve()),
                  ),
                ),
            );
            await expect(editor(page)).toBeFocused();
            await expect(target()).toBeInViewport();
          }
          await expect(
            page.getByRole("radio", { name: toMode, exact: true }),
          ).toHaveAttribute("aria-checked", "true");
          proof.stableSamples = 3;
          proof.targetBounds = await target().boundingBox();
          await page.screenshot({ path: info.outputPath("settled.png") });
          await page.keyboard.insertText("X");
          const actual = await readSource(page);
          proof.typedSha256 = hash(actual);
          expect(actual === typed).toBe(true);
          await editor(page).press("ControlOrMeta+z");
          const undone = await readSource(page);
          proof.undoneSha256 = hash(undone);
          expect(undone === markdown).toBe(true);
          await editor(page).press("ControlOrMeta+Shift+z");
          const redone = await readSource(page);
          proof.redoneSha256 = hash(redone);
          expect(redone === typed).toBe(true);
        } finally {
          if (!page.isClosed()) {
            await page.screenshot({ path: info.outputPath("final.png") });
            proof.notices = await page.getByRole("status").allTextContents();
            await writeFile(
              info.outputPath("mode-intent-proof.json"),
              JSON.stringify(proof, null, 2),
            );
          }
        }
      });
    }

for (const order of ["search-mode", "mode-search-revert"] as const)
  for (const mib of [1, 10])
    for (const fromMode of layouts)
      for (const toMode of layouts) {
        if (fromMode === toMode) continue;
        test(`navigation intent ${mib} MiB ${fromMode} to ${toMode} keeps ${order} mode and search visible`, async ({
          page,
        }, info) => {
          const prefix = "Before 中文🙂\n\n",
            tail = "\n\n# Target 中文🙂\n\nEnd";
          const markdown =
            prefix +
            "a".repeat(mib * 1048576 - Buffer.byteLength(prefix + tail)) +
            tail;
          const position = markdown.indexOf("Target"),
            typed =
              markdown.slice(0, position) + "X" + markdown.slice(position);
          const fixture = await installModeWorkspace(page, markdown);
          const expectedMode = order === "search-mode" ? toMode : fromMode;
          const proof: Record<string, unknown> = {
            order,
            mib,
            fromMode,
            toMode,
            bytes: Buffer.byteLength(markdown),
            originalSha256: hash(markdown),
            expectedTypedSha256: hash(typed),
            fixture,
          };
          await page
            .getByRole("radio", { name: fromMode, exact: true })
            .click();
          await page.locator("details.file-menu > summary").click();
          await page
            .locator("details.file-menu")
            .getByRole("button", { name: "打开文件夹", exact: true })
            .click();
          const workspace = page.getByRole("complementary", {
            name: "工作区文件",
          });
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
          const target = () =>
            page
              .locator(".editor-document-host:not([hidden]) .cm-line")
              .filter({ hasText: "Target 中文🙂" })
              .first();
          await expect(result).toBeVisible();
          await result.click();
          await expect(editor(page)).toBeFocused();
          await expect(target()).toBeInViewport();
          proof.freshVisible = true;
          await editor(page).press("ControlOrMeta+Home");
          await expect(
            page
              .locator(".editor-document-host:not([hidden]) .cm-line")
              .filter({ hasText: "Before 中文🙂" })
              .first(),
          ).toBeInViewport();
          try {
            await page.evaluate(
              ({ order, fromMode, toMode }) => {
                const modeButton = (name: string) =>
                  [
                    ...document.querySelectorAll<HTMLElement>(
                      '.mode-switch [role="radio"]',
                    ),
                  ].find((e) => e.textContent?.trim() === name);
                const from = modeButton(fromMode),
                  to = modeButton(toMode);
                const result = [...document.querySelectorAll("button")].find(
                  (e) => e.textContent?.includes("指南/开始.md:5:3"),
                );
                if (!from || !to || !result)
                  throw new Error("Public action controls missing");
                if (order === "search-mode") {
                  result.click();
                  to.click();
                } else {
                  to.click();
                  result.click();
                  from.click();
                }
              },
              { order, fromMode, toMode },
            );
            for (let sample = 0; sample < 3; sample++) {
              await page.evaluate(
                () =>
                  new Promise<void>((resolve) =>
                    requestAnimationFrame(() =>
                      requestAnimationFrame(() => resolve()),
                    ),
                  ),
              );
              await expect(editor(page)).toBeFocused();
              await expect(target()).toBeInViewport();
            }
            await expect(
              page.getByRole("radio", { name: expectedMode, exact: true }),
            ).toHaveAttribute("aria-checked", "true");
            const renderedEditor = page.locator(
              ".editor-document-host:not([hidden]) .cm-editor",
            );
            if (expectedMode === "混合")
              await expect(renderedEditor).toHaveClass(/\bcm-md-hybrid\b/u);
            else
              await expect(renderedEditor).not.toHaveClass(/\bcm-md-hybrid\b/u);
            proof.expectedMode = expectedMode;
            proof.stableSamples = 3;
            proof.targetBounds = await target().boundingBox();
            await page.screenshot({ path: info.outputPath("settled.png") });
            await page.keyboard.insertText("X");
            const actual = await readSource(page);
            proof.typedSha256 = hash(actual);
            expect(actual === typed).toBe(true);
            await editor(page).press("ControlOrMeta+z");
            const undone = await readSource(page);
            proof.undoneSha256 = hash(undone);
            expect(undone === markdown).toBe(true);
            await editor(page).press("ControlOrMeta+Shift+z");
            const redone = await readSource(page);
            proof.redoneSha256 = hash(redone);
            expect(redone === typed).toBe(true);
          } finally {
            if (!page.isClosed()) {
              await page.screenshot({ path: info.outputPath("final.png") });
              proof.notices = await page.getByRole("status").allTextContents();
              await writeFile(
                info.outputPath("action-order-proof.json"),
                JSON.stringify(proof, null, 2),
              );
            }
          }
        });
      }
