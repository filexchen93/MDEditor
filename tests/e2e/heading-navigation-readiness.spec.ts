import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Script } from "node:vm";
import { expect, test, type Page } from "@playwright/test";
import ts from "typescript";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const padding = Array.from(
  { length: 80 },
  (_, i) => `Spacing ${i} 中文🙂.\n`,
).join("\n");
const fixtures = [
  {
    name: "ordinary heading",
    source: `[Go](#target)\n\n${padding}\n# Target\n\nEnd`,
    target: "Target",
  },
  {
    name: "reserved duplicate suffix",
    source: `[Go](#md-heading-foo-3)\n\n# Foo\n\n# Foo-2\n\n${padding}\n# Foo\n\nEnd`,
    target: "Foo",
    last: true,
  },
  {
    name: "document start",
    source: `[Go](#)\n\n${padding}\n# Target\n\nEnd`,
    target: "",
  },
];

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

async function installHeadingWorkspace(page: Page) {
  // Reuse the existing native fixture without importing its registered tests.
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
  if (!declaration) throw new Error("Native workspace fixture is missing");
  const compiled = ts.transpileModule(declaration.getText(ast), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  }).outputText;
  const fixtureSource =
    'const nativeMockStateKey = "mdeditor.e2e.native-mock.v1";\n' +
    compiled +
    "\ninstallNativeAdapterMock;";
  const installNativeMock = new Script(fixtureSource, {
    filename: "heading-native-workspace-fixture.js",
  }).runInNewContext() as (
    page: Page,
    options: { workspaceMarkdown: string },
  ) => Promise<void>;
  await installNativeMock(page, {
    workspaceMarkdown: "[Go](../README.md#目标)\n\nEnd",
  });
}

