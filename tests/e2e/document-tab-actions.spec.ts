import { expect, test, type Page } from "@playwright/test";

const pageErrors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.stack ?? String(error)));
});
test.afterEach(({ page }) => expect(pageErrors.get(page)).toEqual([]));

const fixedHistoryTime = new Date("2026-11-18T00:00:00Z");

type TabConfirmation = {
  message: string;
  resolve: (answer: boolean) => void;
  reject: (error: Error) => void;
};
declare global {
  interface Window {
    tabActionConfirmations: TabConfirmation[];
  }
}
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const closeButton = (page: Page) =>
  page.locator('[data-shortcut-action="closeDocument"]');
const navigationButton = (page: Page, direction: "next" | "previous") =>
  page.locator(`[data-document-navigation="${direction}"]`);
async function start(
  page: Page,
  mode = "源码",
  shortcut?: string,
  mac = false,
) {
  await page.addInitScript(
    ({ shortcut, platform }) => {
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        value: platform,
      });
      window.tabActionConfirmations = [];
      window.confirm = ((message: string) =>
        new Promise<boolean>((resolve, reject) =>
          window.tabActionConfirmations.push({ message, resolve, reject }),
        )) as unknown as typeof window.confirm;
      if (shortcut)
        localStorage.setItem(
          "mdeditor.settings.v2",
          JSON.stringify({ shortcuts: { closeDocument: shortcut } }),
        );
    },
    { shortcut, platform: mac ? "MacIntel" : "Win32" },
  );
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("First alpha");
  await expect(page.getByRole("tab")).toHaveCount(1);
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await expect(
    page.getByRole("radio", { name: mode, exact: true }),
  ).toBeChecked();
}
async function add(page: Page, text: string) {
  await page.locator(".file-menu > summary").click();
  await page.locator('[data-shortcut-action="newDocument"]').click();
  if (text) await editor(page).fill(text);
}
async function startThree(page: Page, mode = "源码", mac = false) {
  await start(page, "源码", undefined, mac);
  await add(page, "Second beta");
  await add(page, "Third gamma");
  await expect(page.getByRole("tab")).toHaveCount(3);
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await expect(
    page.getByRole("radio", { name: mode, exact: true }),
  ).toBeChecked();
}
async function source(page: Page) {
  const apple = await page.evaluate(() =>
    /Mac|iPhone|iPad|iPod/u.test(navigator.platform),
  );
  await editor(page).press(apple ? "Meta+a" : "Control+a");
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
async function answer(page: Page, accepted: boolean, index = 0) {
  await page.evaluate(
    ({ accepted, index }) =>
      window.tabActionConfirmations[index]!.resolve(accepted),
    { accepted, index },
  );
}
async function expectPrompt(page: Page, count = 1) {
  await expect
    .poll(() => page.evaluate(() => window.tabActionConfirmations.length))
    .toBe(count);
}
async function frames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

test(
  "ordinary pointer tab switching separates rapid editing sessions for undo",
  { tag: "@history-control" },
  async ({ page }) => {
    // Fix only Date, so history transactions deterministically share a timestamp.
    await page.clock.setFixedTime(fixedHistoryTime);
    await start(page);
    await add(page, "Second beta");
    await page.getByRole("tab").first().click();
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("!");
    await expect.poll(() => source(page)).toBe("First alpha!");
    await editor(page).press("Control+z");
    await expect.poll(() => source(page)).toBe("First alpha");
  },
);
type Entry = "keyboard" | "menu" | "palette";
async function closeActive(page: Page, entry: Entry) {
  if (entry === "keyboard") return page.keyboard.press("Control+w");
  if (entry === "menu") {
    await page.locator(".file-menu > summary").click();
    return closeButton(page).click();
  }
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("关闭当前文档");
  await palette
    .getByRole("option", { name: "文件：关闭当前文档", exact: true })
    .click();
}
async function navigate(
  page: Page,
  direction: "next" | "previous",
  entry: Entry,
) {
  if (entry === "keyboard")
    return page.keyboard.press(
      direction === "next" ? "Control+Tab" : "Control+Shift+Tab",
    );
  if (entry === "menu") {
    await page.locator(".file-menu > summary").click();
    return navigationButton(page, direction).click();
  }
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  const label = direction === "next" ? "下一个文档" : "上一个文档";
  await palette.getByRole("combobox").fill(label);
  await palette
    .getByRole("option", { name: `文件：${label}`, exact: true })
    .click();
}

for (const mode of ["源码", "混合", "双栏"]) {
  test(
    `direct close menu in ${mode}`,
    { tag: "@baseline-gap" },
    async ({ page }) => {
      await start(page, mode);
      await expect(closeButton(page)).toHaveCount(1);
      await closeActive(page, "menu");
      await expectPrompt(page);
      await answer(page, true);
      await expect(page.getByRole("tab")).toHaveCount(0);
    },
  );
  test(
    `document cycling from keyboard in ${mode}`,
    { tag: "@baseline-gap" },
    async ({ page }) => {
      await page.clock.setFixedTime(fixedHistoryTime);
      await startThree(page, mode);
      await navigate(page, "next", "keyboard");
      await expect(
        page.getByRole("tab", { selected: true }),
      ).toHaveAccessibleName(/未命名 1/u);
      await navigate(page, "previous", "keyboard");
      await expect(
        page.getByRole("tab", { selected: true }),
      ).toHaveAccessibleName(/未命名 3/u);
      await frames(page);
      await expect(editor(page)).toBeFocused();
      await page.keyboard.type("!");
      await expect.poll(() => source(page)).toBe("Third gamma!");
      await editor(page).press("Control+z");
      await expect.poll(() => source(page)).toBe("Third gamma");
    },
  );
}

for (const mode of ["源码", "混合", "双栏"])
  for (const entry of ["keyboard", "menu", "palette"] as const)
    test(`close active document from ${entry} in ${mode} resumes typing in the survivor`, async ({
      page,
    }) => {
      await page.clock.setFixedTime(fixedHistoryTime);
      await start(page);
      await add(page, "Second beta");
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await closeActive(page, entry);
      await expectPrompt(page);
      await answer(page, true);
      await expect(page.getByRole("tab")).toHaveCount(1);
      await frames(page);
      await expect(editor(page)).toBeFocused();
      await page.keyboard.type("!");
      await expect.poll(() => source(page)).toBe("First alpha!");
      await editor(page).press("Control+z");
      await expect.poll(() => source(page)).toBe("First alpha");
    });

for (const mode of ["源码", "混合", "双栏"])
  for (const entry of ["menu", "palette"] as const)
    test(`cycle documents from ${entry} in ${mode} preserves each editor and history`, async ({
      page,
    }) => {
      await page.clock.setFixedTime(fixedHistoryTime);
      await startThree(page, mode);
      await navigate(page, "next", entry);
      await expect(
        page.getByRole("tab", { selected: true }),
      ).toHaveAccessibleName(/未命名 1/u);
      await navigate(page, "previous", entry);
      await expect(
        page.getByRole("tab", { selected: true }),
      ).toHaveAccessibleName(/未命名 3/u);
      await navigate(page, "previous", entry);
      await expect(
        page.getByRole("tab", { selected: true }),
      ).toHaveAccessibleName(/未命名 2/u);
      await frames(page);
      await expect(editor(page)).toBeFocused();
      await page.keyboard.type("!");
      await expect.poll(() => source(page)).toBe("Second beta!");
      await editor(page).press("Control+z");
      await expect.poll(() => source(page)).toBe("Second beta");
      await expect(page.getByRole("tab")).toHaveCount(3);
      expect(
        await page.evaluate(() => window.tabActionConfirmations.length),
      ).toBe(0);
    });

test("queued same-task navigation advances twice instead of repeating a stale target", async ({
  page,
}) => {
  await startThree(page);
  await navigationButton(page, "next").evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(
    /未命名 2/u,
  );
  await frames(page);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("!");
  await expect.poll(() => source(page)).toBe("Second beta!");
});

test("cycling restores a backward selection and keeps independent edit history", async ({
  page,
}) => {
  await startThree(page);
  await page.getByRole("tab").first().click();
  await editor(page).press("End");
  await editor(page).press("Shift+Home");
  await navigate(page, "next", "keyboard");
  await navigate(page, "previous", "keyboard");
  await frames(page);
  await page.keyboard.type("Replacement");
  await expect.poll(() => source(page)).toBe("Replacement");
  await editor(page).press("Control+z");
  await expect.poll(() => source(page)).toBe("First alpha");
  await page.getByRole("tab").nth(1).click();
  await expect.poll(() => source(page)).toBe("Second beta");
});

test("canceling keyboard close keeps dirty text and permits continued input", async ({
  page,
}) => {
  await start(page);
  await closeActive(page, "keyboard");
  await expectPrompt(page);
  await answer(page, false);
  await frames(page);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("!");
  await expect.poll(() => source(page)).toBe("First alpha!");
  await expect(page.getByRole("tab")).toHaveCount(1);
});

test(
  "canceling file menu close leaves a reachable editing focus",
  { tag: "@focus-control" },
  async ({ page }) => {
    await start(page);
    await closeActive(page, "menu");
    await expectPrompt(page);
    await answer(page, false);
    await frames(page);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("!");
    await expect.poll(() => source(page)).toBe("First alpha!");
  },
);

test("keyboard close preserves changes made while its confirmation waits", async ({
  page,
}) => {
  await start(page);
  await closeActive(page, "keyboard");
  await expectPrompt(page);
  await editor(page).fill("New revision during confirmation");
  await answer(page, true);
  await expect(
    page.getByText(
      "文档在关闭确认期间已变化，已保留最新内容。请重新关闭以确认。",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await closeActive(page, "keyboard");
  await expectPrompt(page, 2);
  await answer(page, true, 1);
  await expect(page.getByRole("tab")).toHaveCount(0);
});

test("repeated close requests share confirmation and retain a newly added dirty tab", async ({
  page,
}) => {
  await start(page);
  await closeActive(page, "keyboard");
  await closeActive(page, "keyboard");
  await expectPrompt(page);
  await add(page, "New independent dirty document");
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect.poll(() => source(page)).toBe("New independent dirty document");
});

test("closing an old requested tab preserves a later search focus in another tab", async ({
  page,
}) => {
  await startThree(page);
  await closeActive(page, "keyboard");
  await expectPrompt(page);
  await page.getByRole("tab").first().click();
  await editor(page).press("Control+f");
  const find = page.getByRole("textbox", { name: "查找", exact: true });
  await find.fill("alpha");
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(2);
  await frames(page);
  await expect(find).toBeFocused();
  await expect(find).toHaveValue("alpha");
  await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(
    /未命名 1/u,
  );
});

test("confirmation failure is retryable from the new close entry", async ({
  page,
}) => {
  await start(page);
  await closeActive(page, "keyboard");
  await expectPrompt(page);
  await page.evaluate(() =>
    window.tabActionConfirmations[0]!.reject(new Error("dialog unavailable")),
  );
  await expect(
    page.getByText("无法显示关闭确认：dialog unavailable", { exact: true }),
  ).toBeVisible();
  await closeActive(page, "keyboard");
  await expectPrompt(page, 2);
  await answer(page, true, 1);
  await expect(page.getByRole("tab")).toHaveCount(0);
});

test("single document navigation and standby close stay unavailable", async ({
  page,
}) => {
  await start(page);
  await expect(navigationButton(page, "next")).toBeDisabled();
  await expect(navigationButton(page, "previous")).toBeDisabled();
  await navigate(page, "next", "keyboard");
  await expect.poll(() => source(page)).toBe("First alpha");
  await closeActive(page, "keyboard");
  await expectPrompt(page);
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(closeButton(page)).toBeDisabled();
  await closeActive(page, "keyboard");
  expect(await page.evaluate(() => window.tabActionConfirmations.length)).toBe(
    1,
  );
  await add(page, "");
  await expect(page.getByRole("tab")).toHaveCount(1);
  await closeActive(page, "keyboard");
  await expect(page.getByRole("tab")).toHaveCount(0);
  expect(await page.evaluate(() => window.tabActionConfirmations.length)).toBe(
    1,
  );
});

test("modal command input blocks document close and navigation", async ({
  page,
}) => {
  await startThree(page);
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("draft query");
  await page.keyboard.press("Control+w");
  await page.keyboard.press("Control+Tab");
  await expect(palette).toBeVisible();
  await expect(palette.getByRole("combobox")).toHaveValue("draft query");
  await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(
    /未命名 3/u,
  );
  expect(await page.evaluate(() => window.tabActionConfirmations.length)).toBe(
    0,
  );
});

test("held shortcut repeats neither close nor cycle another document", async ({
  page,
}) => {
  await startThree(page);
  await editor(page).evaluate((element) => {
    for (const key of ["w", "Tab"])
      element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          ctrlKey: true,
          repeat: true,
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(
    /未命名 3/u,
  );
  expect(await page.evaluate(() => window.tabActionConfirmations.length)).toBe(
    0,
  );
});

test("custom close binding replaces the default and is searchable", async ({
  page,
}) => {
  await start(page, "源码", "Mod-Alt-w");
  await editor(page).evaluate((element) =>
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "w",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(await page.evaluate(() => window.tabActionConfirmations.length)).toBe(
    0,
  );
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("Ctrl Alt W");
  await expect(
    palette.getByRole("option", { name: "文件：关闭当前文档", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+Alt+w");
  await expectPrompt(page);
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(0);
});

for (const state of ["flag", "processed", "owner"])
  test(`document shortcuts retain composing input ownership: ${state}`, async ({
    page,
  }) => {
    await startThree(page);
    await editor(page).evaluate((element, state) => {
      if (state === "owner")
        element.dispatchEvent(
          new CompositionEvent("compositionstart", { bubbles: true }),
        );
      for (const key of ["w", "Tab"])
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            ctrlKey: true,
            isComposing: state === "flag",
            keyCode: state === "processed" ? 229 : key === "w" ? 87 : 9,
            bubbles: true,
            cancelable: true,
          }),
        );
    }, state);
    await expect(
      page.getByRole("tab", { selected: true }),
    ).toHaveAccessibleName(/未命名 3/u);
    expect(
      await page.evaluate(() => window.tabActionConfirmations.length),
    ).toBe(0);
  });

test("Mac document cycling preserves the existing inline-code chord", async ({
  page,
}) => {
  await startThree(page, "源码", true);
  await page.keyboard.press("Meta+Backquote");
  await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(
    /未命名 1/u,
  );
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox").fill("Ctrl Tab");
  await expect(
    palette.getByRole("option", { name: "文件：下一个文档", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  await editor(page).press("Home");
  await page.keyboard.press("Meta+Shift+Backquote");
  await page.keyboard.type("CODE");
  await expect.poll(() => source(page)).toBe("`CODE`First alpha");
  await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(
    /未命名 1/u,
  );
  await page.keyboard.press("Control+Shift+Tab");
  await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(
    /未命名 3/u,
  );
});

test("Meta W uses the same protected close operation", async ({ page }) => {
  await start(page);
  await page.keyboard.press("Meta+w");
  await expectPrompt(page);
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(0);
});

type NativeTabScenario = {
  commands: string[];
  text: string;
  holdOpen: boolean;
  holdRecovery: boolean;
  resolveOpen: () => void;
  resolveRecovery: () => void;
  closedGrant: boolean;
};
declare global {
  interface Window {
    nativeTabScenario: NativeTabScenario;
  }
}
async function nativeStart(
  page: Page,
  options: {
    text?: string;
    holdRecovery?: boolean;
    outsideRecent?: boolean;
  } = {},
) {
  await page.addInitScript((options) => {
    Object.assign(window, { isTauri: true });
    let callbackId = 0;
    window.nativeTabScenario = {
      commands: [],
      text: options.text ?? "Native disk text",
      holdOpen: false,
      holdRecovery: options.holdRecovery ?? false,
      resolveOpen: () => {},
      resolveRecovery: () => {},
      closedGrant: false,
    };
    const opened = () => ({
      path: "C:\\验收\\tab-actions.md",
      bytes: btoa(
        String.fromCharCode(
          ...new TextEncoder().encode(window.nativeTabScenario.text),
        ),
      ),
      diskFingerprint: window.nativeTabScenario.text,
    });
    Object.assign(window, {
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
      __TAURI_INTERNALS__: {
        transformCallback: () => ++callbackId,
        invoke: async (
          command: string,
          args?: { rememberClosed?: boolean; reopenClosed?: boolean },
        ) => {
          const state = window.nativeTabScenario;
          state.commands.push(command);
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
            case "get_docx_reference_template":
              return null;
            case "release_document_authorization":
              state.closedGrant = args?.rememberClosed === true;
              return null;
            case "plugin:dialog|message":
              return "Ok";
            case "get_pandoc_status":
              return { available: false, version: null };
            case "restore_application_session":
              return {
                workspace: null,
                editorMode: "hybrid",
                viewLayout: "single",
                documents: [],
                activePath: null,
                warnings: [],
              };
            case "load_recovery_snapshot":
              if (state.holdRecovery)
                await new Promise<void>(
                  (resolve) => (state.resolveRecovery = resolve),
                );
              return null;
            case "open_startup_documents":
              return [{ kind: "opened", document: opened() }];
            case "list_recent_documents":
              return [];
            case "open_recent_document":
              if (
                options.outsideRecent &&
                !(state.closedGrant && args?.reopenClosed)
              )
                throw new Error("拒绝打开不在最近文件记录中的路径");
              state.closedGrant = false;
              return opened();
            case "read_authorized_document":
              return opened();
            case "open_document":
              if (state.holdOpen)
                await new Promise<void>(
                  (resolve) => (state.resolveOpen = resolve),
                );
              return null;
            default:
              throw new Error(`Unexpected mock command: ${command}`);
          }
        },
      },
    });
  }, options);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      value: "Win32",
    }),
  );
  await page.goto("/");
  if (!options.holdRecovery) {
    await expect(page.getByRole("tab")).toHaveCount(1);
    await page.getByRole("radio", { name: "源码", exact: true }).click();
  }
}

test("keyboard close and reopen use fresh native file data without recovering discarded text", async ({
  page,
}) => {
  await nativeStart(page);
  await editor(page).fill("Explicitly discarded text");
  await page.keyboard.press("Control+w");
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.evaluate(
    () => (window.nativeTabScenario.text = "Updated disk text"),
  );
  await page.keyboard.press("Control+Shift+t");
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect.poll(() => source(page)).toBe("Updated disk text");
  const calls = await page.evaluate(() => window.nativeTabScenario.commands);
  expect(
    calls.filter((c) => c === "release_document_authorization"),
  ).toHaveLength(1);
  expect(calls.filter((c) => c === "open_recent_document")).toHaveLength(1);
});

test("read-only file can close while text edits remain unavailable", async ({
  page,
}) => {
  await nativeStart(page, { text: "原文\r只读" });
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await expect(closeButton(page)).toBeEnabled();
  await page.keyboard.press("Control+w");
  await expect(page.getByRole("tab")).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        window.nativeTabScenario.commands.filter(
          (c) => c === "plugin:dialog|message",
        ).length,
    ),
  ).toBe(0);
});

test(
  "reopen receives a closed-file grant after the older document leaves recent files",
  { tag: "@recent-cap" },
  async ({ page }) => {
    await nativeStart(page, { outsideRecent: true });
    await expect.poll(() => source(page)).toBe("Native disk text");
    await page.keyboard.press("Control+w");
    await expect(page.getByRole("tab")).toHaveCount(0);
    await page.evaluate(
      () => (window.nativeTabScenario.text = "Changed outside MDEditor"),
    );
    await page.keyboard.press("Control+Shift+t");
    await expect(page.getByRole("tab")).toHaveCount(1);
    await expect.poll(() => source(page)).toBe("Changed outside MDEditor");
  },
);

test("pending native read disables close and navigation until cancellation completes", async ({
  page,
}) => {
  await nativeStart(page);
  await page.evaluate(() => (window.nativeTabScenario.holdOpen = true));
  await page.locator(".file-menu > summary").click();
  await page.locator('[data-shortcut-action="openDocument"]').click();
  await expect(closeButton(page)).toBeDisabled();
  await page.keyboard.press("Control+w");
  await page.keyboard.press("Control+Tab");
  await expect(page.getByRole("tab")).toHaveCount(1);
  expect(
    await page.evaluate(() =>
      window.nativeTabScenario.commands.includes(
        "release_document_authorization",
      ),
    ),
  ).toBe(false);
  await page.evaluate(() => window.nativeTabScenario.resolveOpen());
  await expect(closeButton(page)).toBeEnabled();
  await expect.poll(() => source(page)).toBe("Native disk text");
});

test("recovery readiness guards document actions before startup files are accepted", async ({
  page,
}) => {
  await nativeStart(page, { holdRecovery: true });
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.nativeTabScenario.commands.includes("load_recovery_snapshot"),
      ),
    )
    .toBe(true);
  await expect(closeButton(page)).toBeDisabled();
  await expect(navigationButton(page, "next")).toBeDisabled();
  await page.keyboard.press("Control+w");
  await page.keyboard.press("Control+Tab");
  await expect(page.getByRole("tab")).toHaveCount(0);
  await page.evaluate(() => window.nativeTabScenario.resolveRecovery());
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(closeButton(page)).toBeEnabled();
  expect(
    await page.evaluate(() =>
      window.nativeTabScenario.commands.includes(
        "release_document_authorization",
      ),
    ),
  ).toBe(false);
});

const tabTable = "| A | B |\n| --- | --- |\n| X | Y |";
async function tableDocument(page: Page) {
  await start(page);
  await add(page, tabTable);
  await editor(page).press("Control+Home");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await page
    .getByRole("group", { name: "Markdown 表格" })
    .getByRole("cell", { name: "X", exact: true })
    .click();
  await expect(page.locator(".cm-md-cell-input")).toBeFocused();
  await page.locator(".cm-md-cell-input").press("End");
}
test("document cycling from a table input restores its caret and independent undo", async ({
  page,
}) => {
  await tableDocument(page);
  await page.keyboard.press("Control+Tab");
  await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(
    /未命名 1/u,
  );
  await page.keyboard.press("Control+Shift+Tab");
  await frames(page);
  await expect(page.locator(".cm-md-cell-input")).toBeFocused();
  await page.keyboard.type("!");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect.poll(() => source(page)).toBe(tabTable.replace(" X ", " X! "));
  await editor(page).press("Control+z");
  await expect.poll(() => source(page)).toBe(tabTable);
});
test("keyboard closing from a table input resumes editing the surviving document", async ({
  page,
}) => {
  await tableDocument(page);
  await page.keyboard.press("Control+w");
  await expectPrompt(page);
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(1);
  await frames(page);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("!");
  await expect.poll(() => source(page)).toBe("First alpha!");
});

test("narrow file menu exposes keyboard-operable tab navigation and close", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await startThree(page);
  await page.locator(".file-menu > summary").press("Enter");
  await page.keyboard.press("Tab");
  await expect(
    page.locator('[data-shortcut-action="newDocument"]'),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(closeButton(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(navigationButton(page, "previous")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { selected: true })).toHaveAccessibleName(
    /未命名 2/u,
  );
  await expect(editor(page)).toBeFocused();
  await page.locator(".file-menu > summary").press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(closeButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expectPrompt(page);
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect.poll(() => source(page)).toBe("Third gamma");
});
