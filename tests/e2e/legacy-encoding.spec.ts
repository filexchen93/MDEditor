import { expect, test, type Page } from "@playwright/test";

type EncodingScenario = {
  files: Record<string, number[]>;
  nextOpen: string | null;
  saved: { path: string; bytes: number[] }[];
};

declare global {
  interface Window {
    encodingScenario: EncodingScenario;
  }
}

const gbPath = "C:\\验收\\legacy-gb18030.md";
const utf16Path = "C:\\验收\\legacy-utf16le.md";
const utf8CopyPath = "C:\\验收\\converted-utf8.md";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

function encodeUtf16LeWithBom(text: string): number[] {
  const bytes = [0xff, 0xfe];
  for (let index = 0; index < text.length; index += 1) {
    const codeUnit = text.charCodeAt(index);
    bytes.push(codeUnit & 0xff, codeUnit >> 8);
  }
  return bytes;
}

async function copySource(page: Page): Promise<string> {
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

async function start(page: Page) {
  // "# 中文\r\n你好\r\n" in GB18030: 中=D6 D0, 文=CE C4, 你=C4 E3, 好=BA C3
  const gbBytes = [
    0x23, 0x20, 0xd6, 0xd0, 0xce, 0xc4, 0x0d, 0x0a, 0xc4, 0xe3, 0xba, 0xc3,
    0x0d, 0x0a,
  ];
  const utf16Bytes = encodeUtf16LeWithBom("# 标题\r\nUTF-16 原文\r\n");

  await page.addInitScript(
    ({ gbPath, utf16Path, utf8CopyPath, gbBytes, utf16Bytes }) => {
      Object.assign(window, { isTauri: true });
      const callbacks = new Map<number, (event: unknown) => void>();
      const listeners = new Map<number, { event: string; handler: number }>();
      let callbackId = 0;
      let listenerId = 0;

      const toBase64 = (values: number[]) =>
        btoa(String.fromCharCode(...values));
      const fromBase64 = (value: string) =>
        Array.from(atob(value), (char) => char.charCodeAt(0));

      window.encodingScenario = {
        files: {
          [gbPath]: gbBytes,
          [utf16Path]: utf16Bytes,
        },
        nextOpen: gbPath,
        saved: [],
      };

      Object.assign(window, {
        __TAURI_EVENT_PLUGIN_INTERNALS__: {
          unregisterListener: (_event: string, id: number) =>
            listeners.delete(id),
        },
        __TAURI_INTERNALS__: {
          transformCallback: (callback: (event: unknown) => void) => {
            callbacks.set(++callbackId, callback);
            return callbackId;
          },
          invoke: (command: string, args: Record<string, unknown> = {}) => {
            const state = window.encodingScenario;
            switch (command) {
              case "plugin:app|identifier":
                return Promise.resolve("io.github.filexchen93.mdeditor");
              case "plugin:app|version":
                return Promise.resolve("0.2.0");
              case "plugin:event|listen":
                listeners.set(
                  ++listenerId,
                  args as { event: string; handler: number },
                );
                return Promise.resolve(listenerId);
              case "plugin:event|unlisten":
                listeners.delete(args.eventId as number);
                return Promise.resolve(null);
              case "plugin:dialog|message":
                return Promise.resolve("Ok");
              case "restore_application_session":
                return Promise.resolve({
                  documents: [],
                  activePath: null,
                  warnings: [],
                  workspace: null,
                  editorMode: "source",
                  viewLayout: "single",
                });
              case "open_startup_documents":
              case "list_recent_documents":
                return Promise.resolve([]);
              case "load_recovery_snapshot":
              case "get_docx_reference_template":
              case "save_application_session":
              case "save_recovery_snapshot":
              case "clear_recovery_snapshot":
              case "release_document_authorization":
                return Promise.resolve(null);
              case "get_pandoc_status":
                return Promise.resolve({ available: false, version: null });
              case "open_document": {
                if (state.nextOpen === null) return Promise.resolve(null);
                const path = state.nextOpen;
                const values = state.files[path] ?? [];
                return Promise.resolve({
                  path,
                  bytes: toBase64(values),
                  diskFingerprint: `fp:${path}:${values.length}`,
                });
              }
              case "save_document": {
                const request = args.request as {
                  path: string;
                  bytes: string;
                };
                const bytes = fromBase64(request.bytes);
                state.files[request.path] = bytes;
                state.saved.push({ path: request.path, bytes });
                return Promise.resolve({
                  path: request.path,
                  diskFingerprint: `fp:${request.path}:${bytes.length}`,
                });
              }
              case "save_document_as": {
                const request = args.request as { bytes: string };
                const bytes = fromBase64(request.bytes);
                state.files[utf8CopyPath] = bytes;
                state.saved.push({ path: utf8CopyPath, bytes });
                return Promise.resolve({
                  path: utf8CopyPath,
                  diskFingerprint: `fp:${utf8CopyPath}:${bytes.length}`,
                });
              }
              default:
                return Promise.reject(
                  new Error(`Unexpected mock command: ${command}`),
                );
            }
          },
        },
      });
    },
    { gbPath, utf16Path, utf8CopyPath, gbBytes, utf16Bytes },
  );

  await page.goto("/");
  await expect(
    page.locator('[data-shortcut-action="openDocument"]'),
  ).toBeEnabled();
}

async function openFile(page: Page, path: string, tabName: RegExp) {
  await page.evaluate(
    (next) => (window.encodingScenario.nextOpen = next),
    path,
  );
  await page.locator(".file-menu > summary").click();
  await page.locator('[data-shortcut-action="openDocument"]').click();
  await expect(page.getByRole("tab", { name: tabName })).toBeVisible();
}

test("GB18030 opens readably in read-only mode and converts to an editable UTF-8 copy", async ({
  page,
}) => {
  await start(page);
  await openFile(page, gbPath, /legacy-gb18030\.md/u);

  const statusbar = page.locator(".statusbar");
  await expect(statusbar).toContainText("GB18030");
  await expect(statusbar.locator(".statusbar-readonly")).toHaveText("只读");
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await expect(editor(page)).toContainText("你好");

  await statusbar.getByRole("button", { name: "创建 UTF-8 副本" }).click();

  await expect(
    page.getByText(
      "已创建 UTF-8 可编辑副本，原只读文件未改动；请使用“另存为”保存。",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(statusbar).toContainText("UTF-8");
  await expect(statusbar.locator(".statusbar-readonly")).toHaveCount(0);
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
  expect(await copySource(page)).toBe("# 中文\n你好\n");

  await page.locator(".file-menu > summary").click();
  await page.locator('[data-shortcut-action="saveDocumentAs"]').click();

  const saved = await page.evaluate(() => window.encodingScenario.saved);
  expect(saved).toHaveLength(1);
  expect(saved[0]?.path).toBe(utf8CopyPath);
  expect(
    new TextDecoder("utf-8", { fatal: true }).decode(
      new Uint8Array(saved[0]!.bytes),
    ),
  ).toBe("# 中文\r\n你好\r\n");

  // Original GB18030 tab remains read-only and untouched.
  await page.getByRole("tab", { name: /legacy-gb18030\.md/u }).click();
  await expect(statusbar).toContainText("GB18030");
  await expect(statusbar.locator(".statusbar-readonly")).toHaveText("只读");
});

test("UTF-16 LE BOM opens directly editable and saves back with UTF-16 LE BOM", async ({
  page,
}) => {
  await start(page);
  await openFile(page, utf16Path, /legacy-utf16le\.md/u);

  const statusbar = page.locator(".statusbar");
  await expect(statusbar).toContainText("UTF-16LE-BOM");
  await expect(statusbar.locator(".statusbar-readonly")).toHaveCount(0);
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
  await expect(editor(page)).toContainText("UTF-16 原文");

  await editor(page).click();
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.type("已更新");

  await page.locator(".file-menu > summary").click();
  await page.locator('[data-shortcut-action="saveDocument"]').click();

  await expect
    .poll(async () => page.evaluate(() => window.encodingScenario.saved.length))
    .toBe(1);
  const saved = await page.evaluate(() => window.encodingScenario.saved[0]!);
  expect(saved.path).toBe(utf16Path);
  expect(saved.bytes.slice(0, 2)).toEqual([0xff, 0xfe]);
  const decoded = new TextDecoder("utf-16le", { fatal: true }).decode(
    new Uint8Array(saved.bytes.slice(2)),
  );
  expect(decoded).toBe("# 标题\r\nUTF-16 原文\r\n已更新");
});
