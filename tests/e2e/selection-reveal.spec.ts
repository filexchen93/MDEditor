import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Script } from "node:vm";
import { expect, test, type Page } from "@playwright/test";
import ts from "typescript";

const padding = Array.from(
  { length: 260 },
  (_, i) => `Paragraph ${i} 中文🙂.\n\n`,
).join("");
const original = padding + "Target 中文🙂 value";
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const scroller = (page: Page) => page.locator(".cm-scroller:visible").first();
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const frame = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
async function start(page: Page, mode: string, text = original, mac = false) {
  await page.addInitScript(
    (platform) =>
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        value: platform,
      }),
    mac ? "MacIntel" : "Win32",
  );
  await page.goto("/");
  await page.locator("details.file-menu > summary").click();
  await page
    .locator('details.file-menu [data-shortcut-action="newDocument"]')
    .click();
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await editor(page).press(mac ? "Meta+End" : "Control+End");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await frame(page);
}
async function selectValue(page: Page, backward: boolean) {
  if (backward)
    for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
  else {
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
    for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowRight");
  }
}
async function away(page: Page) {
  await scroller(page).evaluate((element) => {
    element.scrollTop = 0;
    element.dispatchEvent(new Event("scroll"));
  });
  await frame(page);
  await expect
    .poll(() => scroller(page).evaluate((element) => element.scrollTop))
    .toBeLessThan(5);
}
async function invoke(page: Page, entry: string, mac = false) {
  if (entry === "keyboard")
    await page.keyboard.press(mac ? "Meta+j" : "Control+j");
  else {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    await page
      .getByRole("combobox", { name: "搜索命令" })
      .fill(mac ? "Command J" : "跳转到选区");
    const command = page.getByRole("option", {
      name: "编辑：跳转到选区",
      exact: true,
    });
    await expect(command).toBeVisible();
    await command.click();
  }
}
async function visibleTarget(page: Page, text = "Target 中文🙂 value") {
  const line = page.locator(".cm-line:visible").filter({ hasText: text });
  await expect(line).toHaveCount(1);
  await expect
    .poll(async () => {
      const bounds = await line.boundingBox(),
        viewport = await scroller(page).boundingBox();
      return (
        !!bounds &&
        !!viewport &&
        bounds.y >= viewport.y &&
        bounds.y + bounds.height <= viewport.y + viewport.height
      );
    })
    .toBe(true);
}
async function selection(page: Page) {
  return editor(page).evaluate((element) => {
    const range = element.ownerDocument.getSelection();
    return {
      text: range?.toString(),
      backward:
        !!range &&
        range.anchorNode === range.focusNode &&
        range.anchorOffset > range.focusOffset,
    };
  });
}
async function source(page: Page, mac = false) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press(mac ? "Meta+a" : "Control+a");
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
async function history(page: Page, text = original, mac = false) {
  await page.keyboard.insertText("新🙂");
  expect(await source(page, mac)).toBe(text.slice(0, -5) + "新🙂");
  await editor(page).press(mac ? "Meta+z" : "Control+z");
  expect(await source(page, mac)).toBe(text);
}

for (const mode of ["源码", "混合", "双栏"])
  for (const backward of [false, true])
    for (const entry of ["keyboard", "palette"])
      test(`selection reveal ${mode} ${backward ? "backward" : "forward"} via ${entry} preserves selection and history`, async ({
        page,
      }, info) => {
        await start(page, mode);
        await selectValue(page, backward);
        await away(page);
        await invoke(page, entry);
        await visibleTarget(page);
        await expect(editor(page)).toBeFocused();
        expect(await selection(page)).toEqual({ text: "value", backward });
        await history(page);
        await writeFile(
          info.outputPath("selection-proof.json"),
          JSON.stringify(
            {
              family: "prose",
              mode,
              backward,
              entry,
              sourceSha256: hash(original),
              selectionPreserved: true,
              historyPreserved: true,
            },
            null,
            2,
          ),
        );
      });

