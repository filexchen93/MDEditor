import { expect, test, type Page } from "@playwright/test";

type ReopenScenario = {
  files: Record<string, string>;
  calls: { command: string; path?: string }[];
  prompts: string[];
  confirm: boolean;
  nextOpen: string | null;
  failOpen: boolean;
  holdOpen: boolean;
  finishOpen: () => void;
  holdRelease: boolean;
  failRelease: boolean;
  finishRelease: () => void;
  emit: (path: string) => void;
};
declare global {
  interface Window {
    reopenScenario: ReopenScenario;
  }
}
const pathA = "C:\\验收\\甲🙂.md";
const pathB = "C:\\验收\\乙.md";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const reopenButton = (page: Page) =>
  page.locator('[data-shortcut-action="reopenClosedFile"]');
async function source(page: Page) {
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
async function start(page: Page, mode = "源码") {
  await page.addInitScript(
    ({ pathA, pathB }) => {
      Object.assign(window, { isTauri: true });
      const callbacks = new Map<number, (event: unknown) => void>();
      const listeners = new Map<number, { event: string; handler: number }>();
      let callbackId = 0;
      let listenerId = 0;
      const opened = (path: string) => ({
        path,
        bytes: btoa(
          String.fromCharCode(
            ...new TextEncoder().encode(window.reopenScenario.files[path]),
          ),
        ),
        diskFingerprint: `disk:${window.reopenScenario.files[path]}`,
      });
      window.reopenScenario = {
        files: { [pathA]: "# 甲🙂\n\n磁盘原文", [pathB]: "乙文件正文" },
        calls: [],
        prompts: [],
        confirm: true,
        nextOpen: pathA,
        failOpen: false,
        holdOpen: false,
        finishOpen: () => {},
        holdRelease: false,
        failRelease: false,
        finishRelease: () => {},
        emit: (path) => {
          for (const [id, listener] of listeners) {
            if (listener.event === "external-document-opened")
              callbacks.get(listener.handler)?.({
                event: listener.event,
                id,
                payload: { kind: "opened", document: opened(path) },
              });
          }
        },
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
          invoke: async (
            command: string,
            args: Record<string, unknown> = {},
          ) => {
            const state = window.reopenScenario;
            state.calls.push({
              command,
              path: args.path as string | undefined,
            });
            switch (command) {
              case "plugin:app|identifier":
                return "io.github.filexchen93.mdeditor";
              case "plugin:app|version":
                return "0.2.0";
              case "plugin:event|listen":
                listeners.set(
                  ++listenerId,
                  args as { event: string; handler: number },
                );
                return listenerId;
              case "plugin:event|unlisten":
                listeners.delete(args.eventId as number);
                return null;
              case "plugin:dialog|message":
                state.prompts.push(args.message as string);
                return state.confirm ? "Ok" : "Cancel";
              case "restore_application_session":
                return {
                  documents: [],
                  activePath: null,
                  warnings: [],
                  workspace: null,
                  editorMode: "hybrid",
                  viewLayout: "single",
                };
              case "open_startup_documents":
              case "list_recent_documents":
                return [];
              case "load_recovery_snapshot":
              case "get_docx_reference_template":
              case "save_application_session":
              case "save_recovery_snapshot":
              case "clear_recovery_snapshot":
                return null;
              case "get_pandoc_status":
                return { available: false, version: null };
              case "open_document":
                return state.nextOpen === null ? null : opened(state.nextOpen);
              case "open_recent_document":
                if (state.holdOpen)
                  await new Promise<void>(
                    (resolve) => (state.finishOpen = resolve),
                  );
                if (state.failOpen || !((args.path as string) in state.files))
                  throw new Error("文件不存在或读取失败");
                return opened(args.path as string);
              case "release_document_authorization":
                if (state.holdRelease)
                  await new Promise<void>(
                    (resolve) => (state.finishRelease = resolve),
                  );
                if (state.failRelease) throw new Error("释放失败");
                return null;
              default:
                throw new Error(`Unexpected mock command: ${command}`);
            }
          },
        },
      });
    },
    { pathA, pathB },
  );
  await page.goto("/");
  await expect(
    page.locator('[data-shortcut-action="openDocument"]'),
  ).toBeEnabled();
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await expect(
    page.getByRole("radio", { name: mode, exact: true }),
  ).toBeChecked();
}
async function open(page: Page, path = pathA) {
  await page.evaluate((path) => (window.reopenScenario.nextOpen = path), path);
  await page.locator(".file-menu > summary").click();
  await page.locator('[data-shortcut-action="openDocument"]').click();
  await expect(
    page.getByRole("tab", { name: path === pathA ? /甲🙂\.md/u : /乙\.md/u }),
  ).toBeVisible();
}
async function close(page: Page, name = "甲🙂.md") {
  await page.getByRole("button", { name: `关闭 ${name}`, exact: true }).click();
  await expect(page.getByRole("tab", { name, exact: true })).toHaveCount(0);
}
async function invokeReopen(
  page: Page,
  entry: "menu" | "palette" | "shortcut",
) {
  if (entry === "shortcut") return page.keyboard.press("ControlOrMeta+Shift+t");
  if (entry === "menu") {
    await page.locator(".file-menu > summary").click();
    return reopenButton(page).click();
  }
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("重新打开关闭的文件");
  await palette
    .getByRole("option", { name: "文件：重新打开关闭的文件", exact: true })
    .click();
}
async function readCount(page: Page) {
  return page.evaluate(
    () =>
      window.reopenScenario.calls.filter(
        (call) => call.command === "open_recent_document",
      ).length,
  );
}

