import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const text = "Before\n\nTarget 中文🙂 value\n\nAfter";
const styled = "Before\n\nprefix **styled value** suffix\n\nAfter";
async function start(page: Page, mode: string, content: string, mac = false) {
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
  await editor(page).fill(content);
  await editor(page).press(mac ? "Meta+Home" : "Control+Home");
  await editor(page).press("ArrowDown");
  await editor(page).press("ArrowDown");
  await editor(page).press("Home");
  for (let i = 0; i < (content === styled ? 12 : 2); i++)
    await editor(page).press("ArrowRight");
  if (content.includes("| --- |"))
    await editor(page).press(mac ? "Meta+End" : "Control+End");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await editor(page).focus();
}
async function copySelection(page: Page) {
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
async function source(page: Page, mac = false) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press(mac ? "Meta+a" : "Control+a");
  return copySelection(page);
}
async function invoke(
  page: Page,
  kind: "line" | "scope",
  entry: string,
  mac = false,
) {
  if (entry === "keyboard")
    await page.keyboard.press(
      (mac ? "Meta+" : "Control+") + (kind === "line" ? "l" : "e"),
    );
  else {
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const label = kind === "line" ? "编辑：选择当前行" : "编辑：选择样式范围";
    await page.getByRole("combobox", { name: "搜索命令" }).fill(label);
    const option = page.getByRole("option", { name: label, exact: true });
    await expect(option).toBeVisible();
    await option.click();
  }
}
for (const mode of ["源码", "混合", "双栏"])
  for (const kind of ["line", "scope"] as const)
    for (const entry of ["keyboard", "palette"])
      test(`context selection ${mode} ${kind} via ${entry} preserves source and typing undo`, async ({
        page,
      }, info) => {
        const original = kind === "line" ? text : styled,
          want = kind === "line" ? "Target 中文🙂 value\n" : "**styled value**";
        await start(page, mode, original);
        await invoke(page, kind, entry);
        await expect(editor(page)).toBeFocused();
        expect(await copySelection(page)).toBe(want);
        await page.keyboard.insertText("replacement");
        expect(await source(page)).toBe(original.replace(want, "replacement"));
        await editor(page).press("Control+z");
        expect(await source(page)).toBe(original);
        await writeFile(
          info.outputPath("context-proof.json"),
          JSON.stringify(
            {
              family: "prose",
              mode,
              kind,
              entry,
              selection: want,
              sourcePreserved: true,
              historyPreserved: true,
            },
            null,
            2,
          ),
        );
      });
for (const kind of ["line", "scope"] as const)
  test(`context selection mac ${kind} uses Command and preserves ordinary Control`, async ({
    page,
  }, info) => {
    const original = kind === "line" ? text : styled,
      want = kind === "line" ? "Target 中文🙂 value\n" : "**styled value**";
    await start(page, "源码", original, true);
    await page.keyboard.press("Control+" + (kind === "line" ? "l" : "e"));
    if (kind === "line") expect(await copySelection(page)).toBe(want);
    else
      expect(
        await editor(page).evaluate(
          (element) => element.ownerDocument.getSelection()?.isCollapsed,
        ),
      ).toBe(true);
    // Preserve CodeMirror's original Control-L selection and Control-E motion.
    await editor(page).press("Meta+Home");
    await editor(page).press("ArrowDown");
    await editor(page).press("ArrowDown");
    await editor(page).press("Home");
    for (let i = 0; i < (kind === "line" ? 2 : 12); i++)
      await editor(page).press("ArrowRight");
    await invoke(page, kind, "keyboard", true);
    expect(await copySelection(page)).toBe(want);
    expect(await source(page, true)).toBe(original);
    await writeFile(
      info.outputPath("context-proof.json"),
      JSON.stringify(
        {
          family: "mac",
          kind,
          simulatedPlatform: true,
          selection: want,
          sourcePreserved: true,
        },
        null,
        2,
      ),
    );
  });