for (const entry of ["keyboard", "palette"])
  test(`selection reveal table via ${entry} preserves cell direction and continued typing`, async ({
    page,
  }, info) => {
    const text =
      padding + "| A | B |\n| --- | --- |\n| 中文🙂 | value |\n\nAfter";
    await start(page, "混合", text);
    const table = page.getByRole("group", { name: "Markdown 表格" });
    await table.getByRole("cell", { name: "value", exact: true }).click();
    const input = table.locator("textarea");
    await expect(input).toBeFocused();
    await input.evaluate((element: HTMLTextAreaElement) => {
      element.setSelectionRange(0, 5, "backward");
      element.dispatchEvent(new Event("select", { bubbles: true }));
    });
    await away(page);
    await invoke(page, entry);
    await expect(input).toBeFocused();
    await expect(input).toBeInViewport();
    expect(
      await input.evaluate((element: HTMLTextAreaElement) => [
        element.value.slice(element.selectionStart, element.selectionEnd),
        element.selectionDirection,
      ]),
    ).toEqual(["value", "backward"]);
    await page.keyboard.insertText("新🙂");
    expect(await source(page)).toBe(text.replace("value", "新🙂"));
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(text);
    await writeFile(
      info.outputPath("selection-proof.json"),
      JSON.stringify(
        {
          family: "table",
          entry,
          sourceSha256: hash(text),
          selectionPreserved: true,
          historyPreserved: true,
        },
        null,
        2,
      ),
    );
  });

async function readonlyWorkspace(page: Page, text: string) {
  const file = await readFile(
      new URL("./desktop.spec.ts", import.meta.url),
      "utf8",
    ),
    ast = ts.createSourceFile(
      "desktop.spec.ts",
      file,
      ts.ScriptTarget.Latest,
      true,
    );
  const declaration = ast.statements.find(
    (node) =>
      ts.isFunctionDeclaration(node) &&
      node.name?.text === "installNativeAdapterMock",
  );
  if (!declaration)
    throw new Error("Missing existing native workspace fixture");
  const compiled = ts.transpileModule(declaration.getText(ast), {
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
    options: { startupMarkdown: string },
  ) => Promise<void>;
  await install(page, { startupMarkdown: text });
}
for (const entry of ["keyboard", "palette"])
  test(`selection reveal readonly via ${entry} remains navigable without edits`, async ({
    page,
  }, info) => {
    const text = original + "\r只读";
    await readonlyWorkspace(page, text);
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "platform", {
        configurable: true,
        value: "Win32",
      }),
    );
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await expect(editor(page)).toHaveAttribute("contenteditable", "false");
    await editor(page).focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("Shift+ArrowLeft");
    await away(page);
    await invoke(page, entry);
    await visibleTarget(page, "只读");
    await expect(editor(page)).toBeFocused();
    expect((await selection(page)).text).toBe("只读");
    expect(await source(page)).toBe(text);
    await writeFile(
      info.outputPath("selection-proof.json"),
      JSON.stringify(
        {
          family: "readonly",
          entry,
          sourceSha256: hash(text),
          sourcePreserved: true,
        },
        null,
        2,
      ),
    );
  });

for (const entry of ["keyboard", "palette"])
  test(`selection reveal Mac ${entry} uses Command J and preserves ordinary Control J`, async ({
    page,
  }, info) => {
    await start(page, "源码", original, true);
    await selectValue(page, true);
    await away(page);
    expect(
      await editor(page).evaluate((element) => {
        const event = new KeyboardEvent("keydown", {
          key: "j",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        });
        element.dispatchEvent(event);
        return event.defaultPrevented;
      }),
    ).toBe(false);
    await invoke(page, entry, true);
    await visibleTarget(page);
    expect(await selection(page)).toEqual({ text: "value", backward: true });
    await history(page, original, true);
    await writeFile(
      info.outputPath("selection-proof.json"),
      JSON.stringify(
        {
          family: "mac",
          entry,
          simulatedPlatform: true,
          sourceSha256: hash(original),
          historyPreserved: true,
        },
        null,
        2,
      ),
    );
  });

for (const later of ["none", "home", "search"])
  test(`selection reveal cancels batched layout restoration and respects later ${later}`, async ({
    page,
  }, info) => {
    await start(page, "源码");
    await selectValue(page, true);
    await away(page);
    await page.evaluate((later) => {
      const target = document.querySelector<HTMLElement>(
        '[aria-label="Markdown 源码编辑器"]',
      );
      const split = [
        ...document.querySelectorAll<HTMLButtonElement>('button[role="radio"]'),
      ].find((button) => button.textContent === "双栏");
      if (!target || !split) throw new Error("Missing public layout controls");
      split.click();
      target.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "j",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      if (later === "home")
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Home",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      if (later === "search")
        [...document.querySelectorAll<HTMLButtonElement>("button")]
          .find((button) => button.textContent === "查找 / 替换")
          ?.click();
    }, later);
    await frame(page);
    if (later === "none") {
      await visibleTarget(page);
      expect((await selection(page)).text).toBe("value");
    }
    if (later === "home") {
      await expect
        .poll(() => scroller(page).evaluate((element) => element.scrollTop))
        .toBeLessThan(5);
      await expect(editor(page)).toBeFocused();
    }
    if (later === "search")
      await expect(
        page.getByRole("textbox", { name: "查找", exact: true }),
      ).toBeFocused();
    expect(await source(page)).toBe(original);
    await writeFile(
      info.outputPath("selection-proof.json"),
      JSON.stringify(
        {
          family: "navigation",
          later,
          sourceSha256: hash(original),
          sourcePreserved: true,
        },
        null,
        2,
      ),
    );
  });