for (const [mode, entry] of [
  ["源码", "menu"],
  ["混合", "palette"],
  ["双栏", "shortcut"],
] as const)
  test(`reopens from ${entry} in ${mode} using fresh disk content`, async ({
    page,
  }) => {
    await start(page, mode);
    await expect(reopenButton(page)).toHaveCount(1);
    await expect(reopenButton(page)).toBeDisabled();
    await open(page);
    await close(page);
    await page.evaluate(
      ({ pathA }) =>
        (window.reopenScenario.files[pathA] = "外部更新🙂\n\n新的磁盘正文"),
      { pathA },
    );
    await invokeReopen(page, entry);
    await expect(page.getByRole("tab")).toHaveCount(1);
    await expect.poll(() => source(page)).toBe("外部更新🙂\n\n新的磁盘正文");
    expect(await readCount(page)).toBe(1);
    await expect(reopenButton(page)).toBeDisabled();
  });

test("reopens several closed files in reverse closing order", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await open(page, pathB);
  await close(page, "甲🙂.md");
  await close(page, "乙.md");
  await invokeReopen(page, "shortcut");
  await expect.poll(() => source(page)).toBe("乙文件正文");
  await invokeReopen(page, "shortcut");
  await expect.poll(() => source(page)).toBe("# 甲🙂\n\n磁盘原文");
  expect(
    await page.evaluate(() =>
      window.reopenScenario.calls
        .filter((c) => c.command === "open_recent_document")
        .map((c) => c.path),
    ),
  ).toEqual([pathB, pathA]);
  await expect(page.getByRole("tab")).toHaveCount(2);
});

test("confirmed discard reopens disk without resurrecting discarded text", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await editor(page).fill("已明确放弃的未保存修改");
  await close(page);
  expect(await page.evaluate(() => window.reopenScenario.prompts.length)).toBe(
    1,
  );
  await invokeReopen(page, "shortcut");
  await expect.poll(() => source(page)).toBe("# 甲🙂\n\n磁盘原文");
});

test("canceled close does not add history or lose dirty text", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await editor(page).fill("保留未保存修改");
  await page.evaluate(() => (window.reopenScenario.confirm = false));
  await page.getByRole("button", { name: "关闭 甲🙂.md", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.reopenScenario.prompts.length))
    .toBe(1);
  await expect(reopenButton(page)).toBeDisabled();
  await expect.poll(() => source(page)).toBe("保留未保存修改");
});