for (const mib of [1, 10]) {
  test(`workspace heading navigation ${mib} MiB owns focus across fresh and cached target tabs`, async ({
    page,
  }, info) => {
    const prefix = "Before\n\n",
      tail = "\n\n# 目标\n\nEnd";
    const source =
      prefix +
      "a".repeat(mib * 1048576 - Buffer.byteLength(prefix + tail)) +
      tail;
    const position = source.indexOf("目标");
    const expectedTyped =
      source.slice(0, position) + "X" + source.slice(position);
    const cases: {
      cached: boolean;
      typedSha256: string;
      undoneSha256: string;
    }[] = [];
    await installHeadingWorkspace(page);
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
          if (command !== "open_workspace_link") return result;
          if (
            !result ||
            typeof result !== "object" ||
            !("document" in result) ||
            !result.document ||
            typeof result.document !== "object"
          )
            throw new Error("Invalid linked-document fixture");
          const bytes = new TextEncoder().encode(source),
            chunks: string[] = [];
          for (let i = 0; i < bytes.length; i += 24000)
            chunks.push(String.fromCharCode(...bytes.subarray(i, i + 24000)));
          return {
            ...result,
            document: { ...result.document, bytes: btoa(chunks.join("")) },
          };
        };
      },
      { source },
    );
    await page.locator("details.file-menu > summary").click();
    await page
      .locator("details.file-menu")
      .getByRole("button", { name: "打开文件夹", exact: true })
      .click();
    await page
      .getByRole("complementary", { name: "工作区文件" })
      .getByRole("button", { name: "开始.md", exact: true })
      .click();
    try {
      for (const cached of [false, true]) {
        if (cached) {
          await page.getByRole("tab", { name: /开始\.md/u }).click();
          await editor(page).press("ControlOrMeta+End");
          await page.getByRole("radio", { name: "混合", exact: true }).click();
          await page
            .locator(".cm-md-link")
            .filter({ hasText: "Go" })
            .click({ modifiers: ["ControlOrMeta"] });
        } else {
          await page.getByRole("radio", { name: "源码", exact: true }).click();
          await editor(page).press("ControlOrMeta+Home");
          await editor(page).press("ArrowRight");
          await editor(page).press("ArrowRight");
          await editor(page).press("ControlOrMeta+Enter");
        }
        await expect(
          page.getByRole("tab", { name: /README\.md/u }),
        ).toBeVisible();
        await expect(page.getByRole("status")).toContainText(
          "已定位到当前文档标题",
        );
        await expect(editor(page)).toBeFocused();
        const targetLine = page
          .locator(".editor-document-host:not([hidden]) .cm-line")
          .filter({ hasText: "目标" })
          .first();
        await expect(targetLine).toBeInViewport();
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        await expect(targetLine).toBeInViewport();
        await page.screenshot({
          path: info.outputPath(cached ? "cached.png" : "fresh.png"),
        });
        await page.keyboard.insertText("X");
        const typed = await readSource(page);
        expect(typed === expectedTyped).toBe(true);
        await editor(page).press("ControlOrMeta+z");
        const undone = await readSource(page);
        expect(undone === source).toBe(true);
        cases.push({
          cached,
          typedSha256: hash(typed),
          undoneSha256: hash(undone),
        });
      }
    } finally {
      if (!page.isClosed()) {
        await page.screenshot({ path: info.outputPath("final.png") });
        await writeFile(
          info.outputPath("workspace-navigation-proof.json"),
          JSON.stringify(
            {
              mib,
              bytes: Buffer.byteLength(source),
              expectedPosition: position,
              originalSha256: hash(source),
              expectedTypedSha256: hash(expectedTyped),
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

for (const mode of ["源码", "混合"] as const)
  for (const fixture of fixtures)
    test(`${mode} heading navigation reaches ${fixture.name} and preserves continued typing and undo`, async ({
      page,
    }, info) => {
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(fixture.source);
      const expectedPosition =
        fixture.target === ""
          ? 0
          : fixture.last
            ? fixture.source.lastIndexOf(fixture.target)
            : fixture.source.indexOf(fixture.target);
      let typed: string | undefined, undone: string | undefined;
      try {
        if (mode === "混合") {
          // Bring the link's block into the virtualized viewport while keeping
          // the caret in the next paragraph, so the link remains a preview.
          await editor(page).press("ControlOrMeta+Home");
          await editor(page).press("ArrowDown");
          await editor(page).press("ArrowDown");
          await page.getByRole("radio", { name: mode, exact: true }).click();
          const link = page
            .locator(".cm-md-link")
            .filter({ hasText: "Go" })
            .first();
          await expect(link).toBeVisible();
          await link.click({ modifiers: ["ControlOrMeta"] });
        } else {
          await editor(page).press("ControlOrMeta+Home");
          await editor(page).press("ArrowRight");
          await editor(page).press("ArrowRight");
          await editor(page).press("ControlOrMeta+Enter");
        }
        await expect(page.getByRole("status")).toContainText(
          fixture.target === "" ? "已定位到文档开头" : "已定位到当前文档标题",
        );
        await expect(editor(page)).toBeFocused();
        await page.screenshot({ path: info.outputPath("navigation.png") });
        await page.keyboard.insertText("X");
        typed = await readSource(page);
        expect(typed).toBe(
          fixture.source.slice(0, expectedPosition) +
            "X" +
            fixture.source.slice(expectedPosition),
        );
        await editor(page).press("ControlOrMeta+z");
        undone = await readSource(page);
        expect(undone).toBe(fixture.source);
      } finally {
        if (!page.isClosed()) {
          await page.screenshot({ path: info.outputPath("final.png") });
          const notices = await page.getByRole("status").allTextContents();
          const final = await readSource(page);
          await writeFile(
            info.outputPath("navigation-proof.json"),
            JSON.stringify(
              {
                mode,
                fixture: fixture.name,
                expectedPosition,
                originalSha256: hash(fixture.source),
                typedSha256: typed === undefined ? null : hash(typed),
                expectedTypedSha256: hash(
                  fixture.source.slice(0, expectedPosition) +
                    "X" +
                    fixture.source.slice(expectedPosition),
                ),
                undoneSha256: undone === undefined ? null : hash(undone),
                finalSha256: hash(final),
                notices,
              },
              null,
              2,
            ),
          );
        }
      }
    });