for (const mode of ["源码", "混合", "双栏"])
  test(`selection reveal ${mode} returns a plain caret without selecting text`, async ({
    page,
  }, info) => {
    await start(page, mode);
    await away(page);
    await invoke(page, "keyboard");
    await visibleTarget(page);
    await expect(editor(page)).toBeFocused();
    expect((await selection(page)).text).toBe("");
    await page.keyboard.insertText("新🙂");
    expect(await source(page)).toBe(original + "新🙂");
    await editor(page).press("Control+z");
    expect(await source(page)).toBe(original);
    await writeFile(
      info.outputPath("selection-proof.json"),
      JSON.stringify(
        {
          family: "caret",
          mode,
          sourceSha256: hash(original),
          caretPreserved: true,
          historyPreserved: true,
        },
        null,
        2,
      ),
    );
  });

test("selection reveal empty document keeps its save point and ordinary undo", async ({
  page,
}, info) => {
  await start(page, "源码", "");
  await expect(page.locator(".tab-dirty")).toHaveCount(0);
  await invoke(page, "keyboard");
  await expect(editor(page)).toBeFocused();
  await expect(page.locator(".tab-dirty")).toHaveCount(0);
  await page.keyboard.insertText("A");
  expect(await source(page)).toBe("A");
  await editor(page).press("Control+z");
  expect(await source(page)).toBe("");
  await expect(page.locator(".tab-dirty")).toHaveCount(0);
  await writeFile(
    info.outputPath("selection-proof.json"),
    JSON.stringify(
      {
        family: "empty",
        sourceSha256: hash(""),
        savePointPreserved: true,
        historyPreserved: true,
      },
      null,
      2,
    ),
  );
});

test("selection reveal preserves multiple editing ranges and one undo", async ({
  page,
}, info) => {
  const text = padding + "First value\nOther value";
  await start(page, "源码", text);
  await page.keyboard.press("Control+Alt+ArrowUp");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
  await away(page);
  await invoke(page, "keyboard");
  await visibleTarget(page, "First value");
  await page.keyboard.insertText("新🙂");
  expect(await source(page)).toBe(padding + "First 新🙂\nOther 新🙂");
  await editor(page).press("Control+z");
  expect(await source(page)).toBe(text);
  await writeFile(
    info.outputPath("selection-proof.json"),
    JSON.stringify(
      {
        family: "multiple",
        sourceSha256: hash(text),
        rangesPreserved: true,
        historyPreserved: true,
      },
      null,
      2,
    ),
  );
});

for (const boundary of ["composition", "search", "dialog"])
  test(`selection reveal leaves ${boundary} ownership untouched`, async ({
    page,
  }, info) => {
    await start(page, "源码");
    await selectValue(page, true);
    await away(page);
    if (boundary === "search")
      await page
        .getByRole("button", { name: "查找 / 替换", exact: true })
        .click();
    if (boundary === "dialog")
      await page.getByRole("button", { name: "命令", exact: true }).click();
    const observed = await page.evaluate((boundary) => {
      const focused = document.activeElement;
      const event = new KeyboardEvent("keydown", {
        key: "j",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
        isComposing: boundary === "composition",
        keyCode: boundary === "composition" ? 229 : 74,
      });
      focused?.dispatchEvent(event);
      return {
        prevented: event.defaultPrevented,
        focusRetained: document.activeElement === focused,
      };
    }, boundary);
    expect(observed).toEqual({ prevented: false, focusRetained: true });
    await expect
      .poll(() => scroller(page).evaluate((element) => element.scrollTop))
      .toBeLessThan(5);
    await writeFile(
      info.outputPath("selection-proof.json"),
      JSON.stringify(
        {
          family: "boundary",
          boundary,
          sourceSha256: hash(original),
          ownershipPreserved: true,
        },
        null,
        2,
      ),
    );
  });