test("closing an untitled draft does not expose discarded draft text in history", async ({
  page,
}) => {
  await start(page);
  await editor(page).fill("未命名且已放弃的内容");
  await page
    .getByRole("button", { name: "关闭 未命名 1", exact: true })
    .click();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(reopenButton(page)).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+Shift+t");
  expect(await readCount(page)).toBe(0);
});

test("failed disk read retains history and current dirty tab for retry", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await close(page);
  await editor(page).fill("另一个未保存文档");
  await page.evaluate(() => (window.reopenScenario.failOpen = true));
  await invokeReopen(page, "shortcut");
  await expect(
    page.getByText("打开失败：文件不存在或读取失败", { exact: true }),
  ).toBeVisible();
  await expect(reopenButton(page)).toBeEnabled();
  await expect.poll(() => source(page)).toBe("另一个未保存文档");
  await page.evaluate(() => (window.reopenScenario.failOpen = false));
  await invokeReopen(page, "shortcut");
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect.poll(() => source(page)).toBe("# 甲🙂\n\n磁盘原文");
  await page.getByRole("tab", { name: /未命名/u }).click();
  await expect.poll(() => source(page)).toBe("另一个未保存文档");
});

test("manually reopened dirty tab is activated without rereading or duplication", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await close(page);
  await open(page);
  await editor(page).fill("再次打开后的未保存修改");
  await invokeReopen(page, "shortcut");
  await expect.poll(() => source(page)).toBe("再次打开后的未保存修改");
  await expect(page.getByRole("tab")).toHaveCount(1);
  expect(await readCount(page)).toBe(0);
  await expect(reopenButton(page)).toBeDisabled();
});

test("repeated requests during a pending read perform only one disk read", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await close(page);
  await page.evaluate(() => (window.reopenScenario.holdOpen = true));
  await invokeReopen(page, "shortcut");
  await expect.poll(() => readCount(page)).toBe(1);
  await page.keyboard.press("ControlOrMeta+Shift+t");
  await expect(reopenButton(page)).toBeDisabled();
  expect(await readCount(page)).toBe(1);
  await page.evaluate(() => window.reopenScenario.finishOpen());
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect.poll(() => source(page)).toBe("# 甲🙂\n\n磁盘原文");
});

test("waits for old authorization release before reacquiring the file", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await page.evaluate(() => (window.reopenScenario.holdRelease = true));
  await close(page);
  await invokeReopen(page, "shortcut");
  await expect(reopenButton(page)).toBeDisabled();
  expect(await readCount(page)).toBe(0);
  await page.evaluate(() => window.reopenScenario.finishRelease());
  await expect.poll(() => readCount(page)).toBe(1);
  await expect.poll(() => source(page)).toBe("# 甲🙂\n\n磁盘原文");
});

test("failed release leaves a retryable closed file", async ({ page }) => {
  await start(page);
  await open(page);
  await page.evaluate(() => (window.reopenScenario.failRelease = true));
  await close(page);
  await expect(
    page.getByText("关闭了标签页，但释放文件授权失败：释放失败", {
      exact: true,
    }),
  ).toBeVisible();
  await page.evaluate(() => (window.reopenScenario.failRelease = false));
  await invokeReopen(page, "shortcut");
  await expect.poll(() => source(page)).toBe("# 甲🙂\n\n磁盘原文");
});

test("external open while rereading preserves its newer dirty editor", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await close(page);
  await page.evaluate(() => (window.reopenScenario.holdOpen = true));
  await invokeReopen(page, "shortcut");
  await expect.poll(() => readCount(page)).toBe(1);
  await page.evaluate((path) => window.reopenScenario.emit(path), pathA);
  await expect(page.getByRole("tab")).toHaveCount(1);
  await editor(page).fill("外部打开后的新修改");
  await page.evaluate(() => window.reopenScenario.finishOpen());
  await expect(reopenButton(page)).toBeDisabled();
  await expect.poll(() => source(page)).toBe("外部打开后的新修改");
  await expect(page.getByRole("tab")).toHaveCount(1);
});

