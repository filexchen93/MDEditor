import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile, writeFile } from "node:fs/promises";
import {
  createUntitledSession,
  createWorkspaceRecoverySnapshot,
  parseRecoverySnapshot,
  recordEdit,
  serializeRecoverySnapshot,
  type ApplicationSession,
} from "@mdeditor/document-session";

const nativeMockStateKey = "mdeditor.e2e.native-mock.v1";
const redoShortcut =
  process.platform === "darwin" ? "Meta+Shift+z" : "Control+y";
const linkModifier: "Meta" | "Control" =
  process.platform === "darwin" ? "Meta" : "Control";

test.describe("palette selection during native updates", () => {
  async function activeLabel(input: Locator) {
    return input.evaluate((element) => {
      const id = element.getAttribute("aria-activedescendant");
      return id
        ? document.getElementById(id)?.getAttribute("aria-label")
        : null;
    });
  }

  async function openPalette(page: Page) {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "命令面板" });
    return {
      palette,
      input: palette.getByRole("combobox", { name: "搜索命令" }),
    };
  }

  async function selectSave(palette: Locator, input: Locator) {
    await input.fill("文件");
    const available = palette.getByRole("option", { disabled: false });
    const labels = await available.evaluateAll((options) =>
      options.map((option) => option.getAttribute("aria-label")),
    );
    const index = labels.indexOf("文件：保存");
    expect(index).toBeGreaterThanOrEqual(0);
    for (let step = 0; step < index; step++) await input.press("ArrowDown");
    await expect.poll(() => activeLabel(input)).toBe("文件：保存");
  }

  async function openExternalFile(page: Page, name: string, source: string) {
    await page.evaluate(
      ({ name, source }) => {
        const runtime = window as typeof window & {
          __MDEDITOR_E2E_EMIT_EXTERNAL__: (
            name: string,
            source: string,
          ) => void;
        };
        runtime.__MDEDITOR_E2E_EMIT_EXTERNAL__(name, source);
      },
      { name, source },
    );
    await expect(
      page.locator(
        '[role="tab"][aria-controls="editor-workspace"][aria-selected="true"]',
      ),
    ).toContainText(name);
  }

  async function startPendingSave(page: Page) {
    await installNativeAdapterMock(page, {
      startupMarkdown: "前文 中文🙂 后文",
    });
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect.poll(() => readEditorSource(editor)).toBe("前文 中文🙂 后文");
    let releaseSave = () => {};
    const pendingSave = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    let saving = false;
    await page.exposeFunction("waitForPaletteSave", async () => {
      saving = true;
      await pendingSave;
    });
    await page.evaluate(() => {
      const runtime = window as typeof window & {
        __TAURI_INTERNALS__: {
          invoke: (command: string, payload?: unknown) => Promise<unknown>;
        };
        waitForPaletteSave: () => Promise<void>;
      };
      const invoke = runtime.__TAURI_INTERNALS__.invoke;
      runtime.__TAURI_INTERNALS__.invoke = async (command, payload) => {
        if (command === "save_document") await runtime.waitForPaletteSave();
        return invoke(command, payload);
      };
    });
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect.poll(() => saving).toBe(true);
    return { editor, releaseSave };
  }

  test("keeps the initial command when a pending save enables earlier results", async ({
    page,
  }) => {
    const { editor, releaseSave } = await startPendingSave(page);
    const { palette, input } = await openPalette(page);
    await expect.poll(() => activeLabel(input)).toBe("查找 / 替换");
    releaseSave();
    await expect(
      palette.getByRole("option", { name: "文件：保存", exact: true }),
    ).toBeEnabled();
    await expect.poll(() => activeLabel(input)).toBe("查找 / 替换");
    await expect(input).toBeFocused();
    await input.press("Escape");
    await expect.poll(() => readEditorSource(editor)).toBe("前文 中文🙂 后文");
    expect(
      (await readNativeMockState(page)).commands.filter(
        (c) => c === "save_document",
      ),
    ).toHaveLength(1);
  });

  test("keeps an explicitly navigated command when a pending save completes", async ({
    page,
  }) => {
    const { releaseSave } = await startPendingSave(page);
    const { palette, input } = await openPalette(page);
    await input.press("ArrowDown");
    await expect.poll(() => activeLabel(input)).toBe("视图：切换大纲");
    releaseSave();
    await expect(
      palette.getByRole("option", { name: "文件：保存", exact: true }),
    ).toBeEnabled();
    await expect.poll(() => activeLabel(input)).toBe("视图：切换大纲");
    await input.press("Enter");
    await expect(palette).toHaveCount(0);
  });

  test("newly available results wait for a deliberate selection", async ({
    page,
  }) => {
    const { editor, releaseSave } = await startPendingSave(page);
    const { palette, input } = await openPalette(page);
    await input.fill("保存");
    await expect(input).not.toHaveAttribute("aria-activedescendant");
    releaseSave();
    await expect(
      palette.getByRole("option", { name: "文件：保存", exact: true }),
    ).toBeEnabled();
    await expect(input).not.toHaveAttribute("aria-activedescendant");
    await input.press("Enter");
    await expect(palette).toBeVisible();
    expect(
      (await readNativeMockState(page)).commands.filter(
        (c) => c === "save_document",
      ),
    ).toHaveLength(1);
    await input.press("ArrowDown");
    await expect.poll(() => activeLabel(input)).toBe("文件：保存");
    await input.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect
      .poll(
        async () =>
          (await readNativeMockState(page)).commands.filter(
            (c) => c === "save_document",
          ).length,
      )
      .toBe(2);
    await expect.poll(() => readEditorSource(editor)).toBe("前文 中文🙂 后文");
  });

  for (const recovery of ["ArrowDown", "ArrowUp", "query"]) {
    test(`unavailable selected command cannot execute a replacement before ${recovery}`, async ({
      page,
    }, info) => {
      await installNativeAdapterMock(page, {
        startupMarkdown: "前文 中文🙂 后文",
      });
      await page.goto("/");
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      await expect
        .poll(() => readEditorSource(editor))
        .toBe("前文 中文🙂 后文");
      const { palette, input } = await openPalette(page);
      await selectSave(palette, input);
      await openExternalFile(page, "只读更新.md", "只读 中文🙂\r原文");
      await expect(
        palette.getByRole("option", { name: "文件：保存", exact: true }),
      ).toBeDisabled();
      await expect(input).not.toHaveAttribute("aria-activedescendant");
      await expect(palette.getByRole("option", { selected: true })).toHaveCount(
        0,
      );
      await input.press("Enter");
      await expect(palette).toBeVisible();
      await expect(input).toBeFocused();
      expect((await readNativeMockState(page)).commands).not.toContain(
        "save_document_as",
      );
      await page.screenshot({
        path: info.outputPath("selection-unavailable.png"),
      });
      const available = palette.locator(
        ".command-results button:not(:disabled)",
      );
      const expected =
        recovery === "ArrowUp"
          ? await available.last().getAttribute("aria-label")
          : await available.first().getAttribute("aria-label");
      if (recovery === "query") {
        await input.fill("文件 ");
      } else {
        await input.press(recovery);
      }
      await expect.poll(() => activeLabel(input)).toBe(expected);
      await input.press("Escape");
      await editor.focus();
      await editor.press("ControlOrMeta+a");
      const source = await editor.evaluate((element) => {
        const clipboardData = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
        return clipboardData.getData("text/plain");
      });
      expect(source).toBe("只读 中文🙂\r原文");
      await expect(page.getByRole("tab")).toHaveCount(2);
    });
  }

  for (const returnToOriginal of [false, true]) {
    test(`external open clears a pending Save selection, return to original=${returnToOriginal}`, async ({
      page,
    }) => {
      await installNativeAdapterMock(page, { startupMarkdown: "原稿 中文🙂" });
      await page.goto("/");
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      await expect.poll(() => readEditorSource(editor)).toBe("原稿 中文🙂");
      const { palette, input } = await openPalette(page);
      await selectSave(palette, input);
      const destination = returnToOriginal ? "启动.md" : "另一篇.md";
      if (returnToOriginal) {
        await openExternalFile(page, "只读更新.md", "只读\r原文");
        await expect(input).not.toHaveAttribute("aria-activedescendant");
      }
      await openExternalFile(page, destination, "另一篇可编辑正文");
      await expect(
        palette.getByRole("option", { name: "文件：保存", exact: true }),
      ).toBeEnabled();
      await expect(input).toHaveValue("文件");
      await expect(input).not.toHaveAttribute("aria-activedescendant");
      await input.press("Enter");
      await expect(palette).toBeVisible();
      await expect(input).toBeFocused();
      expect((await readNativeMockState(page)).commands).not.toContain(
        "save_document",
      );
      await input.fill("文件 保存");
      await expect.poll(() => activeLabel(input)).toBe("文件：保存");
      await input.press("Enter");
      await expect(palette).toHaveCount(0);
      await expect
        .poll(async () => (await readNativeMockState(page)).lastSavedPath)
        .toBe(`C:\\验收\\${destination}`);
      await expect
        .poll(() => readEditorSource(editor))
        .toBe(returnToOriginal ? "原稿 中文🙂" : "另一篇可编辑正文");
    });
  }
});

async function normalizeSnapshotHeight(
  page: Page,
  png: Buffer,
  expectedHeight: number,
): Promise<Buffer> {
  const actualHeight = png.readUInt32BE(20);
  if (Math.abs(actualHeight - expectedHeight) > 8) {
    throw new Error(
      `Screenshot height changed from ${expectedHeight} to ${actualHeight}`,
    );
  }
  if (actualHeight === expectedHeight) return png;

  const encoded = await page.evaluate(
    async ({ base64, height }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("Canvas 2D context unavailable");
      context.drawImage(image, 0, 0);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    { base64: png.toString("base64"), height: expectedHeight },
  );
  if (encoded === undefined) throw new Error("PNG encoding failed");
  return Buffer.from(encoded, "base64");
}

async function openFileMenu(page: Page) {
  await page.locator("details.file-menu > summary").click();
}

async function clickFileAction(page: Page, name: string) {
  await openFileMenu(page);
  await page
    .locator("details.file-menu")
    .getByRole("button", { name, exact: true })
    .click();
}

interface NativeMockState {
  readonly applicationSession: ApplicationSession | null;
  readonly diskDocuments: Readonly<
    Record<
      string,
      {
        readonly bytes: readonly number[];
        readonly diskFingerprint: string;
      } | null
    >
  >;
  readonly revealedDocuments: readonly string[];
  readonly lastProtectedPath: string | null;
  readonly startupDelivered: boolean;
  readonly recovery: readonly number[] | null;
  readonly recoveryRequestedRevisions: readonly number[];
  readonly savedMarkdown: readonly number[] | null;
  readonly exportedHtml: readonly number[] | null;
  readonly exportedPdfHtml: readonly number[] | null;
  readonly exportedPdfName: string | null;
  readonly exportedImage: readonly number[] | null;
  readonly exportedDocx: readonly number[] | null;
  readonly exportedDocxName: string | null;
  readonly exportedDocxReferenceId: string | null;
  readonly docxReference: { readonly id: string; readonly name: string } | null;
  readonly recent: readonly string[];
  readonly recentWorkspaces?: readonly string[];
  readonly workspacePickerHints?: readonly (string | null)[];
  readonly commands: readonly string[];
  readonly confirmationMessages: readonly string[];
  readonly externalUrls: readonly string[];
  readonly renamedPaths: readonly { fromPath: string; toPath: string }[];
  readonly lastSavedPath: string | null;
}

interface NativeAdapterMockOptions {
  readonly workspaceMarkdown?: string;
  readonly workspaceLinkFile?: string;
  readonly workspaceMissingLinkFile?: string;
  readonly workspaceLinkMarkdown?: string;
  readonly changedWorkspaceLinkMarkdown?: string;
  readonly workspacePickerSelections?: readonly (string | null)[];
  readonly restoreSavedSession?: boolean;
  readonly initialApplicationSession?: ApplicationSession;
  readonly failSessionRestore?: boolean;
  readonly externalMarkdown?: string;
  readonly saveAsPath?: string;
  readonly startupOnlyOnce?: boolean;
  readonly initialRecovery?: readonly number[];
  readonly recoverySaveDelayMs?: number;
  readonly recoverySaveFailures?: number;
  readonly startupMarkdown?: string;
  readonly rejectConfirmation?: boolean;
  readonly confirmationResults?: readonly ("Ok" | "Cancel")[];
  readonly cancelSaveAs?: boolean;
  readonly cancelExport?: boolean;
  readonly pdfExportFailure?: boolean;
  readonly saveDocumentFailures?: number;
  readonly failWorkspaceImageRead?: boolean;
  readonly pandocAvailable?: boolean;
  readonly docxWarnings?: readonly string[];
  readonly failDocxTemplateLoad?: boolean;
  readonly failExternalUrlOpen?: boolean;
  readonly renameDocumentFailures?: number;
  readonly renameLinkPreview?: "closed" | "open" | "truncated";
  readonly largeWorkspaceFiles?: number;
}

async function installNativeAdapterMock(
  page: Page,
  options: NativeAdapterMockOptions = {},
) {
  await page.addInitScript(
    ({ stateKey, options }) => {
      interface MutableNativeMockState {
        applicationSession: ApplicationSession | null;
        diskDocuments: Record<
          string,
          { bytes: number[]; diskFingerprint: string } | null
        >;
        revealedDocuments: string[];
        lastProtectedPath: string | null;
        startupDelivered: boolean;
        recovery: number[] | null;
        recoveryRequestedRevisions: number[];
        savedMarkdown: number[] | null;
        exportedHtml: number[] | null;
        exportedPdfHtml: number[] | null;
        exportedPdfName: string | null;
        exportedImage: number[] | null;
        exportedDocx: number[] | null;
        exportedDocxName: string | null;
        exportedDocxReferenceId: string | null;
        docxReference: { id: string; name: string } | null;
        recent: string[];
        recentWorkspaces?: string[];
        workspacePickerHints?: (string | null)[];
        commands: string[];
        confirmationMessages: string[];
        externalUrls: string[];
        renamedPaths: { fromPath: string; toPath: string }[];
        lastSavedPath: string | null;
      }

      const emptyState = (): MutableNativeMockState => ({
        applicationSession: options.initialApplicationSession ?? null,
        diskDocuments: {},
        revealedDocuments: [],
        lastProtectedPath: null,
        startupDelivered: false,
        recovery: options.initialRecovery ? [...options.initialRecovery] : null,
        recoveryRequestedRevisions: [],
        savedMarkdown: null,
        exportedHtml: null,
        exportedPdfHtml: null,
        exportedPdfName: null,
        exportedImage: null,
        exportedDocx: null,
        exportedDocxName: null,
        exportedDocxReferenceId: null,
        docxReference: null,
        recent: [],
        commands: [],
        confirmationMessages: [],
        externalUrls: [],
        renamedPaths: [],
        lastSavedPath: null,
      });
      const loadState = (): MutableNativeMockState => {
        try {
          const serialized = localStorage.getItem(stateKey);
          return serialized === null
            ? emptyState()
            : (JSON.parse(serialized) as MutableNativeMockState);
        } catch {
          return emptyState();
        }
      };
      const saveState = (state: MutableNativeMockState) =>
        localStorage.setItem(stateKey, JSON.stringify(state));
      let confirmationIndex = 0;
      let saveDocumentFailuresRemaining = options.saveDocumentFailures ?? 0;
      let recoverySaveFailuresRemaining = options.recoverySaveFailures ?? 0;
      let failDocxTemplateLoad = options.failDocxTemplateLoad === true;
      let renameDocumentFailuresRemaining = options.renameDocumentFailures ?? 0;
      let workspaceRevision = 0;
      const importedImageDataNames = new Map<string, number>();
      const createdWorkspaceEntries: Array<{
        relativePath: string;
        name: string;
        kind: "directory" | "file";
        bytes: number | null;
      }> = [];
      let nextCallbackId = 1;
      let nextEventListenerId = 1;
      const encodeWireBytes = (bytes: readonly number[]): string => {
        const chunks: string[] = [];
        for (let offset = 0; offset < bytes.length; offset += 24 * 1024) {
          chunks.push(
            btoa(
              String.fromCharCode(...bytes.slice(offset, offset + 24 * 1024)),
            ),
          );
        }
        return chunks.join("");
      };
      const decodeWireBytes = (encoded: unknown): number[] => {
        if (typeof encoded !== "string") {
          throw new Error("Native byte payload must use Base64 strings");
        }
        return Array.from(atob(encoded), (character) =>
          character.charCodeAt(0),
        );
      };
      const wireResponse = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(wireResponse);
        if (value === null || typeof value !== "object") return value;
        return Object.fromEntries(
          Object.entries(value).map(([key, item]: [string, unknown]) => [
            key,
            key === "bytes" && Array.isArray(item)
              ? encodeWireBytes(item as number[])
              : wireResponse(item),
          ]),
        );
      };
      const callbacks = new Map<number, (payload: unknown) => void>();
      const eventListeners = new Map<
        number,
        { readonly event: string; readonly handler: number }
      >();
      const runtime = globalThis as typeof globalThis & { isTauri?: boolean };
      runtime.isTauri = true;
      const workspaceRoot = "C:\\文档 仓库";
      let workspaceEntries = [
        {
          relativePath: "指南",
          name: "指南",
          kind: "directory",
          bytes: null,
        },
        {
          relativePath: "指南/开始.md",
          name: "开始.md",
          kind: "file",
          bytes: 25,
        },
        {
          relativePath: "图片",
          name: "图片",
          kind: "directory",
          bytes: null,
        },
        {
          relativePath: "图片/封面.png",
          name: "封面.png",
          kind: "file",
          bytes: 1024,
        },
      ];
      if (options.workspaceLinkFile)
        workspaceEntries.push({
          relativePath: options.workspaceLinkFile,
          name: options.workspaceLinkFile,
          kind: "file",
          bytes: 20,
        });
      for (let index = 0; index < (options.largeWorkspaceFiles ?? 0); index++) {
        workspaceEntries.push({
          relativePath: `远端-${String(index).padStart(4, "0")}.md`,
          name: `远端-${String(index).padStart(4, "0")}.md`,
          kind: "file",
          bytes: index,
        });
      }
      const openedWorkspace = () => ({
        root: workspaceRoot,
        name: "文档 仓库",
        entries: [
          ...workspaceEntries,
          ...(workspaceRevision === 0
            ? []
            : [
                {
                  relativePath: "外部新增.md",
                  name: "外部新增.md",
                  kind: "file" as const,
                  bytes: 18,
                },
              ]),
          ...createdWorkspaceEntries,
        ],
      });
      const allWorkspaceEntries = () => [
        ...workspaceEntries,
        ...createdWorkspaceEntries,
      ];

      const synchronizeImageLinks = (
        state: MutableNativeMockState,
        request: {
          expectedPreview: {
            updates: readonly {
              documentRelativePath: string;
              fromTarget: string;
              toTarget: string;
            }[];
          };
          openDocumentFingerprints: Record<string, string>;
        },
      ) => {
        const openUpdates = [];
        for (const [path, fingerprint] of Object.entries(
          request.openDocumentFingerprints,
        )) {
          const stored = state.diskDocuments[path];
          if (!stored || stored.diskFingerprint !== fingerprint)
            throw new Error("图片引用的打开快照已变化");
          const text = new TextDecoder().decode(Uint8Array.from(stored.bytes));
          const relativePath = path
            .slice(workspaceRoot.length + 1)
            .replaceAll("\\", "/");
          const changes = request.expectedPreview.updates
            .filter((update) => update.documentRelativePath === relativePath)
            .map((update) => {
              const from = text.indexOf(update.fromTarget);
              if (from < 0) throw new Error("图片引用未找到");
              return {
                from,
                to: from + update.fromTarget.length,
                insert: update.toTarget,
              };
            })
            .sort((a, b) => a.from - b.from);
          let rewritten = text;
          for (const change of [...changes].reverse())
            rewritten =
              rewritten.slice(0, change.from) +
              change.insert +
              rewritten.slice(change.to);
          const diskFingerprint = "mock-image-links";
          state.diskDocuments[path] = {
            bytes: [...new TextEncoder().encode(rewritten)],
            diskFingerprint,
          };
          openUpdates.push({
            originalPath: path,
            path,
            diskFingerprint,
            changes,
          });
        }
        return {
          changedDocuments: [
            ...new Set(
              request.expectedPreview.updates.map(
                (update) => update.documentRelativePath,
              ),
            ),
          ],
          openUpdates,
        };
      };

      const eventRuntime = window as typeof window & {
        __TAURI_EVENT_PLUGIN_INTERNALS__?: {
          unregisterListener: (event: string, eventId: number) => void;
        };
        __MDEDITOR_E2E_EMIT_WORKSPACE__?: () => void;
        __MDEDITOR_E2E_EMIT_EXTERNAL__?: (name: string, source: string) => void;
        __MDEDITOR_E2E_EMIT_IMAGE_DROP__?: (path: string) => void;
      };
      eventRuntime.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
        unregisterListener: (_event, eventId) => {
          eventListeners.delete(eventId);
        },
      };
      eventRuntime.__MDEDITOR_E2E_EMIT_WORKSPACE__ = () => {
        workspaceRevision += 1;
        for (const [id, listener] of eventListeners) {
          if (listener.event !== "workspace-changed") continue;
          callbacks.get(listener.handler)?.({
            event: listener.event,
            id,
            payload: { root: workspaceRoot },
          });
        }
      };
      eventRuntime.__MDEDITOR_E2E_EMIT_EXTERNAL__ = (name, source) => {
        for (const [id, listener] of eventListeners) {
          if (listener.event !== "external-document-opened") continue;
          callbacks.get(listener.handler)?.({
            event: listener.event,
            id,
            payload: {
              kind: "opened",
              document: {
                path: `C:\\验收\\${name}`,
                bytes: [...new TextEncoder().encode(source)],
                diskFingerprint: `mock-external-${name}`,
              },
            },
          });
        }
      };
      eventRuntime.__MDEDITOR_E2E_EMIT_IMAGE_DROP__ = (path) => {
        for (const [id, listener] of eventListeners) {
          if (listener.event !== "external-image-dropped") continue;
          callbacks.get(listener.handler)?.({
            event: listener.event,
            id,
            payload: path,
          });
        }
      };

      const tauriWindow = window as typeof window & {
        __TAURI_INTERNALS__?: {
          invoke: (command: string, payload?: unknown) => Promise<unknown>;
          transformCallback: (
            callback: (payload: unknown) => void,
            once?: boolean,
          ) => number;
        };
      };
      tauriWindow.__TAURI_INTERNALS__ = {
        transformCallback: (callback, once = false) => {
          const id = nextCallbackId++;
          callbacks.set(
            id,
            once
              ? (payload) => {
                  callbacks.delete(id);
                  callback(wireResponse(payload));
                }
              : (payload) => callback(wireResponse(payload)),
          );
          return id;
        },
        invoke: (command, payload) =>
          Promise.resolve()
            .then(() => {
              const state = loadState();
              state.commands.push(command);
              const args =
                payload instanceof Uint8Array
                  ? {}
                  : { ...((payload ?? {}) as Record<string, unknown>) };
              if ("bytes" in args) args.bytes = decodeWireBytes(args.bytes);
              if (
                args.request !== null &&
                typeof args.request === "object" &&
                "bytes" in args.request
              ) {
                args.request = {
                  ...args.request,
                  bytes: decodeWireBytes(args.request.bytes),
                };
              }
              const sourceDocument =
                typeof args.sourceRelativePath === "string"
                  ? args.sourceRelativePath
                  : (typeof args.documentPath === "string"
                      ? args.documentPath
                      : "document.md"
                    )
                      .replaceAll("\\", "/")
                      .split("/")
                      .at(-1)!;
              const documentParent = sourceDocument
                .split("/")
                .slice(0, -1)
                .join("/");
              const assetFolder =
                args.assetDirectory === "document-stem"
                  ? `${sourceDocument.replace(/\.[^.]+$/u, "")}.assets`
                  : args.assetDirectory === "document-assets"
                    ? `${documentParent ? `${documentParent}/` : ""}assets`
                    : "assets";
              const assetMarkdownFolder =
                args.assetDirectory === "document-stem"
                  ? `${sourceDocument
                      .split("/")
                      .at(-1)!
                      .replace(/\.[^.]+$/u, "")}.assets`
                  : args.assetDirectory === "document-assets" || !documentParent
                    ? "assets"
                    : `${"../".repeat(documentParent.split("/").length)}assets`;

              switch (command) {
                case "plugin:app|identifier":
                  saveState(state);
                  return "io.github.filexchen93.mdeditor";
                case "restore_application_session": {
                  if (options.failSessionRestore)
                    throw new Error("会话记录版本不支持");
                  const session =
                    options.initialApplicationSession ??
                    (options.restoreSavedSession
                      ? state.applicationSession
                      : null);
                  const documents = (session?.documents ?? []).flatMap(
                    (item) => {
                      const stored = state.diskDocuments[item.path];
                      if (stored === null) return [];
                      const fallback = item.path.includes("文档 仓库")
                        ? "# 工作区文档\n\n来自嵌套目录。"
                        : (options.startupMarkdown ?? "# 已保存文件");
                      return [
                        {
                          document: {
                            path: item.path,
                            bytes: stored?.bytes ?? [
                              ...new TextEncoder().encode(fallback),
                            ],
                            diskFingerprint:
                              stored?.diskFingerprint ??
                              (item.path.includes("文档 仓库")
                                ? "mock-workspace-fingerprint"
                                : "mock-startup"),
                          },
                          position: item.position,
                        },
                      ];
                    },
                  );
                  saveState(state);
                  return {
                    workspace: session?.workspaceRoot
                      ? openedWorkspace()
                      : null,
                    activePath: documents.some(
                      ({ document }) => document.path === session?.activePath,
                    )
                      ? session!.activePath
                      : null,
                    editorMode: session?.editorMode ?? "hybrid",
                    viewLayout: session?.viewLayout ?? "single",
                    documents,
                    warnings:
                      documents.length < (session?.documents.length ?? 0)
                        ? ["一个文件已移动或删除"]
                        : [],
                  };
                }
                case "save_application_session":
                  state.applicationSession =
                    (args.session as ApplicationSession | null) ?? null;
                  saveState(state);
                  return null;
                case "read_authorized_document": {
                  const path = args.path as string;
                  const stored = state.diskDocuments[path];
                  saveState(state);
                  if (stored === null) throw new Error("原文件已删除");
                  const source =
                    options.externalMarkdown ??
                    options.startupMarkdown ??
                    "# 磁盘内容";
                  return {
                    path,
                    bytes: stored?.bytes ?? [
                      ...new TextEncoder().encode(source),
                    ],
                    diskFingerprint:
                      stored?.diskFingerprint ??
                      (options.externalMarkdown === undefined
                        ? "mock-startup"
                        : "mock-external"),
                  };
                }
                case "reveal_document":
                  state.revealedDocuments.push(args.path as string);
                  saveState(state);
                  return null;
                case "plugin:app|version":
                  saveState(state);
                  return "0.1.1";
                case "load_recovery_snapshot":
                  saveState(state);
                  return state.recovery === null
                    ? null
                    : encodeWireBytes(state.recovery);
                case "save_recovery_snapshot": {
                  if (!(payload instanceof Uint8Array))
                    throw new Error("Recovery save must send raw bytes");
                  if (recoverySaveFailuresRemaining > 0) {
                    recoverySaveFailuresRemaining--;
                    saveState(state);
                    throw new Error("mock recovery write failed");
                  }
                  if (options.recoverySaveDelayMs) {
                    const requested = JSON.parse(
                      new TextDecoder().decode(payload),
                    ) as {
                      activeId: string;
                      documents: {
                        session: { id: string; currentRevision: number };
                      }[];
                    };
                    state.recoveryRequestedRevisions.push(
                      requested.documents.find(
                        ({ session }) => session.id === requested.activeId,
                      )!.session.currentRevision,
                    );
                    const bytes = [...payload];
                    saveState(state);
                    return new Promise<null>((resolve) => {
                      window.setTimeout(() => {
                        const latest = loadState();
                        latest.recovery = bytes;
                        saveState(latest);
                        resolve(null);
                      }, options.recoverySaveDelayMs);
                    });
                  }
                  state.recovery = [...payload];
                  saveState(state);
                  return null;
                }
                case "clear_recovery_snapshot":
                  state.recovery = null;
                  saveState(state);
                  return null;
                case "list_recent_documents":
                  saveState(state);
                  return state.recent;
                case "list_recent_workspaces":
                  return state.recentWorkspaces ?? [];
                case "open_startup_documents":
                  if (options.startupOnlyOnce && state.startupDelivered) {
                    saveState(state);
                    return [];
                  }
                  state.startupDelivered = true;
                  saveState(state);
                  return options.startupMarkdown === undefined
                    ? []
                    : [
                        {
                          kind: "opened",
                          document: {
                            path: "C:\\验收\\启动.md",
                            bytes: [
                              ...new TextEncoder().encode(
                                options.startupMarkdown,
                              ),
                            ],
                            diskFingerprint: "mock-startup",
                          },
                        },
                      ];
                case "plugin:event|listen": {
                  const eventId = nextEventListenerId++;
                  eventListeners.set(eventId, {
                    event: args.event as string,
                    handler: args.handler as number,
                  });
                  saveState(state);
                  return eventId;
                }
                case "plugin:event|unlisten":
                  eventListeners.delete(args.eventId as number);
                  saveState(state);
                  return null;
                case "open_workspace": {
                  if (options.workspacePickerSelections === undefined) {
                    saveState(state);
                    return openedWorkspace();
                  }
                  const hints = (state.workspacePickerHints ??= []);
                  hints.push(
                    typeof args.initialRoot === "string"
                      ? args.initialRoot
                      : null,
                  );
                  const selected =
                    options.workspacePickerSelections[hints.length - 1];
                  if (selected == null) {
                    saveState(state);
                    return null;
                  }
                  state.recentWorkspaces = [
                    selected,
                    ...(state.recentWorkspaces ?? []).filter(
                      (path) => path !== selected,
                    ),
                  ];
                  saveState(state);
                  return {
                    ...openedWorkspace(),
                    root: selected,
                    name: selected.split("\\").at(-1),
                  };
                }
                case "refresh_workspace":
                  saveState(state);
                  return openedWorkspace();
                case "close_workspace":
                  saveState(state);
                  return null;
                case "open_workspace_document": {
                  const relativePath = args.relativePath as string;
                  const distant = workspaceEntries.some(
                    (entry) =>
                      entry.relativePath === relativePath &&
                      relativePath.startsWith("远端-"),
                  );
                  if (relativePath !== "指南/开始.md" && !distant) {
                    throw new Error(
                      `Unexpected workspace file: ${relativePath}`,
                    );
                  }
                  const path = `${workspaceRoot}\\${relativePath.replaceAll("/", "\\")}`;
                  const bytes = [
                    ...new TextEncoder().encode(
                      options.workspaceMarkdown ??
                        (options.renameLinkPreview === "open"
                          ? "# 工作区🙂\n\n[自身](开始.md#标题)\n正文"
                          : "# 工作区文档\n\n来自嵌套目录。"),
                    ),
                  ];
                  state.diskDocuments[path] = {
                    bytes,
                    diskFingerprint: "mock-workspace-fingerprint",
                  };
                  state.recent = [path];
                  saveState(state);
                  return {
                    path,
                    bytes,
                    diskFingerprint: "mock-workspace-fingerprint",
                  };
                }
                case "read_workspace_document":
                case "open_workspace_link": {
                  const reading = command === "read_workspace_document";
                  const filename = options.workspaceLinkFile ?? "README.md";
                  const expected = `../${encodeURIComponent(filename).replace(
                    /[()]/gu,
                    (character) => (character === "(" ? "%28" : "%29"),
                  )}`;
                  const target = args.target as string | undefined;
                  const relativePath = args.relativePath as string | undefined;
                  const [relative, fragment] = target?.split("#") ?? [];
                  const missingFile = options.workspaceMissingLinkFile;
                  if (
                    !reading &&
                    missingFile &&
                    relative === `./${encodeURIComponent(missingFile)}`
                  ) {
                    saveState(state);
                    return { missingRelativePath: `指南/${missingFile}` };
                  }
                  if (
                    reading ? relativePath !== filename : relative !== expected
                  )
                    throw new Error(
                      `Unexpected workspace link: ${target ?? relativePath ?? "(missing)"}`,
                    );
                  const path = `${workspaceRoot}\\${filename}`;
                  const priorReads = state.commands.filter(
                    (entry) => entry === "read_workspace_document",
                  ).length;
                  const text =
                    (priorReads > 1
                      ? options.changedWorkspaceLinkMarkdown
                      : undefined) ??
                    options.workspaceLinkMarkdown ??
                    "# 目标\n\n链接目标";
                  const document = {
                    path,
                    bytes: [...new TextEncoder().encode(text)],
                    diskFingerprint: "mock-linked-fingerprint",
                  };
                  if (reading) {
                    saveState(state);
                    return document;
                  }
                  state.recent = [path];
                  saveState(state);
                  return {
                    document,
                    relativePath: filename,
                    fragment: fragment ?? null,
                  };
                }
                case "plugin:opener|open_url":
                  state.externalUrls.push(args.url as string);
                  saveState(state);
                  if (options.failExternalUrlOpen) {
                    throw new Error("System browser unavailable");
                  }
                  return null;
                case "import_workspace_image": {
                  createdWorkspaceEntries.push(
                    {
                      relativePath: assetFolder,
                      name: assetFolder.split("/").at(-1)!,
                      kind: "directory",
                      bytes: null,
                    },
                    {
                      relativePath: `${assetFolder}/封面 (终稿).png`,
                      name: "封面 (终稿).png",
                      kind: "file",
                      bytes: 4096,
                    },
                  );
                  saveState(state);
                  return {
                    relativePath: `${assetFolder}/封面 (终稿).png`,
                    markdownPath: `${assetMarkdownFolder.split("/").map(encodeURIComponent).join("/")}/%E5%B0%81%E9%9D%A2%20%28%E7%BB%88%E7%A8%BF%29.png`,
                    suggestedAlt: "封面 (终稿)",
                  };
                }
                case "import_document_image":
                case "import_dropped_document_image":
                case "import_document_image_data":
                  saveState(state);
                  return {
                    relativePath: `${assetFolder}/本地图.png`,
                    markdownPath: `${assetMarkdownFolder.split("/").map(encodeURIComponent).join("/")}/%E6%9C%AC%E5%9C%B0%E5%9B%BE.png`,
                    suggestedAlt: "本地图",
                  };
                case "read_document_image":
                  if (
                    options.startupMarkdown?.includes("C:\\验收\\截图.png") &&
                    args.target !== String.raw`C:\验收\截图.png`
                  ) {
                    throw new Error(
                      `Unexpected absolute image target: ${String(args.target)}`,
                    );
                  }
                  saveState(state);
                  return {
                    dataUrl:
                      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
                  };
                case "reveal_document_image":
                  saveState(state);
                  return null;
                case "read_workspace_image":
                  saveState(state);
                  if (options.failWorkspaceImageRead) {
                    throw new Error("工作区图片无法读取");
                  }
                  return {
                    dataUrl:
                      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
                  };
                case "inspect_workspace_images":
                  saveState(state);
                  return {
                    issues: [
                      {
                        documentRelativePath: "指南/开始.md",
                        line: 3,
                        column: 5,
                        target: "../assets/缺失 图.png",
                        reason: "无法读取工作区文件",
                      },
                    ],
                    truncated: false,
                  };
                case "preview_workspace_image_consolidation":
                  saveState(state);
                  return {
                    copies: [
                      {
                        sourceRelativePath: "图片/封面.png",
                        destinationRelativePath: "assets/封面.png",
                        referenceCount: 1,
                      },
                    ],
                    updates: [
                      {
                        documentRelativePath: "指南/开始.md",
                        line: 4,
                        column: 7,
                        fromTarget: "../图片/封面.png",
                        toTarget: "../assets/封面.png",
                      },
                    ],
                    truncated: false,
                  };
                case "consolidate_workspace_images": {
                  const result = synchronizeImageLinks(
                    state,
                    args.request as Parameters<typeof synchronizeImageLinks>[1],
                  );
                  if (
                    !allWorkspaceEntries().some(
                      (entry) => entry.relativePath === "assets",
                    )
                  ) {
                    createdWorkspaceEntries.push({
                      relativePath: "assets",
                      name: "assets",
                      kind: "directory",
                      bytes: null,
                    });
                  }
                  createdWorkspaceEntries.push({
                    relativePath: "assets/封面.png",
                    name: "封面.png",
                    kind: "file",
                    bytes: 1024,
                  });
                  saveState(state);
                  return result;
                }
                case "inspect_workspace_image_references":
                  saveState(state);
                  return {
                    references: [
                      {
                        documentRelativePath: "指南/开始.md",
                        line: 4,
                        column: 7,
                        target: "../图片/封面.png",
                      },
                    ],
                    truncated: false,
                  };
                case "import_workspace_image_data": {
                  const requestedName = args.fileName as string;
                  const dot = requestedName.lastIndexOf(".");
                  const stem =
                    dot > 0 ? requestedName.slice(0, dot) : requestedName;
                  const extension =
                    dot > 0
                      ? requestedName.slice(dot + 1).toLowerCase()
                      : "png";
                  const collisionKey = `${assetFolder}/${requestedName.toLocaleLowerCase()}`;
                  const collision =
                    (importedImageDataNames.get(collisionKey) ?? 0) + 1;
                  importedImageDataNames.set(collisionKey, collision);
                  const importedName = `${stem}${collision === 1 ? "" : `-${collision}`}.${extension}`;
                  if (
                    !allWorkspaceEntries().some(
                      (entry) => entry.relativePath === assetFolder,
                    )
                  ) {
                    createdWorkspaceEntries.push({
                      relativePath: assetFolder,
                      name: assetFolder.split("/").at(-1)!,
                      kind: "directory",
                      bytes: null,
                    });
                  }
                  createdWorkspaceEntries.push({
                    relativePath: `${assetFolder}/${importedName}`,
                    name: importedName,
                    kind: "file",
                    bytes: (args.bytes as number[]).length,
                  });
                  saveState(state);
                  return {
                    relativePath: `${assetFolder}/${importedName}`,
                    markdownPath: `${assetMarkdownFolder.split("/").map(encodeURIComponent).join("/")}/${encodeURIComponent(importedName)}`,
                    suggestedAlt: stem,
                  };
                }
                case "create_workspace_directory": {
                  const relativePath = args.relativePath as string;
                  if (
                    allWorkspaceEntries().some(
                      (entry) => entry.relativePath === relativePath,
                    )
                  ) {
                    throw new Error("工作区目标已存在，不会覆盖");
                  }
                  createdWorkspaceEntries.push({
                    relativePath,
                    name: relativePath.split("/").at(-1) ?? relativePath,
                    kind: "directory",
                    bytes: null,
                  });
                  saveState(state);
                  return null;
                }
                case "create_workspace_file": {
                  const relativePath = args.relativePath as string;
                  if (
                    allWorkspaceEntries().some(
                      (entry) => entry.relativePath === relativePath,
                    )
                  ) {
                    throw new Error("工作区目标已存在，不会覆盖");
                  }
                  if (!relativePath.toLocaleLowerCase().endsWith(".md")) {
                    throw new Error("新建文档必须使用 Markdown 扩展名");
                  }
                  createdWorkspaceEntries.push({
                    relativePath,
                    name: relativePath.split("/").at(-1) ?? relativePath,
                    kind: "file",
                    bytes: 0,
                  });
                  const path = `${workspaceRoot}\\${relativePath.replaceAll("/", "\\")}`;
                  state.recent = [path];
                  saveState(state);
                  return {
                    path,
                    bytes: [],
                    diskFingerprint: "mock-created-workspace-fingerprint",
                  };
                }
                case "preview_workspace_image_move": {
                  const sourceRelativePath = args.sourceRelativePath as string;
                  const destinationRelativePath =
                    args.destinationRelativePath as string;
                  if (sourceRelativePath !== "图片/封面.png") {
                    throw new Error("工作区图片不存在");
                  }
                  saveState(state);
                  return {
                    updates: [
                      {
                        documentRelativePath: "指南/开始.md",
                        line: 4,
                        column: 7,
                        fromTarget: "../图片/封面.png",
                        toTarget: `../${destinationRelativePath}`,
                      },
                    ],
                    truncated: false,
                  };
                }
                case "move_workspace_image_with_references": {
                  const request = args.request as Parameters<
                    typeof synchronizeImageLinks
                  >[1] & {
                    sourceRelativePath: string;
                    destinationRelativePath: string;
                  };
                  const { sourceRelativePath, destinationRelativePath } =
                    request;
                  const result = synchronizeImageLinks(state, request);
                  const image = workspaceEntries.find(
                    (entry) => entry.relativePath === sourceRelativePath,
                  );
                  if (image === undefined) throw new Error("工作区图片不存在");
                  image.relativePath = destinationRelativePath;
                  image.name =
                    destinationRelativePath.split("/").at(-1) ?? image.name;
                  saveState(state);
                  return result;
                }
                case "copy_workspace_image_with_references": {
                  const request = args.request as Parameters<
                    typeof synchronizeImageLinks
                  >[1] & {
                    sourceRelativePath: string;
                    destinationRelativePath: string;
                  };
                  const { sourceRelativePath, destinationRelativePath } =
                    request;
                  const result = synchronizeImageLinks(state, request);
                  const image = workspaceEntries.find(
                    (entry) => entry.relativePath === sourceRelativePath,
                  );
                  if (image === undefined) throw new Error("工作区图片不存在");
                  workspaceEntries.push({
                    relativePath: destinationRelativePath,
                    name:
                      destinationRelativePath.split("/").at(-1) ?? image.name,
                    kind: "file",
                    bytes: image.bytes,
                  });
                  saveState(state);
                  return result;
                }
                case "preview_workspace_document_move": {
                  const destinationRelativePath =
                    args.destinationRelativePath as string;
                  saveState(state);
                  if (options.renameLinkPreview !== undefined)
                    return {
                      updates: [
                        {
                          documentRelativePath:
                            options.renameLinkPreview === "open"
                              ? "指南/开始.md"
                              : "关联.md",
                          line: 1,
                          column: 1,
                          fromTarget: "指南/开始.md",
                          toTarget: destinationRelativePath,
                        },
                      ],
                      truncated: options.renameLinkPreview === "truncated",
                    };
                  return {
                    updates:
                      destinationRelativePath === "图片/开始.md"
                        ? [
                            {
                              documentRelativePath: "指南/开始.md",
                              line: 4,
                              column: 7,
                              fromTarget: "../图片/封面.png",
                              toTarget: "封面.png",
                            },
                          ]
                        : destinationRelativePath === "归档/指南"
                          ? [
                              {
                                documentRelativePath: "指南/开始.md",
                                line: 4,
                                column: 7,
                                fromTarget: "../图片/封面.png",
                                toTarget: "../../图片/封面.png",
                              },
                            ]
                          : [],
                    truncated: false,
                  };
                }
                case "move_workspace_document_with_links": {
                  const request = args.request as {
                    sourceRelativePath: string;
                    destinationRelativePath: string;
                    expectedPreview: {
                      updates: {
                        documentRelativePath: string;
                        fromTarget: string;
                        toTarget: string;
                      }[];
                    };
                    openDocumentFingerprints: Record<string, string>;
                  };
                  const { sourceRelativePath, destinationRelativePath } =
                    request;
                  const openUpdates = [];
                  for (const [originalPath, fingerprint] of Object.entries(
                    request.openDocumentFingerprints,
                  )) {
                    const stored = state.diskDocuments[originalPath];
                    if (!stored || stored.diskFingerprint !== fingerprint)
                      throw new Error("打开文档快照已变化");
                    const relativePath = originalPath
                      .slice(workspaceRoot.length + 1)
                      .replaceAll("\\", "/");
                    const text = new TextDecoder().decode(
                      Uint8Array.from(stored.bytes),
                    );
                    const changes = request.expectedPreview.updates
                      .filter(
                        (update) =>
                          update.documentRelativePath === relativePath,
                      )
                      .map((update) => {
                        const from = text.indexOf(update.fromTarget);
                        if (from < 0) throw new Error("模拟链接未找到");
                        return {
                          from,
                          to: from + update.fromTarget.length,
                          insert: update.toTarget,
                        };
                      })
                      .sort((a, b) => a.from - b.from);
                    let rewritten = text;
                    for (const change of [...changes].reverse())
                      rewritten =
                        rewritten.slice(0, change.from) +
                        change.insert +
                        rewritten.slice(change.to);
                    const relocated =
                      relativePath === sourceRelativePath ||
                      relativePath.startsWith(`${sourceRelativePath}/`);
                    const path = relocated
                      ? `${workspaceRoot}\\${destinationRelativePath.replaceAll("/", "\\")}${relativePath.slice(sourceRelativePath.length).replaceAll("/", "\\")}`
                      : originalPath;
                    const diskFingerprint =
                      changes.length > 0 ? "mock-move-links" : fingerprint;
                    delete state.diskDocuments[originalPath];
                    state.diskDocuments[path] = {
                      bytes: [...new TextEncoder().encode(rewritten)],
                      diskFingerprint,
                    };
                    state.recent = state.recent.map((item) =>
                      item === originalPath ? path : item,
                    );
                    openUpdates.push({
                      originalPath,
                      path,
                      diskFingerprint,
                      changes,
                    });
                  }
                  const affected = workspaceEntries.filter(
                    (entry) =>
                      entry.relativePath === sourceRelativePath ||
                      entry.relativePath.startsWith(`${sourceRelativePath}/`),
                  );
                  if (affected.length === 0)
                    throw new Error("工作区文档不存在");
                  for (const entry of affected) {
                    entry.relativePath = `${destinationRelativePath}${entry.relativePath.slice(sourceRelativePath.length)}`;
                    entry.name =
                      entry.relativePath.split("/").at(-1) ?? entry.name;
                  }
                  saveState(state);
                  return {
                    changedDocuments: affected
                      .filter((entry) => entry.kind === "file")
                      .map((entry) => entry.relativePath),
                    openUpdates,
                  };
                }
                case "move_workspace_entry": {
                  const sourceRelativePath = args.sourceRelativePath as string;
                  const destinationRelativePath =
                    args.destinationRelativePath as string;
                  const affected = allWorkspaceEntries().filter(
                    (entry) =>
                      entry.relativePath === sourceRelativePath ||
                      entry.relativePath.startsWith(`${sourceRelativePath}/`),
                  );
                  if (affected.length === 0) {
                    throw new Error("工作区移动源不存在");
                  }
                  if (
                    allWorkspaceEntries().some(
                      (entry) =>
                        !affected.includes(entry) &&
                        (entry.relativePath === destinationRelativePath ||
                          entry.relativePath.startsWith(
                            `${destinationRelativePath}/`,
                          )),
                    )
                  ) {
                    throw new Error("工作区目标已存在，不会覆盖");
                  }
                  const relocations: Array<{
                    fromPath: string;
                    toPath: string;
                  }> = [];
                  for (const entry of affected) {
                    const oldRelativePath = entry.relativePath;
                    entry.relativePath = `${destinationRelativePath}${oldRelativePath.slice(sourceRelativePath.length)}`;
                    entry.name =
                      entry.relativePath.split("/").at(-1) ?? entry.name;
                    if (entry.kind === "file") {
                      relocations.push({
                        fromPath: `${workspaceRoot}\\${oldRelativePath.replaceAll("/", "\\")}`,
                        toPath: `${workspaceRoot}\\${entry.relativePath.replaceAll("/", "\\")}`,
                      });
                    }
                  }
                  state.recent = state.recent.map(
                    (path) =>
                      relocations.find(
                        (relocation) => relocation.fromPath === path,
                      )?.toPath ?? path,
                  );
                  saveState(state);
                  return relocations;
                }
                case "copy_workspace_entry": {
                  const sourceRelativePath = args.sourceRelativePath as string;
                  const destinationRelativePath =
                    args.destinationRelativePath as string;
                  const affected = allWorkspaceEntries().filter(
                    (entry) =>
                      entry.relativePath === sourceRelativePath ||
                      entry.relativePath.startsWith(`${sourceRelativePath}/`),
                  );
                  if (affected.length === 0) {
                    throw new Error("工作区复制源不存在");
                  }
                  if (
                    allWorkspaceEntries().some(
                      (entry) => entry.relativePath === destinationRelativePath,
                    )
                  ) {
                    throw new Error("工作区目标已存在，不会覆盖");
                  }
                  createdWorkspaceEntries.push(
                    ...affected.map((entry) => {
                      const relativePath = `${destinationRelativePath}${entry.relativePath.slice(sourceRelativePath.length)}`;
                      return {
                        ...entry,
                        relativePath,
                        name: relativePath.split("/").at(-1) ?? entry.name,
                      };
                    }),
                  );
                  saveState(state);
                  return null;
                }
                case "start_workspace_search": {
                  const requestId = args.requestId as string;
                  const query = args.query as string;
                  const emitSearch = (payload: unknown) => {
                    for (const [id, listener] of eventListeners) {
                      if (listener.event !== "workspace-search") continue;
                      callbacks.get(listener.handler)?.({
                        event: listener.event,
                        id,
                        payload,
                      });
                    }
                  };
                  saveState(state);
                  if (query === "[") {
                    emitSearch({
                      kind: "error",
                      requestId,
                      message: "正则表达式无效",
                    });
                    return null;
                  }
                  emitSearch({
                    kind: "batch",
                    requestId,
                    matches: [
                      {
                        relativePath: "指南/开始.md",
                        line: 3,
                        column: 1,
                        preview: `${query} 位于工作区文档`,
                      },
                    ],
                  });
                  if (query !== "slow") {
                    emitSearch({
                      kind: "complete",
                      requestId,
                      truncated: false,
                    });
                  }
                  return null;
                }
                case "cancel_workspace_search": {
                  const requestId = args.requestId as string;
                  saveState(state);
                  for (const [id, listener] of eventListeners) {
                    if (listener.event !== "workspace-search") continue;
                    callbacks.get(listener.handler)?.({
                      event: listener.event,
                      id,
                      payload: { kind: "cancelled", requestId },
                    });
                  }
                  return null;
                }
                case "release_document_authorization":
                  saveState(state);
                  return null;
                case "delete_workspace_entry": {
                  const relativePath = args.relativePath as string;
                  const isDeleted = (candidate: string) =>
                    candidate === relativePath ||
                    candidate.startsWith(`${relativePath}/`);
                  if (
                    !allWorkspaceEntries().some((entry) =>
                      isDeleted(entry.relativePath),
                    )
                  ) {
                    throw new Error("工作区删除源不存在");
                  }
                  workspaceEntries = workspaceEntries.filter(
                    (entry) => !isDeleted(entry.relativePath),
                  );
                  const retainedCreated = createdWorkspaceEntries.filter(
                    (entry) => !isDeleted(entry.relativePath),
                  );
                  createdWorkspaceEntries.splice(
                    0,
                    createdWorkspaceEntries.length,
                    ...retainedCreated,
                  );
                  const deletedPath = `${workspaceRoot}\\${relativePath.replaceAll("/", "\\")}`;
                  state.recent = state.recent.filter(
                    (path) =>
                      path !== deletedPath &&
                      !path.startsWith(`${deletedPath}\\`),
                  );
                  saveState(state);
                  return null;
                }
                case "delete_workspace_image": {
                  const relativePath = args.relativePath as string;
                  const index = workspaceEntries.findIndex(
                    (entry) => entry.relativePath === relativePath,
                  );
                  if (index < 0) throw new Error("工作区图片不存在");
                  workspaceEntries.splice(index, 1);
                  saveState(state);
                  return null;
                }
                case "plugin:dialog|message":
                  state.confirmationMessages.push(
                    typeof args.message === "string" ? args.message : "",
                  );
                  saveState(state);
                  if (options.rejectConfirmation) {
                    throw new Error("mock confirmation unavailable");
                  }
                  return (
                    options.confirmationResults?.[
                      Math.min(
                        confirmationIndex++,
                        options.confirmationResults.length - 1,
                      )
                    ] ?? "Ok"
                  );
                case "rename_document": {
                  if (renameDocumentFailuresRemaining > 0) {
                    renameDocumentFailuresRemaining -= 1;
                    saveState(state);
                    throw new Error("目标文件已存在，不会覆盖");
                  }
                  const request = args.request as {
                    path: string;
                    newName: string;
                    expectedFingerprint: string;
                    openDocumentFingerprints?: Record<string, string>;
                  };
                  const split = Math.max(
                    request.path.lastIndexOf("\\"),
                    request.path.lastIndexOf("/"),
                  );
                  const path = `${request.path.slice(0, split + 1)}${request.newName}`;
                  const relative = request.path.startsWith(`${workspaceRoot}\\`)
                    ? request.path
                        .slice(workspaceRoot.length + 1)
                        .replaceAll("\\", "/")
                    : null;
                  const entry = allWorkspaceEntries().find(
                    (candidate) => candidate.relativePath === relative,
                  );
                  if (entry !== undefined) {
                    entry.relativePath = `${entry.relativePath.slice(0, entry.relativePath.lastIndexOf("/") + 1)}${request.newName}`;
                    entry.name = request.newName;
                  }
                  state.renamedPaths.push({
                    fromPath: request.path,
                    toPath: path,
                  });
                  state.recent = [
                    path,
                    ...state.recent.filter(
                      (recent) => recent !== request.path && recent !== path,
                    ),
                  ];
                  const openUpdates = [];
                  let diskFingerprint = request.expectedFingerprint;
                  if (options.renameLinkPreview === "open") {
                    const stored = state.diskDocuments[request.path]!;
                    if (
                      request.openDocumentFingerprints?.[request.path] !==
                      stored.diskFingerprint
                    )
                      throw new Error("打开文档快照已变化");
                    const source = new TextDecoder().decode(
                      Uint8Array.from(stored.bytes),
                    );
                    const from = source.indexOf("开始.md#标题");
                    const changes = [
                      {
                        from,
                        to: from + "开始.md".length,
                        insert: request.newName,
                      },
                    ];
                    const changed =
                      source.slice(0, from) +
                      request.newName +
                      source.slice(from + "开始.md".length);
                    diskFingerprint = "mock-links-synced";
                    state.diskDocuments[path] = {
                      bytes: [...new TextEncoder().encode(changed)],
                      diskFingerprint,
                    };
                    delete state.diskDocuments[request.path];
                    openUpdates.push({
                      originalPath: request.path,
                      path,
                      diskFingerprint,
                      changes,
                    });
                  }
                  saveState(state);
                  return { path, diskFingerprint, openUpdates };
                }
                case "save_document_as": {
                  if (options.cancelSaveAs) {
                    saveState(state);
                    return null;
                  }
                  const request = args.request as {
                    readonly bytes: number[];
                    readonly protectedPath?: string;
                  };
                  const path = options.saveAsPath ?? "C:\\验收\\M4验收.md";
                  state.lastProtectedPath = request.protectedPath ?? null;
                  if (path === request.protectedPath) {
                    saveState(state);
                    throw new Error(
                      "另存副本需要选择不同的文件名或位置，原文件未更改",
                    );
                  }
                  state.savedMarkdown = [...request.bytes];
                  state.lastSavedPath = path;
                  state.recent = [path];
                  state.diskDocuments[path] = {
                    bytes: [...request.bytes],
                    diskFingerprint: "mock-fingerprint-1",
                  };
                  saveState(state);
                  return { path, diskFingerprint: "mock-fingerprint-1" };
                }
                case "save_document": {
                  if (saveDocumentFailuresRemaining > 0) {
                    saveDocumentFailuresRemaining -= 1;
                    saveState(state);
                    throw new Error("文件已在外部修改");
                  }
                  const request = args.request as {
                    readonly bytes: number[];
                    readonly path: string;
                    readonly expectedFingerprint: string;
                  };
                  if (
                    options.externalMarkdown !== undefined &&
                    request.expectedFingerprint !==
                      (state.diskDocuments[request.path]?.diskFingerprint ??
                        "mock-external")
                  ) {
                    saveState(state);
                    throw Object.assign(
                      new Error(
                        "文件已被其他程序修改；为避免覆盖外部更改，本次保存已取消",
                      ),
                      { code: "external-change" },
                    );
                  }
                  state.savedMarkdown = [...request.bytes];
                  state.lastSavedPath = request.path;
                  state.recent = [request.path];
                  state.diskDocuments[request.path] = {
                    bytes: [...request.bytes],
                    diskFingerprint: "mock-fingerprint-2",
                  };
                  saveState(state);
                  return {
                    path: request.path,
                    diskFingerprint: "mock-fingerprint-2",
                  };
                }
                case "export_html": {
                  if (options.cancelExport) {
                    saveState(state);
                    return null;
                  }
                  const request = args.request as {
                    readonly bytes: number[];
                  };
                  state.exportedHtml = [...request.bytes];
                  saveState(state);
                  return "C:\\验收\\M4验收.html";
                }
                case "export_pdf": {
                  const request = args.request as {
                    readonly bytes: number[];
                    readonly suggestedName: string;
                  };
                  state.exportedPdfHtml = [...request.bytes];
                  state.exportedPdfName = request.suggestedName;
                  saveState(state);
                  if (options.cancelExport) return null;
                  if (options.pdfExportFailure)
                    throw new Error("模拟 WebView2 PDF 失败");
                  return "C:\\验收\\M4验收.pdf";
                }
                case "export_image": {
                  const request = args.request as {
                    readonly bytes: number[];
                  };
                  state.exportedImage = [...request.bytes];
                  saveState(state);
                  return "C:\\验收\\M4验收.png";
                }
                case "get_docx_reference_template":
                  if (failDocxTemplateLoad)
                    throw new Error("DOCX 模板设置损坏");
                  return state.docxReference ?? null;
                case "import_docx_reference_template": {
                  const request = args.request as {
                    bytes: number[];
                    fileName: string;
                  };
                  if (request.bytes[0] !== 80 || request.bytes[1] !== 75)
                    throw new Error("文件不是有效的 DOCX ZIP 容器");
                  state.docxReference = {
                    id: "ref-mock01.docx",
                    name: request.fileName,
                  };
                  saveState(state);
                  return state.docxReference;
                }
                case "clear_docx_reference_template":
                  state.docxReference = null;
                  failDocxTemplateLoad = false;
                  saveState(state);
                  return null;
                case "get_pandoc_status":
                  saveState(state);
                  return {
                    available: options.pandocAvailable !== false,
                    version:
                      options.pandocAvailable === false ? null : "pandoc 3.8",
                    installUrl: "https://pandoc.org/installing.html",
                  };
                case "export_docx": {
                  const request = args.request as {
                    readonly bytes: number[];
                    readonly suggestedName: string;
                    readonly referenceTemplateId?: string | null;
                  };
                  state.exportedDocx = [...request.bytes];
                  state.exportedDocxName = request.suggestedName;
                  state.exportedDocxReferenceId =
                    request.referenceTemplateId ?? null;
                  saveState(state);
                  return {
                    path: "C:\\验收\\M4验收.docx",
                    warnings: options.docxWarnings ?? [],
                  };
                }
                default:
                  throw new Error(`Unexpected native command: ${command}`);
              }
            })
            .then(wireResponse),
      };
    },
    { stateKey: nativeMockStateKey, options },
  );
}

async function readNativeMockState(page: Page): Promise<NativeMockState> {
  return page.evaluate((stateKey) => {
    const serialized = localStorage.getItem(stateKey);
    if (serialized === null) throw new Error("Native mock state is missing");
    return JSON.parse(serialized) as NativeMockState;
  }, nativeMockStateKey);
}

async function readEditorSource(editor: Locator) {
  return editor.evaluate((element) => {
    const content = element.classList.contains("cm-content")
      ? element
      : element.querySelector(".cm-content");
    const rows = content === null ? [] : [...content.children];
    return rows
      .map((row) => {
        const block = row.querySelector<HTMLElement>("[data-md-source-block]");
        if (block !== null) return block.dataset.mdSourceBlock ?? "";
        if (row.querySelector("[data-md-source-continuation]") !== null) {
          return null;
        }
        if (!row.classList.contains("cm-line")) return null;

        const sourceLine = row.cloneNode(true) as HTMLElement;
        sourceLine
          .querySelectorAll<HTMLInputElement>("[data-md-task-checkbox]")
          .forEach((checkbox) => {
            checkbox.replaceWith(
              document.createTextNode(checkbox.checked ? "[x]" : "[ ]"),
            );
          });
        sourceLine
          .querySelectorAll<HTMLElement>("[data-md-source-mark]")
          .forEach((mark) => {
            mark.textContent = mark.dataset.mdSourceMark ?? "";
          });
        sourceLine
          .querySelectorAll<HTMLElement>("[data-md-source-inline]")
          .forEach((preview) => {
            preview.textContent = preview.dataset.mdSourceInline ?? "";
          });
        sourceLine
          .querySelectorAll(
            ".cm-placeholder, .cm-widgetBuffer, .cm-md-image-widget:not([data-md-source-inline]), .cm-md-complex-widget:not([data-md-source-inline])",
          )
          .forEach((widget) => widget.remove());
        return sourceLine.textContent ?? "";
      })
      .filter((row): row is string => row !== null)
      .join("\n");
  });
}

async function seedEditorSource(page: Page, editor: Locator, source: string) {
  const mode = await page
    .locator('[role="radio"][aria-checked="true"]')
    .textContent();
  if (mode === null) throw new Error("The editor has no selected layout");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const hybrid = () =>
    editor.evaluate((element) =>
      element.closest(".cm-editor")?.classList.contains("cm-md-hybrid"),
    );
  await expect(
    page.getByRole("radio", { name: "源码", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect.poll(hybrid).toBe(false);
  await editor.fill(source);
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await expect(
    page.getByRole("radio", { name: mode, exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  if (mode === "混合") await expect.poll(hybrid).toBe(true);
  await editor.focus();
}

async function clickMoreFormat(page: Page, name: string) {
  const directAction = page
    .locator(".editor-toolbar > button")
    .and(page.getByRole("button", { name, exact: true }));
  if (await directAction.isVisible()) {
    await directAction.click();
    return;
  }
  const paragraphAction = page
    .locator(".paragraph-panel")
    .getByRole("button", { name, exact: true, includeHidden: true });
  if (await paragraphAction.count()) {
    await page.locator(".paragraph-menu > summary").click();
    await paragraphAction.click();
    return;
  }
  await page.locator("details.format-menu > summary").click();
  await page
    .locator("details.format-menu .format-panel")
    .getByRole("button", { name, exact: true })
    .click();
}

test("recovery confirmation failures preserve the native snapshot", async ({
  page,
}) => {
  const recoveredText = "# 必须保留的恢复稿\n\n中文内容🙂";
  const recoveredSession = recordEdit(
    createUntitledSession("recovery-confirmation-failure"),
    recoveredText,
  );
  const snapshot = createWorkspaceRecoverySnapshot(
    [{ text: recoveredText, session: recoveredSession }],
    recoveredSession.id,
  );
  const recoveryBytes = [...serializeRecoverySnapshot(snapshot)];
  await installNativeAdapterMock(page, {
    initialRecovery: recoveryBytes,
    rejectConfirmation: true,
  });

  await page.goto("/");
  await expect(page.locator(".document-notice")).toContainText(
    "读取恢复稿失败：mock confirmation unavailable",
  );

  const nativeState = await readNativeMockState(page);
  expect(nativeState.commands).toContain("load_recovery_snapshot");
  expect(nativeState.commands).toContain("plugin:dialog|message");
  expect(nativeState.commands).not.toContain("clear_recovery_snapshot");
  expect(nativeState.commands).not.toContain("save_recovery_snapshot");
  expect(nativeState.recovery).toEqual(recoveryBytes);
});

test("native dirty close awaits asynchronous cancel and confirm results", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    confirmationResults: ["Cancel", "Ok"],
  });
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.insertText("native async close guard");

  const closeButton = page.getByRole("button", { name: "关闭 未命名 1" });
  await closeButton.click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect
    .poll(() => readEditorSource(editor))
    .toContain("native async close guard");

  await closeButton.click();
  await expect.poll(() => readEditorSource(editor)).toBe("");
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByText("未打开文件", { exact: true })).toBeVisible();

  const nativeState = await readNativeMockState(page);
  expect(
    nativeState.commands.filter(
      (command) => command === "plugin:dialog|message",
    ),
  ).toHaveLength(2);
});

test("native save-as and export cancellation preserve the dirty source", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    cancelSaveAs: true,
    cancelExport: true,
  });
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "# 取消对话框\n\n未保存内容🙂";
  await seedEditorSource(page, editor, source);

  await openFileMenu(page);
  const saveAs = page.locator(
    'details.file-menu button[data-shortcut-action="saveDocumentAs"]',
  );
  await saveAs.click();
  await expect(saveAs).toBeEnabled();
  await expect(page.getByText("未命名 · 未保存")).toBeVisible();
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await page.getByText("导出", { exact: true }).click();
  const exportHtml = page.getByRole("button", {
    name: "导出带样式 HTML",
  });
  await exportHtml.click();
  await expect(exportHtml).toBeEnabled();
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  const nativeState = await readNativeMockState(page);
  expect(nativeState.savedMarkdown).toBeNull();
  expect(nativeState.exportedHtml).toBeNull();
  expect(nativeState.commands).toEqual(
    expect.arrayContaining(["save_document_as", "export_html"]),
  );
});

test("authorized folder workspace filters, refreshes, and opens nested Markdown", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");

  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await expect(workspace).toBeVisible();
  await expect(workspace.getByText("文档 仓库", { exact: true })).toBeVisible();
  await expect(workspace.getByText("4 个条目", { exact: true })).toBeVisible();
  await expect(workspace.getByText("指南", { exact: true })).toBeVisible();
  await expect(
    workspace.getByRole("button", { name: "封面.png", exact: true }),
  ).toBeDisabled();

  const filter = workspace.getByRole("searchbox", {
    name: "筛选工作区文件",
  });
  await filter.fill("开始");
  await expect(workspace.getByRole("treeitem")).toHaveCount(2);
  await expect(
    workspace.getByRole("button", { name: "开始.md", exact: true }),
  ).toBeVisible();
  await filter.fill("");

  await page.evaluate(() => {
    const runtime = window as typeof window & {
      __MDEDITOR_E2E_EMIT_WORKSPACE__?: () => void;
    };
    runtime.__MDEDITOR_E2E_EMIT_WORKSPACE__?.();
  });
  await expect(workspace.getByText("5 个条目", { exact: true })).toBeVisible();
  await expect(
    workspace.getByRole("button", { name: "外部新增.md", exact: true }),
  ).toBeVisible();

  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  await expect(page.getByRole("tab", { name: /开始\.md/ })).toBeVisible();
  await expect
    .poll(() =>
      readEditorSource(
        page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
      ),
    )
    .toBe("# 工作区文档\n\n来自嵌套目录。");

  await workspace.getByRole("button", { name: "刷新" }).click();
  await expect(page.locator(".document-notice")).toContainText(
    "已刷新工作区，共 5 个条目。",
  );
  await workspace.getByRole("button", { name: "关闭" }).click();
  await expect(workspace).toBeHidden();

  const nativeState = await readNativeMockState(page);
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "open_workspace",
      "plugin:event|listen",
      "open_workspace_document",
      "refresh_workspace",
      "close_workspace",
      "plugin:event|unlisten",
    ]),
  );
  expect(
    nativeState.commands.filter((command) => command === "refresh_workspace"),
  ).toHaveLength(2);
});

test("workspace tree supports keyboard navigation, collapse, management, filters and locating the active document", async ({
  page,
}, testInfo) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  const folder = workspace.getByRole("treeitem", { name: "指南", exact: true });
  const file = workspace.getByRole("treeitem", {
    name: "指南/开始.md",
    exact: true,
  });
  await folder.focus();
  await folder.press("ArrowLeft");
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await expect(file).toHaveCount(0);
  await folder.press("ArrowRight");
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  await folder.press("ArrowRight");
  await expect(file).toBeFocused();
  await file.press("F2");
  await expect(
    workspace.getByRole("textbox", { name: "目标相对路径" }),
  ).toBeFocused();
  await workspace.getByRole("button", { name: "取消", exact: true }).click();
  await file.focus();
  await file.press("Enter");
  await expect(page.getByRole("tab", { name: /开始\.md/ })).toBeVisible();
  await expect(file).toHaveAttribute("aria-current", "page");
  await workspace
    .getByRole("combobox", { name: "文件类型" })
    .selectOption("image");
  await expect(folder).toHaveCount(0);
  await expect(workspace.getByRole("treeitem")).toHaveCount(2);
  await workspace
    .getByRole("button", { name: "定位当前文件", exact: true })
    .click();
  await expect(file).toBeFocused();
  await expect(
    workspace.getByRole("combobox", { name: "文件类型" }),
  ).toHaveValue("all");
  await file.press("ArrowLeft");
  await expect(folder).toBeFocused();
  await folder.press("Home");
  await expect(workspace.getByRole("treeitem").first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(workspace.getByRole("treeitem").last()).toBeFocused();
  await workspace
    .getByRole("combobox", { name: "文件排序" })
    .selectOption("name-desc");
  await expect(workspace.getByRole("treeitem").first()).toHaveAttribute(
    "data-workspace-path",
    "指南",
  );
  await page.screenshot({
    path: testInfo.outputPath("workspace-keyboard-tree.png"),
    fullPage: true,
  });
  expect(
    (await new AxeBuilder({ page }).include(".workspace-files").analyze())
      .violations,
  ).toEqual([]);
});

test("keyboard tree navigation reveals distant virtual rows and returns to the beginning", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { largeWorkspaceFiles: 500 });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const tree = page.getByRole("tree", { name: "文档 仓库 文件树" });
  await tree.getByRole("treeitem").first().focus();
  await page.keyboard.press("End");
  await expect(
    tree.getByRole("treeitem", { name: "远端-0499.md", exact: true }),
  ).toBeFocused();
  expect(await tree.getByRole("treeitem").count()).toBeLessThan(50);
  await page.keyboard.press("Home");
  await expect(
    tree.getByRole("treeitem", { name: "图片", exact: true }),
  ).toBeFocused();
  expect(await tree.getByRole("treeitem").count()).toBeLessThan(50);
  // Scrolling a virtual row out of the DOM must retain a keyboard entry point.
  await tree.evaluate((element) => {
    element.scrollTop = 4000;
    element.dispatchEvent(new Event("scroll"));
  });
  await expect(tree).toHaveAttribute("tabindex", "0");
  await page.getByRole("combobox", { name: "文件类型", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect
    .poll(() =>
      tree.evaluate((element) =>
        Boolean(element.querySelector('[role="treeitem"]:focus')),
      ),
    )
    .toBe(true);
  expect(await tree.evaluate((element) => element.scrollTop)).toBeGreaterThan(
    3500,
  );
  await page.keyboard.press("End");
  await expect(
    tree.getByRole("treeitem", { name: "远端-0499.md", exact: true }),
  ).toBeFocused();
});

test("locate in workspace opens a hidden sidebar and scrolls to a distant filtered-out file", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { largeWorkspaceFiles: 500 });
  await page.setViewportSize({ width: 390, height: 680 });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const panel = page.getByRole("complementary", { name: "工作区文件" });
  const filter = panel.getByRole("searchbox", { name: "筛选工作区文件" });
  await filter.fill("远端-0499");
  await panel
    .getByRole("button", { name: "远端-0499.md", exact: true })
    .click();
  await expect(page.getByRole("tab", { name: /远端-0499.md/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(panel).toBeHidden();
  await clickFileAction(page, "显示工作区文件");
  await filter.fill("没有匹配项");
  await expect(panel.getByRole("treeitem")).toHaveCount(0);
  await clickFileAction(page, "隐藏工作区文件");
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette
    .getByRole("combobox", { name: "搜索命令" })
    .fill("在工作区定位当前文件");
  await palette
    .getByRole("option", { name: "文件：在工作区定位当前文件" })
    .click();
  const tree = panel.getByRole("tree");
  const file = tree.getByRole("treeitem", {
    name: "远端-0499.md",
    exact: true,
  });
  await expect(file).toBeFocused();
  await expect(file).toBeInViewport();
  await expect
    .poll(() =>
      file.evaluate((row) => {
        const bounds = row.getBoundingClientRect();
        const tree = row.closest('[role="tree"]')!.getBoundingClientRect();
        return bounds.top >= tree.top && bounds.bottom <= tree.bottom + 1;
      }),
    )
    .toBe(true);
  await expect(file).toHaveAttribute("aria-current", "page");
  await expect
    .poll(() => tree.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(10_000);
  expect(await tree.getByRole("treeitem").count()).toBeLessThan(50);
  expect((await readNativeMockState(page)).commands).not.toContain(
    "reveal_document",
  );
});

test("locate in workspace expands an inactive tab path without switching away from a draft", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.setViewportSize({ width: 420, height: 740 });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const panel = page.getByRole("complementary", { name: "工作区文件" });
  const folder = panel.getByRole("treeitem", { name: "指南", exact: true });
  const row = panel.getByRole("treeitem", {
    name: "指南/开始.md",
    exact: true,
  });
  await panel.getByRole("button", { name: "开始.md", exact: true }).click();
  const tab = page.getByRole("tab", { name: /开始.md/ });
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(panel).toBeHidden();
  await clickFileAction(page, "显示工作区文件");
  const filter = panel.getByRole("searchbox", { name: "筛选工作区文件" });
  await filter.fill("开始");
  await clickFileAction(page, "在工作区定位当前文件");
  await expect(row).toBeFocused();
  await expect(filter).toHaveValue("开始");
  await filter.fill("");
  await folder.press("ArrowLeft");
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await expect(row).toHaveCount(0);
  await clickFileAction(page, "隐藏工作区文件");
  await page.keyboard.press("ControlOrMeta+n");
  const draft = page.getByRole("tab", { name: /未命名/ });
  await expect(draft).toHaveAttribute("aria-selected", "true");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill("保持草稿🙂");
  await tab.click({ button: "right" });
  await page
    .getByRole("menuitem", { name: "在工作区定位文件", exact: true })
    .click();
  await expect(row).toBeFocused();
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  await expect(draft).toHaveAttribute("aria-selected", "true");
  await expect(row).not.toHaveAttribute("aria-current", "page");
  await expect.poll(() => readEditorSource(editor)).toBe("保持草稿🙂");
});

for (const preset of ["document-assets", "document-stem"]) {
  test(`image directory preset ${preset} persists and applies to selected and pasted images`, async ({
    page,
  }) => {
    await installNativeAdapterMock(page);
    await page.goto("/");
    await clickFileAction(page, "打开文件夹");
    const workspace = page.getByRole("complementary", { name: "工作区文件" });
    await workspace
      .getByRole("button", { name: "开始.md", exact: true })
      .click();
    await page.getByText("设置", { exact: true }).click();
    await page.getByRole("tab", { name: "编辑", exact: true }).click();
    const setting = page.getByRole("combobox", { name: "图片导入目录" });
    await setting.selectOption(preset);
    expect(
      (await new AxeBuilder({ page }).include(".settings-panel").analyze())
        .violations,
    ).toEqual([]);
    await page.getByText("设置", { exact: true }).click();
    await page.reload();
    await clickFileAction(page, "打开文件夹");
    await workspace
      .getByRole("button", { name: "开始.md", exact: true })
      .click();
    await page.getByText("设置", { exact: true }).click();
    await page.getByRole("tab", { name: "编辑", exact: true }).click();
    await expect(setting).toHaveValue(preset);
    await page.getByText("设置", { exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await editor.press("ControlOrMeta+End");
    await workspace
      .getByRole("button", { name: "导入图片", exact: true })
      .click();
    const folder =
      preset === "document-assets" ? "assets" : "%E5%BC%80%E5%A7%8B.assets";
    await expect
      .poll(() => readEditorSource(editor))
      .toContain(
        `![封面 (终稿)](${folder}/%E5%B0%81%E9%9D%A2%20%28%E7%BB%88%E7%A8%BF%29.png)`,
      );
    await editor.evaluate((element) => {
      const data = new DataTransfer();
      data.items.add(
        new File(
          [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
          "截图.png",
          { type: "image/png" },
        ),
      );
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    });
    await expect
      .poll(() => readEditorSource(editor))
      .toContain(`![截图](${folder}/%E6%88%AA%E5%9B%BE.png)`);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).not.toContain("![截图]");
    await expect
      .poll(() => readEditorSource(editor))
      .toContain("![封面 (终稿)]");
  });
}

test("workspace image import copies an asset and inserts a portable relative reference", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("\n\n");

  await workspace.getByRole("button", { name: "导入图片" }).click();

  await expect
    .poll(() => readEditorSource(editor))
    .toContain(
      "![封面 (终稿)](../assets/%E5%B0%81%E9%9D%A2%20%28%E7%BB%88%E7%A8%BF%29.png)",
    );
  await expect(workspace.getByText("6 个条目", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "已导入图片：assets/封面 (终稿).png",
  );
  await page.getByRole("radio", { name: "混合" }).click();
  await expect(page.locator(".cm-md-image-widget img")).toBeVisible();

  const sourceBeforeExport = await readEditorSource(editor);
  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();
  await expect(page.getByRole("status")).toContainText("HTML 已导出");

  const nativeState = await readNativeMockState(page);
  const exportedHtml = new TextDecoder().decode(
    Uint8Array.from(nativeState.exportedHtml ?? []),
  );
  expect(exportedHtml).toContain(
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  );
  expect(exportedHtml).not.toContain(
    "../assets/%E5%B0%81%E9%9D%A2%20%28%E7%BB%88%E7%A8%BF%29.png",
  );
  await expect.poll(() => readEditorSource(editor)).toBe(sourceBeforeExport);
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "import_workspace_image",
      "read_workspace_image",
      "export_html",
    ]),
  );
});

test("HTML export fails closed when an authorized local image cannot be embedded", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { failWorkspaceImageRead: true });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "# 图片导出\n\n![封面](../图片/封面.png)";
  await seedEditorSource(page, editor, source);

  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();

  await expect(page.getByRole("status")).toContainText(
    "HTML 导出失败：工作区图片无法读取",
  );
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  const nativeState = await readNativeMockState(page);
  expect(nativeState.exportedHtml).toBeNull();
  expect(nativeState.commands).toContain("read_workspace_image");
  expect(nativeState.commands).not.toContain("export_html");
});

test("HTML export fails closed when a Mermaid diagram cannot be rendered", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "```mermaid\nnot a diagram\n```";
  await seedEditorSource(page, editor, source);

  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();

  await expect(page.locator(".document-notice")).toContainText("HTML 导出失败");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("HTML export fails closed when a KaTeX expression cannot be rendered", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "Invalid math $\\notARealCommand{$ remains editable.";
  await seedEditorSource(page, editor, source);

  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();

  await expect(page.locator(".document-notice")).toContainText("HTML 导出失败");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("PNG export rasterizes the safe benchmark at the selected scale", async ({
  page,
}, testInfo) => {
  const source = await readFile(
    new URL("../fixtures/m6-output-benchmark.md", import.meta.url),
    "utf8",
  );
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await seedEditorSource(page, editor, source);

  await page.getByText("导出", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "图片导出清晰度" })
    .selectOption("2");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出 PNG 图片" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("未命名.png");
  const downloadPath = await download.path();
  if (downloadPath === null) throw new Error("PNG download has no local path");
  const png = await readFile(downloadPath);
  await writeFile(testInfo.outputPath("benchmark-export.png"), png);
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(png.readUInt32BE(16)).toBe(1720);
  expect(png.readUInt32BE(20)).toBeGreaterThan(1_000);
  if (process.platform === "win32") {
    const normalized = await normalizeSnapshotHeight(page, png, 2722);
    expect(normalized).toMatchSnapshot("m6-benchmark-metadata-png-export.png", {
      maxDiffPixelRatio: 0.02,
    });
  }
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("PNG export rejects remote images without changing source", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "# Remote image\n\n![remote](https://example.com/image.png)";
  await seedEditorSource(page, editor, source);

  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出 PNG 图片" }).click();

  await expect(page.getByRole("status")).toContainText(
    "PNG 导出失败：图片导出不加载远程图片",
  );
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

for (const [kind, source, headings, fileName] of [
  [
    "literal-untitled",
    "# 未命名\n\n用户写出的未命名标题和正文都要保留。",
    ["未命名"],
    null,
  ],
  [
    "saved-repeated-headings",
    "# 用户正文标题\n\n文件名不应增加正文。\n\n# 用户正文标题\n\n重复标题由用户明确写出。",
    ["用户正文标题", "用户正文标题"],
    "报告 终稿🙂.md",
  ],
  [
    "heading-free",
    "未命名是普通正文。\n\n\\# 这行也不是标题，保留组合字符 é 和 emoji 🙂。",
    [],
    null,
  ],
] as const) {
  test(`DOCX titles ${kind} preserve authored headings without a filename title block`, async ({
    page,
  }, info) => {
    await installNativeAdapterMock(page, {
      ...(fileName === null ? {} : { saveAsPath: `C:\\验收\\${fileName}` }),
    });
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await seedEditorSource(page, editor, source);
    if (fileName !== null) {
      await openFileMenu(page);
      await page
        .locator(
          'details.file-menu button[data-shortcut-action="saveDocumentAs"]',
        )
        .click();
      await expect(page.locator(".document-notice")).toContainText(
        "已安全保存",
      );
    }
    await page.locator("details.export-menu > summary").click();
    await page.getByRole("button", { name: "导出无样式 HTML" }).click();
    await expect(page.locator(".document-notice")).toContainText("HTML 已导出");
    const htmlState = await readNativeMockState(page);
    const publicHtml = new TextDecoder().decode(
      Uint8Array.from(htmlState.exportedHtml ?? []),
    );
    if (
      (await page.locator("details.export-menu").getAttribute("open")) === null
    )
      await page.locator("details.export-menu > summary").click();
    await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
    await expect(page.locator(".document-notice")).toContainText("DOCX 已导出");
    const state = await readNativeMockState(page);
    const docxHtml = new TextDecoder().decode(
      Uint8Array.from(state.exportedDocx ?? []),
    );
    const proof = await page.evaluate(
      ({ publicHtml, docxHtml }) => {
        const parser = new DOMParser();
        const publicDocument = parser.parseFromString(publicHtml, "text/html");
        const docxDocument = parser.parseFromString(docxHtml, "text/html");
        return {
          htmlTitle: publicDocument.title,
          docxHeadTitles: docxDocument.head.querySelectorAll("title").length,
          headings: [...docxDocument.body.querySelectorAll("h1")].map(
            (node) => node.textContent,
          ),
          body: docxDocument.body.textContent,
          sameBodyAsHtml:
            docxDocument.body.innerHTML === publicDocument.body.innerHTML,
        };
      },
      { publicHtml, docxHtml },
    );
    await writeFile(info.outputPath("public.html"), publicHtml);
    await writeFile(info.outputPath("docx-input.html"), docxHtml);
    await writeFile(
      info.outputPath("title-proof.json"),
      JSON.stringify(proof, null, 2) + "\n",
    );
    expect(proof.docxHeadTitles).toBe(0);
    expect(proof.htmlTitle).toBe(fileName ?? "未命名");
    expect(proof.headings).toEqual(headings);
    expect(proof.sameBodyAsHtml).toBe(true);
    expect(proof.body).toContain(
      kind === "saved-repeated-headings"
        ? "重复标题由用户明确写出。"
        : "未命名",
    );
    expect(state.exportedDocxName).toBe(
      fileName === null ? "未命名.docx" : "报告 终稿🙂.docx",
    );
    await expect.poll(() => readEditorSource(editor)).toBe(source);
  });
}

test("DOCX reference selection persists, supplies the export ID and keeps source intact", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    docxWarnings: ["部分自动标签使用默认语言，可在 Word 中调整"],
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "# 自定义模板\n\n正文保持不变。";
  await seedEditorSource(page, editor, source);
  await page.locator("details.export-menu > summary").click();
  await page.getByLabel("选择 DOCX 模板文件").setInputFiles({
    name: "公司报告.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from([80, 75, 3, 4]),
  });
  await expect(page.getByRole("status")).toContainText(
    "已选择 DOCX 模板：公司报告.docx",
  );
  await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
  await expect(page.getByRole("status")).toContainText("DOCX 已导出");
  await expect(page.getByRole("status")).toContainText(
    "提示：部分自动标签使用默认语言",
  );
  expect((await readNativeMockState(page)).exportedDocxReferenceId).toBe(
    "ref-mock01.docx",
  );
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await page.reload();
  await page.locator("details.export-menu > summary").click();
  await expect(page.locator(".export-panel")).toContainText(
    "DOCX 模板：公司报告.docx",
  );
  await page.getByLabel("选择 DOCX 模板文件").setInputFiles({
    name: "坏.docx",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("invalid"),
  });
  await expect(page.getByRole("status")).toContainText("DOCX 模板选择失败");
  await expect(page.locator(".export-panel")).toContainText(
    "DOCX 模板：公司报告.docx",
  );
  await page.getByRole("button", { name: "使用默认 DOCX 样式" }).click();
  await expect(page.getByRole("status")).toContainText("DOCX 已恢复默认样式");
  await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
  await expect(page.getByRole("status")).toContainText("DOCX 已导出");
  expect((await readNativeMockState(page)).exportedDocxReferenceId).toBeNull();
  await page.setViewportSize({ width: 720, height: 800 });
  const accessibility = await new AxeBuilder({ page })
    .include(".export-panel")
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test("damaged DOCX reference can be reset without blocking other export formats", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { failDocxTemplateLoad: true });
  await page.goto("/");
  await page.locator("details.export-menu > summary").click();
  await expect(page.locator(".export-panel")).toContainText(
    "DOCX 模板不可用：DOCX 模板设置损坏",
  );
  await expect(
    page.getByRole("button", { name: "导出 DOCX（Pandoc）" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "导出带样式 HTML" }),
  ).toBeEnabled();
  await expect(page.getByRole("button", { name: "打印 / PDF" })).toBeEnabled();
  await page.getByRole("button", { name: "使用默认 DOCX 样式" }).click();
  await expect(
    page.getByRole("button", { name: "导出 DOCX（Pandoc）" }),
  ).toBeEnabled();
  await expect(page.locator(".export-panel")).toContainText(
    "DOCX 模板：默认样式",
  );
});

for (const [kind, prefix, graph] of [
  ["plain", "", "flowchart LR\n  A[开始] -->|步骤| B[完成]"],
  [
    "directive",
    '%%{init: {"htmlLabels": true}}%%\n',
    "flowchart LR\n  A[开始] -->|步骤| B[完成]",
  ],
  [
    "frontmatter",
    "---\nconfig:\n  htmlLabels: true\n---\n",
    "flowchart LR\n  A[开始] -->|步骤| B[完成]",
  ],
  [
    "legacy",
    '%%{init: {"flowchart": {"htmlLabels": true}}}%%\n',
    "flowchart LR\n  A[开始] -->|步骤| B[完成]",
  ],
  ["rich", "", 'flowchart LR\n  A["`**开始**<br/>第一行`"] -->|步骤| B[完成]'],
] as const) {
  test(`DOCX Mermaid ${kind} labels remain native SVG text with exact source`, async ({
    page,
  }, testInfo) => {
    await installNativeAdapterMock(page);
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    const source = `# Word 图表标签\n\n公式 $x^2$ 和注释[^甲]。\n\n\`\`\`mermaid\n${prefix}${graph}\n\`\`\`\n\n[^甲]: 中文说明。`;
    await seedEditorSource(page, editor, source);
    await page.getByText("导出", { exact: true }).click();
    await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
    await expect(page.locator(".document-notice")).toContainText("DOCX 已导出");
    const state = await readNativeMockState(page);
    const html = new TextDecoder().decode(
      Uint8Array.from(state.exportedDocx ?? []),
    );
    const proof = await page.evaluate((html) => {
      const document = new DOMParser().parseFromString(html, "text/html");
      const image = document.querySelector<HTMLImageElement>(
        "img.md-diagram-image",
      )!;
      const data = Uint8Array.from(
        atob(image.src.split(",")[1]!),
        (character) => character.charCodeAt(0),
      );
      const svg = new TextDecoder().decode(data);
      const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
      return {
        svg,
        foreignObjects: parsed.querySelectorAll("foreignObject").length,
        text: [...parsed.querySelectorAll("text")]
          .map((node) => node.textContent)
          .join(""),
        math: document.querySelectorAll("math").length,
        notes: document.querySelectorAll('[role="doc-noteref"]').length,
      };
    }, html);
    await writeFile(testInfo.outputPath("diagram.svg"), proof.svg);
    await writeFile(
      testInfo.outputPath("diagram-proof.json"),
      JSON.stringify(proof, null, 2) + "\n",
    );
    expect(proof.foreignObjects).toBe(0);
    for (const label of ["开始", "步骤", "完成"])
      expect(proof.text).toContain(label);
    if (kind === "rich") expect(proof.text).toContain("第一行");
    expect(proof.math).toBe(1);
    expect(proof.notes).toBe(1);
    await expect.poll(() => readEditorSource(editor)).toBe(source);
  });
}

for (const [kind, prefix, expected] of [
  [
    "default",
    "",
    ["rgb(255, 244, 221)", "rgb(244, 221, 255)", "rgb(247, 249, 255)"],
  ],
  [
    "custom-alpha",
    '%%{init: {"themeVariables":{"pie1":"hsl(300, 100%, 50%)","pie2":"hsla(120, 50%, 50%, 0.4)","pie3":"hsl(210, 60%, 40%)"}}}%%\n',
    ["rgb(255, 0, 255)", "rgba(64, 191, 64, 0.4)", "rgb(41, 102, 163)"],
  ],
] as const) {
  test(`DOCX pie ${kind} paint attributes preserve the legend colors and source`, async ({
    page,
  }, info) => {
    await installNativeAdapterMock(page);
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    const source = `# 图表配色\n\n公式 $x^2$ 与注释[^甲]。\n\n\`\`\`mermaid\n${prefix}pie title 自定义配色\n  "甲" : 50\n  "乙" : 30\n  "丙" : 20\n\`\`\`\n\n[^甲]: 中文注释。`;
    await seedEditorSource(page, editor, source);
    await page.getByText("导出", { exact: true }).click();
    await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
    await expect(page.locator(".document-notice")).toContainText("DOCX 已导出");
    const state = await readNativeMockState(page);
    const html = new TextDecoder().decode(
      Uint8Array.from(state.exportedDocx ?? []),
    );
    const proof = await page.evaluate((html) => {
      const output = new DOMParser().parseFromString(html, "text/html");
      const image = output.querySelector<HTMLImageElement>(
        "img.md-diagram-image",
      )!;
      const svg = new TextDecoder().decode(
        Uint8Array.from(atob(image.src.split(",")[1]!), (character) =>
          character.charCodeAt(0),
        ),
      );
      const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
      const color = document.createElement("span");
      const canonical = (value: string) => {
        color.style.color = "";
        color.style.color = value;
        return color.style.color;
      };
      return {
        svg,
        sectors: [...parsed.querySelectorAll("path.pieCircle")].map((node) => ({
          fill: node.getAttribute("fill")!,
          color: canonical(node.getAttribute("fill")!),
        })),
        legend: [
          ...parsed.querySelectorAll<SVGRectElement>("g.legend rect"),
        ].map((node) => canonical(node.style.fill)),
        hslPaintAttributes: [...parsed.querySelectorAll("*")]
          .flatMap((node) => [...node.attributes])
          .filter(
            (attribute) =>
              [
                "fill",
                "stroke",
                "color",
                "stop-color",
                "flood-color",
                "lighting-color",
              ].includes(attribute.name) &&
              /^hsla?\(/iu.test(attribute.value.trim()),
          ).length,
        hslPaintCssDeclarations: [...parsed.querySelectorAll("style")].reduce(
          (count, node) =>
            count +
            ((node.textContent ?? "").match(
              /[{;]\s*(?:fill|stroke|color|stop-color|flood-color|lighting-color)\s*:\s*hsla?\(/giu,
            )?.length ?? 0),
          0,
        ),
        styleCount: parsed.querySelectorAll("style").length,
        styleUrls: [...parsed.querySelectorAll("style")].flatMap((node) =>
          [...(node.textContent ?? "").matchAll(/url\(\s*([^)]+)\)/giu)].map(
            (match) => match[1]!.trim().replace(/^(['"])(.*)\1$/u, "$2"),
          ),
        ),
        foreignObjects: parsed.querySelectorAll("foreignObject").length,
        math: output.querySelectorAll("math").length,
        notes: output.querySelectorAll('[role="doc-noteref"]').length,
      };
    }, html);
    await writeFile(info.outputPath("color.svg"), proof.svg);
    await writeFile(
      info.outputPath("color-proof.json"),
      JSON.stringify(proof, null, 2),
    );
    expect(proof.sectors.map((item) => item.color)).toEqual(expected);
    expect(proof.legend).toEqual(expected);
    expect(proof.hslPaintAttributes).toBe(0);
    expect(proof.hslPaintCssDeclarations).toBe(0);
    expect(proof.styleCount).toBeGreaterThan(0);
    expect(proof.styleUrls.every((url) => /^#[a-z0-9_.:-]+$/iu.test(url))).toBe(
      true,
    );
    expect(proof.foreignObjects).toBe(0);
    expect(proof.math).toBe(1);
    expect(proof.notes).toBe(1);
    await expect.poll(() => readEditorSource(editor)).toBe(source);
  });
}

test("DOCX gantt keeps readable complete dates across window widths", async ({
  page,
}, info) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source =
    "# 甘特图输出\n\n```mermaid\ngantt\n  title 项目计划\n  dateFormat YYYY-MM-DD\n  section 准备\n  需求确认 :a, 2026-01-01, 3d\n  section 执行\n  方案实施 :b, after a, 5d\n  检查交付 :after b, 2d\n```";
  await seedEditorSource(page, editor, source);
  const proofs = [];
  let previousExport: number[] = [];
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 900 });
    if (
      (await page.locator("details.export-menu").getAttribute("open")) === null
    )
      await page.getByText("导出", { exact: true }).click();
    await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
    await expect
      .poll(async () => (await readNativeMockState(page)).exportedDocx ?? [])
      .not.toEqual(previousExport);
    await expect(page.locator(".document-notice")).toContainText("DOCX 已导出");
    const state = await readNativeMockState(page);
    previousExport = state.exportedDocx ?? [];
    const html = new TextDecoder().decode(
      Uint8Array.from(state.exportedDocx ?? []),
    );
    const proof = await page.evaluate((html) => {
      const output = new DOMParser().parseFromString(html, "text/html");
      const image = output.querySelector<HTMLImageElement>(
        "img.md-diagram-image",
      )!;
      const svg = new TextDecoder().decode(
        Uint8Array.from(atob(image.src.split(",")[1]!), (character) =>
          character.charCodeAt(0),
        ),
      );
      const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
      const root = document.importNode(
        parsed.documentElement,
        true,
      ) as unknown as SVGSVGElement;
      const viewBox = [...root.getAttribute("viewBox")!.split(/\s+/u)].map(
        Number,
      );
      const host = document.createElement("div");
      host.style.cssText = `position:absolute;left:-10000px;top:0;width:${viewBox[2]}px;opacity:0;pointer-events:none`;
      root.style.width = `${viewBox[2]}px`;
      root.style.height = `${viewBox[3]}px`;
      host.append(root);
      document.body.append(host);
      try {
        const bounds = root.getBoundingClientRect();
        const labels = [
          ...root.querySelectorAll<SVGTextElement>(".grid .tick text"),
        ].map((text) => {
          const box = text.getBoundingClientRect();
          return {
            text: text.textContent,
            fontSize: Number.parseFloat(getComputedStyle(text).fontSize),
            left: box.left - bounds.left,
            right: box.right - bounds.left,
            top: box.top - bounds.top,
            bottom: box.bottom - bounds.top,
          };
        });
        return {
          svg,
          viewBox,
          width: bounds.width,
          height: bounds.height,
          labels,
        };
      } finally {
        host.remove();
      }
    }, html);
    await writeFile(info.outputPath(`gantt-${width}.svg`), proof.svg);
    await writeFile(
      info.outputPath(`gantt-${width}-proof.json`),
      JSON.stringify(proof, null, 2),
    );
    expect(proof.labels.map((item) => item.text)).toContain("2026-01-01");
    expect(proof.labels.map((item) => item.text)).toContain("2026-01-11");
    for (const label of proof.labels) {
      expect(label.fontSize / proof.viewBox[2]!).toBeGreaterThanOrEqual(
        9 / 432,
      );
      expect(label.left).toBeGreaterThanOrEqual(-1);
      expect(label.right).toBeLessThanOrEqual(proof.width + 1);
      expect(label.top).toBeGreaterThanOrEqual(-1);
      expect(label.bottom).toBeLessThanOrEqual(proof.height + 1);
    }
    const sorted = [...proof.labels].sort((a, b) => a.left - b.left);
    for (let index = 1; index < sorted.length; index++)
      expect(sorted[index - 1]!.right).toBeLessThanOrEqual(
        sorted[index]!.left + 1,
      );
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    proofs.push(proof);
  }
  expect(proofs[1]!.viewBox).toEqual(proofs[0]!.viewBox);
  expect(proofs[1]!.labels).toEqual(proofs[0]!.labels);
});

test("DOCX exports paired native footnote semantics without changing source or ordinary HTML", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source =
    '中文正文[^甲]，第二处[^甲]。\n\n> 引用[^乙]\n\n<sup class="md-footnote-ref" id="ordinary"><a href="#missing">普通链接</a></sup>\n\n<section class="md-footnotes"><ol><li id="custom-item">自定义列表</li></ol></section>\n\n[^unused]: 不应输出[^hidden]\n\n[^乙]: 另一说明。\n\n[^hidden]: 隐藏依赖\n\n[^甲]: **中文参考**与[资料](https://example.com)\n\n    第二段😀';
  await seedEditorSource(page, editor, source);
  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
  await expect(page.getByRole("status")).toContainText("DOCX 已导出");
  const state = await readNativeMockState(page);
  const html = new TextDecoder().decode(
    Uint8Array.from(state.exportedDocx ?? []),
  );
  const proof = await page.evaluate((html) => {
    const document = new DOMParser().parseFromString(html, "text/html");
    const references = [...document.querySelectorAll('a[role="doc-noteref"]')];
    return {
      references: references.map((link) => ({
        href: link.getAttribute("href"),
        number: link.textContent,
        target: document.getElementById(link.getAttribute("href")!.slice(1))
          ?.textContent,
      })),
      sections: document.querySelectorAll('section[role="doc-endnotes"]')
        .length,
      backlinks: document.querySelectorAll('a[role="doc-backlink"]').length,
      ordinary: [...document.querySelectorAll("a")]
        .find((link) => link.textContent === "普通链接")
        ?.getAttribute("role"),
      custom: document
        .querySelector('li[id$="custom-item"]')
        ?.closest("section")
        ?.getAttribute("role"),
      rich: document.querySelector(".md-footnotes strong")?.textContent,
    };
  }, html);
  expect(proof.references).toHaveLength(3);
  expect(proof.references.map((reference) => reference.number)).toEqual([
    "1",
    "1",
    "2",
  ]);
  expect(html).not.toContain("隐藏依赖");
  expect(html).not.toContain("不应输出");
  expect(proof.references[0]!.href).toBe(proof.references[1]!.href);
  expect(proof.references[2]!.href).not.toBe(proof.references[0]!.href);
  expect(proof.references[0]!.target).toContain("第二段😀");
  expect(proof.references[2]!.target).toContain("另一说明");
  expect(proof.sections).toBe(1);
  expect(proof.backlinks).toBe(3);
  expect(proof.rich).toBe("中文参考");
  expect(proof.ordinary).toBeNull();
  expect(proof.custom).toBeNull();
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await page.getByRole("button", { name: "导出无样式 HTML" }).click();
  const after = await readNativeMockState(page);
  const ordinaryHtml = new TextDecoder().decode(
    Uint8Array.from(after.exportedHtml ?? []),
  );
  expect(ordinaryHtml).toContain("md-footnote-ref");
  expect(ordinaryHtml).not.toContain('role="doc-noteref"');
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("DOCX leaves escaped, literal and unresolved footnote source as ordinary content", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source =
    "普通[^未定义] 与 `[^代码]`、\\[^转义]。\n\n```md\n[^代码]: 字面内容\n```";
  await seedEditorSource(page, editor, source);
  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
  await expect(page.getByRole("status")).toContainText("DOCX 已导出");
  const state = await readNativeMockState(page);
  const html = new TextDecoder().decode(
    Uint8Array.from(state.exportedDocx ?? []),
  );
  expect(html).not.toContain('role="doc-noteref"');
  expect(html).toContain("[^未定义]");
  expect(html).toContain("字面内容");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("DOCX refuses an ambiguous generated footnote target before any output is written", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source =
    '正文[^a]\n\n<section class="md-footnotes"><ol><li id="md-footnote-a">冲突内容</li></ol></section>\n\n[^a]: 正确内容';
  await seedEditorSource(page, editor, source);
  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
  await expect(page.getByRole("status")).toContainText(
    "DOCX 脚注定义存在重复标识",
  );
  expect((await readNativeMockState(page)).commands).not.toContain(
    "export_docx",
  );
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("DOCX rejects remote images inside a footnote before writing any output", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source =
    "正文[^图]\n\n[^图]: ![脚注图片](https://example.com/note.png)";
  await seedEditorSource(page, editor, source);
  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
  await expect(page.getByRole("status")).toContainText(
    "DOCX 导出失败：DOCX 导出不读取本地或远程图片",
  );
  const state = await readNativeMockState(page);
  expect(state.commands).not.toContain("export_docx");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("optional Pandoc export receives only offline sanitized HTML", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "# DOCX 验收\n\n公式 $x^2$ 与 **安全正文**。";
  await seedEditorSource(page, editor, source);

  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
  await expect(page.getByRole("status")).toContainText(
    "DOCX 已导出：C:\\验收\\M4验收.docx",
  );

  let state = await readNativeMockState(page);
  const html = new TextDecoder().decode(
    Uint8Array.from(state.exportedDocx ?? []),
  );
  expect(state.exportedDocxName).toBe("未命名.docx");
  expect(html).toContain("<!doctype html>");
  expect(html).toContain("<math");
  expect(html).toContain("安全正文");
  expect(html).not.toContain("<style");
  expect(html).not.toContain("<script");
  expect(state.commands).toEqual(
    expect.arrayContaining(["get_pandoc_status", "export_docx"]),
  );
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  const remoteSource =
    "# Remote DOCX\n\n![remote](https://example.com/image.png)";
  await seedEditorSource(page, editor, remoteSource);
  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
  await expect(page.getByRole("status")).toContainText(
    "DOCX 导出失败：DOCX 导出不读取本地或远程图片",
  );
  state = await readNativeMockState(page);
  expect(
    state.commands.filter((command) => command === "export_docx"),
  ).toHaveLength(1);
  await expect.poll(() => readEditorSource(editor)).toBe(remoteSource);
});

test("export presets apply built-in layouts and preserve named configurations across reload", async ({
  page,
}, testInfo) => {
  const source = "# 导出预设验收\n\n中文🙂与 **格式**。";
  await installNativeAdapterMock(page, { startupMarkdown: source });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await page.getByText("导出", { exact: true }).click();
  const panel = page.locator(".export-panel");
  const presets = panel.getByRole("combobox", {
    name: "导出预设",
    exact: true,
  });
  await presets.selectOption({ label: "宽表格（横向）" });
  await expect(panel.getByRole("combobox", { name: "打印方向" })).toHaveValue(
    "landscape",
  );
  await expect(panel.getByRole("combobox", { name: "打印边距" })).toHaveValue(
    "narrow",
  );
  await panel
    .getByRole("combobox", { name: "打印纸张" })
    .selectOption("Letter");
  await panel
    .getByRole("combobox", { name: "图片导出清晰度" })
    .selectOption("1");
  await panel
    .getByRole("textbox", { name: "导出预设名称" })
    .fill("每周中文报告🙂");
  await panel
    .getByRole("button", { name: "保存当前导出预设", exact: true })
    .click();
  await expect(presets).toHaveValue("personal-0");
  await presets.selectOption({ label: "标准文档" });
  await expect(panel.getByRole("combobox", { name: "打印纸张" })).toHaveValue(
    "A4",
  );
  await page.reload();
  await page.getByText("导出", { exact: true }).click();
  await presets.selectOption({ label: "每周中文报告🙂" });
  await expect(panel.getByRole("combobox", { name: "打印纸张" })).toHaveValue(
    "Letter",
  );
  await expect(
    panel.getByRole("combobox", { name: "图片导出清晰度" }),
  ).toHaveValue("1");
  await expect(panel.getByRole("combobox", { name: "打印方向" })).toHaveValue(
    "landscape",
  );
  await panel
    .getByRole("textbox", { name: "PDF 页脚模板" })
    .fill("报告 · ${pageNo}");
  await panel
    .getByRole("button", { name: "更新同名导出预设", exact: true })
    .click();
  expect(
    await presets.locator('optgroup[label="个人预设"] option').count(),
  ).toBe(1);
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  expect(
    (await new AxeBuilder({ page }).include(".export-panel").analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("export-presets-paper.png"),
  });
  await panel
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  await expect
    .poll(async () => (await readNativeMockState(page)).exportedHtml)
    .not.toBeNull();
  const state = await readNativeMockState(page);
  const exported = new TextDecoder().decode(
    Uint8Array.from(state.exportedHtml!),
  );
  expect(exported).toContain("size: Letter landscape;");
  expect(exported).toContain("margin: 10mm;");
  expect(exported).toContain("报告 · ");
  await panel
    .getByRole("button", { name: "删除当前导出预设", exact: true })
    .click();
  expect(
    await presets.locator('optgroup[label="个人预设"] option').count(),
  ).toBe(0);
  await page.reload();
  await page.getByText("导出", { exact: true }).click();
  expect(
    await presets.locator('optgroup[label="个人预设"] option').count(),
  ).toBe(0);
});

test("export preset storage limit allows explicit updates and deletion in a narrow dark panel", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 480, height: 850 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({
        theme: "dark",
        exportPresets: Array.from({ length: 12 }, (_, index) => ({
          name: `保存的预设 ${index}`,
          printLayout: { headerTemplate: `预设 ${index}` },
        })),
      }),
    ),
  );
  await page.goto("/");
  await page.getByText("导出", { exact: true }).click();
  const panel = page.locator(".export-panel");
  await panel.getByRole("textbox", { name: "导出预设名称" }).fill("新的预设");
  await expect(
    panel.getByRole("button", { name: "保存当前导出预设" }),
  ).toBeDisabled();
  await panel
    .getByRole("combobox", { name: "导出预设", exact: true })
    .selectOption({ label: "保存的预设 0" });
  await panel
    .getByRole("combobox", { name: "打印方向" })
    .selectOption("landscape");
  await panel
    .getByRole("button", { name: "更新同名导出预设", exact: true })
    .click();
  expect(await panel.locator('optgroup[label="个人预设"] option').count()).toBe(
    12,
  );
  await panel
    .getByRole("button", { name: "删除当前导出预设", exact: true })
    .click();
  await panel.getByRole("textbox", { name: "导出预设名称" }).fill("新预设");
  await expect(
    panel.getByRole("button", { name: "保存当前导出预设" }),
  ).toBeEnabled();
  expect(
    (await new AxeBuilder({ page }).include(".export-panel").analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("export-presets-dark-narrow.png"),
  });
});

test("missing Pandoc shows official installation guidance without exporting", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { pandocAvailable: false });
  await page.goto("/");
  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出 DOCX（Pandoc）" }).click();
  await expect(page.getByRole("status")).toContainText("未检测到 Pandoc");
  await page.getByRole("button", { name: "查看 Pandoc 安装说明" }).click();

  const state = await readNativeMockState(page);
  expect(state.exportedDocx).toBeNull();
  expect(state.commands).toContain("get_pandoc_status");
  expect(state.commands).not.toContain("export_docx");
  expect(state.commands).toContain("plugin:opener|open_url");
});

test("clipboard paste and file drop import image bytes through the workspace boundary", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.press("ControlOrMeta+End");

  await editor.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(
        [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
        "剪贴 图.PNG",
        {
          type: "image/png",
        },
      ),
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
  });
  await expect(page.getByRole("status")).toContainText("已导入 1 张图片");

  await editor.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(
        [new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])],
        "拖放.webp",
        { type: "image/webp" },
      ),
    );
    element.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
    element.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
  });
  await expect(page.getByRole("status")).toContainText("已导入 1 张图片");
  await expect
    .poll(() => readEditorSource(editor))
    .toContain("![剪贴 图](../assets/%E5%89%AA%E8%B4%B4%20%E5%9B%BE.png)");
  await expect
    .poll(() => readEditorSource(editor))
    .toContain("![拖放](../assets/%E6%8B%96%E6%94%BE.webp)");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        read: () =>
          Promise.resolve([
            new ClipboardItem({
              "image/png": new Blob(
                [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
                { type: "image/png" },
              ),
            }),
          ]),
      },
    });
  });
  await page
    .locator(".titlebar summary")
    .filter({ hasText: /^编辑$/u })
    .click();
  await page
    .getByRole("group", { name: "编辑菜单" })
    .getByRole("button", { name: "粘贴", exact: true })
    .click();
  await expect
    .poll(() => readEditorSource(editor))
    .toContain("![pasted-image-1](../assets/pasted-image-1.png)");
  await expect(workspace.getByText("8 个条目", { exact: true })).toBeVisible();

  const nativeState = await readNativeMockState(page);
  expect(
    nativeState.commands.filter(
      (command) => command === "import_workspace_image_data",
    ),
  ).toHaveLength(3);
});

test("workspace image inspection reports broken references and opens their source location", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });

  await workspace.getByRole("button", { name: "检查图片" }).click();
  const results = workspace.getByRole("region", { name: "图片引用检查结果" });
  await expect(results).toContainText("1 个图片引用问题");
  const issue = results.getByRole("button", {
    name: /指南\/开始\.md:3:5/,
  });
  await expect(issue).toContainText("../assets/缺失 图.png");
  await issue.click();

  await expect(page.getByRole("tab", { name: /开始\.md/ })).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
  ).toBeFocused();
  const nativeState = await readNativeMockState(page);
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "inspect_workspace_images",
      "open_workspace_document",
    ]),
  );
});

test("workspace image consolidation previews copies and switches all references", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });

  await workspace.getByRole("button", { name: "归拢图片" }).click();
  await expect(
    workspace.getByRole("textbox", { name: "图片归拢目录" }),
  ).toHaveValue("assets");
  await workspace.getByRole("button", { name: "预览并归拢" }).click();

  await expect(workspace.getByTitle("assets", { exact: true })).toBeVisible();
  await expect(workspace.getByTitle(/^assets\/封面\.png/)).toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "已归拢 1 张图片，并切换 1 个引用",
  );
  const nativeState = await readNativeMockState(page);
  expect(nativeState.confirmationMessages.at(-1)).toContain(
    "将复制 1 张图片到“assets”",
  );
  expect(nativeState.confirmationMessages.at(-1)).toContain(
    "图片/封面.png → assets/封面.png（1 处引用）",
  );
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "preview_workspace_image_consolidation",
      "consolidate_workspace_images",
      "refresh_workspace",
    ]),
  );
});

test("image move previews and confirms repository reference rewrites", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });

  await workspace.getByRole("button", { name: "管理 封面.png" }).click();
  await workspace
    .getByRole("textbox", { name: "目标相对路径" })
    .fill("图片/归档.png");
  await workspace.getByRole("button", { name: "移动 / 重命名" }).click();

  await expect(workspace.getByText("归档.png", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("并更新 1 个图片引用");
  const nativeState = await readNativeMockState(page);
  expect(nativeState.confirmationMessages.at(-1)).toContain(
    "1 个文档中的 1 个引用",
  );
  expect(nativeState.confirmationMessages.at(-1)).toContain("指南/开始.md:4:7");
  expect(nativeState.confirmationMessages.at(-1)).toContain(
    "../图片/封面.png → ../图片/归档.png",
  );
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "preview_workspace_image_move",
      "move_workspace_image_with_references",
      "refresh_workspace",
    ]),
  );
  expect(nativeState.commands).not.toContain("move_workspace_entry");
});

test("image copy can preserve the source and switch confirmed references", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });

  await workspace.getByRole("button", { name: "管理 封面.png" }).click();
  await workspace
    .getByRole("textbox", { name: "目标相对路径" })
    .fill("图片/副本.png");
  await workspace.getByRole("button", { name: "复制并切换引用" }).click();

  await expect(workspace.getByText("封面.png", { exact: true })).toBeVisible();
  await expect(workspace.getByText("副本.png", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("并切换 1 个图片引用");
  const nativeState = await readNativeMockState(page);
  expect(nativeState.confirmationMessages.at(-1)).toContain(
    "复制图片将切换 1 个文档中的 1 个引用",
  );
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "preview_workspace_image_move",
      "copy_workspace_image_with_references",
      "refresh_workspace",
    ]),
  );
  expect(nativeState.commands).not.toContain("copy_workspace_entry");
});

async function runWorkspaceImageOperation(
  workspace: Locator,
  operation: "move" | "copy" | "consolidate",
) {
  if (operation === "consolidate") {
    await workspace
      .getByRole("button", { name: "归拢图片", exact: true })
      .click();
    await workspace
      .getByRole("button", { name: "预览并归拢", exact: true })
      .click();
  } else {
    await workspace
      .getByRole("button", { name: "管理 封面.png", exact: true })
      .click();
    await workspace
      .getByRole("textbox", { name: "目标相对路径" })
      .fill(`图片/${operation === "move" ? "归档" : "副本"}.png`);
    await workspace
      .getByRole("button", {
        name: operation === "move" ? "移动 / 重命名" : "复制并切换引用",
        exact: true,
      })
      .click();
  }
}

for (const operation of ["move", "copy", "consolidate"] as const) {
  test(`image ${operation} synchronizes a clean open document and preserves an unrelated workspace draft and undo`, async ({
    page,
  }) => {
    const original =
      '# 中文🙂\n\n<p align="center"><img src="../图片/封面.png" alt="说明🙂" title="保留标题" width="320"></p>\n正文';
    await installNativeAdapterMock(page, { workspaceMarkdown: original });
    await page.goto("/");
    await clickFileAction(page, "打开文件夹");
    const workspace = page.getByRole("complementary", { name: "工作区文件" });
    await workspace
      .getByRole("button", { name: "新建文档", exact: true })
      .click();
    await workspace
      .getByRole("textbox", { name: "新建 Markdown 相对路径" })
      .fill("草稿.md");
    await workspace.getByRole("button", { name: "创建", exact: true }).click();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await editor.fill("与图片无关的草稿🙂");
    await workspace
      .getByRole("button", { name: "开始.md", exact: true })
      .click();
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await runWorkspaceImageOperation(workspace, operation);
    const target =
      operation === "consolidate"
        ? "../assets/封面.png"
        : `../图片/${operation === "move" ? "归档" : "副本"}.png`;
    const expected = original.replace("../图片/封面.png", target);
    await expect.poll(() => readEditorSource(editor)).toBe(expected);
    await expect(
      page.getByRole("tab", { name: "开始.md", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: /草稿.md.*未保存/ }),
    ).toBeVisible();
    let state = await readNativeMockState(page);
    expect(
      new TextDecoder().decode(
        Uint8Array.from(
          state.diskDocuments["C:\\文档 仓库\\指南\\开始.md"]!.bytes,
        ),
      ),
    ).toBe(expected);
    await editor.click();
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await editor.press(redoShortcut);
    await expect.poll(() => readEditorSource(editor)).toBe(expected);
    await page.getByRole("button", { name: "保存", exact: true }).click();
    state = await readNativeMockState(page);
    expect(state.lastSavedPath).toBe("C:\\文档 仓库\\指南\\开始.md");
    expect(
      new TextDecoder().decode(Uint8Array.from(state.savedMarkdown!)),
    ).toBe(expected);
    await page.getByRole("tab", { name: /草稿.md.*未保存/ }).click();
    await expect
      .poll(() => readEditorSource(editor))
      .toBe("与图片无关的草稿🙂");
  });

  for (const conflict of ["dirty", "external"] as const) {
    test(`image ${operation} refuses an ${conflict} affected open document and unlocks its editor`, async ({
      page,
    }) => {
      const original = "# 中文🙂\n\n![说明](../图片/封面.png)\n正文";
      await installNativeAdapterMock(page, { workspaceMarkdown: original });
      await page.goto("/");
      await clickFileAction(page, "打开文件夹");
      const workspace = page.getByRole("complementary", { name: "工作区文件" });
      await workspace
        .getByRole("button", { name: "开始.md", exact: true })
        .click();
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      if (conflict === "dirty") {
        await editor.click();
        await editor.press("ControlOrMeta+End");
        await page.keyboard.insertText("未保存");
      } else {
        await page.evaluate(
          ({ key, source }) => {
            const state = JSON.parse(localStorage.getItem(key)!) as {
              diskDocuments: Record<
                string,
                { bytes: number[]; diskFingerprint: string }
              >;
            };
            state.diskDocuments["C:\\文档 仓库\\指南\\开始.md"] = {
              bytes: [...new TextEncoder().encode(`${source}\n外部正文`)],
              diskFingerprint: "changed-image-body",
            };
            localStorage.setItem(key, JSON.stringify(state));
          },
          { key: nativeMockStateKey, source: original },
        );
      }
      await runWorkspaceImageOperation(workspace, operation);
      await expect(page.getByRole("status")).toContainText(
        conflict === "dirty" ? "未保存编辑" : "内容已变化",
      );
      await expect
        .poll(() => readEditorSource(editor))
        .toBe(`${original}${conflict === "dirty" ? "未保存" : ""}`);
      await expect(
        workspace.getByRole("button", { name: "管理 封面.png", exact: true }),
      ).toBeVisible();
      expect((await readNativeMockState(page)).commands).not.toContain(
        operation === "consolidate"
          ? "consolidate_workspace_images"
          : `${operation}_workspace_image_with_references`,
      );
      expect(
        await editor.evaluate(
          (element) =>
            element.closest<HTMLElement>(".editor-document-host")!.inert,
        ),
      ).toBe(false);
    });
  }
}

for (const format of ["inline", "reference", "html", "code"] as const) {
  test(`image move checks ${format} references added only to an unsaved workspace draft`, async ({
    page,
  }) => {
    await installNativeAdapterMock(page);
    await page.goto("/");
    await clickFileAction(page, "打开文件夹");
    const workspace = page.getByRole("complementary", { name: "工作区文件" });
    await workspace
      .getByRole("button", { name: "新建文档", exact: true })
      .click();
    await workspace
      .getByRole("textbox", { name: "新建 Markdown 相对路径" })
      .fill("草稿.md");
    await workspace.getByRole("button", { name: "创建", exact: true }).click();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    const source =
      format === "html"
        ? '<img src="图片/封面.png" width="320" alt="草稿">'
        : format === "reference"
          ? "![草稿][图]\n\n[图]: 图片/封面.png"
          : format === "code"
            ? "```md\n![示例](图片/封面.png)\n```"
            : "![草稿](图片/封面.png)";
    await seedEditorSource(page, editor, source);
    await runWorkspaceImageOperation(workspace, "move");
    await expect(page.getByRole("status")).toContainText(
      format === "code" ? "并更新 1 个图片引用" : "未保存编辑",
    );
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    const state = await readNativeMockState(page);
    expect(
      state.commands.includes("move_workspace_image_with_references"),
    ).toBe(format === "code");
    expect(
      await editor.evaluate(
        (element) =>
          element.closest<HTMLElement>(".editor-document-host")!.inert,
      ),
    ).toBe(false);
  });
}

test("image move refuses a local reference omitted from the confirmed disk plan", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace
    .getByRole("button", { name: "新建文档", exact: true })
    .click();
  await workspace
    .getByRole("textbox", { name: "新建 Markdown 相对路径" })
    .fill("草稿.md");
  await workspace.getByRole("button", { name: "创建", exact: true }).click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "![本地图](图片/封面.png)";
  await seedEditorSource(page, editor, source);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "草稿.md", exact: true }),
  ).toBeVisible();
  await runWorkspaceImageOperation(workspace, "move");
  await expect(page.getByRole("status")).toContainText("不在已确认的图片计划");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  expect((await readNativeMockState(page)).commands).not.toContain(
    "move_workspace_image_with_references",
  );
  expect(
    await editor.evaluate(
      (element) => element.closest<HTMLElement>(".editor-document-host")!.inert,
    ),
  ).toBe(false);
});

test("document move previews and confirms inbound and outbound link rewrites", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });

  await workspace.getByRole("button", { name: "管理 开始.md" }).click();
  await workspace
    .getByRole("textbox", { name: "目标相对路径" })
    .fill("图片/开始.md");
  await workspace.getByRole("button", { name: "移动 / 重命名" }).click();

  await expect(page.getByRole("status")).toContainText("并更新 1 个文档链接");
  const nativeState = await readNativeMockState(page);
  expect(nativeState.confirmationMessages.at(-1)).toContain(
    "1 个文档中的 1 个链接",
  );
  expect(nativeState.confirmationMessages.at(-1)).toContain(
    "../图片/封面.png → 封面.png",
  );
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "preview_workspace_document_move",
      "move_workspace_document_with_links",
      "refresh_workspace",
    ]),
  );
  expect(nativeState.commands).not.toContain("move_workspace_entry");
});

test("directory move previews and confirms links crossing the moved tree", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });

  await workspace.getByRole("button", { name: "管理 指南" }).click();
  await workspace
    .getByRole("textbox", { name: "目标相对路径" })
    .fill("归档/指南");
  await workspace.getByRole("button", { name: "移动 / 重命名" }).click();

  await expect(
    workspace.getByTitle("归档/指南", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText("并更新 1 个文档链接");
  const nativeState = await readNativeMockState(page);
  expect(nativeState.confirmationMessages.at(-1)).toContain(
    "移动目录将更新 1 个文档中的 1 个链接",
  );
  expect(nativeState.confirmationMessages.at(-1)).toContain(
    "../图片/封面.png → ../../图片/封面.png",
  );
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "preview_workspace_document_move",
      "move_workspace_document_with_links",
      "refresh_workspace",
    ]),
  );
  expect(nativeState.commands).not.toContain("move_workspace_entry");
});

for (const directoryMove of [false, true]) {
  test(`workspace ${directoryMove ? "directory" : "document"} move synchronizes open tabs and keeps saving and undo`, async ({
    page,
  }) => {
    const source = "# 移动🙂\n\n![图](../图片/封面.png)\n正文";
    await installNativeAdapterMock(page, { workspaceMarkdown: source });
    await page.goto("/");
    await clickFileAction(page, "打开文件夹");
    const workspace = page.getByRole("complementary", { name: "工作区文件" });
    await workspace
      .getByRole("button", { name: "开始.md", exact: true })
      .click();
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    await workspace
      .getByRole("button", {
        name: directoryMove ? "管理 指南" : "管理 开始.md",
        exact: true,
      })
      .click();
    await workspace
      .getByRole("textbox", { name: "目标相对路径" })
      .fill(directoryMove ? "归档/指南" : "图片/开始.md");
    await workspace
      .getByRole("button", { name: "移动 / 重命名", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("并更新 1 个文档链接");
    const expected = source.replace(
      "../图片/封面.png",
      directoryMove ? "../../图片/封面.png" : "封面.png",
    );
    const destination = directoryMove
      ? "C:\\文档 仓库\\归档\\指南\\开始.md"
      : "C:\\文档 仓库\\图片\\开始.md";
    await expect.poll(() => readEditorSource(editor)).toBe(expected);
    await expect(
      page.getByRole("tab", { name: "开始.md", exact: true }),
    ).toHaveAttribute("title", destination);
    await editor.click();
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect
      .poll(async () => (await readNativeMockState(page)).lastSavedPath)
      .toBe(destination);
    const state = await readNativeMockState(page);
    expect(
      new TextDecoder().decode(Uint8Array.from(state.savedMarkdown!)),
    ).toBe(source);
  });
}

test("workspace move refuses an externally changed open document without moving or replacing its editor", async ({
  page,
}) => {
  const source = "# 中文🙂\n\n![图](../图片/封面.png)";
  await installNativeAdapterMock(page, { workspaceMarkdown: source });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await page.evaluate(
    ({ key, source }) => {
      const state = JSON.parse(localStorage.getItem(key)!) as {
        diskDocuments: Record<
          string,
          { bytes: number[]; diskFingerprint: string }
        >;
      };
      state.diskDocuments["C:\\文档 仓库\\指南\\开始.md"] = {
        bytes: [...new TextEncoder().encode(`${source}\n外部正文`)],
        diskFingerprint: "changed-move-body",
      };
      localStorage.setItem(key, JSON.stringify(state));
    },
    { key: nativeMockStateKey, source },
  );
  await workspace
    .getByRole("button", { name: "管理 开始.md", exact: true })
    .click();
  await workspace
    .getByRole("textbox", { name: "目标相对路径" })
    .fill("图片/开始.md");
  await workspace
    .getByRole("button", { name: "移动 / 重命名", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("内容已变化");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await expect(
    workspace.getByRole("button", { name: "开始.md", exact: true }),
  ).toBeVisible();
  expect((await readNativeMockState(page)).commands).not.toContain(
    "move_workspace_document_with_links",
  );
  expect(
    await editor.evaluate(
      (element) => element.closest<HTMLElement>(".editor-document-host")!.inert,
    ),
  ).toBe(false);
});

test("workspace creation adds folders and opens new Markdown without overwriting", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });

  await workspace.getByRole("button", { name: "新建文件夹" }).click();
  await workspace
    .getByRole("textbox", { name: "新建文件夹相对路径" })
    .fill("指南/新章节");
  await workspace.getByRole("button", { name: "创建" }).click();
  await expect(workspace.getByText("5 个条目", { exact: true })).toBeVisible();
  await expect(workspace.getByText("新章节", { exact: true })).toBeVisible();

  await workspace.getByRole("button", { name: "新建文档" }).click();
  await workspace
    .getByRole("textbox", { name: "新建 Markdown 相对路径" })
    .fill("指南/新章节/草稿.md");
  await workspace.getByRole("button", { name: "创建" }).click();
  await expect(page.getByRole("tab", { name: /草稿\.md/ })).toBeVisible();
  await expect(workspace.getByText("6 个条目", { exact: true })).toBeVisible();
  await expect(
    workspace.getByRole("button", { name: "草稿.md", exact: true }),
  ).toBeVisible();

  await workspace.getByRole("button", { name: "新建文档" }).click();
  const createPath = workspace.getByRole("textbox", {
    name: "新建 Markdown 相对路径",
  });
  await createPath.fill("指南/新章节/草稿.md");
  await workspace.getByRole("button", { name: "创建" }).click();
  await expect(page.getByRole("status")).toContainText(
    "工作区目标已存在，不会覆盖",
  );
  await expect(createPath).toHaveValue("指南/新章节/草稿.md");

  const nativeState = await readNativeMockState(page);
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "create_workspace_directory",
      "create_workspace_file",
      "refresh_workspace",
    ]),
  );
});

test("workspace move preserves clean open tabs and copy refuses dirty disk versions", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.insertText("未保存 ");
  await workspace.getByRole("button", { name: "管理 开始.md" }).click();
  const destination = workspace.getByRole("textbox", {
    name: "目标相对路径",
  });
  await destination.fill("指南/入门.md");
  await workspace.getByRole("button", { name: "复制" }).click();
  await expect(page.getByRole("status")).toContainText(
    "请先保存，再复制磁盘版本",
  );
  expect((await readNativeMockState(page)).commands).not.toContain(
    "copy_workspace_entry",
  );

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await workspace.getByRole("button", { name: "移动 / 重命名" }).click();
  await expect(
    workspace.getByRole("button", { name: "入门.md", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: /入门\.md/ })).toBeVisible();
  await expect(
    workspace.getByRole("button", { name: "开始.md", exact: true }),
  ).toHaveCount(0);

  await editor.click();
  await page.keyboard.insertText("移动后保存 ");
  await page.getByRole("button", { name: "保存", exact: true }).click();

  await workspace.getByRole("button", { name: "管理 入门.md" }).click();
  await workspace
    .getByRole("textbox", { name: "目标相对路径" })
    .fill("指南/入门副本.md");
  await workspace.getByRole("button", { name: "复制" }).click();
  await expect(
    workspace.getByRole("button", { name: "入门副本.md", exact: true }),
  ).toBeVisible();
  await expect(workspace.getByText("5 个条目", { exact: true })).toBeVisible();

  const nativeState = await readNativeMockState(page);
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "save_document",
      "move_workspace_entry",
      "copy_workspace_entry",
    ]),
  );
  expect(nativeState.recent[0]).toContain("指南\\入门.md");
});

test("image deletion previews references and uses the guarded native command", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });

  await workspace.getByRole("button", { name: "管理 封面.png" }).click();
  await workspace.getByRole("button", { name: "移到回收站" }).click();

  await expect(workspace.getByText("封面.png", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("移到系统回收站");
  const nativeState = await readNativeMockState(page);
  expect(nativeState.confirmationMessages.at(-1)).toContain("仍被 1 处引用");
  expect(nativeState.confirmationMessages.at(-1)).toContain("指南/开始.md:4:7");
  expect(nativeState.confirmationMessages.at(-1)).toContain("../图片/封面.png");
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "inspect_workspace_image_references",
      "delete_workspace_image",
      "refresh_workspace",
    ]),
  );
  expect(nativeState.commands).not.toContain("delete_workspace_entry");
});

test("workspace deletion requires closed tabs and moves entries to the recycle bin", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    confirmationResults: ["Cancel", "Ok"],
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  await workspace.getByRole("button", { name: "管理 开始.md" }).click();

  await workspace.getByRole("button", { name: "移到回收站" }).click();
  await expect(page.getByRole("status")).toContainText(
    "该条目仍在标签页中打开；请先关闭相关文档",
  );
  expect((await readNativeMockState(page)).commands).not.toContain(
    "delete_workspace_entry",
  );

  await page.getByRole("button", { name: "关闭 开始.md" }).click();
  await expect
    .poll(async () => (await readNativeMockState(page)).commands)
    .toContain("release_document_authorization");

  await workspace.getByRole("button", { name: "移到回收站" }).click();
  await expect(
    workspace.getByRole("button", { name: "开始.md", exact: true }),
  ).toBeVisible();
  expect((await readNativeMockState(page)).commands).not.toContain(
    "delete_workspace_entry",
  );

  await workspace.getByRole("button", { name: "移到回收站" }).click();
  await expect(
    workspace.getByRole("button", { name: "开始.md", exact: true }),
  ).toHaveCount(0);
  await expect(workspace.getByText("3 个条目", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("移到系统回收站");

  const nativeState = await readNativeMockState(page);
  expect(
    nativeState.commands.filter(
      (command) => command === "plugin:dialog|message",
    ),
  ).toHaveLength(2);
  expect(
    nativeState.commands.filter(
      (command) => command === "delete_workspace_entry",
    ),
  ).toHaveLength(1);
  expect(nativeState.recent).toEqual([]);
});

test("workspace quick open and cancellable streamed search navigate results", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });

  await workspace.getByRole("button", { name: "快速打开" }).click();
  const quickOpen = workspace.getByRole("combobox", {
    name: "模糊查找 Markdown 文件",
  });
  await quickOpen.fill("开始");
  await quickOpen.press("Enter");
  await expect(page.getByRole("tab", { name: /开始\.md/ })).toBeVisible();

  const globalSearchButton = workspace.getByRole("button", {
    name: "全局搜索",
  });
  await expect(globalSearchButton).toBeEnabled();
  await globalSearchButton.click();
  const query = workspace.getByRole("textbox", { name: "搜索工作区内容" });
  await query.fill("工作区");
  await workspace.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(workspace.getByRole("status")).toContainText("找到 1 处");
  await workspace.getByRole("button", { name: /指南\/开始\.md:3:1/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
  ).toBeFocused();

  await globalSearchButton.click();
  await globalSearchButton.click();
  await query.fill("slow");
  await workspace.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(workspace.getByRole("status")).toContainText("正在搜索");
  await workspace.getByRole("button", { name: "取消搜索" }).click();
  await expect(workspace.getByRole("status")).toContainText("搜索已取消");

  const nativeState = await readNativeMockState(page);
  expect(nativeState.commands).toEqual(
    expect.arrayContaining([
      "start_workspace_search",
      "cancel_workspace_search",
      "open_workspace_document",
    ]),
  );
});

test("workspace search shares the shortcut, file menu and command palette", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await openFileMenu(page);
  const menu = page.locator("details.file-menu");
  await expect(menu.getByRole("button", { name: "全局搜索" })).toBeDisabled();
  await menu.getByRole("button", { name: "打开文件夹", exact: true }).click();

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  const search = workspace.getByRole("textbox", { name: "搜索工作区内容" });
  await expect(
    workspace.getByRole("button", { name: "全局搜索" }),
  ).toBeEnabled();
  await editor.press("ControlOrMeta+Shift+f");
  await expect(search).toBeFocused();
  await search.fill("工作区");
  await search.press("Enter");
  await expect(workspace.getByRole("status")).toContainText("找到 1 处");
  await search.press("Escape");
  await expect(editor).toBeFocused();
  await expect(search).toHaveCount(0);
  await expect(workspace).toBeVisible();

  await editor.press("ControlOrMeta+f");
  const documentSearch = page.locator(".document-search input").first();
  await expect(documentSearch).toBeFocused();
  await documentSearch.press("Escape");

  await clickFileAction(page, "全局搜索");
  await expect(menu).not.toHaveAttribute("open");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("工作区");
  await expect(workspace.getByRole("status")).toContainText("找到 1 处");
  await page.keyboard.press("ControlOrMeta+Shift+p");
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox", { name: "搜索命令" }).fill("全局搜索");
  await palette.getByRole("option", { name: "文件：全局搜索" }).click();
  await expect(palette).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("工作区");
});

test("workspace search restores editing after clicking or keying a match in a narrow window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 380, height: 500 });
  await installNativeAdapterMock(page, {
    workspaceMarkdown: "# 开始\n\n工作区正文\n",
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  const search = workspace.getByRole("textbox", { name: "搜索工作区内容" });
  const result = workspace.getByRole("button", { name: /指南\/开始\.md:3:1/ });
  await expect(
    workspace.getByRole("button", { name: "全局搜索" }),
  ).toBeEnabled();
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(search).toBeFocused();
  await search.fill("工作区");
  await search.press("Enter");
  await result.click();
  await expect(workspace).toBeHidden();
  await expect(editor).toBeFocused();
  await page.keyboard.insertText("甲");
  await expect(editor).toContainText("甲工作区正文");

  await clickFileAction(page, "显示工作区文件");
  await expect(workspace).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("工作区");
  await search.press("ArrowDown");
  await expect(result).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(workspace).toBeHidden();
  await expect(editor).toBeFocused();
  await page.keyboard.insertText("乙");
  await expect(editor).toContainText("乙甲工作区正文");
  const nativeState = await readNativeMockState(page);
  expect(
    nativeState.commands.filter(
      (command) => command === "open_workspace_document",
    ),
  ).toHaveLength(1);
});

test("workspace files can be toggled from the status bar, shortcut and command palette", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.setViewportSize({ width: 420, height: 520 });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const toggle = page
    .locator(".statusbar")
    .getByRole("button", { name: "工作区文件" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(workspace).toBeHidden();
  await expect(editor).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(workspace).toBeHidden();
  await page.keyboard.press("ControlOrMeta+Shift+l");
  await expect(workspace).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await clickFileAction(page, "隐藏工作区文件");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("ControlOrMeta+Shift+p");
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette
    .getByRole("combobox", { name: "搜索命令" })
    .fill("显示工作区文件");
  await palette.getByRole("option", { name: "文件：显示工作区文件" }).click();
  await expect(workspace).toBeFocused();
  await page.setViewportSize({ width: 420, height: 520 });
  const outline = page.getByRole("navigation", { name: "文档大纲" });
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  await expect(outline).toBeVisible();
  await expect(workspace).toBeHidden();
  await toggle.click();
  await expect(workspace).toBeFocused();
  await expect(outline).toBeHidden();
  const nativeState = await readNativeMockState(page);
  expect(nativeState.commands).not.toContain("close_workspace");
});

test("narrow workspace drawer shields the editor and an outside click resumes the reverse selection", async ({
  page,
}, info) => {
  await installNativeAdapterMock(page);
  await page.setViewportSize({ width: 390, height: 740 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill("草稿 中文🙂\n\n第二段");
  await editor.press("ControlOrMeta+Home");
  await editor.press("End");
  await editor.press("Shift+Home");
  const selected = () =>
    page.evaluate(() => [
      getSelection()?.toString(),
      getSelection()?.direction,
    ]);
  expect(await selected()).toEqual(["草稿 中文🙂", "backward"]);

  await clickFileAction(page, "打开文件夹");
  const panel = page.getByRole("complementary", { name: "工作区文件" });
  const backdrop = page.getByRole("button", {
    name: "收起工作区侧栏并返回编辑",
  });
  await expect(panel).toHaveCSS("background-color", "rgb(255, 250, 240)");
  await expect(backdrop).toBeVisible();
  await expect
    .poll(() =>
      panel.locator(".workspace-files-heading").evaluate((heading) => {
        const [title, actions] = Array.from(heading.children, (part) =>
          part.getBoundingClientRect(),
        );
        return title!.bottom <= actions!.top;
      }),
    )
    .toBe(true);
  await page.screenshot({
    path: info.outputPath("workspace-overlay-light.png"),
  });
  await backdrop.click({ position: { x: 375, y: 48 } });
  await expect(panel).toBeHidden();
  await expect(editor).toBeFocused();
  expect(await selected()).toEqual(["草稿 中文🙂", "backward"]);
  await page.keyboard.insertText("替换");
  await expect.poll(() => readEditorSource(editor)).toBe("替换\n\n第二段");
  await editor.press("ControlOrMeta+z");
  await expect
    .poll(() => readEditorSource(editor))
    .toBe("草稿 中文🙂\n\n第二段");
});

test("narrow workspace drawer Escape respects composition and closes quick open before returning to editing", async ({
  page,
}, info) => {
  await installNativeAdapterMock(page);
  await page.setViewportSize({ width: 390, height: 740 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const panel = page.getByRole("complementary", { name: "工作区文件" });
  const quick = panel.getByRole("button", { name: "快速打开", exact: true });
  await expect(panel).toHaveCSS("background-color", "rgb(41, 39, 36)");
  const filter = panel.getByRole("searchbox", { name: "筛选工作区文件" });
  await filter.fill("开始");
  await filter.evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
        isComposing: true,
      }),
    );
  });
  await expect(filter).toBeFocused();
  await expect(panel).toBeVisible();
  await page.screenshot({
    path: info.outputPath("workspace-overlay-dark.png"),
  });
  await quick.click();
  const query = panel.getByRole("combobox", { name: "模糊查找 Markdown 文件" });
  await query.press("Escape");
  await expect(query).toHaveCount(0);
  await expect(quick).toBeFocused();
  await expect(panel).toBeVisible();
  await quick.press("Escape");
  await expect(panel).toBeHidden();
  await expect(
    page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
  ).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(panel).toBeVisible();
  await expect(filter).toHaveValue("开始");
  await filter.press("Escape");
  await expect(panel).toBeVisible();
});

test("narrow workspace drawer closes when returning to editing or using the split toolbar", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const panel = page.getByRole("complementary", { name: "工作区文件" });
  await panel.getByRole("treeitem").first().focus();
  await page.keyboard.press("Tab");
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(document.activeElement?.closest(".editor-pane")),
      ),
    )
    .toBe(true);
  await expect(panel).toBeHidden();
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.locator('iframe[title="Markdown 实时预览"]');
  await expect(frame).toBeVisible();
  await clickFileAction(page, "显示工作区文件");
  await expect(panel).toBeVisible();
  await page.locator(".format-menu > summary").click();
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: /^聚焦预览/ }).click();
  await expect(frame).toBeFocused();
  await expect(panel).toBeHidden();
});

test("workspace search returns to uncovered editing after resizing with the outline open", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    workspaceMarkdown: "# 开始\n\n工作区正文\n",
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  const outline = page.getByRole("navigation", { name: "文档大纲" });
  const outlineToggle = page.getByRole("button", { name: "大纲", exact: true });
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const search = workspace.getByRole("textbox", { name: "搜索工作区内容" });
  const result = workspace.getByRole("button", { name: /指南\/开始\.md:3:1/ });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  await outlineToggle.click();
  await expect(workspace).toBeVisible();
  await expect(outline).toBeVisible();
  await page.setViewportSize({ width: 563, height: 740 });
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(search).toBeFocused();
  await search.fill("工作区");
  await search.press("Enter");
  await expect(result).toBeVisible();
  await search.press("ArrowDown");
  await expect(result).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(workspace).toBeHidden();
  await expect(outline).toBeHidden();
  await expect(editor).toBeFocused();
  await editor.press("ControlOrMeta+Shift+f");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("工作区");
  await expect(result).toBeVisible();
  await search.press("Escape");
  await expect(workspace).toBeHidden();
  await expect(editor).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(workspace).toBeVisible();
  await expect(editor).toBeFocused();
});

test("recent folders and the sidebar switcher prepare the picker and keep drafts when switching", async ({
  page,
}) => {
  const originalRoot = "C:\\文档 仓库";
  const alternateRoot = "\\\\?\\C:\\归档\\另一项目";
  await installNativeAdapterMock(page, {
    workspacePickerSelections: [
      originalRoot,
      null,
      alternateRoot,
      null,
      originalRoot,
    ],
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  const switchFolder = workspace.getByRole("button", {
    name: "切换文件夹",
    exact: true,
  });
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect(workspace).toContainText("文档 仓库");
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("保留草稿");
  await expect(editor).toContainText("保留草稿");
  await workspace
    .getByRole("button", { name: "全局搜索", exact: true })
    .click();
  const search = workspace.getByRole("textbox", { name: "搜索工作区内容" });
  await search.fill("slow");
  await search.press("Enter");
  await expect(workspace.getByRole("status")).toContainText("正在搜索");

  await switchFolder.click();
  await expect(switchFolder).toBeEnabled();
  await expect(workspace).toContainText("文档 仓库");
  await expect(workspace.getByRole("status")).toContainText("正在搜索");
  await switchFolder.click();
  await expect(workspace).toContainText("另一项目");
  await expect(workspace).toBeFocused();
  await expect(search).toHaveCount(0);
  await expect(editor).toContainText("保留草稿");

  const recentFolders = page.getByLabel("最近文件夹");
  await openFileMenu(page);
  await expect(recentFolders.locator("option")).toHaveText([
    "最近文件夹",
    "C:\\归档\\另一项目",
    originalRoot,
  ]);
  await recentFolders.selectOption(originalRoot);
  await expect(page.locator("main.app-shell")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(workspace).toContainText("另一项目");
  await openFileMenu(page);
  await recentFolders.selectOption(originalRoot);
  await expect(workspace).toContainText("文档 仓库");
  await expect(editor).toContainText("保留草稿");
  await workspace
    .getByRole("button", { name: "全局搜索", exact: true })
    .click();
  await expect(search).toHaveValue("");
  await expect(workspace.getByRole("status")).toContainText("输入内容后搜索");

  const nativeState = await readNativeMockState(page);
  expect(nativeState.workspacePickerHints).toEqual([
    null,
    originalRoot,
    originalRoot,
    originalRoot,
    originalRoot,
  ]);
  expect(nativeState.recentWorkspaces).toEqual([originalRoot, alternateRoot]);
  expect(
    nativeState.commands.filter(
      (command) => command === "cancel_workspace_search",
    ),
  ).toHaveLength(1);

  await page.reload();
  await openFileMenu(page);
  await expect(recentFolders.locator("option")).toHaveText([
    "最近文件夹",
    originalRoot,
    "C:\\归档\\另一项目",
  ]);
});

test("workspace search honors a remapped shortcut and keeps IME confirmation in the input", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({
        shortcuts: { workspaceSearch: "Mod-Alt-p" },
      }),
    );
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  const search = workspace.getByRole("textbox", { name: "搜索工作区内容" });
  await expect(
    workspace.getByRole("button", { name: "全局搜索" }),
  ).toBeEnabled();
  await editor.press("ControlOrMeta+Shift+f");
  await expect(search).toHaveCount(0);
  await editor.press("ControlOrMeta+Alt+p");
  await expect(search).toBeFocused();
  await search.fill("拼音输入");
  const composingEnter = await search.evaluate((input) =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        isComposing: true,
      }),
    ),
  );
  expect(composingEnter).toBe(false);
  await search.dispatchEvent("keydown", {
    key: "Escape",
    bubbles: true,
    isComposing: true,
  });
  await expect(search).toBeFocused();
  expect((await readNativeMockState(page)).commands).not.toContain(
    "start_workspace_search",
  );
  await search.press("Enter");
  await expect(workspace.getByRole("status")).toContainText("找到 1 处");
});

test("modifier link navigation handles headings, workspace files and safe external URLs", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "# 章节",
    "",
    "[页内](#章节)",
    "[本地](../README.md#目标)",
    "[外部](https://example.com/path)",
    "[参数](https://example.com/?a=1&amp;b=2)",
    "[共享][ref]",
    "[危险](javascript:alert(1))",
    "",
    "[ref]: https://example.com/?a=1&amp;b=2",
  ].join("\n");
  await seedEditorSource(page, editor, source);
  await page.getByRole("radio", { name: "混合" }).click();

  const link = (label: string) =>
    page.locator(".cm-md-link").filter({ hasText: label }).first();
  await link("页内").click({ modifiers: [linkModifier] });
  await expect(page.getByRole("status")).toContainText("已定位到当前文档标题");

  await link("本地").click({ modifiers: [linkModifier] });
  await expect(page.getByRole("tab", { name: /README\.md/ })).toBeVisible();
  await expect(editor).toBeFocused();

  await page.getByRole("tab", { name: /开始\.md/ }).click();
  await link("外部").click({ modifiers: [linkModifier] });
  await expect(page.getByRole("status")).toContainText(
    "已交给系统默认应用打开外部链接",
  );
  await link("参数").click({ modifiers: [linkModifier] });
  await link("共享").click({ modifiers: [linkModifier] });
  await link("危险").click({ modifiers: [linkModifier] });
  await expect(page.getByRole("status")).toContainText(
    "已阻止不受支持的链接协议",
  );

  const nativeState = await readNativeMockState(page);
  expect(nativeState.commands).toContain("open_workspace_link");
  expect(
    nativeState.commands.filter(
      (command) => command === "plugin:opener|open_url",
    ),
  ).toHaveLength(3);
  expect(nativeState.externalUrls.slice(-2)).toEqual([
    "https://example.com/?a=1&b=2",
    "https://example.com/?a=1&b=2",
  ]);
});

test("split preview opens workspace links and delegates external links by mouse or keyboard", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    workspaceMarkdown: [
      "前段正文\n\n".repeat(70),
      "[本地](../README.md#目标)",
      "",
      "[网页 **详情**](https://example.com/?a=1&amp;b=2)",
      "",
      "[邮箱](mailto:hello@example.com)",
      "",
      "后段正文\n\n".repeat(70),
    ].join("\n"),
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  await page
    .getByRole("complementary", { name: "工作区文件" })
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.locator('iframe[title="Markdown 实时预览"]');
  const preview = frame.contentFrame();
  const web = preview.getByRole("link", { name: "网页 详情" });
  await web.getByText("详情", { exact: true }).click();
  const mail = preview.getByRole("link", { name: "邮箱", exact: true });
  await mail.focus();
  await mail.press("Enter");
  await expect
    .poll(async () => (await readNativeMockState(page)).externalUrls)
    .toEqual(["https://example.com/?a=1&b=2", "mailto:hello@example.com"]);
  await expect(frame).toHaveAttribute("sandbox", "allow-same-origin");
  expect(page.context().pages()).toHaveLength(1);
  await expect(web).toBeVisible();

  await preview.getByRole("link", { name: "本地", exact: true }).click();
  await expect(page.getByRole("tab", { name: /README\.md/ })).toBeVisible();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect(editor).toBeFocused();
  await expect(page.locator(".document-notice")).toContainText(
    "已定位到当前文档标题",
  );
  expect((await readNativeMockState(page)).commands).toContain(
    "open_workspace_link",
  );
  await page.getByRole("button", { name: "返回链接来源", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: /开始\.md/, selected: true }),
  ).toBeVisible();
  await expect(web).toBeInViewport({ ratio: 1 });
  await expect(frame).toBeFocused();
  await page
    .getByRole("button", { name: "前往链接目的地", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: /README\.md/, selected: true }),
  ).toBeVisible();
  await expect(editor).toBeFocused();
  await expect(editor.locator(".cm-activeLine")).toContainText("目标");
  const workspaceLinks = (await readNativeMockState(page)).commands.filter(
    (command) => command === "open_workspace_link",
  );
  expect(workspaceLinks).toHaveLength(1);
});

test("a missing workspace link offers confirmation and creates an empty target with return history", async ({
  page,
}) => {
  const filename = "后续 #1.md";
  const markdown = `[后续笔记](./${encodeURIComponent(filename)}#草稿)`;
  await installNativeAdapterMock(page, {
    workspaceMarkdown: markdown,
    workspaceMissingLinkFile: filename,
    confirmationResults: ["Cancel", "Ok"],
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ toolbarCommands: ["openLink", "bold"] }),
    ),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const files = page.getByRole("complementary", { name: "工作区文件" });
  await files.getByRole("button", { name: "开始.md", exact: true }).click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.press("ControlOrMeta+Home");
  await editor.press("ArrowRight");
  const toolbar = page.getByRole("toolbar", {
    name: "Markdown 格式与插入工具",
  });
  await toolbar.getByRole("button", { name: "打开链接", exact: true }).click();
  await expect
    .poll(async () => (await readNativeMockState(page)).confirmationMessages)
    .toEqual([
      `找不到链接目标“指南/${filename}”。要新建并打开这份 Markdown 文档吗？`,
    ]);
  expect((await readNativeMockState(page)).commands).not.toContain(
    "create_workspace_file",
  );
  await expect(page.getByRole("tab", { name: filename })).toHaveCount(0);
  await expect(editor.locator(".cm-line")).toHaveText(markdown);

  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await preview.getByRole("link", { name: "后续笔记", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: filename, selected: true }),
  ).toBeVisible();
  await expect.poll(() => readEditorSource(editor)).toBe("");
  await expect(
    files.getByRole("button", { name: filename, exact: true }),
  ).toBeVisible();
  await expect(page.locator(".document-notice")).toHaveText(
    `已新建链接文档：指南/${filename}`,
  );
  const { commands, confirmationMessages } = await readNativeMockState(page);
  expect(
    commands.filter((command) => command === "create_workspace_file"),
  ).toHaveLength(1);
  expect(confirmationMessages).toHaveLength(2);

  await page.getByRole("button", { name: "返回链接来源", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "开始.md", selected: true }),
  ).toBeVisible();
  await expect(
    preview.getByRole("link", { name: "后续笔记", exact: true }),
  ).toBeVisible();
  await expect(editor.locator(".cm-line")).toHaveText(markdown);
});

test("workspace link history handles a document without a fragment and skips a closed destination", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    workspaceMarkdown: "[本地文档](../README.md)",
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  await page
    .getByRole("complementary", { name: "工作区文件" })
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await preview.getByRole("link", { name: "本地文档" }).click();
  const back = page.getByRole("button", { name: "返回链接来源", exact: true });
  const forward = page.getByRole("button", {
    name: "前往链接目的地",
    exact: true,
  });
  const linkedTab = page.getByRole("tab", { name: /README\.md/ });
  await expect(linkedTab).toHaveAttribute("aria-selected", "true");
  await back.click();
  await forward.click();
  await expect(linkedTab).toHaveAttribute("aria-selected", "true");
  await page
    .getByRole("button", { name: "关闭 README.md", exact: true })
    .click();
  await expect(linkedTab).toHaveCount(0);
  await back.click();
  await expect(
    preview.getByRole("link", { name: "本地文档" }),
  ).toBeInViewport();
  await expect(forward).toHaveCount(0);
});

test("the link dialog picks an encoded workspace path and opens it from the source document", async ({
  page,
}, info) => {
  const filename = "补充 #1(100%).md";
  const original = "**参考资料**";
  const relativeLink = "../%E8%A1%A5%E5%85%85%20%231%28100%25%29.md";
  await page.setViewportSize({ width: 390, height: 740 });
  await installNativeAdapterMock(page, {
    workspaceMarkdown: original,
    workspaceLinkFile: filename,
    largeWorkspaceFiles: 65,
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  await page
    .getByRole("complementary", { name: "工作区文件" })
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.press("ControlOrMeta+a");
  await editor.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "插入链接", exact: true });
  await dialog.getByRole("button", { name: "选择工作区文档" }).click();
  const search = dialog.getByRole("searchbox", { name: "筛选工作区文档" });
  await expect(search).toBeFocused();
  await search.fill("封面");
  await expect(dialog.getByRole("status")).toHaveText("没有匹配的文档。");
  await search.fill("补充");
  const file = dialog.getByRole("button", { name: filename, exact: true });
  await expect(file).toBeInViewport();
  await page.screenshot({ path: info.outputPath("workspace-link-picker.png") });
  await search.press("ArrowDown");
  await expect(file).toBeFocused();
  await file.press("Enter");
  const address = dialog.getByRole("textbox", { name: "链接地址" });
  await expect(address).toBeFocused();
  await expect(address).toHaveValue(relativeLink);
  await expect(dialog.getByRole("textbox", { name: "链接文字" })).toHaveValue(
    "参考资料",
  );
  expect((await readNativeMockState(page)).commands).not.toContain(
    "open_workspace_link",
  );
  await address.press("Enter");
  await expect(editor.locator(".cm-line")).toHaveText(
    `[${original}](${relativeLink})`,
  );
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await preview.getByRole("link", { name: "参考资料" }).click();
  await expect(
    page.getByRole("tab", { name: filename, selected: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "返回链接来源" }).click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor.press("ControlOrMeta+z");
  await expect(editor.locator(".cm-line")).toHaveText(original);
});

const workspaceHeadingFile = "设计 #1.md";

async function openWorkspaceHeadingPicker(
  page: Page,
  options: NativeAdapterMockOptions,
) {
  await installNativeAdapterMock(page, {
    workspaceMarkdown: "**参考**",
    workspaceLinkFile: workspaceHeadingFile,
    ...options,
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  await page
    .getByRole("complementary", { name: "工作区文件" })
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.press("ControlOrMeta+a");
  await editor.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "插入链接", exact: true });
  await dialog
    .getByRole("button", { name: "选择工作区文档", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: workspaceHeadingFile, exact: true })
    .click();
  const chooseHeading = dialog.getByRole("button", {
    name: "选择目标标题",
    exact: true,
  });
  await chooseHeading.click();
  return {
    dialog,
    editor,
    chooseHeading,
    address: dialog.getByRole("textbox", { name: "链接地址" }),
  };
}

test("cross-document heading links choose duplicate titles without opening the target tab", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 740 });
  const { dialog, address, editor } = await openWorkspaceHeadingPicker(page, {
    workspaceLinkMarkdown: "# 接口\n\n# 接口-2\n\n## **接口**\n\n第二处正文",
  });
  const search = dialog.getByRole("searchbox", { name: "筛选目标标题" });
  await expect(search).toBeFocused();
  await search.fill("接口");
  await expect(
    dialog.getByRole("button", { name: "接口 第 1 行", exact: true }),
  ).toBeVisible();
  const duplicate = dialog.getByRole("button", {
    name: "接口 第 5 行",
    exact: true,
  });
  await expect(duplicate).toBeInViewport();
  await page.screenshot({
    path: info.outputPath("workspace-heading-picker.png"),
  });
  const linked = page.getByRole("tab", { name: workspaceHeadingFile });
  await expect(linked).toHaveCount(0);
  expect(
    (await readNativeMockState(page)).recent.some((path) =>
      path.endsWith(workspaceHeadingFile),
    ),
  ).toBe(false);
  await duplicate.click();
  const destination = "../%E8%AE%BE%E8%AE%A1%20%231.md#md-heading-接口-3";
  await expect(address).toHaveValue(destination);
  await address.press("Enter");
  await expect(editor.locator(".cm-line")).toHaveText(
    `[**参考**](${destination})`,
  );
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await preview.getByRole("link", { name: "参考", exact: true }).click();
  await expect(linked).toHaveAttribute("aria-selected", "true");
  await expect(editor.locator(".cm-activeLine")).toHaveText("## **接口**");
  await page.getByRole("button", { name: "返回链接来源" }).click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor.press("ControlOrMeta+z");
  await expect(editor.locator(".cm-line")).toHaveText("**参考**");

  await linked.click();
  await editor.fill("# 尚未保存的标题");
  await page.getByRole("tab", { name: /开始\.md/ }).click();
  await editor.press("ControlOrMeta+a");
  await editor.press("ControlOrMeta+k");
  await dialog
    .getByRole("button", { name: "选择工作区文档", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: workspaceHeadingFile, exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "选择目标标题", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "尚未保存的标题 第 1 行", exact: true })
    .click();
  await expect(address).toHaveValue(/#md-heading-尚未保存的标题$/u);
  await address.press("Enter");
  await expect(editor.locator(".cm-line")).toHaveText(
    /#md-heading-尚未保存的标题\)/u,
  );
  const reads = (await readNativeMockState(page)).commands.filter(
    (command) => command === "read_workspace_document",
  );
  expect(reads).toHaveLength(2);
});

test("cross-document heading links require a fresh choice if the target changes before insertion", async ({
  page,
}) => {
  const { dialog, address, editor, chooseHeading } =
    await openWorkspaceHeadingPicker(page, {
      workspaceLinkMarkdown: "# 原章节",
      changedWorkspaceLinkMarkdown: "# 新章节",
    });
  await dialog
    .getByRole("button", { name: "原章节 第 1 行", exact: true })
    .click();
  await address.press("Enter");
  await expect(dialog.getByRole("alert")).toHaveText(
    "目标文档已变化，请重新选择目标标题。",
  );
  await expect(editor.locator(".cm-line")).toHaveText("**参考**");
  await chooseHeading.click();
  await dialog
    .getByRole("button", { name: "新章节 第 1 行", exact: true })
    .click();
  await expect(address).toHaveValue(/#md-heading-新章节$/u);
  await address.press("Enter");
  await expect(editor.locator(".cm-line")).toHaveText(
    /\[\*\*参考\*\*\]\(.+#md-heading-新章节\)/u,
  );
});

test("editing a workspace reference link shows its current file and heading", async ({
  page,
}, info) => {
  const filename = "设计 #1.md";
  const filePath = "../%E8%AE%BE%E8%AE%A1%20%231.md";
  const existing = filePath + "#%E6%8E%A5%E5%8F%A3-3";
  const definition = `[ref]: ${existing} "共享标题"`;
  const original = `[**参考**][ref]\n\n${definition}`;
  const chapters = [
    "# 接口",
    "# 接口-2",
    ...Array.from({ length: 62 }, (_, index) => `# 附录 ${index + 1}`),
    "## **接口**",
  ];
  await page.setViewportSize({ width: 390, height: 740 });
  await installNativeAdapterMock(page, {
    workspaceMarkdown: original,
    workspaceLinkFile: filename,
    workspaceLinkMarkdown: chapters.join("\n\n"),
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  await page
    .getByRole("complementary", { name: "工作区文件" })
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const lines = editor.locator(".cm-line");
  const document = () =>
    lines.allTextContents().then((value) => value.join("\n"));
  const dialog = page.getByRole("dialog", { name: "编辑链接", exact: true });
  const address = dialog.getByRole("textbox", { name: "链接地址" });
  const chooseHeading = dialog.getByRole("button", {
    name: "选择目标标题",
    exact: true,
  });
  async function editLink() {
    await editor.press("ControlOrMeta+Home");
    await editor.press("ArrowRight");
    await editor.press("ControlOrMeta+k");
    await expect(dialog).toBeVisible();
  }
  await editLink();
  await expect(address).toHaveValue(existing);
  expect((await readNativeMockState(page)).commands).not.toContain(
    "read_workspace_document",
  );
  const chooseFile = dialog.getByRole("button", {
    name: "选择工作区文档",
    exact: true,
  });
  await chooseFile.click();
  await expect(
    dialog.getByRole("button", { name: filename, exact: true }),
  ).toHaveAttribute("aria-current", "location");
  await chooseHeading.click();
  const results = dialog.getByRole("list", { name: "匹配的目标标题" });
  const current = results.getByRole("button", {
    name: `接口 第 ${chapters.length * 2 - 1} 行`,
    exact: true,
  });
  await expect(current).toHaveAttribute("aria-current", "location");
  await expect(current).toBeInViewport();
  await expect(results.getByRole("button").first()).toHaveAttribute(
    "aria-current",
    "location",
  );
  for (const name of ["应用修改", "移除链接", "取消"])
    await expect(
      dialog.getByRole("button", { name, exact: true }),
    ).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: info.outputPath("workspace-link-edit-current.png"),
  });
  await current.click();
  await expect(address).toHaveValue(existing);
  await address.press("Enter");
  await expect(dialog).toBeHidden();
  expect(await document()).toBe(original);

  await editLink();
  await chooseHeading.click();
  await results
    .getByRole("button", { name: "接口 第 1 行", exact: true })
    .click();
  await expect(address).toHaveValue(filePath + "#md-heading-接口");
  await address.press("Enter");
  await expect(dialog).toBeHidden();
  expect(await document()).toBe(
    `[**参考**](${filePath}#md-heading-接口 "共享标题")\n\n${definition}`,
  );
  await editor.press("ControlOrMeta+z");
  expect(await document()).toBe(original);
  await expect(page.getByRole("tab", { name: filename })).toHaveCount(0);
});

test("a copied workspace address opens the heading picker directly", async ({
  page,
}) => {
  const filename = "设计 #1.md";
  const clipboard = "../%E8%AE%BE%E8%AE%A1%20%231.md#接口";
  await installNativeAdapterMock(page, {
    workspaceMarkdown: "参考",
    workspaceLinkFile: filename,
    workspaceLinkMarkdown: "# 接口\n\n# 说明",
  });
  await page.addInitScript((value) => {
    Object.defineProperty(navigator, "clipboard", {
      value: { readText: () => Promise.resolve(value) },
    });
  }, clipboard);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  await page
    .getByRole("complementary", { name: "工作区文件" })
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.press("ControlOrMeta+a");
  await editor.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "插入链接", exact: true });
  const address = dialog.getByRole("textbox", { name: "链接地址" });
  await expect(address).toHaveValue(clipboard);
  await dialog
    .getByRole("button", { name: "选择目标标题", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "接口 第 1 行", exact: true }),
  ).toHaveAttribute("aria-current", "location");
  await dialog
    .getByRole("button", { name: "说明 第 3 行", exact: true })
    .click();
  await address.press("Enter");
  await expect(editor.locator(".cm-line")).toHaveText(
    "[参考](../%E8%AE%BE%E8%AE%A1%20%231.md#md-heading-说明)",
  );
  await expect(page.getByRole("tab", { name: filename })).toHaveCount(0);

  await editor.press("ControlOrMeta+z");
  await editor.press("ControlOrMeta+a");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor.evaluate((element, value) => {
    const contents = new DataTransfer();
    contents.setData("text/plain", value);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: contents,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, clipboard);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(editor.locator(".cm-line")).toHaveText(`[参考](${clipboard})`);
});

test("split preview keeps unsupported, synthetic and unauthorized links from opening", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: [
      "[未授权文档](other.md)",
      "",
      "[正常网页](https://example.com/path)",
      "",
      '<a href="javascript:alert(1)">不受支持</a>',
    ].join("\n"),
  });
  await page.goto("/");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const frame = page.locator('iframe[title="Markdown 实时预览"]');
  const preview = frame.contentFrame();
  const valid = preview.getByRole("link", { name: "正常网页" });
  await valid.dispatchEvent("click", { button: 0 });
  await expect(preview.getByText("不受支持")).toBeVisible();
  await expect(preview.getByRole("link", { name: "不受支持" })).toHaveCount(0);
  await preview.getByRole("link", { name: "未授权文档" }).click();
  await expect(page.locator(".document-notice")).toContainText(
    "当前已授权工作区",
  );
  await expect(valid).toBeVisible();
  await expect(frame).toHaveAttribute("sandbox", "allow-same-origin");
  const state = await readNativeMockState(page);
  expect(state.externalUrls).toEqual([]);
  expect(state.commands).not.toContain("open_workspace_link");
  expect(page.context().pages()).toHaveLength(1);
});

test("a workspace file action inserts a relative link into the current selection", async ({
  page,
}) => {
  const filename = "设计 #1.md";
  await page.setViewportSize({ width: 1150, height: 760 });
  await installNativeAdapterMock(page, {
    workspaceMarkdown: "**参考**",
    workspaceLinkFile: filename,
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const files = page.getByRole("complementary", { name: "工作区文件" });
  await files.getByRole("button", { name: "开始.md", exact: true }).click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.press("ControlOrMeta+a");
  const row = files.getByRole("treeitem", { name: filename, exact: true });
  await row.press("F2");
  await expect(page.getByRole("dialog", { name: "重命名文档" })).toHaveCount(0);
  const insert = files.getByRole("button", {
    name: "插入链接到当前文档",
    exact: true,
  });
  await expect(insert).toBeEnabled();
  await expect(
    files.getByRole("textbox", { name: "目标相对路径" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(insert).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".document-notice")).toContainText("已插入指向");
  await expect(editor.locator(".cm-line")).toHaveText(
    "[**参考**](../%E8%AE%BE%E8%AE%A1%20%231.md)",
  );
  await expect(editor).toBeFocused();
  await expect(page.getByRole("tab", { name: filename })).toHaveCount(0);
  await editor.press("ControlOrMeta+z");
  await expect(editor.locator(".cm-line")).toHaveText("**参考**");
  await editor.press("ControlOrMeta+n");
  await expect(
    page.getByRole("tab", { name: /未命名/, selected: true }),
  ).toBeVisible();
  await row.press("F2");
  await expect(insert).toBeDisabled();
});

test("dragging a workspace file inserts its link at the drop caret and supports cancellation", async ({
  page,
}, info) => {
  const filename = "参考 [A] #1(100%).md";
  const text = "前文\n落点\n后文";
  const address = "../%E5%8F%82%E8%80%83%20%5BA%5D%20%231%28100%25%29.md";
  await page.setViewportSize({ width: 1150, height: 760 });
  await installNativeAdapterMock(page, {
    workspaceMarkdown: text,
    workspaceLinkFile: filename,
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const files = page.getByRole("complementary", { name: "工作区文件" });
  await files.getByRole("button", { name: "开始.md", exact: true }).click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const lines = editor.locator(".cm-line");
  const file = files.getByRole("button", { name: filename, exact: true });
  const start = (await file.boundingBox())!;
  const position = await lines.nth(1).evaluate((line) => {
    const range = document.createRange();
    const text = document
      .createTreeWalker(line, NodeFilter.SHOW_TEXT)
      .nextNode();
    if (!text?.textContent) throw new Error("Expected a line containing text");
    range.setStart(text, text.textContent.length);
    range.collapse(true);
    const caret = range.getBoundingClientRect();
    return { x: caret.right + 1, y: caret.top + caret.height / 2 };
  });
  const beginDrag = async () => {
    await page.mouse.move(
      start.x + start.width / 2,
      start.y + start.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(position.x, position.y, { steps: 10 });
    await expect(page.locator(".workspace-link-drop-caret")).toBeVisible();
  };
  await beginDrag();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".workspace-link-drop-caret")).toHaveCount(0);
  await expect(lines.nth(1)).toHaveText("落点");
  await expect(page.getByRole("tab", { name: filename })).toHaveCount(0);
  await beginDrag();
  await page.screenshot({
    path: info.outputPath("workspace-link-drop-caret.png"),
  });
  await page.mouse.up();
  await expect(lines.nth(1)).toHaveText(
    `落点[参考 \\[A\\] #1(100%)](${address})`,
  );
  await expect(lines.first()).toHaveText("前文");
  await expect(lines.nth(2)).toHaveText("后文");
  await expect(editor).toBeFocused();
  await expect(page.getByRole("tab", { name: filename })).toHaveCount(0);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await page
    .frameLocator('iframe[title="Markdown 实时预览"]')
    .getByRole("link", { name: "参考 [A] #1(100%)", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: filename, selected: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "返回链接来源", exact: true }).click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor.press("ControlOrMeta+z");
  await expect(lines.nth(1)).toHaveText("落点");
});

test("context link actions use the authorized workspace and external URL adapters", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  await page
    .getByRole("complementary", { name: "工作区文件" })
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await seedEditorSource(
    page,
    editor,
    "[本地](../README.md#目标)\n\n[外部](https://example.com/path)",
  );
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const open = async (label: string) => {
    await page
      .locator(".cm-md-link")
      .filter({ hasText: label })
      .first()
      .click({ button: "right" });
    await page
      .getByRole("menu", { name: "链接操作" })
      .getByRole("menuitem", { name: "打开链接" })
      .click();
  };
  await open("本地");
  await expect(page.getByRole("tab", { name: /README\.md/ })).toBeVisible();
  await page.getByRole("tab", { name: /开始\.md/ }).click();
  await open("外部");
  await expect
    .poll(async () => (await readNativeMockState(page)).externalUrls)
    .toEqual(["https://example.com/path"]);
  expect((await readNativeMockState(page)).commands).toContain(
    "open_workspace_link",
  );
});

for (const mode of ["源码", "混合"] as const) {
  test(`direct PDF export keeps source, print settings and undo in ${mode}`, async ({
    page,
  }, testInfo) => {
    const width = mode === "源码" ? 1280 : 320;
    const theme = mode === "源码" ? "paper" : "dark";
    await page.setViewportSize({ width, height: 900 });
    await installNativeAdapterMock(page);
    await page.goto("/");
    const settings = page.locator(
      ".titlebar-actions > .settings-menu:not(.export-menu) > summary",
    );
    await settings.click();
    await page
      .getByRole("combobox", { name: "主题", exact: true })
      .selectOption(theme);
    await settings.click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    const source =
      "# 中文 PDF🙂\n\n## 子节\n\n正文[^a]。\n\n[^a]: 注释内容。\n\n<script>window.bad=true</script>\n";
    await seedEditorSource(page, editor, source);
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const revision = await page.getByText(/^修订 \d+$/u).textContent();
    await page.evaluate(() => {
      window.print = () => {
        throw new Error("Direct export must not open system print");
      };
    });
    await page.getByText("导出", { exact: true }).click();
    await expect(
      page.getByRole("button", { name: "导出 PDF", exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await page
      .getByRole("combobox", { name: "打印纸张" })
      .selectOption("Letter");
    await page
      .getByRole("combobox", { name: "打印方向" })
      .selectOption("landscape");
    await page
      .getByRole("textbox", { name: "PDF 页脚模板" })
      .fill("第 ${pageNo} / ${pageCount} 页");
    await page.getByRole("button", { name: "导出 PDF", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("PDF 已导出");
    const pdfButton = page.getByRole("button", {
      name: "导出 PDF",
      exact: true,
    });
    await pdfButton.scrollIntoViewIfNeeded();
    const box = await pdfButton.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    expect(box!.y + box!.height).toBeLessThanOrEqual(900);
    await page.screenshot({
      path: testInfo.outputPath(`pdf-menu-${width}-${theme}.png`),
    });
    const native = await readNativeMockState(page);
    const html = new TextDecoder().decode(
      new Uint8Array(native.exportedPdfHtml ?? []),
    );
    expect(html).toContain("中文 PDF🙂");
    expect(html).toContain("Letter landscape");
    expect(html).toContain("counter(page)");
    expect(html).toContain("注释内容");
    expect(html).not.toContain("<script>");
    expect(native.exportedPdfName).toBe("未命名.pdf");
    expect(native.commands).toContain("export_pdf");
    expect(native.commands).not.toContain("save_document");
    await expect(page.getByText(revision!, { exact: true })).toHaveText(
      revision!,
    );
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    await page.keyboard.press("Escape");
    await editor.focus();
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe("");
    await editor.press(redoShortcut);
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill("书签");
    await expect(page.getByRole("option", { name: /导出：PDF/ })).toBeVisible();
  });
}

for (const result of ["cancel", "failure"] as const) {
  test(`direct PDF export ${result} preserves draft and releases controls`, async ({
    page,
  }) => {
    await installNativeAdapterMock(
      page,
      result === "cancel" ? { cancelExport: true } : { pdfExportFailure: true },
    );
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    const source = "# 保留中文草稿🙂\n\nPDF 导出状态不改变正文。";
    await seedEditorSource(page, editor, source);
    const revision = await page.getByText(/^修订 \d+$/u).textContent();
    await page.getByText("导出", { exact: true }).click();
    const button = page.getByRole("button", { name: "导出 PDF", exact: true });
    await button.click();
    if (result === "failure")
      await expect(page.getByRole("status")).toContainText(
        "PDF 导出失败：模拟 WebView2 PDF 失败",
      );
    await expect
      .poll(async () => (await readNativeMockState(page)).commands)
      .toContain("export_pdf");
    await expect(button).toBeEnabled();
    await expect(page.getByText(revision!, { exact: true })).toBeVisible();
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    await page.keyboard.press("Escape");
    await editor.focus();
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe("");
  });
}

test("source editor accepts text and derives dirty state", async ({ page }) => {
  await installNativeAdapterMock(page);
  await page.goto("/");

  await expect(page).toHaveTitle("MDEditor");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect(editor).toBeVisible();
  await expect(editor.locator(".cm-placeholder")).toContainText(
    "输入 Markdown，例如：# 标题",
  );
  await expect.poll(() => readEditorSource(editor)).toBe("");

  await editor.click();
  await page.keyboard.type("# 我的内容");
  await expect.poll(() => readEditorSource(editor)).toBe("# 我的内容");
  await expect(editor.locator(".cm-placeholder")).toHaveCount(0);
  await expect(page.getByText("未命名 · 未保存")).toBeVisible();
  await expect(page.getByText(/^修订 [1-9]\d*$/)).toBeVisible();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  const nativeState = await readNativeMockState(page);
  expect(
    new TextDecoder().decode(Uint8Array.from(nativeState.savedMarkdown ?? [])),
  ).toBe("# 我的内容");
});

for (const mode of ["源码", "混合"] as const) {
  test(`document metadata preserves newline, recovery, save and history in ${mode}`, async ({
    page,
  }) => {
    await installNativeAdapterMock(page);
    await page.goto("/");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect
      .poll(() =>
        editor.evaluate((element) =>
          element.closest(".cm-editor")?.classList.contains("cm-md-hybrid"),
        ),
      )
      .toBe(mode === "混合");
    const status = page.locator('footer.statusbar[aria-label="文档状态"]');
    const body = "中文🙂 正文";
    // Hybrid Enter starts a Markdown paragraph; source Enter inserts one LF.
    const newlineCount = mode === "混合" ? 2 : 1;
    const original = body + "\n".repeat(newlineCount);
    await editor.focus();
    await page.keyboard.insertText(body);
    await editor.press("Enter");
    await expect(status.getByText("修订 2", { exact: true })).toBeVisible();
    await expect(status.getByText("末尾换行", { exact: true })).toBeVisible();
    await expect
      .poll(async () => {
        const bytes = (await readNativeMockState(page)).recovery;
        if (bytes === null) return null;
        const recovered = parseRecoverySnapshot(new Uint8Array(bytes))
          .documents[0];
        return {
          text: recovered?.text,
          revision: recovered?.session.currentRevision,
          finalNewline: recovered?.session.hasFinalNewline,
        };
      })
      .toEqual({ text: original, revision: 2, finalNewline: true });
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect
      .poll(async () => (await readNativeMockState(page)).savedMarkdown)
      .toEqual([...new TextEncoder().encode(original)]);
    await editor.focus();
    await editor.press("ControlOrMeta+End");
    for (let index = 0; index < newlineCount; index++) {
      await editor.press("Shift+ArrowLeft");
    }
    await editor.press("Backspace");
    await expect(status.getByText("修订 3", { exact: true })).toBeVisible();
    await expect(status.getByText("无末尾换行", { exact: true })).toBeVisible();
    await editor.press("ControlOrMeta+z");
    await expect(status.getByText("修订 4", { exact: true })).toBeVisible();
    await expect(status.getByText("末尾换行", { exact: true })).toBeVisible();
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await editor.press(redoShortcut);
    await expect(status.getByText("修订 5", { exact: true })).toBeVisible();
    await expect(status.getByText("无末尾换行", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect
      .poll(async () => (await readNativeMockState(page)).savedMarkdown)
      .toEqual([...new TextEncoder().encode(body)]);
  });
}

test("editor settings persist without losing the draft", async ({ page }) => {
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.type("settings draft ");

  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("slider", { name: "字号" }).fill("20");
  await page.getByRole("checkbox", { name: "自动换行", exact: true }).check();

  await expect(editor).toContainText("settings draft");
  await expect(page.getByText("20px")).toBeVisible();
  await expect(
    page.getByText("自动换行", { exact: true }).last(),
  ).toBeVisible();

  await page.reload();
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await expect(page.getByText("20px")).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "自动换行", exact: true }),
  ).toBeChecked();
});

test("offline spellcheck skips Markdown syntax and applies suggestions", async ({
  page,
}) => {
  const dictionaryRequests: string[] = [];
  page.on("request", (request) => {
    if (/en-(?:US|GB).*\.dic(?:\?|$)/u.test(request.url())) {
      dictionaryRequests.push(request.url());
    }
  });
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "Correct wrng [wrng](https://example.com/wrng)",
    "",
    "`wrng`",
    "",
    "~~~text",
    "wrng",
    "~~~",
  ].join("\n");
  await seedEditorSource(page, editor, source);
  expect(dictionaryRequests).toEqual([]);

  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("checkbox", { name: "拼写检查（离线）" }).check();
  await page.getByText("设置", { exact: true }).click();

  await expect(editor).toHaveAttribute("data-spellcheck-state", "ready", {
    timeout: 10_000,
  });
  await expect(editor).toHaveAttribute("data-spellcheck-language", "en-US");
  expect(dictionaryRequests.some((url) => url.includes("en-US"))).toBe(true);
  await expect(page.locator(".cm-spelling-error")).toHaveCount(2);

  await page.locator(".cm-spelling-error").first().hover();
  const tooltip = page.locator(".cm-spelling-tooltip");
  await expect(tooltip).toContainText("可能的拼写错误：wrng");
  await tooltip.getByRole("button", { name: "将 wrng 改为 wrong" }).click();
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(source.replace("Correct wrng", "Correct wrong"));
  await expect(page.locator(".cm-spelling-error")).toHaveCount(1);

  await editor.click();
  await editor.press("ControlOrMeta+A");
  await page.keyboard.insertText("color colour");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page
    .getByRole("combobox", { name: "拼写检查语言" })
    .selectOption("en-GB");
  await page.getByText("设置", { exact: true }).click();
  await expect(editor).toHaveAttribute("data-spellcheck-state", "ready", {
    timeout: 10_000,
  });
  await expect(editor).toHaveAttribute("data-spellcheck-language", "en-GB");
  expect(dictionaryRequests.some((url) => url.includes("en-GB"))).toBe(true);
  await expect(page.locator(".cm-spelling-error")).toHaveCount(1);
  await expect(page.locator(".cm-spelling-error")).toHaveText("color");

  await page.reload();
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await expect(
    page.getByRole("checkbox", { name: "拼写检查（离线）" }),
  ).toBeChecked();
  await expect(
    page.getByRole("combobox", { name: "拼写检查语言" }),
  ).toHaveValue("en-GB");
});

test("conservative auto-save persists named documents and clears recovery", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("checkbox", { name: "自动保存已有文件" }).check();
  await page.getByRole("combobox", { name: "自动保存延迟" }).selectOption("2");
  await page.getByText("设置", { exact: true }).click();
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.insertText("自动保存内容 ");
  await expect(
    page.getByText("开始.md · 未保存", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(
      async () =>
        (await readNativeMockState(page)).commands.filter(
          (command) => command === "save_document",
        ).length,
      { timeout: 7000 },
    )
    .toBe(1);
  await expect(
    page.getByRole("tab", { name: "开始.md", exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () => (await readNativeMockState(page)).recovery, {
      timeout: 4000,
    })
    .toBeNull();
});

test("recovery slow writes capture the latest revision instead of queuing old drafts", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { recoverySaveDelayMs: 3500 });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.insertText("第一稿");
  await expect
    .poll(
      async () => (await readNativeMockState(page)).recoveryRequestedRevisions,
    )
    .toHaveLength(1);
  await page.keyboard.insertText("中间稿");
  await page.waitForTimeout(1200);
  await page.keyboard.insertText("最新稿🙂");
  const expectedText = "第一稿中间稿最新稿🙂";
  await expect.poll(() => readEditorSource(editor)).toBe(expectedText);
  const expectedRevision = Number(
    /修订\s*(\d+)/u.exec(await page.locator(".statusbar").innerText())![1],
  );
  await expect
    .poll(
      async () =>
        (await readNativeMockState(page)).recoveryRequestedRevisions.length,
      { timeout: 6000 },
    )
    .toBe(2);
  expect(
    (await readNativeMockState(page)).recoveryRequestedRevisions.at(-1),
  ).toBe(expectedRevision);
  await expect
    .poll(
      async () => {
        const bytes = (await readNativeMockState(page)).recovery;
        return bytes === null
          ? null
          : parseRecoverySnapshot(Uint8Array.from(bytes)).documents[0]!.text;
      },
      { timeout: 5000 },
    )
    .toBe(expectedText);
});

test("recovery retries the latest source after a failed write", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { recoverySaveFailures: 1 });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.insertText("失败后重试🙂");
  await expect(page.locator(".document-notice")).toContainText(
    "mock recovery write failed",
  );
  await expect
    .poll(
      async () => {
        const bytes = (await readNativeMockState(page)).recovery;
        return bytes === null
          ? null
          : parseRecoverySnapshot(Uint8Array.from(bytes)).documents[0]!.text;
      },
      { timeout: 5000 },
    )
    .toBe("失败后重试🙂");
});

test("recovery orders a pending write, closed-tab clear and latest new draft", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { recoverySaveDelayMs: 3500 });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.insertText("即将关闭的旧稿");
  await expect
    .poll(
      async () => (await readNativeMockState(page)).recoveryRequestedRevisions,
    )
    .toHaveLength(1);
  await page.getByRole("button", { name: "关闭 未命名 1" }).click();
  await expect.poll(() => readEditorSource(editor)).toBe("");
  await editor.click();
  await page.keyboard.insertText("关闭后新稿🙂");
  await expect
    .poll(
      async () => {
        const bytes = (await readNativeMockState(page)).recovery;
        if (bytes === null) return null;
        const recovered = parseRecoverySnapshot(Uint8Array.from(bytes));
        return {
          count: recovered.documents.length,
          text: recovered.documents.find(
            ({ session }) => session.id === recovered.activeId,
          )?.text,
        };
      },
      { timeout: 10000 },
    )
    .toEqual({ count: 1, text: "关闭后新稿🙂" });
});

test("auto-save keeps untitled drafts in recovery without opening save-as", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("checkbox", { name: "自动保存已有文件" }).check();
  await page.getByRole("combobox", { name: "自动保存延迟" }).selectOption("2");
  await page.getByText("设置", { exact: true }).click();

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.insertText("未命名恢复内容 ");
  await expect
    .poll(async () => (await readNativeMockState(page)).recovery, {
      timeout: 4000,
    })
    .not.toBeNull();
  await page.waitForTimeout(2500);
  const commands = (await readNativeMockState(page)).commands;
  expect(commands).not.toContain("save_document");
  expect(commands).not.toContain("save_document_as");
});

test("auto-save pauses after a fingerprint failure until manual resolution", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { saveDocumentFailures: 1 });
  await page.goto("/");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("checkbox", { name: "自动保存已有文件" }).check();
  await page.getByRole("combobox", { name: "自动保存延迟" }).selectOption("2");
  await page.getByText("设置", { exact: true }).click();
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.insertText("冲突内容 ");

  await expect(page.locator(".document-notice")).toContainText(
    "自动保存失败，已暂停该标签的自动保存",
    { timeout: 7000 },
  );
  await editor.click();
  await page.keyboard.insertText("继续编辑 ");
  await page.waitForTimeout(2500);
  expect(
    (await readNativeMockState(page)).commands.filter(
      (command) => command === "save_document",
    ),
  ).toHaveLength(1);

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("已安全保存");
  expect(
    (await readNativeMockState(page)).commands.filter(
      (command) => command === "save_document",
    ),
  ).toHaveLength(2);
});

test("ARIA landmarks and disclosures support keyboard-only navigation", async ({
  page,
}) => {
  await page.goto("/");
  await clickFileAction(page, "新建");

  const activeTab = page.getByRole("tab", { selected: true });
  const tabId = await activeTab.getAttribute("id");
  if (tabId === null) throw new Error("Active document tab has no id");
  await expect(page.getByRole("tabpanel")).toHaveAttribute(
    "aria-labelledby",
    tabId,
  );

  const status = page.getByRole("status");
  await expect(status).toHaveAttribute("aria-live", "polite");
  await expect(status).toHaveAttribute("aria-atomic", "true");
  await expect(page.locator("main.app-shell")).toHaveAttribute(
    "aria-busy",
    "false",
  );

  const toolbar = page.getByRole("toolbar", {
    name: "Markdown 格式与插入工具",
  });
  const outline = toolbar.getByRole("button", { name: "大纲" });
  const bold = toolbar.getByRole("button", { name: "粗体" });
  const more = toolbar.locator("details.format-menu > summary");
  await outline.focus();
  await outline.press("ArrowRight");
  await expect(toolbar.locator(".paragraph-menu > summary")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(bold).toBeFocused();
  await expect(bold).toHaveAttribute("tabindex", "0");
  await bold.press("End");
  const lastAction = toolbar.locator("[data-toolbar-index]").last();
  await expect(lastAction).toBeFocused();
  await lastAction.press("ArrowRight");
  await expect(outline).toBeFocused();
  await more.focus();
  await more.press("Enter");
  await expect(
    toolbar.locator(".format-panel").getByRole("button", { name: "插入目录" }),
  ).toBeVisible();
  await expect(
    toolbar
      .locator(".format-panel")
      .getByRole("button", { name: "插入打印分页标记" }),
  ).toBeVisible();
  await more.press("Escape");
  await expect(more).toBeFocused();

  const settings = page.locator("details.settings-menu").first();
  const settingsSummary = settings.locator(":scope > summary");
  await settingsSummary.click();
  const theme = page.getByLabel("主题", { exact: true });
  await theme.focus();
  await theme.press("Escape");
  await expect(settings).not.toHaveAttribute("open", "");
  await expect(settingsSummary).toBeFocused();
});

test("read-only paragraph disclosure rejects pointer and keyboard activation", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { startupMarkdown: "Read-only\rtext" });
  await page.goto("/");
  const toolbar = page.getByRole("toolbar", {
    name: "Markdown 格式与插入工具",
  });
  const menu = toolbar.locator(".paragraph-menu");
  const summary = menu.locator(":scope > summary");
  await expect(summary).toHaveAttribute("aria-disabled", "true");
  // A real pointer can still hit an aria-disabled summary.
  await summary.click({ force: true });
  await expect(menu).not.toHaveAttribute("open", "");
  for (const key of ["Enter", "Space", "ArrowDown", "ArrowUp"]) {
    await summary.focus();
    await summary.press(key);
    await expect(menu).not.toHaveAttribute("open", "");
  }
  const more = toolbar.locator(".format-menu > summary");
  await more.click();
  await toolbar.getByRole("button", { name: "专注", exact: true }).click();
  await more.click();
  await expect(
    toolbar.getByRole("button", { name: "专注", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("read-only footnote navigation remains available without changing source or edit permissions", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "正文[^a]\n\n[^a]: 注释内容\n\n只读\r文本",
  });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect(editor).toHaveAttribute("contenteditable", "false");
  const original = await readEditorSource(editor);
  await editor.press("ControlOrMeta+End");
  await editor.press("ControlOrMeta+Home");
  for (let i = 0; i < 4; i++) await editor.press("ArrowRight");
  await page.locator(".format-menu > summary").click();
  const jump = page.locator('[data-format-command="footnoteNavigate"]');
  await expect(jump).toBeEnabled();
  await expect(page.locator('[data-format-command="footnote"]')).toBeDisabled();
  await jump.click();
  await expect(editor).toBeFocused();
  await expect
    .poll(() =>
      editor.evaluate(
        (element) =>
          element.ownerDocument
            .getSelection()
            ?.focusNode?.parentElement?.closest(".cm-line")?.textContent ?? "",
      ),
    )
    .toContain("[^a]: 注释内容");
  await expect.poll(() => readEditorSource(editor)).toBe(original);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "命令面板" });
  await dialog.getByRole("combobox").fill("footnote jump");
  await expect(
    dialog.getByRole("option", {
      name: "定位：跳转脚注 / 返回正文",
      exact: true,
    }),
  ).toBeEnabled();
  await dialog
    .getByRole("option", { name: "定位：跳转脚注 / 返回正文", exact: true })
    .click();
  await expect
    .poll(() =>
      editor.evaluate(
        (element) =>
          element.ownerDocument
            .getSelection()
            ?.focusNode?.parentElement?.closest(".cm-line")?.textContent ?? "",
      ),
    )
    .toContain("正文[^a]");
  await expect.poll(() => readEditorSource(editor)).toBe(original);
  await expect(editor).toHaveAttribute("contenteditable", "false");
});

test("read-only pinned link actions are keyboard reachable and retain navigation focus", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "[说明](#heading)\n\n# Heading\n\n只读\r文本",
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({
        toolbarCommands: ["openLink", "copyLink", "removeLink", "bold"],
      }),
    ),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect(editor).toHaveAttribute("contenteditable", "false");
  const original = await readEditorSource(editor);
  await editor.press("ControlOrMeta+Home");
  await editor.press("ArrowRight");
  await editor.press("ArrowRight");
  const toolbar = page.getByRole("toolbar", {
    name: "Markdown 格式与插入工具",
  });
  const outline = toolbar.getByRole("button", { name: "大纲" });
  const open = toolbar.getByRole("button", { name: "打开链接", exact: true });
  const copy = toolbar.getByRole("button", {
    name: "复制链接地址",
    exact: true,
  });
  await expect(copy).toBeEnabled();
  await expect(
    toolbar.getByRole("button", { name: "移除链接", exact: true }),
  ).toBeDisabled();
  await expect(
    toolbar.getByRole("button", { name: "粗体（Ctrl/⌘ B）" }),
  ).toBeDisabled();
  await outline.press("ArrowRight");
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute("tabindex", "0");
  await open.press("ArrowRight");
  await expect(copy).toBeFocused();
  await expect(open).toHaveAttribute("tabindex", "-1");
  await copy.press("ArrowLeft");
  await open.press("Enter");
  await expect(editor).toBeFocused();
  await expect(editor.locator(".cm-activeLine")).toHaveText("# Heading");
  await expect(open).toBeDisabled();
  await expect.poll(() => readEditorSource(editor)).toBe(original);
});

test("read-only toolbar arrows skip disabled formatting and retain one tab stop", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { startupMarkdown: "Read-only\rtext" });
  await page.goto("/");
  const toolbar = page.getByRole("toolbar", {
    name: "Markdown 格式与插入工具",
  });
  await expect(toolbar.locator(".paragraph-menu > summary")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  const outline = toolbar.getByRole("button", { name: "大纲", exact: true });
  const more = toolbar.locator(".format-menu > summary");
  await outline.focus();
  await outline.press("ArrowRight");
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute("tabindex", "0");
  await expect(outline).toHaveAttribute("tabindex", "-1");
  await more.press("ArrowRight");
  await expect(outline).toBeFocused();
  await outline.press("ArrowLeft");
  await expect(more).toBeFocused();
  await more.press("Home");
  await expect(outline).toBeFocused();
  await page.evaluate(() => {
    let value = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          value = text;
          return Promise.resolve();
        },
        readText: () => Promise.resolve(value),
      },
    });
  });
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const readonlyEditor = page.getByRole("textbox", {
    name: "Markdown 源码编辑器",
  });
  await readonlyEditor.press("ControlOrMeta+Home");
  for (let i = 0; i < 9; i++) await readonlyEditor.press("Shift+ArrowRight");
  await more.click();
  await expect(toolbar.locator('[data-copy-format="markdown"]')).toBeEnabled();
  await expect(toolbar.locator('[data-copy-format="html"]')).toBeEnabled();
  await toolbar.locator('[data-copy-format="markdown"]').click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("Read-only");
  await expect(readonlyEditor).toHaveAttribute("contenteditable", "false");
});

test("read-only disabled paragraph pointer preserves focus and its navigation remains escapable", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { startupMarkdown: "Read-only\rtext" });
  await page.goto("/");
  const toolbar = page.getByRole("toolbar", {
    name: "Markdown 格式与插入工具",
  });
  const outline = toolbar.getByRole("button", { name: "大纲", exact: true });
  const paragraph = toolbar.locator(".paragraph-menu > summary");
  const more = toolbar.locator(".format-menu > summary");
  await expect(paragraph).toHaveAttribute("aria-disabled", "true");
  await outline.focus();
  await paragraph.click({ force: true });
  await expect(outline).toBeFocused();
  await paragraph.focus();
  await paragraph.press("ArrowRight");
  await expect(more).toBeFocused();
  for (const width of [320, 1280, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute("tabindex", "0");
  }
});

test("table structure disclosure is unavailable outside a table", async ({
  page,
}) => {
  await page.goto("/");
  await clickFileAction(page, "新建");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await seedEditorSource(page, editor, "Plain paragraph");
  const toolbar = page.getByRole("toolbar", {
    name: "Markdown 格式与插入工具",
  });
  await toolbar.locator(".format-menu > summary").click();
  const menu = toolbar.locator(".table-tools");
  const summary = menu.locator(":scope > summary");
  await expect(summary).toHaveAttribute("aria-disabled", "true");
  await expect(
    menu.getByRole("button", { name: "下方插入行", includeHidden: true }),
  ).toBeDisabled();
  await summary.click({ force: true });
  await expect(menu).not.toHaveAttribute("open", "");
  await summary.focus();
  await summary.press("ArrowDown");
  await expect(menu).not.toHaveAttribute("open", "");
});

for (const mode of ["源码", "混合"])
  for (const prefix of ["", "> ", "- "])
    test(`table structure availability follows the active cell in ${mode} ${prefix || "root"}`, async ({
      page,
    }) => {
      await page.goto("/");
      await clickFileAction(page, "新建");
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      const continuation = prefix.replace("- ", "  ");
      const source =
        "Before\n\n" +
        ["| A | B |", "| --- | --- |", "| one | two |", "| three | four |"]
          .map((row, i) => (i === 0 ? prefix : continuation) + row)
          .join("\n") +
        "\n\nAfter";
      await seedEditorSource(page, editor, source);
      await page.getByRole("radio", { name: mode, exact: true }).click();
      const toolbar = page.getByRole("toolbar", {
        name: "Markdown 格式与插入工具",
      });
      const more = toolbar.locator(".format-menu > summary");
      const tableMenu = toolbar.locator(".table-tools");
      const tableSummary = tableMenu.locator(":scope > summary");
      async function selectCell(needle: string) {
        if (mode === "混合") {
          const cell = page
            .locator('[data-md-table-preview="true"]')
            .getByRole("cell", { name: needle, exact: true });
          // Headers use the columnheader role in the semantic preview.
          if (needle === "A")
            await page
              .locator('[data-md-table-preview="true"]')
              .getByRole("columnheader", { name: "A", exact: true })
              .click();
          else await cell.click();
        } else {
          await editor.focus();
          await page.keyboard.press("ControlOrMeta+Home");
          for (let i = 0; i < source.indexOf(needle) + 1; i++)
            await page.keyboard.press("ArrowRight");
        }
        await expect(tableSummary).toHaveAttribute("aria-disabled", "false");
        if (
          !(await more.evaluate(
            (element) => (element.parentElement as HTMLDetailsElement).open,
          ))
        )
          await more.click();
        if (
          !(await tableMenu.evaluate(
            (element) => (element as HTMLDetailsElement).open,
          ))
        )
          await tableSummary.click();
      }
      await selectCell("A");
      await expect(
        tableMenu.getByRole("button", { name: "删除行", exact: true }),
      ).toBeDisabled();
      await expect(
        tableMenu.getByRole("button", { name: "左移列", exact: true }),
      ).toBeDisabled();
      await expect(
        tableMenu.getByRole("button", { name: "右移列", exact: true }),
      ).toBeEnabled();
      await tableSummary.press("ArrowDown");
      await expect(
        tableMenu.getByRole("button", { name: "上方插入行", exact: true }),
      ).toBeFocused();
      await tableSummary.click();
      await more.click();
      await selectCell("four");
      await expect(
        tableMenu.getByRole("button", { name: "下移行", exact: true }),
      ).toBeDisabled();
      await expect(
        tableMenu.getByRole("button", { name: "上移行", exact: true }),
      ).toBeEnabled();
      await expect(
        tableMenu.getByRole("button", { name: "右移列", exact: true }),
      ).toBeDisabled();
      await tableMenu
        .getByRole("button", { name: "下方插入行", exact: true })
        .click();
      await expect(page.getByRole("status")).toContainText("下方插入行");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor.focus();
      await page.keyboard.press("ControlOrMeta+z");
      await expect.poll(() => readEditorSource(editor)).toBe(source);
      await editor.press("ControlOrMeta+Home");
      await expect(tableSummary).toHaveAttribute("aria-disabled", "true");
      await expect(tableMenu).not.toHaveAttribute("open", "");
    });

test("format toolbar grows with available width and menus close on outside click", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/");

  const toolbar = page.getByRole("toolbar", {
    name: "Markdown 格式与插入工具",
  });
  const actions = toolbar.locator("button[data-toolbar-index]");
  const compactCount = await actions.count();
  await expect(toolbar.locator("details.format-menu > summary")).toBeVisible();
  const more = toolbar.locator("details.format-menu");
  const expectNoDuplicateActions = async () => {
    const direct = await toolbar
      .locator(":scope > button[aria-label]")
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("aria-label")),
      );
    const overflow = await more
      .locator(".format-panel button[data-format-command]")
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("aria-label")),
      );
    expect(direct.filter((label) => overflow.includes(label))).toEqual([]);
  };
  await more.locator(":scope > summary").click();
  await expectNoDuplicateActions();
  await expect(
    more.locator(".format-panel").getByRole("button", { name: "插入表格" }),
  ).toBeVisible();
  await expect(
    toolbar.locator(":scope > button[aria-label='插入表格']"),
  ).toHaveCount(0);
  await more.locator(":scope > summary").click();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => actions.count()).toBeGreaterThan(compactCount);
  await expect(toolbar.locator(".paragraph-menu > summary")).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "无序列表" })).toBeVisible();
  await expect(
    toolbar.locator(":scope > button[aria-label='插入表格']"),
  ).toBeVisible();
  await more.locator(":scope > summary").click();
  await expectNoDuplicateActions();
  await expect(
    more.locator(".format-panel button[aria-label='插入表格']"),
  ).toHaveCount(0);
  await more.locator(":scope > summary").click();

  const settings = page.locator("details.settings-menu").first();
  await settings.locator(":scope > summary").click();
  await expect(settings).toHaveAttribute("open", "");
  await page.getByRole("textbox", { name: "Markdown 源码编辑器" }).click();
  await expect(settings).not.toHaveAttribute("open", "");

  await more.locator(":scope > summary").click();
  await expect(more).toHaveAttribute("open", "");
  await page.locator(".statusbar").click();
  await expect(more).not.toHaveAttribute("open", "");

  await page.setViewportSize({ width: 360, height: 640 });
  await expect(
    toolbar.locator(":scope > button[aria-label='插入表格']"),
  ).toHaveCount(0);
  await more.locator(":scope > summary").click();
  await expect(
    more.locator(".format-panel").getByRole("button", { name: "插入表格" }),
  ).toBeVisible();
  await expectNoDuplicateActions();
});

test("narrow and forced-colors windows keep editor controls reachable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/");

  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    forcedColors: matchMedia("(forced-colors: active)").matches,
  }));
  expect(viewport.forcedColors).toBe(true);
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.width);
  await expect(
    page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
  ).toBeVisible();

  const settings = page.locator("details.settings-menu").first();
  await settings.locator(":scope > summary").click();
  const panel = settings.locator(".settings-panel");
  await expect(panel).toBeVisible();
  const bounds = await panel.boundingBox();
  if (bounds === null) throw new Error("Settings panel has no bounds");
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
  await expect(page.getByLabel("主题", { exact: true })).toBeVisible();

  await settings.locator(":scope > summary").click();
  const exportMenu = page.locator("details.export-menu");
  await exportMenu.locator("summary").click();
  const exportPanel = exportMenu.locator(".export-panel");
  await expect(exportPanel).toBeVisible();
  const exportBounds = await exportPanel.boundingBox();
  if (exportBounds === null) throw new Error("Export panel has no bounds");
  expect(exportBounds.x).toBeGreaterThanOrEqual(0);
  expect(exportBounds.x + exportBounds.width).toBeLessThanOrEqual(
    viewport.width,
  );
  await exportMenu.locator("summary").press("Tab");
  await expect(
    page.getByRole("combobox", { name: "导出预设", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("textbox", { name: "导出预设名称", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "打印纸张" })).toBeFocused();
});

test("export settings and actions stay inside the panel at desktop and narrow sizes", async ({
  page,
}) => {
  for (const [width, height] of [
    [1280, 720],
    [390, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.locator("details.export-menu > summary").click();
    const panel = page.locator(".export-panel");
    await expect(panel).toBeVisible();
    const layout = await panel.evaluate((element) => {
      const right = element.getBoundingClientRect().right;
      return {
        panelBottom: element.getBoundingClientRect().bottom,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        controlRights: [
          ...element.querySelectorAll("select, input, button"),
        ].map((control) => control.getBoundingClientRect().right),
        right,
      };
    });
    expect(layout.panelBottom).toBeLessThanOrEqual(height);
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth);
    expect(Math.max(...layout.controlRights)).toBeLessThanOrEqual(layout.right);
    const print = panel.getByRole("button", { name: "打印 / PDF" });
    await print.scrollIntoViewIfNeeded();
    await expect(print).toBeInViewport();
  }
});

test("navigation and wrapped prose fit desktop and narrow windows", async ({
  page,
}) => {
  for (const width of [1100, 800, 360, 346]) {
    await page.setViewportSize({ width, height: 720 });
    await page.goto("/");
    const editor = page.getByRole("textbox", {
      name: "Markdown 源码编辑器",
    });
    await editor.click();
    await page.keyboard.insertText(
      `${"这是一段用于检查正文自动换行的中文内容。".repeat(20)}\n${"a".repeat(500)}`,
    );
    const overflow = await page.evaluate(() => {
      const widthOf = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector);
        if (element === null) throw new Error(`Missing ${selector}`);
        return {
          client: element.clientWidth,
          scroll: element.scrollWidth,
        };
      };
      return {
        page: {
          client: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
        },
        titlebar: widthOf(".titlebar"),
        toolbar: widthOf(".editor-toolbar"),
        editor: widthOf(".editor-host .cm-scroller"),
      };
    });
    for (const [name, area] of Object.entries(overflow)) {
      expect(
        area.scroll,
        `${name} overflows at ${width}px`,
      ).toBeLessThanOrEqual(area.client + 1);
    }
  }
});

test("formatting commands edit canonical Markdown and remain undoable", async ({
  page,
}) => {
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText("format me");
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("ControlOrMeta+B");

  await expect.poll(() => readEditorSource(editor)).toBe("**format me**");
  await page.keyboard.press("ControlOrMeta+Z");
  await expect.poll(() => readEditorSource(editor)).toBe("format me");

  await page.keyboard.press("ControlOrMeta+A");
  await clickMoreFormat(page, "一级标题");
  await expect.poll(() => readEditorSource(editor)).toBe("# format me");
  await clickMoreFormat(page, "一级标题");
  await expect.poll(() => readEditorSource(editor)).toBe("format me");

  await page.keyboard.press("ControlOrMeta+A");
  await page.getByRole("button", { name: "链接（Ctrl/⌘ K）" }).click();
  await page
    .getByRole("textbox", { name: "链接地址" })
    .fill("https://example.com");
  await page
    .getByRole("dialog", { name: "插入链接" })
    .getByRole("button", { name: "插入链接", exact: true })
    .click();
  await expect
    .poll(() => readEditorSource(editor))
    .toBe("[format me](https://example.com)");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe("format me");
});

test("the toolbar inserts an undoable TOC from canonical Markdown", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "# Alpha\n\n## Beta\n\nEnd";
  await seedEditorSource(page, editor, source);
  await editor.press("ControlOrMeta+Home");
  await clickMoreFormat(page, "插入目录");
  await expect.poll(() => readEditorSource(editor)).toBe(`[toc]\n\n${source}`);

  await editor.press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合" }).click();
  await expect(page.locator('[data-md-extension-preview="toc"]')).toContainText(
    "Alpha",
  );
  await expect(page.locator('[data-md-extension-preview="toc"]')).toContainText(
    "Beta",
  );

  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor.press("ControlOrMeta+Z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("extended commands share undoable source and preview workflows", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });

  await seedEditorSource(page, editor, "alpha\nbeta");
  await page.keyboard.press("ControlOrMeta+A");
  await clickMoreFormat(page, "插入任务");
  await expect
    .poll(() => readEditorSource(editor))
    .toBe("- [ ] alpha\n- [ ] beta");
  await editor.press("ControlOrMeta+Z");
  await expect.poll(() => readEditorSource(editor)).toBe("alpha\nbeta");

  await editor.press("ControlOrMeta+A");
  await page.keyboard.insertText("架构图");
  await editor.press("ControlOrMeta+A");
  await clickMoreFormat(page, "插入图片");
  await expect.poll(() => readEditorSource(editor)).toBe("![架构图](图片路径)");
  await editor.press("ControlOrMeta+Z");
  await expect.poll(() => readEditorSource(editor)).toBe("架构图");

  await editor.press("ControlOrMeta+A");
  await page.keyboard.insertText("x^2 + y^2");
  await editor.press("ControlOrMeta+A");
  await clickMoreFormat(page, "插入 KaTeX 数学块");
  const mathSource = "```katex\nx^2 + y^2\n```";
  await expect.poll(() => readEditorSource(editor)).toBe(mathSource);
  await page.getByRole("radio", { name: "混合" }).click();
  await expect(
    page.locator('[data-md-complex-widget="katex"]'),
  ).toHaveAttribute("data-md-render-state", "ready");
  await page.getByRole("radio", { name: "源码", exact: true }).click();

  await editor.press("ControlOrMeta+A");
  await page.keyboard.insertText("正文");
  await clickMoreFormat(page, "插入水平线");
  await expect.poll(() => readEditorSource(editor)).toBe("正文\n\n---");
  await editor.press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "混合" }).click();
  const rulePreview = page.getByRole("button", { name: "编辑水平线源码" });
  await expect(rulePreview).toBeVisible();
  await rulePreview.press("Enter");
  await expect(rulePreview).toHaveCount(0);
  await expect.poll(() => readEditorSource(editor)).toBe("正文\n\n---");

  await editor.press("ControlOrMeta+End");
  await clickMoreFormat(page, "插入打印分页标记");
  await expect
    .poll(() => readEditorSource(editor))
    .toBe('正文\n\n---\n\n<div class="page-break"></div>');
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe("正文\n\n---");
});

test("hybrid rendering is derived and preserves caret and undo history", async ({
  page,
}) => {
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "# 标题 *强调* **加粗**",
    "",
    "> 引用 [链接](https://example.com)",
    "",
    "- 列表",
    "",
    "![图片](data:image/png;base64,iVBORw0KGgo=)",
    "",
    "`const value = 1`",
    "",
    "```js",
    "const highlighted = true",
    "```",
  ].join("\n");

  await seedEditorSource(page, editor, source);

  const hybridButton = page.getByRole("radio", { name: "混合" });
  await hybridButton.click();
  await expect(hybridButton).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".cm-md-heading-1")).toContainText("标题");
  await expect(page.locator(".cm-md-emphasis")).toContainText("强调");
  await expect(page.locator(".cm-md-strong")).toContainText("加粗");
  await expect(page.locator(".cm-md-link")).toContainText("链接");
  await expect(page.locator(".cm-code-keyword")).toContainText("const");
  await expect(page.locator('[data-md-image-widget="true"]')).toHaveCount(1);
  await expect(page.locator(".cm-md-hidden-syntax").first()).toBeAttached();
  await expect(page.locator(".cm-md-heading-1")).not.toContainText("#");
  await expect(page.locator(".cm-md-link")).not.toContainText(
    "https://example.com",
  );

  const imagePreview = page.getByRole("button", { name: "编辑图片源码" });
  await expect(imagePreview).toHaveAttribute("data-md-source-inline", /图片/u);
  await imagePreview.press("Enter");
  await expect(
    page.locator('[data-md-image-widget="true"]'),
  ).not.toHaveAttribute("data-md-source-inline");

  await page.locator(".cm-md-emphasis").click();
  await expect(page.locator(".cm-md-emphasis")).toContainText("*强调*");

  await editor.press("ControlOrMeta+End");
  await editor.press("x");
  await expect.poll(() => readEditorSource(editor)).toBe(`${source}x`);
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(page.locator(".cm-md-heading-1")).toHaveCount(0);
  await expect(page.locator('[data-md-image-widget="true"]')).toHaveCount(0);
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

for (const theme of ["paper", "dark"] as const) {
  test(`hybrid code uses preview styling and remains editable in ${theme} theme`, async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    const source = [
      "# 代码展示",
      "",
      "中文正文中的 `npm run build` 和 `user.name`。",
      "",
      "```javascript",
      "const name = '中文';",
      "",
      "console.log(name);",
      "```",
      "",
      "    first line",
      "    second line",
      "",
      "结束正文。",
    ].join("\n");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await seedEditorSource(page, editor, source);
    await editor.press("ControlOrMeta+Home");
    await page
      .locator("details.settings-menu > summary")
      .filter({ hasText: /^设置$/u })
      .click();
    await page.getByLabel("主题", { exact: true }).selectOption(theme);
    await page
      .locator("details.settings-menu > summary")
      .filter({ hasText: /^设置$/u })
      .click();
    await page.getByRole("radio", { name: "双栏" }).click();
    const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
    const background =
      theme === "paper" ? "rgb(247, 239, 228)" : "rgb(33, 31, 29)";
    await expect(preview.locator("pre").first()).toHaveCSS(
      "background-color",
      background,
    );
    const previewBlock = await preview
      .locator("pre")
      .first()
      .evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          background: style.backgroundColor,
          border: style.borderTopColor,
        };
      });
    const previewInline = await preview
      .locator("p code")
      .first()
      .evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          background: style.backgroundColor,
          font: style.fontFamily,
          padding: style.paddingLeft,
        };
      });
    await page.getByRole("radio", { name: "混合" }).click();
    const blockLines = page.locator(".cm-md-code-block-line");
    await expect(blockLines).toHaveCount(7);
    await expect(page.locator(".cm-md-code-block-start")).toHaveCount(2);
    await expect(page.locator(".cm-md-code-block-end")).toHaveCount(2);
    await expect(page.locator(".cm-md-code")).toHaveCount(2);
    await expect(blockLines.first()).toHaveCSS(
      "background-color",
      previewBlock.background,
    );
    await expect(blockLines.first()).toHaveCSS(
      "border-top-color",
      previewBlock.border,
    );
    await expect(page.locator(".cm-md-code").first()).toHaveCSS(
      "background-color",
      previewInline.background,
    );
    await expect(page.locator(".cm-md-code").first()).toHaveCSS(
      "font-family",
      previewInline.font,
    );
    await expect(page.locator(".cm-md-code").first()).toHaveCSS(
      "padding-left",
      previewInline.padding,
    );
    // Blank code rows remain part of the same panel; code contents retain highlighting.
    await expect(blockLines.nth(2)).toHaveText("");
    await expect(blockLines.nth(2)).toHaveCSS(
      "background-color",
      previewBlock.background,
    );
    await expect(blockLines.locator(".cm-md-code")).toHaveCount(0);
    await expect(page.locator(".cm-code-keyword")).toContainText("const");
    await page.screenshot({
      path: testInfo.outputPath(`hybrid-code-${theme}.png`),
    });
    await blockLines.filter({ hasText: "console.log(name);" }).click();
    await editor.press("End");
    await editor.press("x");
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(source.replace("console.log(name);", "console.log(name);x"));
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    const inline = page.locator(".cm-md-code").first();
    await inline.click();
    await expect(inline).toContainText("`npm run build`");
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    await page.setViewportSize({ width: 390, height: 844 });
    await editor.press("ControlOrMeta+Home");
    await page.screenshot({
      path: testInfo.outputPath(`hybrid-code-${theme}-narrow.png`),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(blockLines.first()).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(blockLines).toHaveCount(0);
    await expect.poll(() => readEditorSource(editor)).toBe(source);
  });
}

test("Chinese IME composition is committed once and remains undoable", async ({
  page,
}) => {
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const sourcePrefix = "![图片](data:image/png;base64,iVBORw0KGgo=)\n\n# ";
  await seedEditorSource(page, editor, sourcePrefix);
  await page.getByRole("radio", { name: "混合" }).click();
  await editor.focus();
  await editor.press("End");
  const imageWidget = await page
    .locator('[data-md-image-widget="true"]')
    .elementHandle();
  expect(imageWidget).not.toBeNull();

  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Input.imeSetComposition", {
    text: "中",
    selectionStart: 1,
    selectionEnd: 1,
  });
  expect(await imageWidget?.evaluate((element) => element.isConnected)).toBe(
    true,
  );
  await devtools.send("Input.imeSetComposition", {
    text: "中文，A🙂",
    selectionStart: 6,
    selectionEnd: 6,
  });
  await devtools.send("Input.insertText", { text: "中文，A🙂" });

  await expect
    .poll(() => readEditorSource(editor))
    .toBe(`${sourcePrefix}中文，A🙂`);
  await expect(page.locator(".cm-md-heading-1")).toContainText("中文，A🙂");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(sourcePrefix);
  await editor.press(redoShortcut);
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(`${sourcePrefix}中文，A🙂`);
});

test("GFM task checkboxes change only their source marker", async ({
  page,
}) => {
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "- [ ] first\n- [X] second";
  await seedEditorSource(page, editor, source);
  await page.getByRole("radio", { name: "混合" }).click();

  const tasks = page.locator('[data-md-task-checkbox="true"]');
  await expect(tasks).toHaveCount(2);
  await expect(tasks.nth(0)).not.toBeChecked();
  await expect(tasks.nth(1)).toBeChecked();
  await tasks.nth(0).click();
  await expect(tasks.nth(0)).toBeChecked();

  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect
    .poll(() => readEditorSource(editor))
    .toBe("- [x] first\n- [X] second");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

for (const layout of ["源码", "混合", "双栏"] as const) {
  test(`Tab edits Markdown indentation without leaving the editor in ${layout} layout`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: layout, exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await editor.click();
    await editor.press("ControlOrMeta+a");
    await page.keyboard.insertText("甲乙丙");
    await editor.press("ControlOrMeta+Home");
    await editor.press("ArrowRight");
    await editor.press("ArrowRight");
    await editor.press("Tab");
    await expect(editor).toBeFocused();
    await expect(
      page.getByRole("radio", { name: layout, exact: true }),
    ).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => readEditorSource(editor)).toBe("甲乙\t丙");
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe("甲乙丙");

    await seedEditorSource(page, editor, "前文\n中文第一行\nsecond line");
    await editor.press("ControlOrMeta+Home");
    await editor.press("ArrowDown");
    await editor.press("Home");
    await editor.press("Shift+ControlOrMeta+End");
    await editor.press("Tab");
    await expect
      .poll(() => readEditorSource(editor))
      .toBe("前文\n\t中文第一行\n\tsecond line");
    await editor.press("Shift+Tab");
    await expect
      .poll(() => readEditorSource(editor))
      .toBe("前文\n中文第一行\nsecond line");
    await expect(editor).toBeFocused();

    const code = "```js\nconst name = '中文';\n```";
    await seedEditorSource(page, editor, code);
    await editor.press("ControlOrMeta+Home");
    await editor.press("ArrowDown");
    await editor.press("Home");
    await editor.press("Tab");
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(code.replace("const", "\tconst"));
    await editor.press("Shift+Tab");
    await expect.poll(() => readEditorSource(editor)).toBe(code);
    await expect(editor).toBeFocused();
    await editor.press("Escape");
    await editor.press("Tab");
    await expect(editor).not.toBeFocused();
    await expect.poll(() => readEditorSource(editor)).toBe(code);
  });
}

test("table insertion and Tab navigation include empty cells and new rows", async ({
  page,
}) => {
  await page.goto("/");
  await clickFileAction(page, "新建");
  await clickMoreFormat(page, "插入表格");
  await page
    .getByRole("dialog", { name: "插入表格" })
    .getByRole("button", { name: "插入表格", exact: true })
    .click();

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const starter = [
    "| 列 1 | 列 2 | 列 3 |",
    "| --- | --- | --- |",
    "|  |  |  |",
  ].join("\n");
  await expect.poll(() => readEditorSource(editor)).toBe(starter);

  await page.keyboard.insertText("v1");
  await page.keyboard.press("Tab");
  await page.keyboard.insertText("v2");
  await page.keyboard.press("Shift+Tab");
  await expect(editor).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.insertText("v3");
  await page.keyboard.press("Tab");
  await page.keyboard.insertText("v4");

  await expect
    .poll(() => readEditorSource(editor))
    .toBe(
      [
        "| 列 1 | 列 2 | 列 3 |",
        "| --- | --- | --- |",
        "| v1 | v2 | v3 |",
        "| v4 |  |  |",
      ].join("\n"),
    );

  const indentedTable = ["  | A | B |", "  | --- | --- |", "  | C | D |"].join(
    "\n",
  );
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(indentedTable);
  await editor.press("ControlOrMeta+Home");
  for (let index = 0; index < 4; index += 1) await editor.press("ArrowRight");
  await editor.press("Shift+Tab");
  await expect(editor).toBeFocused();
  await expect.poll(() => readEditorSource(editor)).toBe(indentedTable);
  await editor.press("Tab");
  await page.keyboard.insertText("Z");
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(indentedTable.replace("A | B", "A | ZB"));
});

test("table preview replaces inactive source and reopens it for editing", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "| 名称 | 状态 |",
    "| :--- | ---: |",
    "| M4 | **进行中** |",
    "",
    "表格之后",
  ].join("\n");

  await seedEditorSource(page, editor, source);
  await page.getByRole("radio", { name: "混合" }).click();

  const preview = page.getByRole("group", { name: "Markdown 表格" });
  await expect(preview).toBeVisible();
  await expect(
    preview.getByRole("columnheader", { name: "名称" }),
  ).toBeVisible();
  await expect(preview.getByRole("cell", { name: "进行中" })).toHaveAttribute(
    "align",
    "right",
  );
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await preview.getByRole("button", { name: "编辑表格源码" }).press("Enter");
  await expect(page.locator('[data-md-table-preview="true"]')).toHaveCount(0);
  await expect(editor).toContainText("| 名称 | 状态 |");
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await editor.press("ControlOrMeta+End");
  await expect(page.locator('[data-md-table-preview="true"]')).toHaveCount(1);
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("safe HTML previews expand to exact source while active markup stays visible", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "按 <kbd>Ctrl</kbd> 继续。",
    "",
    "<details><summary>说明</summary>安全内容</details>",
    "",
    "<script>window.__unsafe = true</script>",
    "",
    '<div onclick="alert(1)">危险属性</div>',
    "",
    "结束。",
  ].join("\n");
  await seedEditorSource(page, editor, source);
  await editor.press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合" }).click();

  const previews = page.locator("[data-md-html-preview]");
  await expect(previews).toHaveCount(2);
  await expect(previews.first().locator("kbd")).toHaveText("Ctrl");
  await expect(previews.last().locator("summary")).toHaveText("说明");
  await expect(previews.last().locator("details")).toHaveJSProperty(
    "inert",
    true,
  );
  await expect(page.locator(".cm-content script")).toHaveCount(0);
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await previews.last().press("Enter");
  await expect(previews).toHaveCount(1);
  await expect(editor).toContainText("<details>");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await editor.press("ControlOrMeta+End");
  await expect(previews).toHaveCount(2);
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();
  const html = new TextDecoder().decode(
    Uint8Array.from((await readNativeMockState(page)).exportedHtml ?? []),
  );
  expect(html).toContain("<kbd>Ctrl</kbd>");
  expect(html).toContain("<summary>说明</summary>");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("onclick=");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("table structure controls edit rows, columns and alignment atomically", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "| A | B |",
    "| --- | ---: |",
    "| a1 | b1 |",
    "",
    "表格之后",
  ].join("\n");
  await seedEditorSource(page, editor, source);
  await page.getByRole("radio", { name: "混合" }).click();
  await page.getByRole("button", { name: "编辑表格源码" }).press("Enter");
  await page.locator("details.format-menu > summary").click();
  await page.locator("summary", { hasText: "表格结构操作" }).click();

  const tableAction = async (label: string) => {
    const more = page.locator("details.format-menu");
    if ((await more.getAttribute("open")) === null)
      await more.locator(":scope > summary").click();
    const tools = more.locator("details.table-tools");
    if ((await tools.getAttribute("open")) === null)
      await tools.locator(":scope > summary").click();
    await tools.getByRole("button", { name: label, exact: true }).click();
  };
  await tableAction("右侧插入列");
  await page.keyboard.insertText("新列");
  await tableAction("居中对齐");
  await tableAction("下方插入行");
  await page.keyboard.insertText("值");
  await tableAction("右移列");

  const edited = [
    "| A | B | 新列 |",
    "| --- | ---: | :---: |",
    "|  |  | 值 |",
    "| a1 | b1 |  |",
    "",
    "表格之后",
  ].join("\n");
  await expect.poll(() => readEditorSource(editor)).toBe(edited);

  await tableAction("删除行");
  await expect.poll(() => readEditorSource(editor)).not.toContain("值");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(edited);

  await editor.press("ControlOrMeta+End");
  await expect(page.locator(".table-tools > summary")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(
    page.getByRole("button", { name: "删除列", includeHidden: true }),
  ).toBeDisabled();
  await expect(page.locator(".table-tools")).not.toHaveAttribute("open", "");
  await expect.poll(() => readEditorSource(editor)).toBe(edited);
});

test("outline derives headings, jumps to source, and updates after edits", async ({
  page,
}) => {
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "# 总览",
    "",
    "正文",
    "",
    "## 细节",
    "",
    "```md",
    "# 代码中的标题",
    "```",
    "",
    "附录",
    "====",
  ].join("\n");
  await seedEditorSource(page, editor, source);
  await page.getByRole("button", { name: "大纲" }).click();

  const outline = page.getByRole("navigation", { name: "文档大纲" });
  await expect(outline.locator(".outline-jump")).toHaveCount(3);
  await expect(outline).not.toContainText("代码中的标题");

  await outline.getByRole("button", { name: "折叠：总览" }).click();
  await expect(outline.getByRole("button", { name: "细节" })).toHaveCount(0);
  await expect(
    outline.getByRole("button", { name: "展开：总览" }),
  ).toHaveAttribute("aria-expanded", "false");
  await outline.getByRole("button", { name: "展开：总览" }).click();

  const filter = outline.getByRole("searchbox", { name: "筛选大纲" });
  await filter.fill("细");
  await expect(outline.locator(".outline-jump")).toHaveCount(1);
  await expect(outline).toContainText("1 / 3 个标题");
  await filter.fill("不存在");
  await expect(outline).toContainText("没有匹配的标题");
  await filter.fill("");

  await outline.getByRole("button", { name: "细节", exact: true }).click();
  await page.keyboard.insertText("已定位 ");

  await expect
    .poll(() => readEditorSource(editor))
    .toBe(source.replace("## 细节", "## 已定位 细节"));
  await expect(
    outline.getByRole("button", { name: "已定位 细节", exact: true }),
  ).toBeVisible();
});

test("outline keeps nested block headings and raw titles without exposing inline or code contents", async ({
  page,
}) => {
  await page.goto("/");
  const source = [
    "# Top **bold** and [link](https://example.com)",
    "",
    "> ## Quoted *title*",
    ">",
    "> - ### Listed 🙂",
    "",
    "- Nested setext",
    "  -------------",
    "",
    "```typescript",
    "const title = `# Code heading`;",
    "```",
    "",
    "| Header | Value |",
    "| --- | --- |",
    "| ## Cell heading | 1 |",
    "",
    "<div>",
    "# HTML heading",
    "</div>",
    "",
    "Final `code` &amp; \\*escaped\\*",
    "==============================",
  ].join("\n");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await seedEditorSource(page, editor, source);
  await page.getByRole("button", { name: "大纲" }).click();
  const outline = page.getByRole("navigation", { name: "文档大纲" });
  const titles = [
    "Top **bold** and [link](https://example.com)",
    "Quoted *title*",
    "Listed 🙂",
    "Nested setext",
    "Final `code` &amp; \\*escaped\\*",
  ];
  const levels = [1, 2, 3, 2, 1];
  await expect(outline.locator(".outline-jump")).toHaveText(
    titles.map((title, index) => `H${levels[index]}${title}`),
  );
  await outline.getByRole("button", { name: "Listed 🙂", exact: true }).click();
  await page.keyboard.insertText("Changed ");
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(source.replace("### Listed", "### Changed Listed"));
  await expect(outline.locator(".outline-jump")).toHaveText(
    titles.map(
      (title, index) =>
        `H${levels[index]}${title === "Listed 🙂" ? "Changed Listed 🙂" : title}`,
    ),
  );
});

test("search panel supports whole-word, case-sensitive and regexp replacement", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "foo Foo foobar foo1\nfoo FOO";
  await seedEditorSource(page, editor, source);

  await page.getByRole("button", { name: "查找 / 替换" }).click();
  const find = page.getByRole("textbox", { name: "查找" });
  const replace = page.getByRole("textbox", { name: "替换" });
  await expect(find).toBeFocused();
  await find.fill("foo");
  await page.getByRole("checkbox", { name: "区分大小写" }).check();
  await page.getByRole("checkbox", { name: "全字匹配" }).check();
  await page.getByRole("button", { name: "显示替换", exact: true }).click();
  await replace.fill("X");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  await expect
    .poll(() => readEditorSource(editor))
    .toBe("X Foo foobar foo1\nX FOO");

  await editor.click();
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await page.getByRole("checkbox", { name: "区分大小写" }).uncheck();
  await page.getByRole("checkbox", { name: "全字匹配" }).uncheck();
  await page.getByRole("checkbox", { name: "正则表达式" }).check();
  await find.fill("f[o]+");
  await replace.fill("R");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  await expect.poll(() => readEditorSource(editor)).toBe("R R Rbar R1\nR R");
});

test("settings tabs and About remain usable at narrow widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto("/");
  await page.getByText("设置", { exact: true }).click();
  const appearance = page.getByRole("tab", { name: "外观" });
  const writing = page.getByRole("tab", { name: "编辑" });
  const about = page.getByRole("tab", { name: "关于" });
  await expect(appearance).toHaveAttribute("aria-selected", "true");
  await writing.click();
  await expect(writing).toHaveAttribute("aria-selected", "true");
  await expect(appearance).toHaveAttribute("aria-selected", "false");
  await expect(page.getByRole("slider", { name: "字号" })).toBeVisible();
  await about.click();
  await about.press("Tab");
  const report = page.getByRole("button", { name: "报告问题" });
  await expect(report).toBeFocused();
  await report.press("Tab");
  await expect(page.getByRole("button", { name: "提出建议" })).toBeFocused();
  await page.locator(".feedback-information > summary").click();
  const versions = page.getByRole("textbox", { name: "版本与环境信息" });
  await expect(versions).toHaveValue(/MDEditor：/u);
  await expect(versions).toHaveValue(/浏览器内核标识：Chromium/u);
  await expect(versions).toHaveValue(/视图：混合/u);
  await expect(page.getByRole("button", { name: "报告问题" })).toBeVisible();
  await expect(page.getByRole("button", { name: "提出建议" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "查看已知问题" }),
  ).toBeVisible();
  const bounds = await page
    .locator("details.settings-menu > .settings-panel")
    .boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  expect(
    await page
      .locator("details.settings-menu > .settings-panel")
      .evaluate((panel) => panel.scrollWidth <= panel.clientWidth),
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("feedback-about-narrow.png"),
  });
});

test("About feedback prefills native browser links and preserves dirty source and undo", async ({
  page,
}) => {
  const initial = "我的稿件 private-document-token";
  await installNativeAdapterMock(page, { startupMarkdown: initial });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          sessionStorage.setItem("feedback-copy", text);
          return Promise.resolve();
        },
      },
    });
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe(initial);
  await editor.click();
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("追加");
  const source = `${initial}追加`;
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "关于" }).click();
  const about = page.getByRole("tabpanel", { name: "关于 MDEditor" });
  await expect(about).toContainText("MDEditor 0.1.1");
  await expect(about).toContainText("提交需要登录");
  await expect(page.locator(".feedback-information")).not.toHaveAttribute(
    "open",
  );
  await about.getByRole("button", { name: "报告问题" }).click();
  await expect(page.locator(".document-notice")).toContainText(
    "已在浏览器打开反馈页面",
  );
  await about.getByRole("button", { name: "提出建议" }).click();
  await about.getByRole("button", { name: "查看已知问题" }).click();
  await about.getByRole("button", { name: "复制版本信息" }).click();
  await expect(page.locator(".document-notice")).toContainText(
    "版本与环境信息已复制",
  );
  const state = await readNativeMockState(page);
  expect(state.externalUrls).toHaveLength(3);
  const bug = new URL(state.externalUrls[0]!);
  expect(bug.searchParams.get("template")).toBe("bug_report.yml");
  expect(bug.searchParams.get("version")).toBe("0.1.1");
  expect(bug.searchParams.get("environment")).toContain("视图：混合");
  expect(bug.href).not.toContain("private-document-token");
  expect(bug.href).not.toContain(encodeURIComponent("C:\\验收\\启动.md"));
  expect(new URL(state.externalUrls[1]!).searchParams.get("template")).toBe(
    "feature_request.yml",
  );
  expect(new URL(state.externalUrls[2]!).searchParams.get("q")).toBe(
    "is:issue is:open label:bug",
  );
  expect(state.savedMarkdown).toBeNull();
  expect(state.commands).not.toContain("export_html");
  expect(state.commands).not.toContain("save_document");
  const copied = await page.evaluate(() =>
    sessionStorage.getItem("feedback-copy"),
  );
  expect(copied).toContain("MDEditor：0.1.1");
  expect(copied).not.toContain("private-document-token");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await page.getByText("设置", { exact: true }).click();
  await editor.click();
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(initial);
  await editor.press(redoShortcut);
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("feedback browser and clipboard failures leave manually copyable information", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "保留这篇稿件",
    failExternalUrlOpen: true,
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () => Promise.reject(new Error("Clipboard unavailable")),
      },
    });
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe("保留这篇稿件");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "关于" }).click();
  await page.getByRole("button", { name: "报告问题" }).click();
  await expect(page.locator(".document-notice")).toContainText(
    "无法打开反馈页面",
  );
  const link = page.getByRole("textbox", { name: "反馈链接", exact: true });
  await expect(link).toBeVisible();
  expect(new URL(await link.inputValue()).searchParams.get("version")).toBe(
    "0.1.1",
  );
  await page.getByRole("button", { name: "复制反馈链接" }).click();
  await expect(page.locator(".document-notice")).toContainText(
    "请选中反馈链接手动复制",
  );
  await expect(link).toBeVisible();
  await page.getByRole("button", { name: "复制版本信息" }).click();
  await expect(page.locator(".document-notice")).toContainText(
    "选中文本手动复制",
  );
  await expect(
    page.getByRole("textbox", { name: "版本与环境信息" }),
  ).toBeVisible();
  await expect.poll(() => readEditorSource(editor)).toBe("保留这篇稿件");
});

test("browser development feedback opens a popup without an opener", async ({
  page,
}) => {
  await page
    .context()
    .route("https://github.com/filexchen93/MDEditor/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<title>反馈测试</title>",
      }),
    );
  await page.goto("/");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "关于" }).click();
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "报告问题" }).click();
  const popup = await popupPromise;
  await expect(popup).toHaveURL(/template=bug_report.yml/u);
  expect(new URL(popup.url()).searchParams.get("version")).toBe("开发版");
  expect(await popup.evaluate(() => window.opener === null)).toBe(true);
  await popup.close();
});

test("blocked browser development popups provide a feedback link", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.goto("/");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "关于" }).click();
  await page.getByRole("button", { name: "提出建议" }).click();
  const link = page.getByRole("textbox", { name: "反馈链接", exact: true });
  await expect(link).toBeVisible();
  expect(new URL(await link.inputValue()).searchParams.get("template")).toBe(
    "feature_request.yml",
  );
});

test("split layout updates a right-side preview and keeps one mode selected", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await seedEditorSource(page, editor, "# 初稿\n\n第一段");
  const split = page.getByRole("radio", { name: "双栏" });
  await split.click();
  await expect(split).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: "源码" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.getByRole("heading", { name: "初稿" })).toBeVisible();
  await expect(preview.getByText("第一段")).toBeVisible();
  const sourceBounds = await page.locator(".editor-pane").boundingBox();
  const previewBounds = await page.locator(".split-preview").boundingBox();
  expect(sourceBounds).not.toBeNull();
  expect(previewBounds).not.toBeNull();
  expect(sourceBounds!.x + sourceBounds!.width).toBeLessThanOrEqual(
    previewBounds!.x + 1,
  );
  await editor.click();
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText(" 更新");
  await expect(preview.getByText("第一段 更新")).toBeVisible();
  await page.getByRole("radio", { name: "混合" }).click();
  await expect(page.locator(".split-preview")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "混合" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
});

test("remote Markdown images load in the editor and split preview under the desktop CSP", async ({
  page,
}) => {
  const config = JSON.parse(
    await readFile(
      new URL("../../apps/desktop/src-tauri/tauri.conf.json", import.meta.url),
      "utf8",
    ),
  ) as { app: { security: { csp: string } } };
  const appUrl = `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? "5173"}/`;
  await page.route(appUrl, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        // Vite injects an inline development script; the packaged app does not.
        "content-security-policy": `${config.app.security.csp}; script-src 'self' 'unsafe-inline'`,
      },
    });
  });
  await page.route("https://images.example.test/remote.png", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.insertText(
    "![网络图片](https://images.example.test/remote.png)",
  );
  await page.getByRole("radio", { name: "混合" }).click();
  const inlineImage = page.locator(".cm-md-image-widget img");
  await expect(inlineImage).toBeVisible();
  await expect
    .poll(() =>
      inlineImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(1);

  await page.getByRole("radio", { name: "双栏" }).click();
  const previewImage = page
    .frameLocator('iframe[title="Markdown 实时预览"]')
    .locator("img");
  await expect(previewImage).toBeVisible();
  await expect
    .poll(() =>
      previewImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(1);
});

test("startup arguments and native file drops open Markdown tabs", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { startupMarkdown: "# 启动文件" });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe("# 启动文件");
  await expect(page.getByRole("tab", { name: /启动/u })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect
    .poll(async () => (await readNativeMockState(page)).commands)
    .toContain("plugin:event|listen");
  await page.evaluate(() => {
    const runtime = window as typeof window & {
      __MDEDITOR_E2E_EMIT_EXTERNAL__?: (name: string, source: string) => void;
    };
    runtime.__MDEDITOR_E2E_EMIT_EXTERNAL__?.("拖入.md", "# 拖入文件");
  });
  await expect.poll(() => readEditorSource(editor)).toBe("# 拖入文件");
  await expect(page.getByRole("tab", { name: /拖入/u })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(2);
});

test("single opened Markdown file can preview, select, and drop local images", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown:
      "# 单文件\n\n![原图](assets/%E6%9C%AC%E5%9C%B0%E5%9B%BE.png)",
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toContain("![原图]");
  await expect(page.locator(".cm-md-image-widget img")).toBeVisible();
  await page.getByRole("radio", { name: "双栏" }).click();
  await expect(
    page.frameLocator('iframe[title="Markdown 实时预览"]').locator("img"),
  ).toBeVisible();
  await page.getByRole("radio", { name: "混合" }).click();
  await clickMoreFormat(page, "插入图片");
  await expect
    .poll(() => readEditorSource(editor))
    .toContain("![本地图](assets/");

  await editor.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(
        [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
        "拖入.png",
        {
          type: "image/png",
        },
      ),
    );
    element.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
  });
  await expect(page.getByRole("status")).toContainText("已导入 1 张图片");
  await page.evaluate(() => {
    const runtime = window as typeof window & {
      __MDEDITOR_E2E_EMIT_IMAGE_DROP__?: (path: string) => void;
    };
    runtime.__MDEDITOR_E2E_EMIT_IMAGE_DROP__?.("C:\\图片\\本地图.png");
  });
  await expect(page.getByRole("status")).toContainText(
    "已导入图片：assets/本地图.png",
  );
  const commands = (await readNativeMockState(page)).commands;
  expect(commands).toEqual(
    expect.arrayContaining([
      "read_document_image",
      "import_document_image",
      "import_document_image_data",
      "import_dropped_document_image",
    ]),
  );
});

test("single opened Markdown file previews an absolute image in its own directory", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: String.raw`![图片描述](C:\验收\截图.png)`,
  });
  await page.goto("/");
  const image = page.locator(".cm-md-image-widget img");
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", /^data:image\/png;base64,/u);
  await page.getByRole("radio", { name: "双栏" }).click();
  await expect(
    page.frameLocator('iframe[title="Markdown 实时预览"]').locator("img"),
  ).toBeVisible();
  expect((await readNativeMockState(page)).commands).toContain(
    "read_document_image",
  );
});

test("launch starts without an untitled tab and first editing or open creates one", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByText("未打开文件", { exact: true })).toBeVisible();
  await expect.poll(() => readEditorSource(editor)).toBe("");

  await page.evaluate(() => {
    const runtime = window as typeof window & {
      __MDEDITOR_E2E_EMIT_EXTERNAL__?: (name: string, source: string) => void;
    };
    runtime.__MDEDITOR_E2E_EMIT_EXTERNAL__?.("第一篇.md", "# 第一篇");
  });
  await expect(page.getByRole("tab", { name: /第一篇/u })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect.poll(() => readEditorSource(editor)).toBe("# 第一篇");

  await page.getByRole("button", { name: "关闭 第一篇.md" }).click();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await clickFileAction(page, "新建");
  await expect(page.getByRole("tab", { name: /未命名 1/u })).toBeVisible();
  await page.getByRole("button", { name: "关闭 未命名 1" }).click();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await editor.click();
  await page.keyboard.insertText("# 新草稿");
  await expect(page.getByRole("tab", { name: /未命名 1/u })).toBeVisible();
  await expect.poll(() => readEditorSource(editor)).toBe("# 新草稿");
});

test("status bar updates document and selection statistics", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = "中文 hello\n第二行";
  await seedEditorSource(page, editor, source);

  const documentStatistics = page.locator(".document-statistics");
  await expect(documentStatistics).toHaveAttribute(
    "aria-label",
    "文档统计：6 字，11 字符，2 行，约 1 分钟",
  );
  await editor.press("ControlOrMeta+A");
  await expect(page.locator(".selection-statistics")).toHaveAttribute(
    "aria-label",
    "选区统计：6 字，11 字符，2 行",
  );

  await page.keyboard.insertText("single");
  await expect(documentStatistics).toHaveAttribute(
    "aria-label",
    "文档统计：1 字，6 字符，1 行，约 1 分钟",
  );
  await expect(page.locator(".selection-statistics")).toHaveCount(0);
});

for (const [prefix, continuation] of [
  ["> ", "> "],
  ["> > ", "> > "],
  ["- ", "  "],
  ["- > ", "  > "],
  ["> 3. ", ">    "],
  ["- - ", "    "],
  ["> - [x] ", ">   "],
] as const)
  for (const language of ["mermaid", "latex"]) {
    test(`offscreen nested ${language} in ${prefix} activates the body and preserves the full document`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width: 1280, height: 1000 });
      const body =
        language === "mermaid"
          ? "graph TD\n  A[开始] --> B[结束]"
          : "  x^2\n\t+ y^2";
      const text =
        "前言 alpha\n\n".repeat(400) +
        `${prefix}before\n${continuation.trimEnd()}\n${continuation}\`\`\`${language}\n${body
          .split("\n")
          .map((line) => continuation + line)
          .join(
            "\n",
          )}\n${continuation}\`\`\`\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
      await installNativeAdapterMock(page, { startupMarkdown: text });
      await page.goto("/");
      await expect(
        page.getByRole("tab", { name: "启动.md", exact: true }),
      ).toBeVisible();
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      await editor.focus();
      await editor.press("ControlOrMeta+End");
      const preview = page.locator(
        `.cm-md-complex-widget[data-md-complex-widget="${language === "mermaid" ? "mermaid" : "katex"}"]`,
      );
      await expect(preview).toHaveCount(1);
      await expect(preview).toHaveAttribute("data-md-render-state", "ready");
      await expect(preview).toHaveAttribute(
        "data-md-source-block",
        text.slice(text.indexOf("```"), text.lastIndexOf("```") + 3),
      );
      expect(await editor.locator(".cm-line").count()).toBeLessThan(400);
      if (prefix === "- > ")
        await page.screenshot({
          path: info.outputPath(`offscreen-${language}.png`),
          fullPage: true,
        });
      if (language === "mermaid") await preview.click();
      else await preview.press("Enter");
      await expect(editor).toBeFocused();
      await page.keyboard.insertText("X");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      const copyAll = async () => {
        await editor.focus();
        await editor.press("ControlOrMeta+a");
        return editor.evaluate((element) => {
          const data = new DataTransfer();
          const event = new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          });
          element.dispatchEvent(event);
          return {
            plain: data.getData("text/plain"),
            prevented: event.defaultPrevented,
          };
        });
      };
      const at = text.indexOf(body.split("\n")[0]!);
      expect(await copyAll()).toEqual({
        plain: text.slice(0, at) + "X" + text.slice(at),
        prevented: true,
      });
      await editor.press("ControlOrMeta+z");
      expect(await copyAll()).toEqual({ plain: text, prevented: true });
    });
  }

test("large document statistics survive mode changes and update a collapsed selection promptly", async ({
  page,
}) => {
  const paragraphs = 120_000;
  await installNativeAdapterMock(page, {
    startupMarkdown: "中文 alpha 🙂\n".repeat(paragraphs),
  });
  await page.goto("/");
  await expect(
    page.getByRole("tab", { name: "启动.md", exact: true }),
  ).toBeVisible();
  for (const mode of ["源码", "混合", "源码", "混合"]) {
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await page.waitForTimeout(15);
  }
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    `文档统计：${paragraphs * 3} 字，${paragraphs * 10} 字符，${paragraphs + 1} 行，约 ${paragraphs / 100} 分钟`,
    { timeout: 5000 },
  );
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.focus();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(page.locator(".selection-statistics")).toHaveAttribute(
    "aria-label",
    "选区统计：1 字，1 字符，1 行",
    { timeout: 2000 },
  );
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".selection-statistics")).toHaveCount(0, {
    timeout: 750,
  });
});

test("focus, typewriter, and Markdown pairing preserve canonical source", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = Array.from({ length: 90 }, (_, index) =>
    index === 45 ? "TARGET-MIDDLE paragraph" : `paragraph ${index}`,
  ).join("\n\n");
  const sourceCharacters = source.replaceAll("\n", "").length;
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor.click();
  await editor.press("ControlOrMeta+A");
  await page.keyboard.insertText(source);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor.focus();

  await page.locator("details.format-menu > summary").click();
  const focusButton = page.getByRole("button", { name: "专注", exact: true });
  await focusButton.click();
  await page.locator("details.format-menu > summary").click();
  await expect(focusButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".cm-focus-dimmed").first()).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".cm-focus-dimmed")
        .first()
        .evaluate((line) => getComputedStyle(line).opacity),
    )
    .toBe("1");
  await editor.focus();
  await expect
    .poll(() =>
      page
        .locator(".cm-focus-dimmed")
        .first()
        .evaluate((line) => getComputedStyle(line).opacity),
    )
    .toBe("0.82");
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    new RegExp(`${sourceCharacters} 字符`),
  );

  const typewriterButton = page.getByRole("button", {
    name: "打字机",
    exact: true,
  });
  await page.locator("details.format-menu > summary").click();
  await typewriterButton.click();
  await page.locator("details.format-menu > summary").click();
  await expect(typewriterButton).toHaveAttribute("aria-pressed", "true");
  await editor.press("ControlOrMeta+f");
  await page.getByRole("textbox", { name: "查找" }).fill("TARGET-MIDDLE");
  await page.getByRole("button", { name: "下一个" }).click();
  await page.keyboard.press("Escape");
  await editor.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(async () => {
      const cursor = await page.locator(".cm-cursor").boundingBox();
      const scroller = await page.locator(".cm-scroller").boundingBox();
      if (cursor === null || scroller === null) return Number.POSITIVE_INFINITY;
      return Math.abs(
        cursor.y + cursor.height / 2 - (scroller.y + scroller.height / 2),
      );
    })
    .toBeLessThan(90);
  await expect(page.locator(".document-statistics")).toHaveAttribute(
    "aria-label",
    new RegExp(`${sourceCharacters} 字符`),
  );

  await editor.press("ControlOrMeta+A");
  await page.keyboard.insertText("alpha");
  await editor.press("ControlOrMeta+A");
  await page.keyboard.type("`");
  await expect.poll(() => readEditorSource(editor)).toBe("`alpha`");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe("alpha");

  await editor.press("ControlOrMeta+A");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("*");
  await expect.poll(() => readEditorSource(editor)).toBe("**");
  await page.keyboard.press("Backspace");
  await expect.poll(() => readEditorSource(editor)).toBe("");

  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("checkbox", { name: "Markdown 自动配对" }).uncheck();
  await page.getByText("设置", { exact: true }).click();
  await editor.click();
  await page.keyboard.type("*");
  await expect.poll(() => readEditorSource(editor)).toBe("*");

  await page.reload();
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Markdown 自动配对" }),
  ).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "专注模式" })).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "打字机模式" }),
  ).toBeChecked();
});

test("theme and editor preferences persist without replacing history", async ({
  page,
}) => {
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText("draft");
  await page.waitForTimeout(600);
  await page.keyboard.insertText(" change");
  const editorElement = await editor.elementHandle();
  expect(editorElement).not.toBeNull();

  await page.getByText("设置", { exact: true }).click();
  await page
    .getByRole("combobox", { name: "主题", exact: true })
    .selectOption("dark");
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("slider", { name: "字号" }).fill("21");
  await page.getByRole("checkbox", { name: "自动换行", exact: true }).check();

  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-theme",
    "dark",
  );
  expect(
    await page
      .locator(".app-shell")
      .evaluate((element) =>
        getComputedStyle(element).getPropertyValue("--app-bg").trim(),
      ),
  ).toBe("#1d1c1a");
  expect(await editorElement?.evaluate((element) => element.isConnected)).toBe(
    true,
  );
  await expect.poll(() => readEditorSource(editor)).toBe("draft change");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe("draft");

  await page.reload();
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "外观" }).click();
  await expect(
    page.getByRole("combobox", { name: "主题", exact: true }),
  ).toHaveValue("dark");
  await page.getByRole("tab", { name: "编辑" }).click();
  await expect(page.getByRole("slider", { name: "字号" })).toHaveValue("21");
  await expect(
    page.getByRole("checkbox", { name: "自动换行", exact: true }),
  ).toBeChecked();
});

test("document themes and trusted CSS stay scoped and follow styled exports", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");

  await page.getByText("设置", { exact: true }).click();
  await page.getByLabel("选择文档主题 CSS").setInputFiles({
    name: "sepia.css",
    mimeType: "text/css",
    buffer: Buffer.from(
      [
        "/* @mdeditor-theme Sepia Notes */",
        ".cm-content { background-color: rgb(250, 240, 220); color: rgb(67, 48, 34); }",
        "h1 { color: rgb(128, 64, 32); }",
        ".titlebar { background-color: rgb(255, 0, 0); }",
      ].join("\n"),
    ),
  });
  await expect(page.locator(".document-notice")).toContainText(
    "已安装并启用文档主题“Sepia Notes”",
  );
  await expect(page.getByRole("combobox", { name: "文档主题" })).toHaveValue(
    /theme-[a-f0-9]{8}/u,
  );

  await page
    .getByRole("checkbox", { name: "我理解受信 CSS 可以改变文档布局" })
    .check();
  await page.getByLabel("选择受信文档 CSS").setInputFiles({
    name: "layout.css",
    mimeType: "text/css",
    buffer: Buffer.from(
      ".cm-content { display: grid; grid-template-columns: minmax(0, 1fr); }\n.titlebar { display: none; }",
    ),
  });
  await expect(page.locator(".document-notice")).toContainText(
    "已加载并启用受信 CSS“layout”",
  );
  await expect(
    page.getByRole("checkbox", { name: "启用“layout”" }),
  ).toBeChecked();
  await page.getByText("设置", { exact: true }).click();

  const editorContent = page.locator(".cm-content");
  await expect(page.locator(".editor-host")).toHaveAttribute(
    "data-md-document-style",
    "true",
  );
  await expect(editorContent).toHaveCSS(
    "background-color",
    "rgb(250, 240, 220)",
  );
  await expect(editorContent).toHaveCSS("display", "grid");
  await expect(page.locator(".titlebar")).toBeVisible();
  await expect(page.locator(".titlebar")).not.toHaveCSS(
    "background-color",
    "rgb(255, 0, 0)",
  );

  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();
  const styledState = await readNativeMockState(page);
  const styledHtml = new TextDecoder().decode(
    Uint8Array.from(styledState.exportedHtml ?? []),
  );
  expect(styledHtml).toContain('data-md-document-style="true"');
  expect(styledHtml).toContain('body[data-md-document-style="true"] h1');
  expect(styledHtml).toContain(
    'body[data-md-document-style="true"] .cm-content',
  );
  expect(styledHtml).toContain(
    'body[data-md-document-style="true"] .titlebar{display:none}',
  );

  await page.getByRole("button", { name: "导出无样式 HTML" }).click();
  const unstyledState = await readNativeMockState(page);
  const unstyledHtml = new TextDecoder().decode(
    Uint8Array.from(unstyledState.exportedHtml ?? []),
  );
  expect(unstyledHtml).not.toContain("data-md-document-style");
  expect(unstyledHtml).not.toContain("Sepia Notes");
  expect(unstyledHtml).not.toContain("grid-template-columns");

  await page.reload();
  await expect(page.locator(".editor-host")).toHaveAttribute(
    "data-md-document-style",
    "true",
  );
  await expect(page.locator(".cm-content")).toHaveCSS("display", "grid");
  await page.getByText("设置", { exact: true }).click();
  await expect(page.getByRole("combobox", { name: "文档主题" })).toHaveValue(
    /theme-[a-f0-9]{8}/u,
  );
  await expect(
    page.getByRole("checkbox", { name: "启用“layout”" }),
  ).toBeChecked();
  await page.getByRole("button", { name: "移除受信 CSS" }).click();
  await page.getByRole("button", { name: "移除当前主题" }).click();
  await expect(page.locator(".editor-host")).not.toHaveAttribute(
    "data-md-document-style",
  );
});

test("custom shortcuts execute actions and reject conflicts", async ({
  page,
}) => {
  await page.goto("/");

  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "快捷键" }).click();
  const modeShortcut = page.getByRole("combobox", {
    name: "切换模式快捷键",
  });
  const outlineShortcut = page.getByRole("combobox", {
    name: "切换大纲快捷键",
  });
  await modeShortcut.selectOption("Mod-Alt-m");
  await outlineShortcut.selectOption("Mod-Alt-m");
  await expect(page.locator(".document-notice")).toContainText(
    "已被其他操作使用",
  );
  await expect(outlineShortcut).toHaveValue("Mod-Shift-o");

  const hybridButton = page.getByRole("radio", { name: "混合" });
  await page.keyboard.press("ControlOrMeta+Shift+M");
  await expect(hybridButton).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ControlOrMeta+Alt+M");
  await expect(hybridButton).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("ControlOrMeta+Shift+O");
  await expect(
    page.getByRole("navigation", { name: "文档大纲" }),
  ).toBeVisible();

  await page.reload();
  const reloadedHybridButton = page.getByRole("radio", { name: "混合" });
  await expect(reloadedHybridButton).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Alt+M");
  await expect(reloadedHybridButton).toHaveAttribute("aria-checked", "false");
});

test("workspace tabs preserve source, selection, history, and dirty close guards", async ({
  page,
}) => {
  await page.goto("/");

  const activeEditor = () =>
    page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const firstTab = page.getByRole("tab", { name: /未命名 1/u });
  await activeEditor().click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText("first tab");
  await activeEditor().press("ControlOrMeta+Home");
  for (let index = 0; index < 5; index += 1) {
    await activeEditor().press("ArrowRight");
  }

  await clickFileAction(page, "新建");
  await expect(page.getByRole("tab")).toHaveCount(2);
  const secondTab = page.getByRole("tab", { name: /未命名 2/u });
  await expect(secondTab).toHaveAttribute("aria-selected", "true");
  const tabBounds = await secondTab.boundingBox();
  const closeBounds = await page
    .getByRole("button", { name: "关闭 未命名 2" })
    .boundingBox();
  if (tabBounds === null || closeBounds === null) {
    throw new Error("Document tab controls have no bounds");
  }
  expect(closeBounds.x).toBeGreaterThan(tabBounds.x);
  expect(closeBounds.x + closeBounds.width).toBeLessThanOrEqual(
    tabBounds.x + tabBounds.width + 1,
  );
  await activeEditor().click();
  await page.keyboard.insertText("second tab");

  await firstTab.click();
  await expect.poll(() => readEditorSource(activeEditor())).toBe("first tab");
  await page.keyboard.insertText("X");
  await expect.poll(() => readEditorSource(activeEditor())).toBe("firstX tab");
  await activeEditor().press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(activeEditor())).toBe("first tab");

  await secondTab.click();
  await expect.poll(() => readEditorSource(activeEditor())).toBe("second tab");
  await secondTab.press("ArrowLeft");
  await expect(firstTab).toHaveAttribute("aria-selected", "true");
  await firstTab.press("ArrowRight");
  await expect(secondTab).toHaveAttribute("aria-selected", "true");

  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "关闭 未命名 2" }).click();
  await expect(page.getByRole("tab")).toHaveCount(2);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "关闭 未命名 2" }).click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(firstTab).toHaveAttribute("aria-selected", "true");
  await expect(firstTab).toBeFocused();
  await expect.poll(() => readEditorSource(activeEditor())).toBe("first tab");
});

test("KaTeX and Mermaid previews fail independently and preserve source", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "```katex",
    "\\frac{a}{b}",
    "```",
    "",
    "```katex",
    "\\notARealCommand{",
    "```",
    "",
    "```mermaid",
    "flowchart LR",
    "A --> B",
    "```",
    "",
    "```mermaid",
    "not a diagram",
    "```",
    "",
    "```mermaid",
    "flowchart LR",
    'click A "https://example.com"',
    "```",
  ].join("\n");
  await seedEditorSource(page, editor, source);
  await page.getByRole("radio", { name: "混合" }).click();
  await page.waitForTimeout(250);
  expect(pageErrors).toEqual([]);

  const widgets = page.locator(".cm-md-complex-widget");
  await expect(widgets).toHaveCount(5);
  await expect(
    page.locator('.cm-md-complex-widget[data-md-render-state="ready"]'),
  ).toHaveCount(3, { timeout: 15_000 });
  await expect(
    page.locator('.cm-md-complex-widget[data-md-render-state="error"]'),
  ).toHaveCount(2);
  await expect(
    page.locator('[data-md-complex-widget="katex"] .katex'),
  ).toHaveCount(1);
  await expect(
    page.locator('[data-md-complex-widget="mermaid"] svg'),
  ).toHaveCount(2);
  const unsafeMermaidOutput = await page
    .locator('[data-md-complex-widget="mermaid"] svg')
    .evaluateAll((svgs) =>
      svgs.flatMap((svg) => {
        const elements = [svg, ...svg.querySelectorAll("*")];
        return elements.flatMap((element) =>
          [...element.attributes]
            .filter((attribute) => {
              const name = attribute.name.toLocaleLowerCase();
              const value = attribute.value.trim().toLocaleLowerCase();
              return (
                name.startsWith("on") ||
                ((name === "href" || name === "xlink:href") &&
                  value !== "" &&
                  !value.startsWith("#"))
              );
            })
            .map((attribute) => `${element.tagName}:${attribute.name}`),
        );
      }),
    );
  expect(unsafeMermaidOutput).toEqual([]);
  await expect(
    page.locator('[data-md-complex-widget="mermaid"] script'),
  ).toHaveCount(0);
  await expect(page.locator(".cm-md-complex-error").first()).toContainText(
    "源码仍可编辑和保存",
  );
  const firstKatex = page
    .getByRole("button", { name: "编辑 KaTeX 数学源码" })
    .first();
  await expect(firstKatex).toHaveAttribute("data-md-source-block", /frac/u);
  await firstKatex.press("Enter");
  await expect(
    page.locator('[data-md-complex-widget="katex"]').first(),
  ).not.toHaveAttribute("data-md-source-block");
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await editor.press("ControlOrMeta+End");
  await editor.press("x");
  await expect.poll(() => readEditorSource(editor)).toBe(`${source}x`);
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(widgets).toHaveCount(0);
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("profile extensions share reversible live previews", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "---",
    "title: 扩展语法",
    "---",
    "[toc]",
    "# 第一章",
    "> [!TIP]",
    "> 保持源码可逆。",
    "正文包含 $x^2 + y^2$[^说明]。",
    "[^说明]: 这是脚注。",
    "$$",
    "E = mc^2",
    "$$",
  ].join("\n");
  await seedEditorSource(page, editor, source);
  await editor.press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合" }).click();

  await expect(
    page.locator('[data-md-extension-preview="front-matter"]'),
  ).toBeVisible();
  await expect(page.locator('[data-md-extension-preview="toc"]')).toContainText(
    "第一章",
  );
  await expect(
    page.locator('[data-md-extension-preview="alert"]'),
  ).toContainText("保持源码可逆");
  await expect(
    page.locator('[data-md-extension-preview="footnote-reference"]'),
  ).toContainText("说明");
  await expect(
    page.locator('[data-md-extension-preview="footnote-definition"]'),
  ).toContainText("这是脚注");
  await expect(
    page.locator(
      '[data-md-complex-widget="katex"][data-md-render-state="ready"]',
    ),
  ).toHaveCount(2);
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await page.getByRole("button", { name: "编辑提示块源码" }).press("Enter");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await expect(page.locator('[data-md-extension-preview="alert"]')).toHaveCount(
    0,
  );
  await editor.press("x");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("M4 writing flow stays canonical through recovery, save, and export", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/");

  let editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const seededSource = [
    "# M4 验收",
    "",
    "这是一段可靠写作草稿。",
    "",
    "## 清单",
    "",
    "- [ ] 校验源码",
    "",
    "正文引用脚注[^可靠]。",
    "",
    "[^可靠]: 恢复后仍能找到脚注。",
    "",
    "$$",
    "E = mc^2",
    "$$",
    "",
    "```mermaid",
    "flowchart LR",
    "  A[输入] --> B[输出]",
    "```",
  ].join("\n");
  await seedEditorSource(page, editor, seededSource);
  const hybridButton = page.getByRole("radio", { name: "混合" });
  await hybridButton.click();
  await expect(hybridButton).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".cm-md-heading-1")).toContainText("M4 验收");
  await expect(
    page.locator('[data-md-complex-widget="katex"]'),
  ).toHaveAttribute("data-md-render-state", "ready");
  await expect(
    page.locator('[data-md-complex-widget="mermaid"]'),
  ).toHaveAttribute("data-md-render-state", "ready");
  await expect(
    page.locator('[data-md-extension-preview="footnote-reference"]'),
  ).toBeVisible();
  await expect(
    page.locator('[data-md-extension-preview="footnote-definition"]'),
  ).toBeVisible();

  await page.getByRole("button", { name: "查找 / 替换" }).click();
  const find = page.getByRole("textbox", { name: "查找" });
  const replace = page.getByRole("textbox", { name: "替换" });
  await find.fill("草稿");
  await page.getByRole("button", { name: "显示替换", exact: true }).click();
  await replace.fill("终稿");
  await page.getByRole("button", { name: "全部替换", exact: true }).click();
  let expectedSource = seededSource.replace("草稿", "终稿");
  await expect.poll(() => readEditorSource(editor)).toBe(expectedSource);
  await page.keyboard.press("Escape");

  const task = page.locator('[data-md-task-checkbox="true"]');
  await task.click();
  expectedSource = expectedSource.replace("- [ ] 校验源码", "- [x] 校验源码");
  await expect.poll(() => readEditorSource(editor)).toBe(expectedSource);

  await editor.focus();
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("\n\n");
  await page.keyboard.type("*");
  await page.keyboard.insertText("重点");
  await page.keyboard.type("*");
  expectedSource += "\n\n*重点*";
  await expect.poll(() => readEditorSource(editor)).toBe(expectedSource);

  await editor.press("ControlOrMeta+End");
  const sourceBeforeIme = expectedSource;
  await editor.press("Enter");
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(`${sourceBeforeIme}\n\n`);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Input.imeSetComposition", {
    text: "中",
    selectionStart: 1,
    selectionEnd: 1,
  });
  await devtools.send("Input.imeSetComposition", {
    text: "中文，A🙂",
    selectionStart: 6,
    selectionEnd: 6,
  });
  await devtools.send("Input.insertText", { text: "中文，A🙂" });
  expectedSource += "\n\n中文，A🙂";
  await expect.poll(() => readEditorSource(editor)).toBe(expectedSource);
  await editor.press("ControlOrMeta+z");
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(`${sourceBeforeIme}\n\n`);
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(sourceBeforeIme);
  await editor.press(redoShortcut);
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(`${sourceBeforeIme}\n\n`);
  await editor.press(redoShortcut);
  await expect.poll(() => readEditorSource(editor)).toBe(expectedSource);

  await page.getByRole("button", { name: "大纲" }).click();
  const outline = page.getByRole("navigation", { name: "文档大纲" });
  await outline.getByRole("searchbox", { name: "筛选大纲" }).fill("清单");
  await expect(outline.locator(".outline-jump")).toHaveCount(1);
  await outline.getByRole("button", { name: "清单", exact: true }).click();
  await page.locator("details.format-menu > summary").click();
  await page.getByRole("button", { name: "专注", exact: true }).click();
  await page.locator("details.format-menu > summary").click();
  await page.getByRole("button", { name: "打字机", exact: true }).click();
  await expect(page.locator(".cm-focus-dimmed").first()).toBeVisible();
  await expect(hybridButton).toHaveAttribute("aria-checked", "true");

  await expect
    .poll(
      async () => {
        const bytes = (await readNativeMockState(page)).recovery;
        if (bytes === null) return null;
        const snapshot = parseRecoverySnapshot(Uint8Array.from(bytes));
        return snapshot.documents.find(
          ({ session }) => session.id === snapshot.activeId,
        )?.text;
      },
      { timeout: 5_000 },
    )
    .toBe(expectedSource);

  await page.reload();
  await expect(page.getByText(/已恢复.*未保存内容/u)).toBeVisible();
  editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe(expectedSource);
  await page.getByRole("radio", { name: "混合" }).click();

  await clickFileAction(page, "另存为");
  await expect(page.getByRole("status")).toContainText("已安全保存");
  await expect(
    page.getByText("M4验收.md", { exact: false }).first(),
  ).toBeVisible();
  const savedState = await readNativeMockState(page);
  expect(
    new TextDecoder().decode(Uint8Array.from(savedState.savedMarkdown ?? [])),
  ).toBe(expectedSource);
  await expect
    .poll(async () => (await readNativeMockState(page)).recovery)
    .toBeNull();

  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();
  await expect(page.getByRole("status")).toContainText(
    "HTML 已导出：C:\\验收\\M4验收.html",
  );
  const exportedState = await readNativeMockState(page);
  const html = new TextDecoder().decode(
    Uint8Array.from(exportedState.exportedHtml ?? []),
  );
  expect(html).toContain("<em>重点</em>");
  expect(html).toContain('type="checkbox"');
  expect(html).toContain("checked");
  expect(html).toContain('class="md-math md-math-block"');
  expect(html).toContain('class="md-footnotes"');
  expect(html).toContain('class="md-diagram-image"');
  expect(html).toContain('src="data:image/svg+xml;base64,');
  expect(html).not.toContain('class="language-mermaid"');
  expect(html).toContain("中文，A🙂");
  expect(html).not.toContain("<script");
  await expect(page.getByRole("radio", { name: "混合" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect.poll(() => readEditorSource(editor)).toBe(expectedSource);

  const commands = (await readNativeMockState(page)).commands;
  expect(commands).toEqual(
    expect.arrayContaining([
      "save_recovery_snapshot",
      "load_recovery_snapshot",
      "plugin:dialog|message",
      "save_document_as",
      "export_html",
    ]),
  );
});

test("HTML and print exports are sanitized derivatives and preserve editor state", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    const root = window as typeof window & {
      __mdeditorPrintSandbox?: string;
    };
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (
            node instanceof HTMLIFrameElement &&
            node.classList.contains("document-print-frame")
          ) {
            root.__mdeditorPrintSandbox = node.getAttribute("sandbox") ?? "";
            if (node.contentWindow !== null) {
              node.contentWindow.print = () => undefined;
            }
          }
        }
      }
    });
    observer.observe(document.body, { childList: true });
  });
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = [
    "---",
    "title: 安全导出",
    "---",
    "[toc]",
    "# 安全导出",
    "",
    "> [!WARNING]",
    "> **扩展语法**也必须经过清洗。",
    "",
    "公式 $x < y$ 与脚注[^安全]。",
    "[^安全]: 脚注正文。",
    "",
    "$$a < b$$",
    "",
    "```mermaid",
    "flowchart LR",
    "A --> B",
    "```",
    "",
    "# 第二节",
    "",
    "| 名称 | 值 |",
    "| --- | --- |",
    "| 中文 | **正常** |",
    "",
    "- [x] 已完成",
    "",
    '<div class="page-break"></div>',
    "",
    '[危险链接](javascript:alert(1)) <img src="x" onerror="alert(2)"> <input type="text" value="伪造控件">',
    '<script>alert(3)</script><iframe src="https://example.com"></iframe>',
  ].join("\n");
  await seedEditorSource(page, editor, source);
  const revision = await page.getByText(/^修订 \d+$/u).textContent();

  await page.getByText("导出", { exact: true }).click();
  await page.getByRole("combobox", { name: "打印纸张" }).selectOption("Letter");
  await page
    .getByRole("combobox", { name: "打印方向" })
    .selectOption("landscape");
  await page.getByRole("combobox", { name: "打印边距" }).selectOption("narrow");
  await page.getByRole("checkbox", { name: "一级标题间分页" }).check();
  await page.getByRole("textbox", { name: "PDF 页眉模板" }).fill("${title}");
  await page
    .getByRole("textbox", { name: "PDF 页脚模板" })
    .fill("第 ${pageNo} / ${pageCount} 页");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  if (downloadPath === null) throw new Error("HTML download has no local path");
  const html = await readFile(downloadPath, "utf8");

  expect(html).toContain("<!doctype html>");
  expect(html).toContain("Content-Security-Policy");
  expect(html).toContain("@media print");
  expect(html).toContain("@page {");
  expect(html).toContain("size: Letter landscape;");
  expect(html).toContain("margin: 10mm;");
  expect(html).toContain("@top-center");
  expect(html).toContain('content: "安全导出";');
  expect(html).toContain("<title>安全导出</title>");
  expect(html).toContain("@bottom-center");
  expect(html).toContain(
    'content: "第 " counter(page) " / " counter(pages) " 页";',
  );
  expect(html).toContain(
    "body > h1 ~ h1, body > .md-footnotes { break-before: page; page-break-before: always; }",
  );
  expect(html).toContain(
    ".page-break { display: block; break-after: page; page-break-after: always; }",
  );
  expect(html).toContain("<table>");
  expect(html).not.toContain('class="md-front-matter"');
  expect(html).not.toContain('class="md-document-cover"');
  expect(html).toContain('class="md-toc"');
  expect(html).toContain('class="md-alert md-alert-warning"');
  expect(html).toContain('class="md-math md-math-inline"');
  expect(html).toContain('class="md-math md-math-block"');
  expect(html).toContain('<span class="katex"><math');
  expect(html).not.toContain('class="md-math md-math-inline"><code>');
  expect(html).not.toContain('class="md-math md-math-block"><code>');
  expect(html).toContain('class="md-diagram-image"');
  expect(html).toContain('src="data:image/svg+xml;base64,');
  expect(html).not.toContain('class="language-mermaid"');
  const encodedSvg = /src="data:image\/svg\+xml;base64,([a-z0-9+/]+=*)"/iu.exec(
    html,
  )?.[1];
  expect(encodedSvg).toBeDefined();
  const exportedSvg = Buffer.from(encodedSvg ?? "", "base64").toString("utf8");
  expect(exportedSvg).not.toMatch(/<script|\son[a-z]+\s*=|@import/iu);
  expect(html).toContain('class="md-footnotes"');
  expect(html).toContain('href="#user-content-md-heading-安全导出"');
  expect(html).toContain('type="checkbox"');
  expect(html).toContain("disabled");
  expect(html).toContain('<div class="page-break"></div>');
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<iframe");
  expect(html).not.toContain("onerror");
  expect(html).not.toContain('href="javascript:');
  expect(html).not.toContain('type="text"');
  const printOutput = await page.context().newPage();
  await printOutput.setContent(html, { waitUntil: "load" });
  await printOutput.emulateMedia({ media: "print" });
  expect(
    await printOutput.evaluate(() =>
      [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .map((rule) => rule.cssText)
        .find((cssText) => cssText.startsWith("@page")),
    ),
  ).toMatch(/@top-center[\s\S]*counter\(page\)[\s\S]*counter\(pages\)/u);
  expect(await printOutput.pdf({ format: "Letter", landscape: true })).toEqual(
    expect.objectContaining({ 0: 0x25, 1: 0x50, 2: 0x44, 3: 0x46 }),
  );
  expect(
    await printOutput.evaluate(() => {
      const headings = document.querySelectorAll("h1");
      const pageBreak = document.querySelector<HTMLElement>(".page-break");
      const footnotes = document.querySelector<HTMLElement>(".md-footnotes");
      return {
        footnoteBreakBefore:
          footnotes === null ? null : getComputedStyle(footnotes).breakBefore,
        headingBreakBefore:
          headings[1] === undefined
            ? null
            : getComputedStyle(headings[1]).breakBefore,
        manualBreakAfter:
          pageBreak === null ? null : getComputedStyle(pageBreak).breakAfter,
        manualDisplay:
          pageBreak === null ? null : getComputedStyle(pageBreak).display,
      };
    }),
  ).toEqual({
    footnoteBreakBefore: "page",
    headingBreakBefore: "page",
    manualBreakAfter: "page",
    manualDisplay: "block",
  });
  await printOutput.close();
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await expect(
    page.getByText(revision ?? "missing revision", { exact: true }),
  ).toBeVisible();

  const unstyledDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出无样式 HTML" }).click();
  const unstyledDownload = await unstyledDownloadPromise;
  expect(unstyledDownload.suggestedFilename()).toBe("未命名.unstyled.html");
  const unstyledDownloadPath = await unstyledDownload.path();
  if (unstyledDownloadPath === null) {
    throw new Error("Unstyled HTML download has no local path");
  }
  const unstyledHtml = await readFile(unstyledDownloadPath, "utf8");
  expect(unstyledHtml).toContain("<!doctype html>");
  expect(unstyledHtml).toContain("style-src 'none'");
  expect(unstyledHtml).not.toContain("<style>");
  expect(unstyledHtml).not.toContain("@page");
  expect(unstyledHtml).not.toContain("data-theme");
  expect(unstyledHtml).toContain("<table>");
  expect(unstyledHtml).toContain('class="md-toc"');
  expect(unstyledHtml).toContain('class="md-alert md-alert-warning"');
  expect(unstyledHtml).toContain('<span class="katex"><math');
  expect(unstyledHtml).not.toContain('class="md-math md-math-inline"><code>');
  expect(unstyledHtml).not.toContain('class="md-math md-math-block"><code>');
  expect(unstyledHtml).toContain('class="md-diagram-image"');
  expect(unstyledHtml).toContain('src="data:image/svg+xml;base64,');
  expect(unstyledHtml).not.toContain('class="language-mermaid"');
  expect(unstyledHtml).toContain('class="md-footnotes"');
  expect(unstyledHtml).not.toContain("<script");
  expect(unstyledHtml).not.toContain("<iframe");
  expect(unstyledHtml).not.toContain("onerror");
  expect(unstyledHtml).not.toContain('href="javascript:');
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await expect(
    page.getByText(revision ?? "missing revision", { exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "打印 / PDF" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as typeof window & {
              __mdeditorPrintSandbox?: string;
            }
          ).__mdeditorPrintSandbox,
      ),
    )
    .toBe("allow-modals allow-same-origin");
  await expect(
    page.getByText("打印失败：打印图片加载失败：第 2 张"),
  ).toBeVisible();
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("command palette searches, formats the preserved selection and supports undo", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill("中文正文");
  await editor.press("ControlOrMeta+A");
  await page.keyboard.press("ControlOrMeta+Shift+p");
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await expect(palette).toBeVisible();
  const search = palette.getByRole("combobox", { name: "搜索命令" });
  await search.fill("does-not-exist");
  await expect(palette.getByRole("status")).toHaveText("没有匹配的命令");
  await search.fill("保存");
  await expect(
    palette.getByRole("option", { name: /文件：保存/u }),
  ).toBeDisabled();
  await search.fill("bold");
  await search.press("ArrowDown");
  await expect(search).toBeFocused();
  await expect(
    palette.getByRole("option", { name: "格式：粗体", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(palette).toHaveCount(0);
  await expect.poll(() => readEditorSource(editor)).toBe("**中文正文**");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe("中文正文");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(editor).toBeFocused();
});

test("personal dictionary persists by language and tooltip additions preserve source", async ({
  page,
}) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill("quuxword wrng");
  const settings = page.locator(
    ".titlebar-actions > .settings-menu:not(.export-menu)",
  );
  await settings.locator(":scope > summary").click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await page.getByRole("checkbox", { name: "拼写检查（离线）" }).check();
  await page.locator(".personal-dictionary > summary").click();
  await page.getByRole("textbox", { name: "个人词典词语" }).fill("Quuxword");
  await page.getByRole("button", { name: "添加词语", exact: true }).click();
  await settings.locator(":scope > summary").click();
  await expect(page.locator(".cm-spelling-error")).toHaveCount(1);
  await page.locator(".cm-spelling-error").hover();
  await page.getByRole("button", { name: "加入个人词典", exact: true }).click();
  await expect(page.locator(".cm-spelling-error")).toHaveCount(0);
  await expect.poll(() => readEditorSource(editor)).toBe("quuxword wrng");
  await settings.locator(":scope > summary").click();
  await page
    .getByRole("combobox", { name: "拼写检查语言" })
    .selectOption("en-GB");
  await settings.locator(":scope > summary").click();
  await expect(page.locator(".cm-spelling-error")).toHaveCount(2);
  await page.reload();
  await settings.locator(":scope > summary").click();
  await page.getByRole("tab", { name: "编辑", exact: true }).click();
  await page
    .getByRole("combobox", { name: "拼写检查语言" })
    .selectOption("en-US");
  await page.locator(".personal-dictionary > summary").click();
  await expect(
    page.getByRole("button", { name: "移除词语 quuxword", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "移除词语 quuxword", exact: true })
    .click();
  await settings.locator(":scope > summary").click();
  await editor.fill("quuxword wrng");
  await expect(page.locator(".cm-spelling-error")).toHaveCount(1);
});

test("split preview maps safe source blocks and synchronizes scroll in both directions without editing", async ({
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const source = Array.from(
    { length: 100 },
    (_, index) =>
      `## 段落 ${index + 1}\n\n第 ${index + 1} 段正文。${"长篇中文内容。".repeat(8)}\n`,
  ).join("\n");
  await editor.click();
  await editor.press("ControlOrMeta+A");
  await page.keyboard.insertText(source);
  await editor.press("ControlOrMeta+Home");
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const iframe = page.locator('iframe[title="Markdown 实时预览"]');
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator("[data-md-source-line]")).toHaveCount(200);
  await expect(iframe).toHaveAttribute("sandbox", "allow-same-origin");
  const scroller = page.locator(
    ".editor-document-host:not([hidden]) .cm-scroller",
  );
  await scroller.evaluate((element) => {
    element.scrollTop = 2500;
  });
  await expect
    .poll(() =>
      iframe.evaluate(
        (element) =>
          (element as HTMLIFrameElement).contentDocument!.scrollingElement!
            .scrollTop,
      ),
    )
    .toBeGreaterThan(1500);
  const before = await scroller.evaluate((element) => element.scrollTop);
  await iframe.evaluate((element) => {
    (
      element as HTMLIFrameElement
    ).contentDocument!.scrollingElement!.scrollTop = 700;
  });
  await expect
    .poll(() => scroller.evaluate((element) => element.scrollTop))
    .toBeLessThan(before - 200);
  await page.getByRole("checkbox", { name: "同步滚动", exact: true }).uncheck();
  await iframe.evaluate((element) => {
    (
      element as HTMLIFrameElement
    ).contentDocument!.scrollingElement!.scrollTop = 1600;
  });
  await expect
    .poll(() =>
      iframe.evaluate(
        (element) =>
          (element as HTMLIFrameElement).contentDocument!.scrollingElement!
            .scrollTop,
      ),
    )
    .toBe(1600);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await expect
    .poll(() =>
      iframe.evaluate(
        (element) =>
          (element as HTMLIFrameElement).contentDocument?.scrollingElement
            ?.scrollTop ?? 0,
      ),
    )
    .toBeGreaterThan(1500);
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor.focus();
  await editor.press("ControlOrMeta+A");
  await editor.press("ControlOrMeta+c");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    source,
  );
});

test("image operations edit and replace a single reference, reveal its file, and undo", async ({
  page,
}) => {
  const source = '# 单文件\n\n![原图](assets/old.png "保留标题")\n\n结尾正文';
  await installNativeAdapterMock(page, { startupMarkdown: source });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect(page.locator(".cm-md-image-widget img")).toBeVisible();
  await page.locator(".cm-md-image-widget").click({ button: "right" });
  const dialog = page.getByRole("dialog", { name: "图片操作" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox", { name: "图片描述" }).fill("中文新描述");
  await dialog.getByRole("button", { name: "应用修改", exact: true }).click();
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(source.replace("原图", "中文新描述"));
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await editor.press("ControlOrMeta+End");
  await page.locator(".cm-md-image-widget").click({ button: "right" });
  await dialog
    .getByRole("button", { name: "在文件夹中显示", exact: true })
    .click();
  await expect
    .poll(async () => (await readNativeMockState(page)).commands)
    .toContain("reveal_document_image");
  await dialog
    .getByRole("button", { name: "选择替换图片…", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() => readEditorSource(editor))
    .toContain('![原图](assets/%E6%9C%AC%E5%9C%B0%E5%9B%BE.png "保留标题")');
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  expect((await readNativeMockState(page)).savedMarkdown).toBeNull();
});

test("image dimensions and alignment persist, export consistently and undo as one edit", async ({
  page,
}, testInfo) => {
  const source =
    '# 图片布局\n\n![原图](assets/old.png "保留标题")\n\n结束 **正文**';
  await installNativeAdapterMock(page, { startupMarkdown: source });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const widget = page.locator(".cm-md-image-widget");
  await widget.click({ button: "right" });
  const dialog = page.getByRole("dialog", { name: "图片操作" });
  await dialog
    .getByRole("textbox", { name: "图片宽度", exact: true })
    .fill("320");
  await dialog
    .getByRole("combobox", { name: "图片对齐" })
    .selectOption("center");
  expect(
    (await new AxeBuilder({ page }).include(".image-operations").analyze())
      .violations,
  ).toEqual([]);
  await dialog.getByRole("button", { name: "应用修改", exact: true }).click();
  const expected =
    '# 图片布局\n\n<p align="center"><img src="assets/old.png" alt="原图" title="保留标题" width="320"></p>\n\n结束 **正文**';
  await expect.poll(() => readEditorSource(editor)).toBe(expected);
  await editor.press("ControlOrMeta+End");
  await expect(widget.locator("img")).toBeVisible();
  await expect
    .poll(async () =>
      widget
        .locator("img")
        .evaluate((image) => Math.round(image.getBoundingClientRect().width)),
    )
    .toBe(320);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect
    .poll(async () => {
      const bytes = (await readNativeMockState(page)).savedMarkdown;
      return bytes === null
        ? null
        : new TextDecoder().decode(Uint8Array.from(bytes));
    })
    .toBe(expected);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(preview.locator('p[align="center"] img')).toHaveAttribute(
    "width",
    "320",
  );
  await expect(preview.getByText("正文", { exact: true })).toBeVisible();
  await page.getByText("导出", { exact: true }).click();
  await page
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  await expect
    .poll(async () => {
      const bytes = (await readNativeMockState(page)).exportedHtml;
      return bytes === null
        ? ""
        : new TextDecoder().decode(Uint8Array.from(bytes));
    })
    .toContain('width="320"');
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor.focus();
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await editor.press(redoShortcut);
  await expect.poll(() => readEditorSource(editor)).toBe(expected);
  await editor.press("ControlOrMeta+End");
  await widget.click({ button: "right" });
  await expect(
    dialog.getByRole("textbox", { name: "图片宽度", exact: true }),
  ).toHaveValue("320");
  await dialog
    .getByRole("combobox", { name: "图片宽度单位" })
    .selectOption("%");
  await expect(
    dialog.getByRole("button", { name: "应用修改", exact: true }),
  ).toBeDisabled();
  await dialog
    .getByRole("textbox", { name: "图片宽度", exact: true })
    .fill("50");
  await dialog
    .getByRole("combobox", { name: "图片对齐" })
    .selectOption("right");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    (await new AxeBuilder({ page }).include(".image-operations").analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("image-dimensions-narrow.png"),
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "应用修改", exact: true }).click();
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(
      expected
        .replace('align="center"', 'align="right"')
        .replace('width="320"', 'width="50%"'),
    );
});

test("image dimension sanitization rejects unbounded sizes and keeps unsupported HTML inert", async ({
  page,
}) => {
  const source =
    '# 尺寸边界\n\n<img src="assets/old.png" alt="无效尺寸" width="10001" height="-1" onerror="alert(1)">\n\n<img src="assets/old.png" alt="百分比" width="50%" height="80%">\n\n<div width="99999">正文</div>';
  await installNativeAdapterMock(page, { startupMarkdown: source });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect(
    page.locator('.cm-md-image-widget img[alt="无效尺寸"]'),
  ).toHaveCount(0);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  const invalid = preview.getByRole("img", { name: "无效尺寸" });
  await expect(invalid).toBeVisible();
  expect(await invalid.getAttribute("width")).toBeNull();
  expect(await invalid.getAttribute("height")).toBeNull();
  expect(await invalid.getAttribute("onerror")).toBeNull();
  await expect(preview.getByRole("img", { name: "百分比" })).toHaveAttribute(
    "width",
    "50%",
  );
  expect(
    await preview.getByRole("img", { name: "百分比" }).getAttribute("height"),
  ).toBeNull();
  expect(
    await preview.getByText("正文", { exact: true }).getAttribute("width"),
  ).toBeNull();
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("shared image definitions resolve preview and reveal paths, explicitly update all references and undo", async ({
  page,
}) => {
  const source =
    '# 引用图片\n\n![第一处][图]\n\n![第二处][图]\n\n[普通链接][图]\n\n[图]: assets/old.png "保留标题"\n\n结尾正文';
  await installNativeAdapterMock(page, { startupMarkdown: source });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const preview = page
    .locator(".cm-md-image-widget")
    .filter({ has: page.getByRole("img", { name: "第一处", exact: true }) });
  await expect(preview.getByRole("img")).toBeVisible();
  await preview.click({ button: "right" });
  const dialog = page.getByRole("dialog", { name: "图片操作" });
  await expect(dialog.getByRole("textbox", { name: "图片地址" })).toHaveValue(
    "assets/old.png",
  );
  await expect(dialog).toContainText("本文 2 处图片、1 处链接引用");
  await dialog
    .getByRole("button", { name: "在文件夹中显示", exact: true })
    .click();
  await expect
    .poll(async () => (await readNativeMockState(page)).commands)
    .toContain("reveal_document_image");
  await dialog
    .getByRole("combobox", { name: "地址修改范围" })
    .selectOption("definition");
  await dialog.getByRole("textbox", { name: "图片描述" }).fill("新说明");
  await dialog
    .getByRole("textbox", { name: "图片地址" })
    .fill("assets/new.png");
  await dialog.getByRole("button", { name: "应用修改", exact: true }).click();
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(
      source
        .replace("第一处", "新说明")
        .replace("assets/old.png", "assets/new.png"),
    );
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await editor.press("ControlOrMeta+End");
  await preview.click({ button: "right" });
  await expect(
    dialog.getByRole("combobox", { name: "地址修改范围" }),
  ).toHaveValue("current");
  await dialog
    .getByRole("textbox", { name: "图片地址" })
    .fill("assets/only.png");
  await dialog.getByRole("button", { name: "应用修改", exact: true }).click();
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(source.replace("![第一处][图]", "![第一处](<assets/only.png>)"));
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("file rename keeps dirty text, undo, recovery and saves at the new path", async ({
  page,
}, testInfo) => {
  const initial = "# 中文原稿\n\n正文";
  await installNativeAdapterMock(page, { startupMarkdown: initial });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe(initial);
  await editor.click();
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("追加");
  // Ensure rename updates an existing snapshot even with no new text revision.
  await expect
    .poll(async () => {
      const recovery = (await readNativeMockState(page)).recovery;
      return recovery === null
        ? null
        : parseRecoverySnapshot(new Uint8Array(recovery)).documents[0]?.session
            .path;
    })
    .toBe("C:\\验收\\启动.md");
  await clickFileAction(page, "重命名…");
  const dialog = page.getByRole("dialog", { name: "重命名文件" });
  const name = dialog.getByRole("textbox", { name: "新文件名" });
  await expect(name).toBeFocused();
  expect(
    await name.evaluate((element: HTMLInputElement) => [
      element.selectionStart,
      element.selectionEnd,
    ]),
  ).toEqual([0, 2]);
  await name.fill("中文 新名称");
  await page.screenshot({ path: testInfo.outputPath("rename-dialog.png") });
  await name.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(editor).toBeFocused();
  await expect(
    page.getByRole("tab", { name: /中文 新名称\.md/ }),
  ).toBeVisible();
  await expect.poll(() => readEditorSource(editor)).toBe(`${initial}追加`);
  const renamed = await readNativeMockState(page);
  expect(renamed.savedMarkdown).toBeNull();
  expect(renamed.recent).toEqual(["C:\\验收\\中文 新名称.md"]);
  expect(renamed.renamedPaths).toEqual([
    { fromPath: "C:\\验收\\启动.md", toPath: "C:\\验收\\中文 新名称.md" },
  ]);
  await expect
    .poll(async () => (await readNativeMockState(page)).recovery)
    .not.toBeNull();
  await expect
    .poll(async () => {
      const recovery = (await readNativeMockState(page)).recovery;
      return recovery === null
        ? null
        : parseRecoverySnapshot(new Uint8Array(recovery)).documents[0]?.session
            .path;
    })
    .toBe("C:\\验收\\中文 新名称.md");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(initial);
  await editor.press(redoShortcut);
  await expect.poll(() => readEditorSource(editor)).toBe(`${initial}追加`);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect
    .poll(async () => (await readNativeMockState(page)).lastSavedPath)
    .toBe("C:\\验收\\中文 新名称.md");
  expect(
    new TextDecoder().decode(
      new Uint8Array((await readNativeMockState(page)).savedMarkdown!),
    ),
  ).toBe(`${initial}追加`);
});

test("file rename validates names, cancels cleanly and retries a collision", async ({
  page,
}, testInfo) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "# 保留正文",
    renameDocumentFailures: 1,
  });
  await page.setViewportSize({ width: 480, height: 850 });
  await page.goto("/");
  const settings = page
    .locator("details.settings-menu > summary")
    .filter({ hasText: /^设置$/u });
  await settings.click();
  await page.getByLabel("主题", { exact: true }).selectOption("dark");
  await settings.click();
  await clickFileAction(page, "重命名…");
  const dialog = page.getByRole("dialog", { name: "重命名文件" });
  const name = dialog.getByRole("textbox", { name: "新文件名" });
  await name.fill("../越界.md");
  await expect(
    dialog.getByRole("button", { name: "重命名", exact: true }),
  ).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText("路径");
  await name.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
  ).toBeFocused();
  expect((await readNativeMockState(page)).commands).not.toContain(
    "rename_document",
  );
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await page
    .getByRole("dialog", { name: "命令面板" })
    .getByRole("combobox")
    .fill("重命名");
  await page.getByRole("option", { name: /文件：重命名/ }).click();
  await name.fill("新名字.md");
  await name.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("目标文件已存在");
  await page.screenshot({
    path: testInfo.outputPath("rename-dialog-dark-narrow.png"),
  });
  await expect(page.getByRole("tab", { name: /启动\.md/ })).toBeVisible();
  expect((await readNativeMockState(page)).renamedPaths).toHaveLength(0);
  await name.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /新名字\.md/ })).toBeVisible();
  await expect
    .poll(() =>
      readEditorSource(
        page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
      ),
    )
    .toBe("# 保留正文");
});

test("file rename is unavailable until an untitled document has been saved", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await openFileMenu(page);
  await expect(
    page
      .locator(".file-menu")
      .getByRole("button", { name: "重命名…", exact: true }),
  ).toBeDisabled();
  expect((await readNativeMockState(page)).commands).not.toContain(
    "rename_document",
  );
});

test("workspace file rename refreshes the tree while retaining dirty edits", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  const workspace = page.getByRole("complementary", { name: "工作区文件" });
  await workspace.getByRole("button", { name: "开始.md", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const original = await readEditorSource(editor);
  await editor.click();
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("未保存的修改");
  await clickFileAction(page, "重命名…");
  const dialog = page.getByRole("dialog", { name: "重命名文件" });
  await dialog.getByRole("textbox", { name: "新文件名" }).fill("重命名.md");
  await dialog.getByRole("button", { name: "重命名", exact: true }).click();
  await expect(
    workspace.getByRole("button", { name: "重命名.md", exact: true }),
  ).toBeVisible();
  await expect(
    workspace.getByRole("button", { name: "开始.md", exact: true }),
  ).toHaveCount(0);
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(`${original}未保存的修改`);
  expect((await readNativeMockState(page)).savedMarkdown).toBeNull();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect
    .poll(async () => (await readNativeMockState(page)).lastSavedPath)
    .toBe("C:\\文档 仓库\\指南\\重命名.md");
});

test("workspace file rename confirms link changes and preserves the file on cancellation", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    renameLinkPreview: "closed",
    confirmationResults: ["Cancel", "Ok"],
  });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  await page
    .getByRole("complementary", { name: "工作区文件" })
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  await clickFileAction(page, "重命名…");
  const dialog = page.getByRole("dialog", { name: "重命名文件" });
  await dialog.getByRole("textbox", { name: "新文件名" }).fill("新章节.md");
  await dialog.getByRole("button", { name: "重命名", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "重命名", exact: true }),
  ).toBeEnabled();
  expect((await readNativeMockState(page)).renamedPaths).toHaveLength(0);
  expect(
    (await readNativeMockState(page)).confirmationMessages.at(-1),
  ).toContain("关联.md");
  await dialog.getByRole("button", { name: "重命名", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("更新 1 个文档链接");
});

test("workspace rename synchronizes clean open self links as one undoable edit", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { renameLinkPreview: "open" });
  await page.goto("/");
  await clickFileAction(page, "打开文件夹");
  await page
    .getByRole("complementary", { name: "工作区文件" })
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const original = await readEditorSource(editor);
  await clickFileAction(page, "重命名…");
  const dialog = page.getByRole("dialog", { name: "重命名文件" });
  await dialog.getByRole("textbox", { name: "新文件名" }).fill("新章节.md");
  await dialog.getByRole("button", { name: "重命名", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(original.replace("开始.md", "新章节.md"));
  await expect(editor).toBeFocused();
  const renamed = page.getByRole("tab", { name: "新章节.md", exact: true });
  await expect(renamed).toBeVisible();
  await editor.click();
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(original);
  await expect(
    page.getByRole("tab", { name: /新章节.md.*未保存/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  const state = await readNativeMockState(page);
  expect(new TextDecoder().decode(Uint8Array.from(state.savedMarkdown!))).toBe(
    original,
  );
  expect(state.lastSavedPath).toBe("C:\\文档 仓库\\指南\\新章节.md");
});

for (const preview of ["open", "truncated"] as const) {
  test(`workspace file rename rejects ${preview} link updates`, async ({
    page,
  }) => {
    await installNativeAdapterMock(page, { renameLinkPreview: preview });
    await page.goto("/");
    await clickFileAction(page, "打开文件夹");
    await page
      .getByRole("complementary", { name: "工作区文件" })
      .getByRole("button", { name: "开始.md", exact: true })
      .click();
    if (preview === "open") {
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      await editor.click();
      await editor.press("ControlOrMeta+End");
      await page.keyboard.insertText("未保存");
    }
    await clickFileAction(page, "重命名…");
    const dialog = page.getByRole("dialog", { name: "重命名文件" });
    await dialog.getByRole("textbox", { name: "新文件名" }).fill("新章节.md");
    await dialog.getByRole("button", { name: "重命名", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText(
      preview === "open" ? "未保存编辑" : "安全上限",
    );
    expect((await readNativeMockState(page)).renamedPaths).toHaveLength(0);
    expect((await readNativeMockState(page)).commands).not.toContain(
      "rename_document",
    );
  });
}

test("document workflow tab menu targets the clicked file and supports keyboard and F2", async ({
  page,
  context,
}, testInfo) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await installNativeAdapterMock(page, { startupMarkdown: "# 原文件" });
  await page.goto("/");
  const first = page.getByRole("tab", { name: "启动.md", exact: true });
  await expect(first).toBeVisible();
  await clickFileAction(page, "新建");
  const second = page.getByRole("tab", { name: /未命名/ });
  await first.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "文档操作" });
  expect(
    (await new AxeBuilder({ page }).include(".document-tab-menu").analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("document-tab-menu.png") });
  await menu.getByRole("menuitem", { name: "复制文件路径" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("C:\\验收\\启动.md");
  await expect(second).toHaveAttribute("aria-selected", "true");
  await first.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "在文件夹中显示" }).click();
  await expect
    .poll(async () => (await readNativeMockState(page)).revealedDocuments)
    .toEqual(["C:\\验收\\启动.md"]);
  await first.click({ button: "right" });
  await menu.getByRole("menuitem", { name: /重命名/ }).click();
  const dialog = page.getByRole("dialog", { name: "重命名文件" });
  await expect(first).toHaveAttribute("aria-selected", "true");
  await dialog.getByRole("textbox").press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
  ).toBeFocused();
  await first.focus();
  await expect(first).toBeFocused();
  await first.press("Shift+F10");
  await expect(menu.getByRole("menuitem", { name: /重命名/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    menu.getByRole("menuitem", { name: "复制文件路径" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(first).toBeFocused();
  await first.press("F2");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox").fill("F2 新名称.md");
  await dialog.getByRole("textbox").press("Enter");
  await expect(
    page.getByRole("tab", { name: "F2 新名称.md", exact: true }),
  ).toBeVisible();
});

test("document workflow untitled tab disables file actions and F2 does not create documents", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "新建");
  const tab = page.getByRole("tab", { name: /未命名/ });
  await tab.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "文档操作" });
  for (const name of [/重命名/, "复制文件路径", "在文件夹中显示"])
    await expect(menu.getByRole("menuitem", { name })).toBeDisabled();
  await page.keyboard.press("Escape");
  await tab.press("F2");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("tablist", { name: "文档标签页" }).getByRole("tab"),
  ).toHaveCount(1);
});

test("document workflow merges selected disk fragments and retains local edits and undo", async ({
  page,
}, testInfo) => {
  const original = "# 稿件\n本地第一段\n公共段\n本地第二段\n尾部";
  const current = `${original}追加`;
  const disk = "# 稿件\n磁盘第一段\n公共段\n磁盘第二段\n尾部";
  await installNativeAdapterMock(page, {
    startupMarkdown: original,
    externalMarkdown: disk,
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe(original);
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("追加");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "处理外部修改" });
  await dialog.getByRole("button", { name: "查看差异", exact: true }).click();
  await dialog
    .getByRole("button", { name: "采用磁盘片段 1", exact: true })
    .click();
  const merged = current.replace("本地第一段", "磁盘第一段");
  await expect.poll(() => readEditorSource(editor)).toBe(merged);
  expect((await readNativeMockState(page)).savedMarkdown).toBeNull();
  expect(
    (await new AxeBuilder({ page }).include(".document-conflict").analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("document-merge-paper.png"),
  });
  await dialog
    .getByRole("button", { name: "保存合并结果", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(async () => (await readNativeMockState(page)).savedMarkdown)
    .toEqual([...new TextEncoder().encode(merged)]);
  await expect(page.getByRole("region", { name: "外部修改提示" })).toHaveCount(
    0,
  );
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(current);
  await editor.press(redoShortcut);
  await expect.poll(() => readEditorSource(editor)).toBe(merged);
});

test("document workflow refuses a merge save after disk changes again and can retry with a fresh comparison", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "本地\n相同",
    externalMarkdown: "磁盘\n相同",
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe("本地\n相同");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "处理外部修改" });
  await dialog.getByRole("button", { name: "查看差异", exact: true }).click();
  await dialog
    .getByRole("button", { name: "采用磁盘片段 1", exact: true })
    .click();
  const latest = "磁盘又变了\n相同";
  await page.evaluate(
    ({ key, source }) => {
      const state = JSON.parse(localStorage.getItem(key)!) as {
        diskDocuments: Record<
          string,
          { bytes: number[]; diskFingerprint: string } | null
        >;
      };
      state.diskDocuments["C:\\验收\\启动.md"] = {
        bytes: [...new TextEncoder().encode(source)],
        diskFingerprint: "merge-race-latest",
      };
      localStorage.setItem(key, JSON.stringify(state));
    },
    { key: nativeMockStateKey, source: latest },
  );
  await dialog
    .getByRole("button", { name: "保存合并结果", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("再次变化，未覆盖文件");
  await expect.poll(() => readEditorSource(editor)).toBe("磁盘\n相同");
  expect((await readNativeMockState(page)).savedMarkdown).toBeNull();
  await dialog
    .getByRole("button", { name: "刷新磁盘内容", exact: true })
    .click();
  await expect(dialog.getByRole("region", { name: "差异内容" })).toContainText(
    "磁盘又变了",
  );
  await dialog
    .getByRole("button", { name: "保存合并结果", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(async () => (await readNativeMockState(page)).savedMarkdown)
    .toEqual([...new TextEncoder().encode("磁盘\n相同")]);
});

test("document workflow conflict comparison preserves edits and reloads the latest disk version", async ({
  page,
}, testInfo) => {
  const original = "# 原稿\n\n正文";
  await installNativeAdapterMock(page, {
    startupMarkdown: original,
    externalMarkdown: "# 外部\n\n<script>window.BAD = 1</script>",
    confirmationResults: ["Cancel", "Ok"],
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe(original);
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  await expect(page.locator(".outline-jump")).toHaveText("H1原稿");
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("追加");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "处理外部修改" });
  await dialog.getByRole("button", { name: "查看差异" }).click();
  await expect(dialog.getByRole("region", { name: "差异内容" })).toContainText(
    "<script>window.BAD = 1</script>",
  );
  expect(
    await page.evaluate(() => (window as unknown as { BAD?: number }).BAD),
  ).toBeUndefined();
  expect(
    (await new AxeBuilder({ page }).include(".document-conflict").analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("document-conflict-paper.png"),
  });
  await dialog.getByRole("button", { name: "重新载入磁盘版本" }).click();
  await expect(dialog).toBeVisible();
  await expect.poll(() => readEditorSource(editor)).toBe(`${original}追加`);
  const latest = "# 最新磁盘\n\n确认后读取的内容";
  await page.evaluate(
    ({ key, source }) => {
      const state = JSON.parse(localStorage.getItem(key)!) as {
        diskDocuments: Record<
          string,
          { bytes: number[]; diskFingerprint: string } | null
        >;
      };
      state.diskDocuments["C:\\验收\\启动.md"] = {
        bytes: [...new TextEncoder().encode(source)],
        diskFingerprint: "latest-disk",
      };
      localStorage.setItem(key, JSON.stringify(state));
    },
    { key: nativeMockStateKey, source: latest },
  );
  await dialog.getByRole("button", { name: "重新载入磁盘版本" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => readEditorSource(editor)).toBe(latest);
  await expect(page.locator(".outline-jump")).toHaveText("H1最新磁盘");
  await editor.press("ControlOrMeta+Home");
  await expect(page.locator(".paragraph-menu > summary")).toHaveText("标题 1");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe(latest);
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("保存");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect
    .poll(async () => (await readNativeMockState(page)).savedMarkdown)
    .toEqual([...new TextEncoder().encode(`${latest}保存`)]);
  await expect(page.getByRole("region", { name: "外部修改提示" })).toHaveCount(
    0,
  );
});

test("document workflow conflict copy preserves undo and protects the original file", async ({
  page,
}, testInfo) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "# 原稿",
    externalMarkdown: "# 外部",
    saveAsPath: "C:\\验收\\冲突副本.md",
  });
  await page.setViewportSize({ width: 480, height: 850 });
  await page.addInitScript(() =>
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({ theme: "dark" }),
    ),
  );
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe("# 原稿");
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("追加");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "处理外部修改" });
  await dialog.getByRole("button", { name: "查看差异" }).click();
  await page.screenshot({
    path: testInfo.outputPath("document-conflict-dark-narrow.png"),
  });
  await dialog.getByRole("button", { name: "保留编辑并另存副本" }).click();
  await expect(dialog).toHaveCount(0);
  const state = await readNativeMockState(page);
  expect(state.lastProtectedPath).toBe("C:\\验收\\启动.md");
  expect(state.lastSavedPath).toBe("C:\\验收\\冲突副本.md");
  expect(state.diskDocuments["C:\\验收\\启动.md"]).toBeUndefined();
  await expect.poll(() => readEditorSource(editor)).toBe("# 原稿追加");
  await editor.press("ControlOrMeta+z");
  await expect.poll(() => readEditorSource(editor)).toBe("# 原稿");
});

for (const cancel of [true, false]) {
  test(`document workflow conflict copy ${cancel ? "cancellation" : "same-path refusal"} retains edits`, async ({
    page,
  }) => {
    await installNativeAdapterMock(page, {
      startupMarkdown: "# 本地",
      externalMarkdown: "# 外部",
      cancelSaveAs: cancel,
      saveAsPath: "C:\\验收\\启动.md",
    });
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect.poll(() => readEditorSource(editor)).toBe("# 本地");
    await editor.press("ControlOrMeta+End");
    await page.keyboard.insertText("追加");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "处理外部修改" });
    await dialog.getByRole("button", { name: "保留编辑并另存副本" }).click();
    if (!cancel)
      await expect(dialog.getByRole("alert")).toContainText("不同的文件名");
    await expect(dialog).toBeVisible();
    expect((await readNativeMockState(page)).savedMarkdown).toBeNull();
    await dialog.getByRole("button", { name: "暂不处理" }).click();
    await expect.poll(() => readEditorSource(editor)).toBe("# 本地追加");
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe("# 本地");
    await expect(
      page.getByRole("region", { name: "外部修改提示" }),
    ).toBeVisible();
  });
}

test("document workflow deleted external file remains recoverable through save copy", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "# 本地",
    externalMarkdown: "# 外部",
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe("# 本地");
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("追加");
  await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key)!) as {
      diskDocuments: Record<
        string,
        { bytes: number[]; diskFingerprint: string } | null
      >;
    };
    state.diskDocuments["C:\\验收\\启动.md"] = null;
    localStorage.setItem(key, JSON.stringify(state));
  }, nativeMockStateKey);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "处理外部修改" });
  await expect(dialog.getByRole("alert")).toContainText("已删除");
  await expect(
    dialog.getByRole("button", { name: "重新载入磁盘版本" }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "保留编辑并另存副本" }).click();
  await expect(dialog).toHaveCount(0);
  expect(
    (await readNativeMockState(page)).diskDocuments["C:\\验收\\启动.md"],
  ).toBeNull();
  await expect.poll(() => readEditorSource(editor)).toBe("# 本地追加");
});

test("document workflow restores saved tabs, folder, active document, layout and caret", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "# 启动正文",
    startupOnlyOnce: true,
    restoreSavedSession: true,
  });
  await page.goto("/");
  await expect(
    page.getByRole("tab", { name: "启动.md", exact: true }),
  ).toBeVisible();
  await clickFileAction(page, "打开文件夹");
  await page
    .locator(".workspace-files")
    .getByRole("button", { name: "开始.md", exact: true })
    .click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  const text = "# 工作区文档\n\n来自嵌套目录。";
  await expect.poll(() => readEditorSource(editor)).toBe(text);
  await editor.press("ControlOrMeta+End");
  await editor.press("ArrowLeft");
  await expect
    .poll(
      async () =>
        (await readNativeMockState(page)).applicationSession?.documents.find(
          ({ path }) => path.includes("开始.md"),
        )?.position.head,
    )
    .toBe(text.length - 1);
  await page.reload();
  await expect(
    page.getByRole("tab", { name: "开始.md", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("tab", { name: "启动.md", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".workspace-files")).toBeVisible();
  await expect(
    page.getByRole("radio", { name: "源码", exact: true }),
  ).toBeChecked();
  await expect.poll(() => readEditorSource(editor)).toBe(text);
  await page.keyboard.insertText("X");
  await expect
    .poll(() => readEditorSource(editor))
    .toBe(`${text.slice(0, -1)}X${text.slice(-1)}`);
});

test("document workflow restores independent source and split preview reading positions", async ({
  page,
}) => {
  const source = Array.from(
    { length: 100 },
    (_, index) =>
      `## 段落 ${index + 1}\n\n第 ${index + 1} 段正文。${"长篇中文内容。".repeat(8)}\n`,
  ).join("\n");
  await installNativeAdapterMock(page, {
    startupMarkdown: source,
    startupOnlyOnce: true,
    restoreSavedSession: true,
  });
  await page.goto("/");
  await page.getByRole("tab", { name: "启动.md", exact: true }).waitFor();
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  await page.getByRole("checkbox", { name: "同步滚动", exact: true }).uncheck();
  const iframe = page.locator('iframe[title="Markdown 实时预览"]');
  await expect(
    page
      .frameLocator('iframe[title="Markdown 实时预览"]')
      .locator("[data-md-source-line]"),
  ).toHaveCount(200);
  const scroller = page.locator(
    ".editor-document-host:not([hidden]) .cm-scroller",
  );
  await scroller.evaluate((element) => {
    element.scrollTop = 2300;
  });
  await iframe.evaluate((element) => {
    (
      element as HTMLIFrameElement
    ).contentDocument!.scrollingElement!.scrollTop = 1600;
  });
  await expect
    .poll(async () => {
      const record = (await readNativeMockState(page)).applicationSession;
      const position = record?.documents[0]?.position;
      return (
        record?.viewLayout === "split" &&
        (position?.scrollLine ?? 0) > 30 &&
        (position?.previewLine ?? 0) > 10
      );
    })
    .toBe(true);
  await page.reload();
  await expect(
    page.getByRole("radio", { name: "双栏", exact: true }),
  ).toBeChecked();
  await expect
    .poll(() => scroller.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(2000);
  await expect
    .poll(() =>
      iframe.evaluate(
        (element) =>
          (element as HTMLIFrameElement).contentDocument?.scrollingElement
            ?.scrollTop ?? 0,
      ),
    )
    .toBeGreaterThan(1500);
});

test("document workflow session reload reads latest bytes and tolerates missing files", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "# 旧正文",
    startupOnlyOnce: true,
    restoreSavedSession: true,
  });
  await page.goto("/");
  await expect
    .poll(
      async () =>
        (await readNativeMockState(page)).applicationSession?.documents.length,
    )
    .toBe(1);
  await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key)!) as {
      diskDocuments: Record<
        string,
        { bytes: number[]; diskFingerprint: string } | null
      >;
    };
    state.diskDocuments["C:\\验收\\启动.md"] = {
      bytes: [...new TextEncoder().encode("# 最新磁盘正文")],
      diskFingerprint: "latest",
    };
    localStorage.setItem(key, JSON.stringify(state));
  }, nativeMockStateKey);
  await page.reload();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe("# 最新磁盘正文");
  expect(
    JSON.stringify((await readNativeMockState(page)).applicationSession),
  ).not.toContain("最新磁盘正文");
  await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key)!) as {
      diskDocuments: Record<
        string,
        { bytes: number[]; diskFingerprint: string } | null
      >;
    };
    state.diskDocuments["C:\\验收\\启动.md"] = null;
    localStorage.setItem(key, JSON.stringify(state));
  }, nativeMockStateKey);
  await page.reload();
  await expect(page.locator(".document-notice")).toContainText("已移动或删除");
  await expect(
    page.getByRole("tab", { name: "启动.md", exact: true }),
  ).toHaveCount(0);
  await clickFileAction(page, "新建");
  await expect(page.getByRole("tab", { name: /未命名/ })).toBeVisible();
});

test("document workflow renamed session reopens the new path and closed tabs stay closed", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "# 正文",
    startupOnlyOnce: true,
    restoreSavedSession: true,
  });
  await page.goto("/");
  await expect(
    page.getByRole("tab", { name: "启动.md", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("F2");
  const dialog = page.getByRole("dialog", { name: "重命名文件" });
  await dialog.getByRole("textbox").fill("会话新名称.md");
  await dialog.getByRole("textbox").press("Enter");
  await expect
    .poll(
      async () =>
        (await readNativeMockState(page)).applicationSession?.documents[0]
          ?.path,
    )
    .toBe("C:\\验收\\会话新名称.md");
  await page.reload();
  await expect(
    page.getByRole("tab", { name: "会话新名称.md", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "启动.md", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "关闭 会话新名称.md", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await readNativeMockState(page)).applicationSession?.documents.length,
    )
    .toBe(0);
  await page.reload();
  await expect(
    page.getByRole("tab", { name: "会话新名称.md", exact: true }),
  ).toHaveCount(0);
});

test("document workflow autosave conflict pauses without interrupting editing", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "# 原稿",
    externalMarkdown: "# 外部",
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe("# 原稿");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("checkbox", { name: "自动保存已有文件" }).check();
  await page.getByRole("combobox", { name: "自动保存延迟" }).selectOption("2");
  await page.getByText("设置", { exact: true }).click();
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText("追加");
  const banner = page.getByRole("region", { name: "外部修改提示" });
  await expect(banner).toBeVisible({ timeout: 7000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.insertText("继续");
  await page.waitForTimeout(2500);
  expect(
    (await readNativeMockState(page)).commands.filter(
      (command) => command === "save_document",
    ),
  ).toHaveLength(1);
  await expect.poll(() => readEditorSource(editor)).toBe("# 原稿追加继续");
  await banner.getByRole("button", { name: "查看并处理" }).click();
  await expect(
    page.getByRole("dialog", { name: "处理外部修改" }),
  ).toBeVisible();
});

test("document workflow disabling session restore clears metadata and keeps recovery separate", async ({
  page,
}) => {
  await installNativeAdapterMock(page, {
    startupMarkdown: "# 原稿",
    startupOnlyOnce: true,
    restoreSavedSession: true,
  });
  await page.goto("/");
  await expect
    .poll(
      async () =>
        (await readNativeMockState(page)).applicationSession?.documents.length,
    )
    .toBe(1);
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("checkbox", { name: "启动时恢复上次会话" }).uncheck();
  await expect
    .poll(async () => (await readNativeMockState(page)).applicationSession)
    .toBeNull();
  await page.reload();
  await expect(
    page.getByRole("tab", { name: "启动.md", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
  ).toBeVisible();
});

test("document workflow recovery snapshots advance during continuous typing", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  await clickFileAction(page, "新建");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.focus();
  await page.keyboard.insertText("初始内容");
  await expect
    .poll(async () => (await readNativeMockState(page)).recovery)
    .not.toBeNull();
  // Keep editing faster than the sampling interval for longer than two ticks.
  for (let index = 0; index < 15; index += 1) {
    await page.keyboard.insertText("追加");
    await page.waitForTimeout(200);
  }
  const bytes = (await readNativeMockState(page)).recovery!;
  const snapshot = parseRecoverySnapshot(Uint8Array.from(bytes));
  expect(snapshot.documents[0]!.text).toContain("初始内容追加");
  await expect
    .poll(async () => {
      const latest = (await readNativeMockState(page)).recovery!;
      return parseRecoverySnapshot(Uint8Array.from(latest)).documents[0]!.text;
    })
    .toBe(`初始内容${"追加".repeat(15)}`);
});

for (const restored of [false, true]) {
  test(`document workflow save-as permits reopening the original (${restored ? "restored" : "opened"} tab)`, async ({
    page,
  }) => {
    await installNativeAdapterMock(page, {
      startupMarkdown: "原稿",
      startupOnlyOnce: true,
      restoreSavedSession: true,
      saveAsPath: "C:\\验收\\副本.md",
    });
    await page.goto("/");
    await expect(
      page.getByRole("tab", { name: "启动.md", exact: true }),
    ).toBeVisible();
    if (restored) {
      await expect
        .poll(
          async () =>
            (await readNativeMockState(page)).applicationSession?.documents
              .length,
        )
        .toBe(1);
      await page.reload();
      await expect(
        page.getByRole("tab", { name: "启动.md", exact: true }),
      ).toBeVisible();
    }
    await clickFileAction(page, "另存为");
    await expect(
      page.getByRole("tab", { name: "副本.md", exact: true }),
    ).toBeVisible();
    await page.evaluate(() => {
      (
        window as typeof window & {
          __MDEDITOR_E2E_EMIT_EXTERNAL__: (
            name: string,
            source: string,
          ) => void;
        }
      ).__MDEDITOR_E2E_EMIT_EXTERNAL__("启动.md", "重新打开的原稿");
    });
    const original = page.getByRole("tab", { name: "启动.md", exact: true });
    await expect(original).toHaveAttribute("aria-selected", "true");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect.poll(() => readEditorSource(editor)).toBe("重新打开的原稿");
    await page.getByRole("tab", { name: "副本.md", exact: true }).click();
    await expect.poll(() => readEditorSource(editor)).toBe("原稿");
    await page.evaluate(() => {
      (
        window as typeof window & {
          __MDEDITOR_E2E_EMIT_EXTERNAL__: (
            name: string,
            source: string,
          ) => void;
        }
      ).__MDEDITOR_E2E_EMIT_EXTERNAL__("启动.md", "不会替换已打开的内容");
    });
    await expect(original).toHaveCount(1);
    await expect(original).toHaveAttribute("aria-selected", "true");
    await expect.poll(() => readEditorSource(editor)).toBe("重新打开的原稿");
  });
}

test("document workflow corrupt session permits editing and explicit clearing", async ({
  page,
}) => {
  await installNativeAdapterMock(page, { failSessionRestore: true });
  await page.goto("/");
  await expect(page.locator(".document-notice")).toContainText(
    "恢复上次会话失败",
  );
  await clickFileAction(page, "新建");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await page.keyboard.insertText("可继续写作");
  await expect.poll(() => readEditorSource(editor)).toBe("可继续写作");
  await page.getByText("设置", { exact: true }).click();
  await page.getByRole("tab", { name: "编辑" }).click();
  await page.getByRole("checkbox", { name: "启动时恢复上次会话" }).uncheck();
  await expect
    .poll(async () =>
      (await readNativeMockState(page)).commands.includes(
        "save_application_session",
      ),
    )
    .toBe(true);
  await page.getByRole("checkbox", { name: "启动时恢复上次会话" }).check();
  await expect
    .poll(async () => (await readNativeMockState(page)).applicationSession)
    .not.toBeNull();
});

test("document workflow recovery drafts remain separate from resumed disk documents", async ({
  page,
}) => {
  const path = "C:\\验收\\恢复原文件.md";
  const recovered = recordEdit(
    { ...createUntitledSession(path), path, diskFingerprint: "old" },
    "# 未保存恢复正文",
  );
  const recovery = createWorkspaceRecoverySnapshot(
    [{ text: "# 未保存恢复正文", session: recovered }],
    path,
  );
  await installNativeAdapterMock(page, {
    initialRecovery: [...serializeRecoverySnapshot(recovery)],
    initialApplicationSession: {
      version: 1,
      workspaceRoot: null,
      activePath: path,
      editorMode: "source",
      viewLayout: "single",
      documents: [
        {
          path,
          position: { anchor: 0, head: 0, scrollLine: 1, scrollFraction: 0 },
        },
      ],
    },
  });
  await page.goto("/");
  await expect(
    page.getByRole("tab", { name: "恢复原文件.md", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: /未命名/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await expect.poll(() => readEditorSource(editor)).toBe("# 未保存恢复正文");
  await page.getByRole("tab", { name: "恢复原文件.md", exact: true }).click();
  await expect.poll(() => readEditorSource(editor)).toBe("# 已保存文件");
});

for (const mode of ["混合", "双栏"] as const) {
  test(`code copy preserves content and source in ${mode} preview`, async ({
    page,
  }, testInfo) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: (text: string) => {
            sessionStorage.setItem("copied-code", text);
            return Promise.resolve();
          },
        },
      });
    });
    await page.goto("/");
    const source =
      '# 复制代码\n\n正文 `` `<b>& 中文` ``。\n\n```js\n\tconst name = "中文";  \n\nconsole.log("<b>&");\n```\n\n    first line\n      second line\n\n| 名称 | 示例 |\n| --- | --- |\n| 命令 | `npm test` |\n\n结束';
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await seedEditorSource(page, editor, source);
    await editor.press("ControlOrMeta+Home");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const surface =
      mode === "双栏"
        ? page.frameLocator('iframe[title="Markdown 实时预览"]')
        : page;
    const blocks = surface.getByRole("button", {
      name: "复制代码块",
      exact: true,
    });
    await expect(blocks).toHaveCount(2);
    await blocks.first().click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("copied-code")))
      .toBe('\tconst name = "中文";  \n\nconsole.log("<b>&");');
    await expect(
      surface.getByRole("button", { name: "复制代码块：已复制", exact: true }),
    ).toHaveCount(1);
    await blocks.last().click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("copied-code")))
      .toBe("first line\n  second line");
    const inline = surface.getByRole("button", {
      name: "复制行内代码",
      exact: true,
    });
    await expect(inline).toHaveCount(2);
    await inline.first().focus();
    await inline.first().press("Enter");
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("copied-code")))
      .toBe("`<b>& 中文`");
    await inline.last().click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("copied-code")))
      .toBe("npm test");
    await expect.poll(() => readEditorSource(editor)).toBe(source);
    await page.screenshot({ path: testInfo.outputPath("code-copy.png") });
    await editor.focus();
    await editor.press("ControlOrMeta+End");
    await page.keyboard.insertText("!");
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(source);
  });

  test(`code copy reports failure and retries in ${mode} preview`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: (text: string) => {
            if (sessionStorage.getItem("clipboard-ready") !== "yes")
              return Promise.reject(new Error("denied"));
            sessionStorage.setItem("copied-code", text);
            return Promise.resolve();
          },
        },
      });
    });
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await seedEditorSource(page, editor, "# 示例\n\n`first`");
    await editor.press("ControlOrMeta+Home");
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const surface =
      mode === "双栏"
        ? page.frameLocator('iframe[title="Markdown 实时预览"]')
        : page;
    await surface
      .getByRole("button", { name: "复制行内代码", exact: true })
      .click();
    const failed = surface.getByRole("button", {
      name: "复制行内代码：复制失败，请重试",
      exact: true,
    });
    await expect(failed).toBeVisible();
    await page.evaluate(() => sessionStorage.setItem("clipboard-ready", "yes"));
    await failed.click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("copied-code")))
      .toBe("first");
    await seedEditorSource(page, editor, "# 示例\n\n`新内容中`");
    await editor.press("ControlOrMeta+Home");
    if (mode === "双栏") await surface.locator("p code").waitFor();
    if (mode === "双栏")
      await expect(surface.locator("p code")).toHaveText("新内容中");
    await surface
      .getByRole("button", { name: "复制行内代码", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("copied-code")))
      .toBe("新内容中");
    await expect
      .poll(() => readEditorSource(editor))
      .toBe("# 示例\n\n`新内容中`");
  });
}

test("code copy disposes pending feedback after equivalent widgets are reused", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let finish: (() => void) | undefined;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      },
    });
    window.addEventListener("finish-code-copy", () => finish?.());
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await seedEditorSource(page, editor, "# 标题\n\n正文 `中文代码`");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  const copy = page.getByRole("button", { name: "复制行内代码", exact: true });
  const original = await copy.elementHandle();
  if (original === null) throw new Error("Copy button is missing");
  // Selection updates replace decoration objects while retaining equivalent DOM.
  await editor.focus();
  await editor.press("ControlOrMeta+Home");
  await expect
    .poll(() => original.evaluate((button) => button.isConnected))
    .toBe(true);
  await copy.click();
  await expect(copy).toBeDisabled();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(copy).toHaveCount(0);
  await page.evaluate(async () => {
    window.dispatchEvent(new Event("finish-code-copy"));
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  });
  expect(await original.evaluate((button) => button.textContent)).toBe("⧉");
  await expect
    .poll(() => readEditorSource(editor))
    .toBe("# 标题\n\n正文 `中文代码`");
});

test("preview code metadata stays trusted and copy controls stay out of exports", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const source =
    '# 导出\n\n`<b>& 中文`\n\n```js\nhello\n```\n\n<code data-md-code-text="forged">safe</code>\n\n```math\nx^2\n```';
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await seedEditorSource(page, editor, source);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(
    preview.getByRole("button", { name: "复制代码块", exact: true }),
  ).toHaveCount(1);
  await expect(
    preview.getByRole("button", { name: "复制行内代码", exact: true }),
  ).toHaveCount(2);
  await expect(preview.locator('[data-md-code-text="forged"]')).toHaveCount(0);
  await expect(
    preview.locator("code[data-md-code-text]").first(),
  ).toHaveAttribute("data-md-code-text", "<b>& 中文");
  await expect(
    preview.locator("pre > code[data-md-code-text]"),
  ).toHaveAttribute("data-md-code-text", "hello");
  await page.locator("details.export-menu > summary").click();
  await page
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  await expect
    .poll(async () => (await readNativeMockState(page)).exportedHtml)
    .not.toBeNull();
  const html = new TextDecoder().decode(
    new Uint8Array((await readNativeMockState(page)).exportedHtml!),
  );
  expect(html).not.toMatch(/md-code-copy|data-md-code-text|<button/iu);
  await expect.poll(() => readEditorSource(editor)).toBe(source);
});

test("preview source map sanitizes hostile HTML and keeps exports free of mapping metadata", async ({
  page,
}) => {
  await installNativeAdapterMock(page);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await seedEditorSource(
    page,
    editor,
    '# 中文\n\n<div data-md-source-line="999" onclick="alert(1)">原始 HTML</div>\n\n<script>parent.document.body.dataset.compromised="yes"</script>\n\n正文[^a]\n\n[^a]: 注释',
  );
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
  await expect(
    preview.getByRole("heading", { name: "中文", exact: true }),
  ).toBeVisible();
  await expect(
    preview.locator("[onclick], [data-md-source-line='999']"),
  ).toHaveCount(0);
  await expect(preview.locator("body script")).toHaveCount(0);
  await expect(preview.locator(".md-footnotes")).toContainText("注释");
  expect(
    await page.locator("body").getAttribute("data-compromised"),
  ).toBeNull();
  await page.locator("details.export-menu > summary").click();
  await page
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  await expect
    .poll(async () => (await readNativeMockState(page)).exportedHtml)
    .not.toBeNull();
  const html = new TextDecoder().decode(
    new Uint8Array((await readNativeMockState(page)).exportedHtml!),
  );
  expect(html).not.toMatch(/data-md-source|md-preview-block|onclick|<script/iu);
});

test("M6 benchmark stays structurally and visually aligned across output surfaces", async ({
  page,
}, testInfo) => {
  const source = await readFile(
    new URL("../fixtures/m6-output-benchmark.md", import.meta.url),
    "utf8",
  );
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await seedEditorSource(page, editor, source);
  await editor.press("ControlOrMeta+End");
  await page.getByRole("radio", { name: "混合" }).click();

  await expect(
    page.locator('[data-md-extension-preview="front-matter"]'),
  ).toBeVisible();
  await expect(page.locator('[data-md-extension-preview="toc"]')).toContainText(
    "Delivery matrix",
  );
  await expect(
    page.locator('[data-md-extension-preview="alert"]'),
  ).toContainText("One canonical source powers every surface.");
  await expect(
    page.locator(
      '[data-md-complex-widget="katex"][data-md-render-state="ready"]',
    ),
  ).toHaveCount(2);
  await expect(
    page.locator(
      '[data-md-complex-widget="mermaid"][data-md-render-state="ready"]',
    ),
  ).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('[data-md-table-preview="true"]')).toHaveCount(1);
  await expect(page.locator('[data-md-task-checkbox="true"]')).toHaveCount(2);
  await expect(
    page.locator('[data-md-extension-preview="footnote-definition"]'),
  ).toContainText("byte-for-byte unchanged");
  await expect.poll(() => readEditorSource(editor)).toBe(source);

  await page.locator(".cm-scroller").evaluate((element) => {
    element.scrollTop = 0;
  });
  if (process.platform === "win32") {
    const editorPng = await page.locator(".editor-host").screenshot({
      animations: "disabled",
      caret: "hide",
      scale: "css",
    });
    expect(await normalizeSnapshotHeight(page, editorPng, 755)).toMatchSnapshot(
      "m6-benchmark-editor.png",
      { maxDiffPixelRatio: 0.02 },
    );
  }

  await page.getByText("导出", { exact: true }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出带样式 HTML" }).click();
  const download = await downloadPromise;
  const downloadPath = await download.path();
  if (downloadPath === null) throw new Error("HTML download has no local path");
  const html = await readFile(downloadPath, "utf8");

  const outputPage = await page.context().newPage();
  await outputPage.setViewportSize({ width: 1200, height: 900 });
  await outputPage.setContent(html, { waitUntil: "load" });
  await expect(outputPage).toHaveTitle("M6 Output Benchmark");
  await expect(outputPage.locator('meta[name="author"]')).toHaveAttribute(
    "content",
    "MDEditor",
  );
  await expect(
    outputPage.locator(".md-front-matter, .md-document-cover"),
  ).toHaveCount(0);
  await expect(outputPage.locator(".md-diagram-image")).toHaveCount(1);
  await expect(outputPage.locator(".md-diagram-image")).toHaveAttribute(
    "src",
    /^data:image\/svg\+xml;base64,/u,
  );
  await expect(outputPage.locator(".md-math math")).toHaveCount(2);
  await expect(outputPage.locator(".md-math > code")).toHaveCount(0);

  const expectedStructure = {
    alerts: 1,
    checkedTasks: 2,
    diagrams: 1,
    footnotes: 1,
    headings: ["Output Benchmark", "Delivery matrix"],
    math: 2,
    tableRows: 4,
    tocLinks: 2,
  };
  const readOutputStructure = () =>
    outputPage.locator("body").evaluate((body) => ({
      alerts: body.querySelectorAll(".md-alert").length,
      checkedTasks: body.querySelectorAll('input[type="checkbox"]:checked')
        .length,
      diagrams: body.querySelectorAll(".md-diagram-image").length,
      footnotes: body.querySelectorAll(".md-footnotes").length,
      headings: [...body.querySelectorAll("h1, h2")].map(
        (heading) => heading.textContent?.trim() ?? "",
      ),
      math: body.querySelectorAll(".md-math").length,
      tableRows: body.querySelectorAll("table tr").length,
      tocLinks: body.querySelectorAll(".md-toc a").length,
    }));

  expect(await readOutputStructure()).toEqual(expectedStructure);
  if (process.platform === "win32") {
    const styledPng = await outputPage.locator("body").screenshot({
      animations: "disabled",
      caret: "hide",
      scale: "css",
    });
    await writeFile(testInfo.outputPath("benchmark-styled.png"), styledPng);
    expect(
      await normalizeSnapshotHeight(outputPage, styledPng, 1312),
    ).toMatchSnapshot("m6-benchmark-metadata-styled-html.png", {
      maxDiffPixelRatio: 0.02,
    });
  }

  await outputPage.emulateMedia({ media: "print" });
  expect(await readOutputStructure()).toEqual(expectedStructure);
  expect(
    await outputPage.locator("body").evaluate((body) => ({
      background: getComputedStyle(body).backgroundColor,
      color: getComputedStyle(body).color,
      maxWidth: getComputedStyle(body).maxWidth,
      padding: getComputedStyle(body).padding,
    })),
  ).toEqual({
    background: "rgb(255, 255, 255)",
    color: "rgb(17, 17, 17)",
    maxWidth: "none",
    padding: "0px",
  });
  if (process.platform === "win32") {
    const printPng = await outputPage.locator("body").screenshot({
      animations: "disabled",
      caret: "hide",
      scale: "css",
    });
    await writeFile(testInfo.outputPath("benchmark-print.png"), printPng);
    expect(
      await normalizeSnapshotHeight(outputPage, printPng, 1255),
    ).toMatchSnapshot("m6-benchmark-metadata-print-media.png", {
      maxDiffPixelRatio: 0.02,
    });
  }

  await expect.poll(() => readEditorSource(editor)).toBe(source);
  await outputPage.close();
});

for (const imeState of [
  { name: "composing", isComposing: true, keyCode: 0 },
  { name: "boundary229", isComposing: false, keyCode: 229 },
])
  for (const key of ["Enter", "ArrowDown", "ArrowUp", "Escape"])
    test(`IME UI: quick open ${key} ${imeState.name} defers navigation until ordinary Enter`, async ({
      page,
    }) => {
      const source = "# 中文文件\n\n后文";
      await installNativeAdapterMock(page, { workspaceMarkdown: source });
      await page.goto("/");
      await clickFileAction(page, "打开文件夹");
      const workspace = page.getByRole("complementary", { name: "工作区文件" });
      await workspace
        .getByRole("button", { name: "快速打开", exact: true })
        .click();
      const input = workspace.getByRole("combobox", {
        name: "模糊查找 Markdown 文件",
      });
      await input.fill("开始");
      await expect(input).toHaveAttribute(
        "aria-activedescendant",
        "workspace-quick-0",
      );
      const event = await input.evaluate(
        (element, state) => {
          const keydown = new KeyboardEvent("keydown", {
            key: state.key,
            bubbles: true,
            cancelable: true,
            isComposing: state.isComposing,
            keyCode: state.keyCode,
          });
          element.dispatchEvent(keydown);
          return {
            prevented: keydown.defaultPrevented,
            isComposing: keydown.isComposing,
            keyCode: keydown.keyCode,
          };
        },
        { key, ...imeState },
      );
      expect(event).toEqual({
        prevented: false,
        isComposing: imeState.isComposing,
        keyCode: imeState.keyCode,
      });
      await expect(input).toBeVisible();
      await expect(input).toBeFocused();
      await expect(input).toHaveValue("开始");
      await expect(input).toHaveAttribute(
        "aria-activedescendant",
        "workspace-quick-0",
      );
      expect(
        (await readNativeMockState(page)).commands.filter(
          (command) => command === "open_workspace_document",
        ),
      ).toHaveLength(0);
      await input.press("Enter");
      await expect(page.getByRole("tab", { name: /开始\.md/ })).toBeVisible();
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      await expect.poll(() => readEditorSource(editor)).toBe(source);
      expect(
        (await readNativeMockState(page)).commands.filter(
          (command) => command === "open_workspace_document",
        ),
      ).toHaveLength(1);
    });

for (const mode of ["源码", "混合"])
  for (const position of ["start", "end"])
    test(`large statistics local edit at ${position} in ${mode} keeps counts and one undo`, async ({
      page,
    }) => {
      const paragraphs = 60_000;
      const source = "中文 alpha 🙂\n".repeat(paragraphs);
      await installNativeAdapterMock(page, { startupMarkdown: source });
      await page.goto("/");
      await expect(
        page.getByRole("tab", { name: "启动.md", exact: true }),
      ).toBeVisible();
      await page.getByRole("radio", { name: mode, exact: true }).click();
      const statistics = page.locator(".document-statistics");
      const expected = (added: number) =>
        `文档统计：${paragraphs * 3 + added} 字，${paragraphs * 10 + added} 字符，${paragraphs + 1} 行，约 ${Math.ceil((paragraphs * 3 + added) / 300)} 分钟`;
      await expect(statistics).toHaveAttribute("aria-label", expected(0));
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      await editor.press(
        position === "start" ? "ControlOrMeta+Home" : "ControlOrMeta+End",
      );
      await page.keyboard.insertText("新");
      await expect(statistics).toHaveAttribute("aria-label", expected(1));
      await editor.press("ControlOrMeta+z");
      await expect(statistics).toHaveAttribute("aria-label", expected(0));
      await editor.press("ControlOrMeta+a");
      const restored = await editor.evaluate((element) => {
        const clipboardData = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData,
          }),
        );
        return clipboardData.getData("text/plain");
      });
      expect(restored).toBe(source);
    });

for (const mode of ["源码", "混合"])
  for (const sample of [
    {
      name: "Han",
      source: "中文".repeat(10_000),
      words: 20_000,
      characters: 20_000,
    },
    {
      name: "NFC",
      source: "e\u0301 ".repeat(10_000) + "尾",
      words: 10_001,
      characters: 20_001,
    },
  ])
    test(`long line statistics ${sample.name} in ${mode} preserves selected counts and one undo`, async ({
      page,
    }) => {
      await installNativeAdapterMock(page, { startupMarkdown: sample.source });
      await page.goto("/");
      await expect(
        page.getByRole("tab", { name: "启动.md", exact: true }),
      ).toBeVisible();
      await page.getByRole("radio", { name: mode, exact: true }).click();
      const statistics = page.locator(".document-statistics");
      const expected = (added: number) =>
        `文档统计：${sample.words + added} 字，${sample.characters + added} 字符，1 行，约 ${Math.ceil((sample.words + added) / 300)} 分钟`;
      await expect(statistics).toHaveAttribute("aria-label", expected(0));
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      await editor.press("ControlOrMeta+Home");
      await page.keyboard.insertText("新");
      await expect(statistics).toHaveAttribute("aria-label", expected(1));
      await editor.press("ControlOrMeta+a");
      await expect(page.locator(".selection-statistics")).toHaveAttribute(
        "aria-label",
        `选区统计：${sample.words + 1} 字，${sample.characters + 1} 字符，1 行`,
      );
      await editor.press("ControlOrMeta+z");
      await expect(statistics).toHaveAttribute("aria-label", expected(0));
      await expect(page.locator(".selection-statistics")).toHaveCount(0);
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor.press("ControlOrMeta+a");
      const restored = await editor.evaluate((element) => {
        const clipboardData = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData,
          }),
        );
        return clipboardData.getData("text/plain");
      });
      expect(restored).toBe(sample.source);
    });

test.describe("table column alignment", () => {
  function sample(prefix = "") {
    const continuation = prefix.replace("- ", "  ");
    return (
      "前文\n\n" +
      [
        "| 名称  | 数量 | 说明 |",
        "| :-----\t| ---: | --- |",
        "| 中文🙂  | 12 | 未改文字 |",
        "| 尾行 |",
      ]
        .map((row, index) => (index === 0 ? prefix : continuation) + row)
        .join("\n") +
      "\n\n后文"
    );
  }
  async function open(page: Page, source: string) {
    await page.goto("/");
    await clickFileAction(page, "新建");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await seedEditorSource(page, editor, source);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const table = page.locator('[data-md-table-preview="true"]');
    await expect(table).toBeVisible();
    return {
      editor,
      table,
      group: table.getByRole("group", { name: "当前列对齐", exact: true }),
      input: table.locator("textarea"),
    };
  }
  for (const prefix of ["", "> ", "- ", "> - "]) {
    test(`one click preserves source and backward selection in ${({ "": "root", "> ": "quote", "- ": "list", "> - ": "quote-list" } as Record<string, string>)[prefix]}`, async ({
      page,
    }) => {
      const original = sample(prefix);
      const { editor, table, group, input } = await open(page, original);
      await expect(group.getByRole("button")).toHaveCount(4);
      await expect(
        group.getByRole("button", { name: "当前列居中对齐" }),
      ).toBeDisabled();
      await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
      await expect(
        group.getByRole("button", { name: "当前列左对齐" }),
      ).toHaveAttribute("aria-pressed", "true");
      await input.press("Home");
      await input.press("ArrowRight");
      await input.press("ArrowRight");
      await input.press("Shift+ArrowLeft");
      const selection = await input.evaluate((element) => {
        const input = element as HTMLTextAreaElement;
        return [
          input.selectionStart,
          input.selectionEnd,
          input.selectionDirection,
        ];
      });
      const right = group.getByRole("button", { name: "当前列右对齐" });
      await right.click();
      const changed = original.replace(":-----", "-----:");
      // A nested widget begins at the first pipe, after the outer prefix.
      // Check its exact body in place without disturbing the cell selection;
      // the complete document, including that prefix, is checked below.
      const body = (source: string) =>
        source.slice(source.indexOf("|"), source.indexOf("\n\n后文"));
      await expect(table).toHaveAttribute(
        "data-md-source-block",
        body(changed),
      );
      await expect(right).toHaveAttribute("aria-pressed", "true");
      await expect(input).toBeFocused();
      expect(
        await input.evaluate((element) => {
          const input = element as HTMLTextAreaElement;
          return [
            input.selectionStart,
            input.selectionEnd,
            input.selectionDirection,
          ];
        }),
      ).toEqual(selection);
      await expect(
        table.getByRole("columnheader", { name: "数量", exact: true }),
      ).toHaveAttribute("align", "right");
      await right.click();
      await input.press("ControlOrMeta+z");
      await expect(table).toHaveAttribute(
        "data-md-source-block",
        body(original),
      );
      await expect(
        group.getByRole("button", { name: "当前列左对齐" }),
      ).toHaveAttribute("aria-pressed", "true");
      await input.press(redoShortcut);
      await expect(table).toHaveAttribute(
        "data-md-source-block",
        body(changed),
      );
      await expect(right).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await expect.poll(() => readEditorSource(editor)).toBe(changed);
      await editor.press("ControlOrMeta+z");
      await expect.poll(() => readEditorSource(editor)).toBe(original);
      await editor.press(redoShortcut);
      await expect.poll(() => readEditorSource(editor)).toBe(changed);
    });
  }
  test("keyboard activation returns to the same cell caret and keeps separate undo", async ({
    page,
  }) => {
    const original = sample();
    const { editor, table, group, input } = await open(page, original);
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    await input.press("Home");
    await input.press("ArrowRight");
    const center = group.getByRole("button", { name: "当前列居中对齐" });
    await center.focus();
    await center.press("Space");
    await expect(input).toBeFocused();
    await expect(center).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.insertText("新");
    const aligned = original.replace(":-----", ":-----:");
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(aligned.replace("中文🙂", "中新文🙂"));
    await input.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(aligned);
    await input.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
  });
  test("feedback follows the active column and header without editing source", async ({
    page,
  }) => {
    const original = sample();
    const { editor, table, group, input } = await open(page, original);
    await table
      .getByRole("columnheader", { name: "名称", exact: true })
      .click();
    await expect(
      group.getByRole("button", { name: "当前列左对齐" }),
    ).toHaveAttribute("aria-pressed", "true");
    await input.press("Tab");
    await expect(
      group.getByRole("button", { name: "当前列右对齐" }),
    ).toHaveAttribute("aria-pressed", "true");
    await input.press("Tab");
    await expect(
      group.getByRole("button", { name: "当前列默认对齐" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(group.locator('[aria-pressed="true"]')).toHaveCount(1);
    await expect.poll(() => readEditorSource(editor)).toBe(original);
  });
  test("source toolbar alignment keeps authored spacing and insertion point", async ({
    page,
  }) => {
    const original = sample("> - ");
    const { editor } = await open(page, original);
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor.press("ControlOrMeta+Home");
    for (let i = 0; i < original.indexOf("中文🙂") + 1; i++)
      await editor.press("ArrowRight");
    const toolbar = page.getByRole("toolbar", {
      name: "Markdown 格式与插入工具",
    });
    await toolbar.locator(".format-menu > summary").click();
    await toolbar.locator(".table-tools > summary").click();
    await toolbar
      .getByRole("button", { name: "居中对齐", exact: true })
      .click();
    const aligned = original.replace(":-----", ":-----:");
    await expect.poll(() => readEditorSource(editor)).toBe(aligned);
    await page.keyboard.insertText("新");
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(aligned.replace("中文🙂", "中新文🙂"));
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(aligned);
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
  });
  test("read-only table controls cannot change the document", async ({
    page,
  }) => {
    await installNativeAdapterMock(page, {
      startupMarkdown: sample() + "\r只读",
    });
    await page.goto("/");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect(editor).toHaveAttribute("contenteditable", "false");
    const original = await readEditorSource(editor);
    const group = page.getByRole("group", { name: "当前列对齐", exact: true });
    await expect(group.getByRole("button")).toHaveCount(4);
    for (const button of await group.getByRole("button").all()) {
      await expect(button).toBeDisabled();
      await button.dispatchEvent("click");
    }
    await expect.poll(() => readEditorSource(editor)).toBe(original);
  });
  test("controls wrap within a narrow viewport and have accessible names", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    const original = sample();
    const { editor, table, group } = await open(page, original);
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    await expect(group).toBeVisible();
    const geometry = await table
      .locator(".cm-md-table-tools")
      .evaluate((element) => ({
        width: element.clientWidth,
        content: element.scrollWidth,
      }));
    expect(geometry.content).toBeLessThanOrEqual(geometry.width + 1);
    await group.getByRole("button", { name: "当前列居中对齐" }).click();
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(original.replace(":-----", ":-----:"));
    const accessibility = await new AxeBuilder({ page })
      .include(".cm-md-table-preview")
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });
  test("button events during composition do not run a table transaction", async ({
    page,
  }) => {
    const original = sample();
    const { editor, table, group, input } = await open(page, original);
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    await input.dispatchEvent("compositionstart", { data: "" });
    const center = group.getByRole("button", { name: "当前列居中对齐" });
    await center.dispatchEvent("click");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await input.dispatchEvent("compositionend", { data: "" });
    await center.click();
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(original.replace(":-----", ":-----:"));
  });
  test("Tab-padded delimiters remain tables in reading and HTML export", async ({
    page,
  }) => {
    const original = sample();
    await installNativeAdapterMock(page, { startupMarkdown: original });
    await page.goto("/");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const table = page.locator('[data-md-table-preview="true"]');
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    await table.getByRole("button", { name: "当前列居中对齐" }).click();
    const changed = original.replace(":-----", ":-----:");
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
    await expect(
      preview.getByRole("columnheader", { name: "名称", exact: true }),
    ).toHaveAttribute("align", "center");
    await expect(
      preview.getByRole("cell", { name: "中文🙂", exact: true }),
    ).toBeVisible();
    await page.locator("details.export-menu > summary").click();
    await page
      .getByRole("button", { name: "导出带样式 HTML", exact: true })
      .click();
    await expect
      .poll(async () => (await readNativeMockState(page)).exportedHtml)
      .not.toBeNull();
    const html = new TextDecoder().decode(
      new Uint8Array((await readNativeMockState(page)).exportedHtml!),
    );
    expect(html).toContain("<table>");
    expect(html).toContain('align="center"');
    expect(html).toContain("中文🙂");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect.poll(() => readEditorSource(editor)).toBe(changed);
  });
});

test.describe("table resizing", () => {
  function sample(prefix = "") {
    return (
      "前文\n\n" +
      [
        "| 名称  | 数量 | 说明 |",
        "| :-----\t| ---: | --- |",
        "| 中文🙂  | 12 | 保留 |",
        "| 尾行 | 20 | 删除内容 |",
      ]
        .map(
          (line, index) =>
            (index === 0 ? prefix : prefix.replace("- ", "  ")) + line,
        )
        .join("\n") +
      "\n\n后文"
    );
  }
  async function sourceMode(page: Page) {
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(page.locator(".cm-editor.cm-md-hybrid")).toHaveCount(0);
  }
  async function open(page: Page, source = sample()) {
    await page.goto("/");
    await clickFileAction(page, "新建");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await seedEditorSource(page, editor, source);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const table = page.locator('[data-md-table-preview="true"]');
    await expect(table).toBeVisible();
    return {
      editor,
      table,
      input: table.locator("textarea"),
      dialog: page.getByRole("dialog", { name: "调整表格尺寸" }),
    };
  }
  async function resize(table: Locator) {
    await table.getByRole("button", { name: "调整表格行列尺寸" }).click();
  }
  async function dimensions(dialog: Locator, columns: string, rows: string) {
    await dialog
      .getByRole("spinbutton", { name: "调整表格列数" })
      .fill(columns);
    await dialog
      .getByRole("spinbutton", { name: "调整表格数据行数" })
      .fill(rows);
  }
  async function revision(page: Page) {
    return (await page.getByLabel("文档状态").innerText()).match(
      /修订\s*\d+/,
    )?.[0];
  }
  async function palette(page: Page) {
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page.getByRole("combobox", { name: "搜索命令" }).fill("表格大小");
    return page.getByRole("option", { name: "表格：调整行列尺寸" });
  }
  for (const [name, prefix] of [
    ["root", ""],
    ["quote", "> "],
    ["list", "- "],
    ["quote-list", "> - "],
  ]) {
    test(`expands and shrinks ${name} with exact source and one-step history`, async ({
      page,
    }) => {
      const original = sample(prefix),
        { editor, table, input, dialog } = await open(page, original);
      await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
      await input.press("Home");
      await input.press("ArrowRight");
      await input.press("ArrowRight");
      await input.press("Shift+ArrowLeft");
      const selection = await input.evaluate((e) => {
        const t = e as HTMLTextAreaElement;
        return [t.selectionStart, t.selectionEnd, t.selectionDirection];
      });
      await resize(table);
      await expect(
        dialog.getByRole("spinbutton", { name: "调整表格列数" }),
      ).toHaveValue("3");
      await dimensions(dialog, "4", "3");
      await dialog
        .getByRole("button", { name: "调整表格", exact: true })
        .click();
      await expect(dialog).not.toBeVisible();
      await expect(input).toBeFocused();
      expect(
        await input.evaluate((e) => {
          const t = e as HTMLTextAreaElement;
          return [t.selectionStart, t.selectionEnd, t.selectionDirection];
        }),
      ).toEqual(selection);
      const expanded = original
        .replace("| 名称  | 数量 | 说明 |", "| 名称  | 数量 | 说明 |  |")
        .replace("| :-----\t| ---: | --- |", "| :-----\t| ---: | --- | --- |")
        .replace(
          "\n\n后文",
          `\n${prefix.replace("- ", "  ")}|  |  |  |  |\n\n后文`,
        );
      await sourceMode(page);
      await expect.poll(() => readEditorSource(editor)).toBe(expanded);
      await editor.press("ControlOrMeta+z");
      await expect.poll(() => readEditorSource(editor)).toBe(original);
      await editor.press(redoShortcut);
      await expect.poll(() => readEditorSource(editor)).toBe(expanded);
      await editor.press("ControlOrMeta+z");
      await editor.press("ControlOrMeta+Home");
      await page.getByRole("radio", { name: "混合", exact: true }).click();
      await table.getByRole("cell", { name: "删除内容", exact: true }).click();
      await resize(table);
      await dimensions(dialog, "2", "1");
      await expect(dialog.getByRole("status")).toContainText(
        "5 个单元格有内容",
      );
      await dialog.getByRole("button", { name: "调整并移除内容" }).click();
      await expect(input).toHaveValue("12");
      await expect(input).toBeFocused();
      const shrunk =
        original.slice(0, original.indexOf("| 名称")) +
        ["| 名称  | 数量 |", "| :-----\t| ---: |", "| 中文🙂  | 12 |"]
          .map(
            (row, index) =>
              (index === 0 ? "" : prefix.replace("- ", "  ")) + row,
          )
          .join("\n") +
        "\n\n后文";
      await sourceMode(page);
      await expect.poll(() => readEditorSource(editor)).toBe(shrunk);
      await editor.press("ControlOrMeta+z");
      await expect.poll(() => readEditorSource(editor)).toBe(original);
    });
  }
  test("cancel restores the backward cell selection without a revision", async ({
    page,
  }) => {
    const { table, input, dialog } = await open(page);
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    await input.press("Home");
    await input.press("ArrowRight");
    await input.press("ArrowRight");
    await input.press("Shift+ArrowLeft");
    const before = await revision(page);
    await resize(table);
    await dimensions(dialog, "1", "0");
    await dialog.press("Escape");
    await expect(input).toBeFocused();
    expect(
      await input.evaluate((e) => {
        const t = e as HTMLTextAreaElement;
        return [t.selectionStart, t.selectionEnd, t.selectionDirection];
      }),
    ).toEqual([1, 2, "backward"]);
    expect(await revision(page)).toBe(before);
  });
  test("source toolbar preserves insertion point and separates later typing history", async ({
    page,
  }) => {
    const original = sample(),
      { editor, dialog } = await open(page);
    await sourceMode(page);
    await editor.press("ControlOrMeta+Home");
    for (let i = 0; i < original.indexOf("中文🙂") + 1; i++)
      await editor.press("ArrowRight");
    const toolbar = page.getByRole("toolbar", {
      name: "Markdown 格式与插入工具",
    });
    await toolbar.locator(".format-menu > summary").click();
    await toolbar.locator(".table-tools > summary").click();
    await toolbar.locator(".table-tools > summary").press("ArrowUp");
    await expect(
      toolbar.getByRole("button", { name: "调整行列尺寸…" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await dimensions(dialog, "4", "2");
    await dialog.getByRole("button", { name: "调整表格", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(editor).toBeFocused();
    const expanded = await readEditorSource(editor);
    expect(expanded).not.toBe(original);
    await page.keyboard.insertText("新");
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(expanded.replace("中文🙂", "中新文🙂"));
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(expanded);
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
  });
  test("command search opens current dimensions and unchanged apply adds no revision", async ({
    page,
  }) => {
    const { table, dialog } = await open(page);
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    const before = await revision(page);
    await (await palette(page)).click();
    await expect(
      dialog.getByRole("spinbutton", { name: "调整表格数据行数" }),
    ).toHaveValue("2");
    await dialog.getByRole("button", { name: "调整表格", exact: true }).click();
    expect(await revision(page)).toBe(before);
  });
  test("command and toolbar require a current table", async ({ page }) => {
    const { editor } = await open(page);
    await sourceMode(page);
    await editor.press("ControlOrMeta+Home");
    await expect(await palette(page)).toBeDisabled();
    await page.getByRole("button", { name: "关闭命令面板" }).click();
    await expect(
      page.getByRole("dialog", { name: "命令面板" }),
    ).not.toBeVisible();
    const toolbar = page.getByRole("toolbar", {
      name: "Markdown 格式与插入工具",
    });
    await toolbar.locator(".format-menu > summary").click();
    await expect(toolbar.locator(".table-tools > summary")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
  test("read-only controls reject resizing", async ({ page }) => {
    await installNativeAdapterMock(page, {
      startupMarkdown: sample() + "\r只读",
    });
    await page.goto("/");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
      original = await readEditorSource(editor),
      button = page.getByRole("button", { name: "调整表格行列尺寸" });
    await expect(button).toBeDisabled();
    await button.dispatchEvent("click");
    await expect(
      page.getByRole("dialog", { name: "调整表格尺寸" }),
    ).not.toBeVisible();
    await expect.poll(() => readEditorSource(editor)).toBe(original);
  });
  for (const [name, columns, rows, invalid] of [
    ["zero columns", "0", "2", "调整表格列数"],
    ["too many columns", "201", "2", "调整表格列数"],
    ["negative rows", "3", "-1", "调整表格数据行数"],
    ["fractional rows", "3", "1.5", "调整表格数据行数"],
    ["empty columns", "", "2", "调整表格列数"],
    ["empty rows", "3", "", "调整表格数据行数"],
  ]) {
    test(`validates ${name} without mutating source`, async ({ page }) => {
      const { editor, table, dialog } = await open(page);
      await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
      await resize(table);
      await dimensions(dialog, columns!, rows!);
      await dialog
        .getByRole("button", { name: "调整表格", exact: true })
        .click();
      await expect(dialog.getByRole("alert")).toContainText("请输入");
      await expect(
        dialog.getByRole("spinbutton", { name: invalid }),
      ).toBeFocused();
      await expect(
        dialog.getByRole("spinbutton", { name: invalid }),
      ).toHaveAttribute("aria-invalid", "true");
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      await sourceMode(page);
      await expect.poll(() => readEditorSource(editor)).toBe(sample());
    });
  }
  test("large dimensions keep the preview bounded", async ({ page }) => {
    const { table, dialog } = await open(page);
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    await resize(table);
    await dimensions(dialog, "200", "2000");
    await expect(dialog.locator("th")).toHaveCount(6);
    await expect(dialog.locator("td")).toHaveCount(24);
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
  });
  test("cancel restores a rectangle and its keyboard focus", async ({
    page,
  }) => {
    const { table, dialog } = await open(page);
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    await table
      .getByRole("cell", { name: "20", exact: true })
      .click({ modifiers: ["Shift"] });
    await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
    const before = await revision(page);
    await resize(table);
    await dimensions(dialog, "1", "0");
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await expect(table.locator('[data-selected="true"]')).toHaveCount(4);
    await expect(table).toBeFocused();
    expect(await revision(page)).toBe(before);
  });
  test("a changed document rejects the stale dialog", async ({ page }) => {
    const { editor, dialog } = await open(page);
    await sourceMode(page);
    await editor.press("ControlOrMeta+Home");
    for (let i = 0; i < sample().indexOf("中文🙂"); i++)
      await editor.press("ArrowRight");
    await (await palette(page)).click();
    await dimensions(dialog, "4", "2");
    // Simulate an independent document update while the native modal owns focus.
    await editor.evaluate((element) => {
      const data = new DataTransfer();
      data.setData("text/plain", "外部更新");
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    });
    const changed = await readEditorSource(editor);
    expect(changed).toContain("外部更新");
    await dialog.getByRole("button", { name: "调整表格", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("文档已变化");
    await expect.poll(() => readEditorSource(editor)).toBe(changed);
  });
  test("preview boundary actions are disabled at the header and last column", async ({
    page,
  }) => {
    const { table } = await open(page);
    await table
      .getByRole("columnheader", { name: "名称", exact: true })
      .click();
    const actions = table.locator("select");
    for (const value of [
      "deleteRow",
      "moveRowUp",
      "moveRowDown",
      "moveColumnLeft",
    ])
      await expect(actions.locator(`option[value="${value}"]`)).toBeDisabled();
    await table.getByRole("cell", { name: "删除内容", exact: true }).click();
    for (const value of ["moveRowDown", "moveColumnRight"])
      await expect(actions.locator(`option[value="${value}"]`)).toBeDisabled();
  });
  test("zero data rows retain the header and undo restores all data", async ({
    page,
  }) => {
    const { editor, table, input, dialog } = await open(page);
    await table.getByRole("cell", { name: "删除内容", exact: true }).click();
    await resize(table);
    await dimensions(dialog, "3", "0");
    await expect(dialog.getByRole("status")).toContainText("6 个单元格有内容");
    await dialog.getByRole("button", { name: "调整并移除内容" }).click();
    await expect(input).toHaveValue("说明");
    await expect(table.locator("tbody tr")).toHaveCount(0);
    await sourceMode(page);
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(sample());
  });
  test("composition prevents opening until it completes", async ({ page }) => {
    const { table, input, dialog } = await open(page);
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    await input.dispatchEvent("compositionstart", { data: "" });
    await table
      .getByRole("button", { name: "调整表格行列尺寸" })
      .dispatchEvent("click");
    await expect(dialog).not.toBeVisible();
    await input.dispatchEvent("compositionend", { data: "" });
    await resize(table);
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
  });
  test("implicit empty cell keeps its column after expansion", async ({
    page,
  }) => {
    const original = sample().replace("| 尾行 | 20 | 删除内容 |", "尾行 | 20"),
      { table, input, dialog } = await open(page, original);
    await table.locator("tbody tr").last().locator("td").nth(2).click();
    await expect(input).toHaveValue("");
    await resize(table);
    await dimensions(dialog, "4", "2");
    await dialog.getByRole("button", { name: "调整表格", exact: true }).click();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
  });
  test("narrow dialog fits and passes automated accessibility checks", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    const { table, dialog } = await open(page);
    await table.getByRole("cell", { name: "中文🙂", exact: true }).click();
    await resize(table);
    await dimensions(dialog, "2", "1");
    const box = await dialog.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(420);
    expect(
      await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    ).toBe(true);
    const accessibility = await new AxeBuilder({ page })
      .include("dialog[open]")
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });
});

test.describe("code fence language", () => {
  function sample(prefix = "", marker = "````") {
    return (
      "前文\n\n" +
      [
        marker + '  javascript\t title="例子"  ',
        'const 消息 = "你好🙂";',
        "console.log(消息);",
        marker + marker[0],
      ]
        .map(
          (line, index) =>
            (index === 0 ? prefix : prefix.replace("- ", "  ")) + line,
        )
        .join("\n") +
      "\n\n后文"
    );
  }
  async function sourceMode(page: Page) {
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(page.locator(".cm-editor.cm-md-hybrid")).toHaveCount(0);
  }
  async function open(page: Page, source = sample()) {
    await page.goto("/");
    await clickFileAction(page, "新建");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await seedEditorSource(page, editor, source);
    await editor.press("ControlOrMeta+Home");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const language = page.getByRole("button", {
        name: "设置代码块语言",
        exact: true,
      }),
      dialog = page.getByRole("dialog", {
        name: "设置代码块语言",
        exact: true,
      });
    await expect(language).toBeVisible();
    return {
      editor,
      language,
      dialog,
      info: dialog.getByRole("textbox", { name: "代码语言和附加信息" }),
    };
  }
  async function revision(page: Page) {
    return (await page.getByLabel("文档状态").innerText()).match(
      /修订\s*\d+/,
    )?.[0];
  }
  async function palette(page: Page) {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page.getByRole("combobox", { name: "搜索命令" }).fill("代码语言");
    return page.getByRole("option", { name: "代码块：设置语言", exact: true });
  }
  async function bodySelection(editor: Locator, source: string) {
    await editor.press("ControlOrMeta+Home");
    for (let i = 0; i < source.indexOf("你好🙂") + 2; i++)
      await editor.press("ArrowRight");
    await editor.press("Shift+ArrowLeft");
  }
  for (const [name, prefix] of [
    ["root", ""],
    ["quote", "> "],
    ["list", "- "],
    ["quote-list", "> - "],
  ])
    for (const marker of ["````", "~~~~"]) {
      test(`changes ${name} ${marker[0] === "`" ? "backticks" : "tildes"} locally and preserves reverse body selection and history`, async ({
        page,
      }) => {
        const original = sample(prefix, marker),
          { editor, dialog, info } = await open(page, original);
        await sourceMode(page);
        await bodySelection(editor, original);
        await (await palette(page)).click();
        await expect(info).toHaveValue('javascript\t title="例子"');
        await dialog
          .getByRole("combobox", { name: "选择常用代码语言" })
          .selectOption("typescript");
        await expect(info).toHaveValue('typescript\t title="例子"');
        await dialog
          .getByRole("button", { name: "应用语言", exact: true })
          .click();
        const changed = original.replace("javascript", "typescript");
        await expect.poll(() => readEditorSource(editor)).toBe(changed);
        await expect(editor).toBeFocused();
        await page.keyboard.insertText("新");
        await expect
          .poll(() => readEditorSource(editor))
          .toBe(changed.replace("你好🙂", "你新🙂"));
        await editor.press("ControlOrMeta+z");
        await expect.poll(() => readEditorSource(editor)).toBe(changed);
        await editor.press("ControlOrMeta+z");
        await expect.poll(() => readEditorSource(editor)).toBe(original);
        await editor.press(redoShortcut);
        await expect.poll(() => readEditorSource(editor)).toBe(changed);
      });
    }
  test("block button targets its block from outside and focuses its body", async ({
    page,
  }) => {
    const original = sample(),
      { editor, language, dialog, info } = await open(page);
    await language.click();
    await expect(info).toBeFocused();
    expect(
      await info.evaluate((e) => {
        const input = e as HTMLInputElement;
        return [input.selectionStart, input.selectionEnd];
      }),
    ).toEqual([0, 10]);
    await page.keyboard.insertText("python");
    await expect(info).toHaveValue('python\t title="例子"');
    await dialog.getByRole("button", { name: "应用语言", exact: true }).click();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText("# ");
    await sourceMode(page);
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(
        original
          .replace("javascript", "python")
          .replace("const 消息", "# const 消息"),
      );
    await editor.press("ControlOrMeta+z");
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
  });
  test("source toolbar opens the picker and cancellation restores the reverse selection", async ({
    page,
  }) => {
    const original = sample(),
      { editor, dialog, info } = await open(page);
    await sourceMode(page);
    await bodySelection(editor, original);
    const before = await revision(page);
    await page
      .getByRole("toolbar", { name: "Markdown 格式与插入工具" })
      .locator(".format-menu > summary")
      .click();
    await page
      .getByRole("button", { name: "设置代码块语言…", exact: true })
      .click();
    await info.fill("json");
    await dialog.press("Escape");
    await expect(editor).toBeFocused();
    expect(await revision(page)).toBe(before);
    await page.keyboard.insertText("新");
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(original.replace("你好🙂", "你新🙂"));
  });
  test("same info adds no revision or history", async ({ page }) => {
    const { editor, language, dialog } = await open(page);
    const before = await revision(page);
    await language.click();
    await dialog.getByRole("button", { name: "应用语言", exact: true }).click();
    expect(await revision(page)).toBe(before);
    await sourceMode(page);
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe("");
  });
  test("explicit clearing removes info while retaining fence, padding and code", async ({
    page,
  }) => {
    const original = sample(),
      { editor, language, dialog, info } = await open(page);
    await language.click();
    await dialog
      .getByRole("button", { name: "清除围栏信息", exact: true })
      .click();
    await expect(info).toHaveValue("");
    await expect(dialog.getByRole("status")).toContainText(
      "将清除本栏的语言和附加信息",
    );
    await dialog.getByRole("button", { name: "应用语言", exact: true }).click();
    await sourceMode(page);
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(original.replace('javascript\t title="例子"', ""));
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
  });
  test("unknown and Unicode language identifiers remain ordinary editable Markdown", async ({
    page,
  }) => {
    const original = sample(),
      { editor, language, dialog, info } = await open(page);
    await language.click();
    await info.fill('自定义-lang title="伪代码"');
    await dialog.getByRole("button", { name: "应用语言", exact: true }).click();
    await sourceMode(page);
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(
        original.replace(
          'javascript\t title="例子"',
          '自定义-lang title="伪代码"',
        ),
      );
  });
  test("current-block commands are disabled outside fences and no language control is added to inline or indented code", async ({
    page,
  }) => {
    const { editor } = await open(page);
    await expect(await palette(page)).toBeDisabled();
    await page.getByRole("button", { name: "关闭命令面板" }).click();
    await page
      .getByRole("toolbar", { name: "Markdown 格式与插入工具" })
      .locator(".format-menu > summary")
      .click();
    await expect(
      page.getByRole("button", { name: "设置代码块语言…", exact: true }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await sourceMode(page);
    await seedEditorSource(
      page,
      editor,
      "`inline`\n\n    indented code\n\n后文",
    );
    await editor.press("ControlOrMeta+Home");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "设置代码块语言", exact: true }),
    ).toHaveCount(0);
  });
  test("read-only language controls cannot edit the code block", async ({
    page,
  }) => {
    await installNativeAdapterMock(page, {
      startupMarkdown: sample() + "\r只读",
    });
    await page.goto("/");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" }),
      original = await readEditorSource(editor),
      button = page.getByRole("button", {
        name: "设置代码块语言",
        exact: true,
      });
    await expect(editor).toHaveAttribute("contenteditable", "false");
    await expect(button).toBeDisabled();
    await button.dispatchEvent("click");
    await expect(
      page.getByRole("dialog", { name: "设置代码块语言", exact: true }),
    ).not.toBeVisible();
    await expect.poll(() => readEditorSource(editor)).toBe(original);
  });
  test("read-only code tools allow selection and disable changes", async ({
    page,
  }) => {
    await installNativeAdapterMock(page, {
      startupMarkdown: sample() + "\r只读",
    });
    await page.goto("/");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect(editor).toHaveAttribute("contenteditable", "false");
    await editor.locator(".cm-line").filter({ hasText: "console.log" }).click();
    await editor.press("End");
    const toolbar = page.getByRole("toolbar", {
      name: "Markdown 格式与插入工具",
    });
    await toolbar.locator(".code-tools > summary").click();
    const tools = toolbar.getByRole("group", { name: "代码工具", exact: true });
    await expect(
      tools.getByRole("button", { name: "复制代码块内容" }),
    ).toBeEnabled();
    await expect(
      tools.getByRole("button", { name: "自动缩进代码" }),
    ).toBeDisabled();
    await expect(
      tools.getByRole("button", { name: "设置代码块语言…" }),
    ).toBeDisabled();
    await tools.getByRole("button", { name: "选择代码正文" }).click();
    await expect(editor).toBeFocused();
    await expect
      .poll(() => page.evaluate(() => getSelection()?.toString()))
      .toBe('const 消息 = "你好🙂";\nconsole.log(消息);');
  });
  for (const [name, value] of [
    ["backtick", "bad`info"],
    ["oversized", "x".repeat(4097)],
  ])
    test(`validates ${name} info without editing source`, async ({ page }) => {
      const { editor, language, dialog, info } = await open(page);
      await language.click();
      await info.fill(value!);
      await dialog
        .getByRole("button", { name: "应用语言", exact: true })
        .click();
      await expect(dialog.getByRole("alert")).not.toBeEmpty();
      await expect(info).toHaveAttribute("aria-invalid", "true");
      await expect(info).toBeFocused();
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      await sourceMode(page);
      await expect.poll(() => readEditorSource(editor)).toBe(sample());
    });
  test("composition submission and cancellation wait for the input to finish", async ({
    page,
  }) => {
    const { language, dialog, info } = await open(page);
    const before = await revision(page);
    await language.click();
    await info.fill("json");
    await info.dispatchEvent("compositionstart", { data: "" });
    await dialog.locator("form").dispatchEvent("submit");
    await dialog.dispatchEvent("cancel", { cancelable: true });
    await expect(dialog).toBeVisible();
    expect(await revision(page)).toBe(before);
    await info.dispatchEvent("compositionend", { data: "" });
    await dialog.getByRole("button", { name: "应用语言", exact: true }).click();
    await expect(dialog).not.toBeVisible();
  });
  test("changed documents reject an open language draft", async ({ page }) => {
    const original = sample(),
      { editor, dialog, info } = await open(page);
    await sourceMode(page);
    await bodySelection(editor, original);
    await (await palette(page)).click();
    await info.fill("json");
    await editor.evaluate((element) => {
      const data = new DataTransfer();
      data.setData("text/plain", "外部更新");
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    });
    const changed = await readEditorSource(editor);
    expect(changed).toContain("外部更新");
    await dialog.getByRole("button", { name: "应用语言", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("文档已变化");
    await expect.poll(() => readEditorSource(editor)).toBe(changed);
  });
  test("language controls and modal fit a narrow viewport and have accessible labels", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    const { editor, language, dialog } = await open(page);
    const geometry = await editor
      .locator(".cm-md-code-block-start")
      .evaluate((e) => ({ client: e.clientWidth, scroll: e.scrollWidth }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
    await language.click();
    await dialog
      .getByRole("combobox", { name: "选择常用代码语言" })
      .selectOption("typescript");
    const box = await dialog.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(420);
    expect(
      await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    ).toBe(true);
    const result = await new AxeBuilder({ page })
      .include("dialog[open]")
      .analyze();
    expect(result.violations).toEqual([]);
  });
  test("tilde-leading info retains the closing fence and following prose", async ({
    page,
  }) => {
    const original = sample("", "~~~~").replace(
        '~~~~  javascript\t title="例子"  ',
        "~~~~javascript",
      ),
      { editor, language, dialog, info } = await open(page, original);
    await language.click();
    await info.fill("~~~~");
    await dialog.getByRole("button", { name: "应用语言", exact: true }).click();
    await sourceMode(page);
    await expect
      .poll(() => readEditorSource(editor))
      .toBe(original.replace("~~~~javascript", "~~~~ ~~~~"));
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const frame = page.frameLocator('iframe[title="Markdown 实时预览"]');
    await expect(frame.getByText("后文", { exact: true })).toBeVisible();
    await expect(frame.locator("pre code")).toContainText("const 消息");
    await expect(frame.locator("pre code")).not.toContainText("后文");
  });
});
test.describe("saved source checkpoints", () => {
  const original = "已存 中文🙂\n尾段\n";
  const status = (page: Page) => page.locator(".document-state");
  async function start(page: Page, mode = "源码") {
    await installNativeAdapterMock(page, { startupMarkdown: original });
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await expect(status(page)).not.toContainText("未保存");
    await editor.press("ControlOrMeta+End");
    return editor;
  }
  async function suspendSave(page: Page) {
    let release = () => {};
    let saving = false;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.exposeFunction("waitForSavedCheckpointWrite", async () => {
      saving = true;
      await pending;
    });
    await page.evaluate(() => {
      const runtime = window as typeof window & {
        __TAURI_INTERNALS__: {
          invoke: (command: string, payload?: unknown) => Promise<unknown>;
        };
        waitForSavedCheckpointWrite: () => Promise<void>;
      };
      const invoke = runtime.__TAURI_INTERNALS__.invoke;
      runtime.__TAURI_INTERNALS__.invoke = async (command, payload) => {
        if (command === "save_document")
          await runtime.waitForSavedCheckpointWrite();
        return invoke(command, payload);
      };
    });
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect.poll(() => saving).toBe(true);
    return release;
  }
  for (const mode of ["源码", "混合", "双栏"])
    test(`undo to the opened source becomes clean and redo becomes dirty in ${mode}`, async ({
      page,
    }) => {
      const editor = await start(page, mode);
      await page.keyboard.insertText("x");
      await expect(status(page)).toContainText("未保存");
      await editor.press("ControlOrMeta+z");
      await expect.poll(() => readEditorSource(editor)).toBe(original);
      await expect(status(page)).not.toContainText("未保存");
      await editor.press(redoShortcut);
      await expect(status(page)).toContainText("未保存");
      await editor.press("ControlOrMeta+z");
      await expect(status(page)).not.toContainText("未保存");
      expect((await readNativeMockState(page)).commands).not.toContain(
        "save_document",
      );
    });
  test("save creates a reachable history boundary during adjacent typing", async ({
    page,
  }) => {
    const editor = await start(page);
    await page.keyboard.insertText("A");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(status(page)).not.toContainText("未保存");
    await editor.focus();
    await page.keyboard.insertText("B");
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original + "A");
    await expect(status(page)).not.toContainText("未保存");
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await expect(status(page)).toContainText("未保存");
    await editor.press(redoShortcut);
    await expect(status(page)).not.toContainText("未保存");
    expect(
      new TextDecoder().decode(
        new Uint8Array((await readNativeMockState(page)).savedMarkdown ?? []),
      ),
    ).toBe(original + "A");
  });
  test("a completed pending save keeps newer edits dirty and recognizes undo to its snapshot", async ({
    page,
  }) => {
    const editor = await start(page);
    await page.keyboard.insertText("A");
    const release = await suspendSave(page);
    try {
      await editor.focus();
      await page.keyboard.insertText("B");
      release();
      await expect
        .poll(async () =>
          new TextDecoder().decode(
            new Uint8Array(
              (await readNativeMockState(page)).savedMarkdown ?? [],
            ),
          ),
        )
        .toBe(original + "A");
      await expect(status(page)).toContainText("未保存");
      await editor.press("ControlOrMeta+z");
      await expect.poll(() => readEditorSource(editor)).toBe(original + "A");
      await expect(status(page)).not.toContainText("未保存");
      await editor.press(redoShortcut);
      await expect(status(page)).toContainText("未保存");
    } finally {
      release();
    }
  });
  test("undo during a pending save is reclassified against the source actually written", async ({
    page,
  }) => {
    const editor = await start(page);
    await page.keyboard.insertText("A");
    const release = await suspendSave(page);
    try {
      await editor.press("ControlOrMeta+z");
      await expect.poll(() => readEditorSource(editor)).toBe(original);
      await expect(status(page)).not.toContainText("未保存");
      release();
      await expect
        .poll(async () =>
          new TextDecoder().decode(
            new Uint8Array(
              (await readNativeMockState(page)).savedMarkdown ?? [],
            ),
          ),
        )
        .toBe(original + "A");
      await expect(status(page)).toContainText("未保存");
      await expect
        .poll(async () => {
          const bytes = (await readNativeMockState(page)).recovery;
          return bytes === null
            ? null
            : parseRecoverySnapshot(new Uint8Array(bytes))?.documents[0]?.text;
        })
        .toBe(original);
      await editor.press(redoShortcut);
      await expect.poll(() => readEditorSource(editor)).toBe(original + "A");
      await expect(status(page)).not.toContainText("未保存");
    } finally {
      release();
    }
  });
  test("a failed save leaves the previous saved point intact", async ({
    page,
  }) => {
    await installNativeAdapterMock(page, {
      startupMarkdown: original,
      saveDocumentFailures: 1,
    });
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await editor.press("ControlOrMeta+End");
    await page.keyboard.insertText("A");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.locator(".document-notice")).toContainText("保存失败");
    await expect(status(page)).toContainText("未保存");
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await expect(status(page)).not.toContainText("未保存");
    await editor.press(redoShortcut);
    await expect(status(page)).toContainText("未保存");
  });
  for (const mode of ["源码", "混合", "双栏"])
    test(`save feedback expires on later edits without reviving on undo in ${mode}`, async ({
      page,
    }, info) => {
      const editor = await start(page, mode);
      const notice = page.locator(".document-notice");
      await page.keyboard.insertText("甲🙂");
      await page.getByRole("button", { name: "保存", exact: true }).click();
      await expect(notice).toHaveText("已安全保存");
      await editor.focus();
      await page.keyboard.insertText("乙");
      await expect(status(page)).toContainText("未保存");
      await expect(notice).toBeEmpty();
      if (mode === "混合")
        await page.screenshot({
          path: info.outputPath("saved-then-edited.png"),
        });
      await editor.press("ControlOrMeta+z");
      await expect.poll(() => readEditorSource(editor)).toBe(original + "甲🙂");
      await expect(status(page)).not.toContainText("未保存");
      await expect(notice).toBeEmpty();
      await editor.press(redoShortcut);
      await expect(status(page)).toContainText("未保存");
      await expect(notice).toBeEmpty();
      await page.getByRole("button", { name: "保存", exact: true }).click();
      await expect(notice).toHaveText("已安全保存");
      expect(
        new TextDecoder().decode(
          new Uint8Array((await readNativeMockState(page)).savedMarkdown ?? []),
        ),
      ).toBe(original + "甲🙂乙");
    });
  test("save feedback identifies newer unsaved edits when a pending write completes", async ({
    page,
  }, info) => {
    const editor = await start(page);
    await page.keyboard.insertText("甲🙂");
    const release = await suspendSave(page);
    try {
      await editor.focus();
      await page.keyboard.insertText("乙");
      release();
      await expect(page.locator(".document-notice")).toHaveText(
        "已保存较早版本，当前修改尚未保存",
      );
      await expect(status(page)).toContainText("未保存");
      await page.screenshot({
        path: info.outputPath("earlier-version-saved.png"),
      });
      expect(
        new TextDecoder().decode(
          new Uint8Array((await readNativeMockState(page)).savedMarkdown ?? []),
        ),
      ).toBe(original + "甲🙂");
      await editor.press("ControlOrMeta+z");
      await expect(status(page)).not.toContainText("未保存");
      await expect(page.locator(".document-notice")).toBeEmpty();
    } finally {
      release();
    }
  });
  test("save feedback does not describe another tab", async ({ page }) => {
    await start(page);
    await clickFileAction(page, "新建");
    const otherTab = page.getByRole("tab", { name: /未命名/u });
    await expect(otherTab).toHaveAttribute("aria-selected", "true");
    const savedTab = page.getByRole("tab", { name: /启动\.md/u });
    await savedTab.click();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.locator(".document-notice")).toHaveText("已安全保存");
    await otherTab.click();
    await expect(page.locator(".document-notice")).toBeEmpty();
    await savedTab.click();
    await expect(page.locator(".document-notice")).toHaveText("已安全保存");
  });
  test("save feedback recognizes an unchanged snapshot after undo and redo during the write", async ({
    page,
  }) => {
    const editor = await start(page);
    await page.keyboard.insertText("甲🙂");
    const release = await suspendSave(page);
    try {
      await editor.press("ControlOrMeta+z");
      await expect.poll(() => readEditorSource(editor)).toBe(original);
      await editor.press(redoShortcut);
      await expect.poll(() => readEditorSource(editor)).toBe(original + "甲🙂");
      release();
      await expect(page.locator(".document-notice")).toHaveText("已安全保存");
      await expect(status(page)).not.toContainText("未保存");
    } finally {
      release();
    }
  });
  test("save failure remains visible when editing continues", async ({
    page,
  }) => {
    await installNativeAdapterMock(page, {
      startupMarkdown: original,
      saveDocumentFailures: 1,
    });
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await editor.press("ControlOrMeta+End");
    await page.keyboard.insertText("甲");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.locator(".document-notice")).toContainText("保存失败");
    await editor.focus();
    await page.keyboard.insertText("乙🙂");
    await expect(page.locator(".document-notice")).toContainText("保存失败");
    await expect(status(page)).toContainText("未保存");
    expect(await readEditorSource(editor)).toBe(original + "甲乙🙂");
  });
  test("a recovered draft has no known clean point until a real save succeeds", async ({
    page,
  }) => {
    const session = recordEdit(
      createUntitledSession("save-point-recovered"),
      original,
    );
    await installNativeAdapterMock(page, {
      initialRecovery: [
        ...serializeRecoverySnapshot(
          createWorkspaceRecoverySnapshot(
            [{ text: original, session }],
            session.id,
          ),
        ),
      ],
    });
    await page.goto("/");
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await expect(status(page)).toContainText("未保存");
    await editor.press("ControlOrMeta+End");
    await page.keyboard.insertText("x");
    await editor.press("ControlOrMeta+z");
    await expect(status(page)).toContainText("未保存");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(status(page)).not.toContainText("未保存");
    await editor.focus();
    await page.keyboard.insertText("x");
    await editor.press("ControlOrMeta+z");
    await expect.poll(() => readEditorSource(editor)).toBe(original);
    await expect(status(page)).not.toContainText("未保存");
  });
});