for (const startPosition of ["at-caret", "away"])
  for (const order of ["preview-first", "editor-first"])
    test(`selection reveal ${startPosition} ${order} keeps the last navigation intent`, async ({
      page,
    }, info) => {
      await start(page, "双栏");
      await selectValue(page, true);
      const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
      await preview
        .getByText("Target 中文🙂 value", { exact: true })
        .waitFor({ state: "attached" });
      await frame(page);
      if (startPosition === "away") await away(page);
      const requestedPreviewTop = startPosition === "away" ? 200 : 0;
      const prevented = await page.evaluate(
        ({ order, requestedPreviewTop }) => {
          const iframe = document.querySelector<HTMLIFrameElement>(
            'iframe[title="Markdown 实时预览"]',
          );
          const doc = iframe?.contentDocument;
          const target = [
            ...document.querySelectorAll<HTMLElement>(
              '[aria-label="Markdown 源码编辑器"]',
            ),
          ].find((element) => element.getClientRects().length > 0);
          if (!doc?.scrollingElement || !target)
            throw new Error("Missing current public editor/preview");
          const scrollPreview = () => {
            doc.scrollingElement!.scrollTop = requestedPreviewTop;
            doc.dispatchEvent(new Event("scroll"));
          };
          const event = new KeyboardEvent("keydown", {
            key: "j",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          });
          if (order === "preview-first") {
            scrollPreview();
            target.dispatchEvent(event);
          } else {
            target.dispatchEvent(event);
            scrollPreview();
          }
          return event.defaultPrevented;
        },
        { order, requestedPreviewTop },
      );
      expect(prevented).toBe(true);
      const observations = [];
      for (const frames of [3, 2]) {
        await page.evaluate(async (frames) => {
          for (let i = 0; i < frames; i++)
            await new Promise<void>((resolve) =>
              requestAnimationFrame(() => resolve()),
            );
        }, frames);
        const observed = await scroller(page).evaluate((element) => {
          const viewport = element.getBoundingClientRect();
          const line = [
            ...element.querySelectorAll<HTMLElement>(".cm-line"),
          ].find((line) => line.textContent === "Target 中文🙂 value");
          const bounds = line?.getBoundingClientRect();
          const iframe = document.querySelector<HTMLIFrameElement>(
            'iframe[title="Markdown 实时预览"]',
          );
          return {
            top: element.scrollTop,
            maximumTop: element.scrollHeight - element.clientHeight,
            targetVisible:
              !!bounds &&
              bounds.top >= viewport.top &&
              bounds.bottom <= viewport.bottom,
            selected: document.getSelection()?.toString(),
            previewTop:
              iframe?.contentDocument?.scrollingElement?.scrollTop ?? null,
          };
        });
        expect(observed.selected).toBe("value");
        if (order === "preview-first") {
          expect(observed.targetVisible).toBe(true);
          expect(observed.previewTop).toBeGreaterThan(1000);
        } else {
          expect(observed.targetVisible).toBe(false);
          expect(observed.top).toBeLessThan(observed.maximumTop / 2);
          expect(observed.previewTop).toBe(requestedPreviewTop);
        }
        observations.push(observed);
      }
      await history(page);
      await writeFile(
        info.outputPath("selection-proof.json"),
        JSON.stringify(
          {
            family: "preview-order",
            startPosition,
            order,
            requestedPreviewTop,
            observations,
            sourceSha256: hash(original),
            lastIntentPreserved: true,
            historyPreserved: true,
          },
          null,
          2,
        ),
      );
    });

for (const from of ["源码", "混合", "双栏"])
  for (const to of ["源码", "混合", "双栏"])
    if (from !== to)
      test(`selection reveal ${from} to ${to} respects later jump in the same task`, async ({
        page,
      }, info) => {
        await start(page, from);
        await selectValue(page, true);
        await away(page);
        await page.evaluate((to) => {
          const target = [
            ...document.querySelectorAll<HTMLElement>(
              '[aria-label="Markdown 源码编辑器"]',
            ),
          ].find((element) => element.getClientRects().length > 0);
          const button = [
            ...document.querySelectorAll<HTMLButtonElement>(
              'button[role="radio"]',
            ),
          ].find((button) => button.textContent === to);
          if (!target || !button)
            throw new Error("Missing current public mode/editor controls");
          button.click();
          target.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "j",
              ctrlKey: true,
              bubbles: true,
              cancelable: true,
            }),
          );
        }, to);
        await frame(page);
        await visibleTarget(page);
        await expect(editor(page)).toBeFocused();
        expect(await selection(page)).toEqual({
          text: "value",
          backward: true,
        });
        await history(page);
        await writeFile(
          info.outputPath("selection-proof.json"),
          JSON.stringify(
            {
              family: "mode-batch",
              from,
              to,
              sourceSha256: hash(original),
              lastIntentPreserved: true,
              historyPreserved: true,
            },
            null,
            2,
          ),
        );
      });