test("modal dialog keeps reopen shortcut from changing documents", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await close(page);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await page.keyboard.press("ControlOrMeta+Shift+t");
  await expect(palette).toBeVisible();
  expect(await readCount(page)).toBe(0);
  await page.keyboard.press("Escape");
  await invokeReopen(page, "shortcut");
  await expect.poll(() => readCount(page)).toBe(1);
});

test("reopen history stays within the current app session", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await close(page);
  await expect(reopenButton(page)).toBeEnabled();
  await page.reload();
  await expect(reopenButton(page)).toBeDisabled();
});

test("same-task repeated menu requests cannot start duplicate reads", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await close(page);
  await page.evaluate(() => (window.reopenScenario.holdOpen = true));
  await reopenButton(page).evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect.poll(() => readCount(page)).toBe(1);
  await page.evaluate(() => window.reopenScenario.finishOpen());
  await expect.poll(() => source(page)).toBe("# 甲🙂\n\n磁盘原文");
  await expect(page.getByRole("tab")).toHaveCount(1);
});

test("saved custom shortcut replaces the default reopen chord", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const settings = JSON.parse(
      localStorage.getItem("mdeditor.settings.v2") ?? "{}",
    ) as { shortcuts?: Record<string, string> };
    settings.shortcuts = {
      ...settings.shortcuts,
      reopenClosedFile: "Mod-Alt-t",
    };
    localStorage.setItem("mdeditor.settings.v2", JSON.stringify(settings));
  });
  await page.reload();
  await expect(
    page.locator('[data-shortcut-action="openDocument"]'),
  ).toBeEnabled();
  await open(page);
  await close(page);
  await page.keyboard.press("ControlOrMeta+Shift+t");
  expect(await readCount(page)).toBe(0);
  await expect(reopenButton(page)).toBeEnabled();
  await page.keyboard.press("ControlOrMeta+Alt+t");
  await expect.poll(() => readCount(page)).toBe(1);
  await expect.poll(() => source(page)).toBe("# 甲🙂\n\n磁盘原文");
});

test("reopened unsafe line endings remain read-only", async ({ page }) => {
  await start(page);
  await open(page);
  await close(page);
  await page.evaluate(
    (path) => (window.reopenScenario.files[path] = "甲\r乙"),
    pathA,
  );
  await invokeReopen(page, "shortcut");
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await expect(
    page.getByText(
      "文件包含当前版本不能安全回写的编码或换行符，已用只读模式打开。",
      { exact: true },
    ),
  ).toBeVisible();
  expect(await readCount(page)).toBe(1);
});

test("Meta Shift T dispatches the same app command", async ({ page }) => {
  await start(page);
  await open(page);
  await close(page);
  await page.keyboard.press("Meta+Shift+t");
  await expect.poll(() => readCount(page)).toBe(1);
  await expect.poll(() => source(page)).toBe("# 甲🙂\n\n磁盘原文");
});

test("synthetic composing keys leave reopen history untouched", async ({
  page,
}) => {
  await start(page);
  await open(page);
  await close(page);
  await page.evaluate(() => {
    for (const keyCode of [84, 229])
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "T",
          code: "KeyT",
          keyCode,
          ctrlKey: true,
          shiftKey: true,
          isComposing: true,
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  expect(await readCount(page)).toBe(0);
  await expect(reopenButton(page)).toBeEnabled();
  await invokeReopen(page, "shortcut");
  await expect.poll(() => readCount(page)).toBe(1);
});

test("web-only mode exposes an unavailable reopen command", async ({
  page,
}) => {
  await page.goto("/");
  await expect(reopenButton(page)).toBeDisabled();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("重新打开关闭的文件");
  await expect(
    palette.getByRole("option", {
      name: "文件：重新打开关闭的文件",
      exact: true,
    }),
  ).toBeDisabled();
});