for (const entry of ["keyboard", "palette"])
  for (const kind of ["line", "scope"] as const)
    test(`context selection table ${kind} via ${entry} retains existing ownership`, async ({
      page,
    }, info) => {
      const original =
        "Before\n\n| A | B |\n| --- | --- |\n| one | value |\n\nAfter";
      await start(page, "混合", original);
      const table = page.getByRole("group", { name: "Markdown 表格" });
      await table.getByRole("cell", { name: "value", exact: true }).click();
      const input = table.locator("textarea");
      await expect(input).toBeFocused();
      await invoke(page, kind, entry);
      if (kind === "line")
        await expect(table.getByRole("status")).toHaveText("已选 1 行 × 2 列");
      else {
        await expect(input).toBeFocused();
        expect(
          await input.evaluate((element: HTMLTextAreaElement) =>
            element.value.slice(element.selectionStart, element.selectionEnd),
          ),
        ).toBe("value");
        await page.keyboard.insertText("changed");
        expect(await source(page)).toBe(original.replace("value", "changed"));
        await editor(page).press("Control+z");
      }
      expect(await source(page)).toBe(original);
      await writeFile(
        info.outputPath("context-proof.json"),
        JSON.stringify(
          {
            family: "table",
            kind,
            entry,
            ownershipPreserved: true,
            sourcePreserved: true,
          },
          null,
          2,
        ),
      );
    });
for (const mode of ["源码", "混合", "双栏"])
  test(`context selection ${mode} line start belongs to current line`, async ({
    page,
  }, info) => {
    await start(page, mode, text);
    await editor(page).press("Home");
    await invoke(page, "line", "keyboard");
    expect(await copySelection(page)).toBe("Target 中文🙂 value\n");
    expect(await source(page)).toBe(text);
    await writeFile(
      info.outputPath("context-proof.json"),
      JSON.stringify(
        { family: "line-boundary", mode, sourcePreserved: true },
        null,
        2,
      ),
    );
  });
for (const kind of ["line", "scope"] as const)
  test(`context selection ${kind} respects composition and search ownership`, async ({
    page,
  }, info) => {
    await start(page, "源码", styled);
    expect(
      await editor(page).evaluate(
        (element, key) => {
          const event = new KeyboardEvent("keydown", {
            key,
            ctrlKey: true,
            isComposing: true,
            keyCode: 229,
            bubbles: true,
            cancelable: true,
          });
          element.dispatchEvent(event);
          return event.defaultPrevented;
        },
        kind === "line" ? "l" : "e",
      ),
    ).toBe(false);
    expect(
      await editor(page).evaluate(
        (element) => element.ownerDocument.getSelection()?.isCollapsed,
      ),
    ).toBe(true);
    await editor(page).press("Control+f");
    const search = page.getByRole("textbox", { name: "查找", exact: true });
    await search.fill("styled");
    await search.press("Control+a");
    await search.press(kind === "line" ? "Control+l" : "Control+e");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("styled");
    await search.press("Escape");
    expect(await source(page)).toBe(styled);
    await writeFile(
      info.outputPath("context-proof.json"),
      JSON.stringify(
        {
          family: "boundary",
          kind,
          ownershipPreserved: true,
          sourcePreserved: true,
        },
        null,
        2,
      ),
    );
  });

