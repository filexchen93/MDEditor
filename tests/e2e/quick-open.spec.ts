import { expect, test, type Page } from "@playwright/test";

const quickOpen = (page: Page) =>
  page.getByRole("dialog", { name: "快速打开" });
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const fileMenu = (page: Page) => page.locator(".file-menu > summary");
const recentFile = "C:\\归档\\交付笔记.md";
const activeFile = "C:\\项目\\写作\\草稿.md";
const root = "C:\\项目";
const workspaceFile = "资料/设计指南.md";

async function installFiles(page: Page, withWorkspace: boolean) {
  await page.addInitScript(
    ({ withWorkspace, recentFile, activeFile, root, workspaceFile }) => {
      let callbackId = 0;
      const calls: { command: string; args: unknown }[] = [];
      const opened = (path: string, text: string) => ({
        path,
        bytes: btoa(String.fromCharCode(...new TextEncoder().encode(text))),
        diskFingerprint: "original",
      });
      Object.assign(window, {
        isTauri: true,
        quickOpenCalls: calls,
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
        __TAURI_INTERNALS__: {
          transformCallback: () => ++callbackId,
          invoke: (
            command: string,
            args?: { path?: string; root?: string; relativePath?: string },
          ) =>
            Promise.resolve().then(() => {
              calls.push({ command, args });
              switch (command) {
                case "plugin:app|identifier":
                  return "io.github.filexchen93.mdeditor";
                case "plugin:app|version":
                  return "0.2.0";
                case "plugin:event|listen":
                  return ++callbackId;
                case "plugin:event|unlisten":
                case "save_application_session":
                case "save_recovery_snapshot":
                case "clear_recovery_snapshot":
                case "load_recovery_snapshot":
                case "get_docx_reference_template":
                  return null;
                case "get_pandoc_status":
                  return { available: false, version: null };
                case "restore_application_session":
                  return {
                    workspace: withWorkspace
                      ? {
                          root,
                          name: "项目",
                          entries: [
                            {
                              relativePath: "写作/草稿.md",
                              name: "草稿.md",
                              kind: "file",
                              bytes: 10,
                            },
                            {
                              relativePath: workspaceFile,
                              name: "设计指南.md",
                              kind: "file",
                              bytes: 10,
                            },
                            {
                              relativePath: "资料/封面.png",
                              name: "封面.png",
                              kind: "file",
                              bytes: 10,
                            },
                          ],
                        }
                      : null,
                    editorMode: "source",
                    viewLayout: "single",
                    documents: [],
                    activePath: null,
                    warnings: [],
                  };
                case "open_startup_documents":
                  return [
                    {
                      kind: "opened",
                      document: opened(activeFile, "Original draft"),
                    },
                  ];
                case "list_recent_documents":
                  return [activeFile, recentFile];
                case "open_recent_document":
                  if (args?.path !== recentFile)
                    throw new Error("Unexpected recent path");
                  return opened(recentFile, "Recent file from disk");
                case "open_workspace_document":
                  if (
                    args?.root !== root ||
                    args.relativePath !== workspaceFile
                  )
                    throw new Error("Unexpected workspace path");
                  return opened(
                    root + "\\资料\\设计指南.md",
                    "Workspace guide from disk",
                  );
                case "refresh_workspace":
                  return {
                    root,
                    name: "项目",
                    entries: [
                      {
                        relativePath: "写作/草稿.md",
                        name: "草稿.md",
                        kind: "file",
                        bytes: 10,
                      },
                      {
                        relativePath: workspaceFile,
                        name: "设计指南.md",
                        kind: "file",
                        bytes: 10,
                      },
                      {
                        relativePath: "资料/封面.png",
                        name: "封面.png",
                        kind: "file",
                        bytes: 10,
                      },
                    ],
                  };
                default:
                  throw new Error(`Unexpected mock command: ${command}`);
              }
            }),
        },
      });
    },
    { withWorkspace, recentFile, activeFile, root, workspaceFile },
  );
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "草稿.md" })).toBeVisible();
}