for (const kind of ["line", "scope"] as const)
  for (const position of ["at-caret", "away"])
    for (const order of ["preview-first", "editor-first"])
      test(`context selection ${kind} ${position} ${order} keeps the last intent`, async ({
        page,
      }, info) => {
        const padding = Array.from(
          { length: 260 },
          (_, i) => `Paragraph ${i} 中文🙂.\n\n`,
        ).join("");
        const target = "Target **styled value**",
          original = padding + target;
        await start(page, "源码", original);
        await editor(page).press("Control+End");
        for (let i = 0; i < 4; i++) await editor(page).press("ArrowLeft");
        await page.getByRole("radio", { name: "双栏", exact: true }).click();
        await editor(page).focus();
        await page
          .frameLocator('iframe[title="Markdown 实时预览"]')
          .getByText("styled value", { exact: true })
          .waitFor({ state: "attached" });
        const frames = (count: number) =>
          page.evaluate(async (count) => {
            for (let i = 0; i < count; i++)
              await new Promise<void>((resolve) =>
                requestAnimationFrame(() => resolve()),
              );
          }, count);
        await frames(2);
        if (position === "away") {
          await page
            .locator(".cm-scroller:visible")
            .first()
            .evaluate((element) => {
              element.scrollTop = 0;
              element.dispatchEvent(new Event("scroll"));
            });
          await frames(2);
        }
        const requested = position === "away" ? 200 : 0;
        const prevented = await page.evaluate(
          ({ kind, order, requested }) => {
            const doc = document.querySelector<HTMLIFrameElement>(
              'iframe[title="Markdown 实时预览"]',
            )?.contentDocument;
            const target = [
              ...document.querySelectorAll<HTMLElement>(
                '[aria-label="Markdown 源码编辑器"]',
              ),
            ].find((element) => element.getClientRects().length > 0);
            if (!doc?.scrollingElement || !target)
              throw new Error("Missing current editor or preview");
            const scroll = () => {
              doc.scrollingElement!.scrollTop = requested;
              doc.dispatchEvent(new Event("scroll"));
            };
            const event = new KeyboardEvent("keydown", {
              key: kind === "line" ? "l" : "e",
              ctrlKey: true,
              bubbles: true,
              cancelable: true,
            });
            if (order === "preview-first") {
              scroll();
              target.dispatchEvent(event);
            } else {
              target.dispatchEvent(event);
              scroll();
            }
            return event.defaultPrevented;
          },
          { kind, order, requested },
        );
        expect(prevented).toBe(true);
        const observations = [];
        for (const count of [3, 2]) {
          await frames(count);
          const observed = await page
            .locator(".cm-scroller:visible")
            .first()
            .evaluate((element, target) => {
              const viewport = element.getBoundingClientRect(),
                line = [
                  ...element.querySelectorAll<HTMLElement>(".cm-line"),
                ].find((line) => line.textContent === target),
                bounds = line?.getBoundingClientRect();
              const doc = document.querySelector<HTMLIFrameElement>(
                'iframe[title="Markdown 实时预览"]',
              )?.contentDocument;
              return {
                top: element.scrollTop,
                maximum: element.scrollHeight - element.clientHeight,
                visible:
                  !!bounds &&
                  bounds.top >= viewport.top &&
                  bounds.bottom <= viewport.bottom,
                previewTop: doc?.scrollingElement?.scrollTop,
              };
            }, target);
          observations.push(observed);
          expect(observed.maximum).toBeGreaterThan(1000);
          expect(observed.visible).toBe(order === "preview-first");
          if (order === "editor-first") {
            expect(observed.top).toBeLessThan(observed.maximum / 2);
            expect(observed.previewTop).toBe(requested);
          }
          expect(await copySelection(page)).toBe(
            kind === "line" ? target : "**styled value**",
          );
        }
        expect(await source(page)).toBe(original);
        await writeFile(
          info.outputPath("context-proof.json"),
          JSON.stringify(
            {
              family: "preview-order",
              kind,
              position,
              order,
              requested,
              observations,
              lastIntentPreserved: true,
              sourcePreserved: true,
            },
            null,
            2,
          ),
        );
      });

for (const kind of ["line", "scope"] as const)
  for (const from of ["源码", "混合", "双栏"])
    for (const to of ["源码", "混合", "双栏"])
      if (from !== to)
        test(`context selection ${kind} ${from} to ${to} respects same-task intent`, async ({
          page,
        }, info) => {
          const padding = Array.from(
            { length: 260 },
            (_, i) => `Paragraph ${i} 中文🙂.\n\n`,
          ).join("");
          const original = padding + "Target value";
          await start(page, from, original);
          await editor(page).press("Control+End");
          await editor(page).press("ArrowLeft");
          await page
            .locator(".cm-scroller:visible")
            .first()
            .evaluate((element) => {
              element.scrollTop = 0;
              element.dispatchEvent(new Event("scroll"));
            });
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => resolve()),
                ),
              ),
          );
          await page.evaluate(
            ({ kind, to }) => {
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
                throw new Error("Missing current mode/editor");
              button.click();
              target.dispatchEvent(
                new KeyboardEvent("keydown", {
                  key: kind === "line" ? "l" : "e",
                  ctrlKey: true,
                  bubbles: true,
                  cancelable: true,
                }),
              );
            },
            { kind, to },
          );
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => resolve()),
                ),
              ),
          );
          await expect(editor(page)).toBeFocused();
          await expect
            .poll(() =>
              page
                .locator(".cm-scroller:visible")
                .first()
                .evaluate((element) => {
                  const viewport = element.getBoundingClientRect(),
                    line = [
                      ...element.querySelectorAll<HTMLElement>(".cm-line"),
                    ].find((line) => line.textContent === "Target value"),
                    bounds = line?.getBoundingClientRect();
                  return (
                    !!bounds &&
                    bounds.top >= viewport.top &&
                    bounds.bottom <= viewport.bottom
                  );
                }),
            )
            .toBe(true);
          expect(await copySelection(page)).toBe("Target value");
          await page.keyboard.insertText("replacement");
          expect(await source(page)).toBe(padding + "replacement");
          await editor(page).press("Control+z");
          expect(await source(page)).toBe(original);
          await writeFile(
            info.outputPath("context-proof.json"),
            JSON.stringify(
              {
                family: "mode-batch",
                kind,
                from,
                to,
                lastIntentPreserved: true,
                historyPreserved: true,
              },
              null,
              2,
            ),
          );
        });
for (const kind of ["line", "scope"] as const)
  test(`context selection ${kind} works while toolbar has focus`, async ({
    page,
  }, info) => {
    const original = kind === "line" ? text : styled,
      want = kind === "line" ? "Target 中文🙂 value\n" : "**styled value**";
    await start(page, "混合", original);
    await page.locator(".editor-toolbar button").first().focus();
    await invoke(page, kind, "keyboard");
    await expect(editor(page)).toBeFocused();
    expect(await copySelection(page)).toBe(want);
    expect(await source(page)).toBe(original);
    await writeFile(
      info.outputPath("context-proof.json"),
      JSON.stringify(
        {
          family: "toolbar",
          kind,
          selectionPreserved: true,
          sourcePreserved: true,
        },
        null,
        2,
      ),
    );
  });
for (const kind of ["line", "scope"] as const)
  test(`context selection ${kind} leaves open dialog input owned by dialog`, async ({
    page,
  }, info) => {
    await start(page, "源码", styled);
    await page.getByRole("button", { name: "命令", exact: true }).click();
    const input = page.getByRole("combobox", { name: "搜索命令" });
    await input.fill("styled");
    expect(
      await input.evaluate((element, kind) => {
        const event = new KeyboardEvent("keydown", {
          key: kind === "line" ? "l" : "e",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        });
        element.dispatchEvent(event);
        return {
          prevented: event.defaultPrevented,
          retained: element.ownerDocument.activeElement === element,
        };
      }, kind),
    ).toEqual({ prevented: false, retained: true });
    await input.press("Escape");
    expect(await source(page)).toBe(styled);
    await writeFile(
      info.outputPath("context-proof.json"),
      JSON.stringify(
        {
          family: "boundary",
          kind,
          boundary: "dialog",
          ownershipPreserved: true,
          sourcePreserved: true,
        },
        null,
        2,
      ),
    );
  });