test("opens from the keyboard and returns focus on toggle or escape", async ({
  page,
}) => {
  await page.goto("/");
  await editor(page).fill("Current draft");
  await page.keyboard.press("ControlOrMeta+p");
  const search = quickOpen(page).getByRole("combobox", { name: "搜索文件" });
  await expect(search).toBeFocused();
  await search.fill("no-result");
  await expect(quickOpen(page).getByRole("status")).toHaveText(
    "没有匹配的文件。",
  );
  await page.keyboard.press("ControlOrMeta+p");
  await expect(quickOpen(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+p");
  await expect(search).toHaveValue("");
  await search.press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveText("Current draft");
});

test("searches recent files without a workspace and activates an edited tab without rereading it", async ({
  page,
}) => {
  await installFiles(page, false);
  await editor(page).fill("Unsaved draft");
  await page.keyboard.press("ControlOrMeta+p");
  await expect(
    quickOpen(page).getByRole("option", { name: "草稿.md" }),
  ).toHaveCount(1);
  const search = quickOpen(page).getByRole("combobox");
  await search.fill("归档\\交付");
  await expect(
    quickOpen(page).getByRole("option", { name: "交付笔记.md" }),
  ).toBeVisible();
  await search.press("Enter");
  await expect(editor(page)).toHaveText("Recent file from disk");
  await page.keyboard.press("ControlOrMeta+p");
  await search.fill("草稿");
  await search.press("Enter");
  await expect(editor(page)).toHaveText("Unsaved draft");
  await expect(page.getByRole("tab")).toHaveCount(2);
  const reads = await page.evaluate(
    () =>
      (
        window as Window & { quickOpenCalls?: { command: string }[] }
      ).quickOpenCalls?.filter(
        ({ command }) => command === "open_recent_document",
      ).length,
  );
  expect(reads).toBe(1);
});

test("opens a workspace file from the file menu and filters resources", async ({
  page,
}) => {
  await installFiles(page, true);
  await fileMenu(page).click();
  await page
    .getByRole("group", { name: "文件操作" })
    .getByRole("button", { name: "快速打开", exact: true })
    .click();
  await expect(
    quickOpen(page).getByRole("option", { name: "草稿.md" }),
  ).toHaveCount(1);
  await expect(
    quickOpen(page).getByRole("option", { name: "封面.png" }),
  ).toHaveCount(0);
  const search = quickOpen(page).getByRole("combobox");
  await search.fill("资料/设指南");
  await expect(
    quickOpen(page).getByRole("option", { name: "设计指南.md" }),
  ).toBeVisible();
  await search.press("Enter");
  await expect(editor(page)).toHaveText("Workspace guide from disk");
});

test("works from the command palette at narrow width and guards composing Enter", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/");
  await editor(page).fill("One");
  await fileMenu(page).click();
  await page
    .getByRole("group", { name: "文件操作" })
    .getByRole("button", { name: "新建" })
    .click();
  await editor(page).fill("Two");
  await page.keyboard.press("ControlOrMeta+Shift+p");
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("快速打开");
  await palette.getByRole("option", { name: "文件：快速打开" }).click();
  const search = quickOpen(page).getByRole("combobox");
  await expect(search).toBeFocused();
  await search.press("ArrowDown");
  await expect(
    quickOpen(page).getByRole("option", { name: "未命名 2", selected: true }),
  ).toBeVisible();
  await search.dispatchEvent("keydown", {
    key: "Enter",
    isComposing: true,
    bubbles: true,
  });
  await expect(quickOpen(page)).toBeVisible();
  await search.press("ArrowUp");
  await search.press("Enter");
  await expect(editor(page)).toHaveText("One");
  await expect(editor(page)).toBeFocused();
});

test("keeps an existing outline binding while letting quick open use a custom key", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "mdeditor.settings.v2",
      JSON.stringify({
        shortcuts: { toggleOutline: "Mod-Shift-o", quickOpen: "Mod-Alt-p" },
      }),
    );
  });
  await page.goto("/");
  await editor(page).fill("# Outline");
  await page.keyboard.press("ControlOrMeta+Shift+o");
  await expect(
    page.getByRole("navigation", { name: "文档大纲" }),
  ).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Alt+p");
  await expect(quickOpen(page).getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("navigation", { name: "文档大纲" }),
  ).toBeVisible();
});