for (const later of [
  "complete",
  "repeat",
  "input",
  "home",
  "search",
  "reveal",
  "line",
  "wheel",
  "mode",
])
  test(`context selection after unparsed paste respects ${later}`, async ({
    page,
  }, info) => {
    const original =
      "Paragraph plain text.\n\n".repeat(47000) + "prefix **target value**";
    await start(page, "源码", "");
    const immediate = await editor(page).evaluate(
      (element, { original, later }) => {
        const paste = (value: string) => {
          const data = new DataTransfer();
          data.setData("text/plain", value);
          const event = new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          });
          element.dispatchEvent(event);
          return event.defaultPrevented;
        };
        const key = (key: string, repeat = false) => {
          const event = new KeyboardEvent("keydown", {
            key,
            ctrlKey: true,
            repeat,
            bubbles: true,
            cancelable: true,
          });
          element.dispatchEvent(event);
          return event.defaultPrevented;
        };
        const inserted = paste(original),
          accepted = key("e");
        if (later === "repeat") key("e", true);
        if (later === "input") paste("x");
        if (later === "home") key("Home");
        if (later === "search") key("f");
        if (later === "reveal") key("j");
        if (later === "line") key("l");
        if (later === "wheel")
          element.dispatchEvent(
            new WheelEvent("wheel", { deltaY: -20, bubbles: true }),
          );
        if (later === "mode")
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              'button[role="radio"]',
            ),
          ]
            .find((button) => button.textContent === "混合")
            ?.click();
        return { inserted, accepted };
      },
      { original, later },
    );
    expect(immediate).toEqual({ inserted: true, accepted: true });
    if (later === "complete" || later === "repeat") {
      await expect
        .poll(
          () =>
            editor(page).evaluate((element) =>
              element.ownerDocument.getSelection()?.toString(),
            ),
          { timeout: 10000 },
        )
        .toBe("**target value**");
      await page.keyboard.insertText("replacement");
      expect(await source(page)).toBe(
        original.replace("**target value**", "replacement"),
      );
      await editor(page).press("Control+z");
      expect(await source(page)).toBe(original);
    } else {
      await page.waitForTimeout(1000);
      if (later === "search")
        await expect(
          page.getByRole("textbox", { name: "查找", exact: true }),
        ).toBeFocused();
      const observed = await editor(page).evaluate((element) => ({
        collapsed: element.ownerDocument.getSelection()?.isCollapsed,
        selected: element.ownerDocument.getSelection()?.toString(),
      }));
      expect(observed.collapsed).toBe(later !== "line");
      if (later === "line")
        expect(await copySelection(page)).toBe("prefix **target value**");
      if (later === "search")
        await page
          .getByRole("textbox", { name: "查找", exact: true })
          .press("Escape");
      expect(await source(page)).toBe(
        original + (later === "input" ? "x" : ""),
      );
    }
    await writeFile(
      info.outputPath("context-proof.json"),
      JSON.stringify(
        {
          family: "parse-readiness",
          later,
          sourceCharacters: original.length,
          sourcePreserved: true,
          accepted: true,
          completesOrCancelsAsRequested: true,
        },
        null,
        2,
      ),
    );
  });

test("context selection long math includes closing fence and preserves source", async ({
  page,
}, info) => {
  const original = "$$\n" + "x + ".repeat(30000) + "\n$$";
  await start(page, "源码", original);
  await editor(page).press("Control+Home");
  await editor(page).press("ArrowDown");
  await editor(page).press("Home");
  await editor(page).press("ArrowRight");
  await editor(page).press("ArrowRight");
  await invoke(page, "scope", "keyboard");
  expect(await copySelection(page)).toBe(original);
  expect(await source(page)).toBe(original);
  await writeFile(
    info.outputPath("context-proof.json"),
    JSON.stringify(
      {
        family: "long-scope",
        sourceCharacters: original.length,
        entireScope: true,
        sourcePreserved: true,
      },
      null,
      2,
    ),
  );
});
