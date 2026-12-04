import { expect, test, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { nestedCaretJoinScenes } from "../fixtures/nested-caret-join.mjs";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function copied(page: Page) {
  return editor(page).evaluate((element) => {
    const data = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
    return data.getData("text/plain");
  });
}
async function caretProof(page: Page, stage: string) {
  const proof = await editor(page).evaluate((element) => {
    const content = element as HTMLElement & {
      cmTile?: {
        root?: {
          view?: {
            state: {
              selection: {
                main: { anchor: number; head: number };
                ranges: readonly { anchor: number; head: number }[];
              };
            };
          };
        };
      };
    };
    const selection = window.getSelection();
    const current = content.cmTile?.root?.view?.state.selection;
    return {
      state: current
        ? { anchor: current.main.anchor, head: current.main.head }
        : null,
      ranges: current?.ranges.map((range) => ({
        anchor: range.anchor,
        head: range.head,
      })),
      dom: {
        anchorOffset: selection?.anchorOffset,
        focusOffset: selection?.focusOffset,
        anchorText: selection?.anchorNode?.textContent,
        focusText: selection?.focusNode?.textContent,
        collapsed: selection?.isCollapsed,
      },
      active: document.activeElement?.className,
    };
  });
  const proofPath = test.info().outputPath(`${stage}.json`);
  await writeFile(proofPath, JSON.stringify(proof, null, 2), "utf8");
  await test.info().attach(stage, {
    path: proofPath,
    contentType: "application/json",
  });
  return proof;
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await expect(page.locator(".cm-editor")).not.toHaveClass(/cm-md-hybrid/u);
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const clone = line.cloneNode(true) as HTMLElement;
          clone
            .querySelectorAll(".cm-placeholder")
            .forEach((node) => node.remove());
          return clone.textContent ?? "";
        })
        .join("\n"),
    );
}
async function hybrid(page: Page, line: string) {
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  await editor(page).evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(page.locator(".selection-statistics")).toHaveCount(0);
  await expect.poll(() => copied(page)).toBe(line);
  await expect
    .poll(() => editor(page).evaluate(() => window.getSelection()?.isCollapsed))
    .toBe(true);
}
async function start(page: Page, text: string, position: number) {
  await page.goto("/");
  await source(page);
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let index = 0; index < position; index++)
    await editor(page).press("ArrowRight");
  await hybrid(
    page,
    text.slice(0, position).split("\n").at(-1)! +
      text.slice(position).split("\n")[0]!,
  );
}

test("refocusing Source retains a same-task native select-all for replacement", async ({
  page,
}) => {
  const text = "**AB**\nTail";
  await start(page, text, text.indexOf("AB") + 2);
  expect(await source(page)).toBe(text);
  await editor(page).evaluate((element) => {
    (element as HTMLElement).focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await expect.poll(() => copied(page)).toBe(text);
  await page.keyboard.insertText("Q");
  expect(await source(page)).toBe("Q");
});

for (const mode of ["源码", "混合"] as const)
  test(`refocusing ${mode} after a lost DOM selection and a busy frame retains the canonical caret`, async ({
    page,
  }) => {
    const text = "**AB**<!---->*CD*\n- child";
    await start(page, text, text.indexOf("AB") + 2);
    expect(await source(page)).toBe(text);
    await page.getByRole("radio", { name: mode, exact: true }).click();
    if (mode === "混合")
      await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
    const before = await caretProof(page, "before-dom-refocus");
    expect(before.state?.head).toBe(text.indexOf("AB") + 2);
    await editor(page).evaluate((element) => {
      // Replacing preview DOM can remove its old native range while blurred.
      // A busy frame must not make focus depend on a short browser heuristic.
      window.getSelection()?.removeAllRanges();
      (element as HTMLElement).focus();
      const deadline = performance.now() + 250;
      while (performance.now() < deadline) {
        // Model synchronous rendering before queued selection events run.
      }
    });
    await editor(page).evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const after = await caretProof(page, "after-dom-refocus");
    expect(after.state?.head).toBe(text.indexOf("AB") + 2);
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe(text.replace("AB", "ABQ"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });

for (const mode of ["源码", "混合"] as const)
  test(`lost prefixed DOM selection during a busy refocus retains the ${mode} caret`, async ({
    page,
  }) => {
    const text = "- **AB**<!---->*CD*\n  Tail";
    const at = text.indexOf("AB") + 2;
    await start(page, text, at);
    expect(await source(page)).toBe(text);
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const before = await caretProof(page, "prefixed-before-refocus");
    expect(before.state?.head).toBe(at);
    await editor(page).evaluate((element) => {
      (element as HTMLElement).blur();
      window.getSelection()?.removeAllRanges();
      (element as HTMLElement).focus();
      const deadline = performance.now() + 250;
      while (performance.now() < deadline) {
        /* emulate a synchronous busy frame */
      }
    });
    await editor(page).evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const after = await caretProof(page, "prefixed-after-refocus");
    expect(after.state?.head).toBe(at);
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe(text.replace("AB", "ABQ"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });

for (const mode of ["源码", "混合"] as const) {
  test(`stale blurred prefixed DOM range keeps the ${mode} canonical caret on refocus`, async ({
    page,
  }) => {
    const text = "- **AB**<!---->*CD*\n  Tail";
    const at = text.indexOf("AB") + 2;
    await start(page, text, at);
    expect(await source(page)).toBe(text);
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const before = await caretProof(page, "stale-prefixed-before-focus");
    expect(before.state?.head).toBe(at);
    await editor(page).evaluate((element) => {
      (element as HTMLElement).blur();
      const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const first = walk.nextNode()!;
      const range = document.createRange();
      range.setStart(first, 1);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      (element as HTMLElement).focus();
      const deadline = performance.now() + 250;
      while (performance.now() < deadline) {
        /* emulate a synchronous busy frame */
      }
    });
    await editor(page).evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const after = await caretProof(page, "stale-prefixed-after-focus");
    expect(after.state?.head).toBe(at);
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe(text.replace("AB", "ABQ"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });

  test(`same-task native collapsed selection after ${mode} refocus is respected`, async ({
    page,
  }) => {
    const text = "- **AB**<!---->*CD*\n  Tail";
    await start(page, text, text.indexOf("AB") + 2);
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await editor(page).evaluate((element) => {
      (element as HTMLElement).blur();
      (element as HTMLElement).focus();
      const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let target = walk.nextNode();
      while (target && !target.textContent?.includes("Tail"))
        target = walk.nextNode();
      const range = document.createRange();
      range.setStart(target!, target!.textContent!.indexOf("Tail") + 1);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await expect
      .poll(
        async () => (await caretProof(page, "same-task-collapsed")).state?.head,
      )
      .toBe(text.indexOf("Tail") + 1);
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe(text.replace("Tail", "TQail"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}

for (const mode of ["源码", "混合"] as const)
  for (const changed of [false, true])
    test(`nonempty native range on ${mode} refocus ${changed ? "respects a new same-task selection" : "restores an unchanged stale selection"}`, async ({
      page,
    }) => {
      const text = "- Prefix\n\nABCD tail";
      const from = text.indexOf("BC");
      await page.goto("/");
      await source(page);
      await editor(page).fill(text);
      await editor(page).press("ControlOrMeta+Home");
      for (let index = 0; index < from; index++)
        await editor(page).press("ArrowRight");
      await editor(page).press("Shift+ArrowRight");
      await editor(page).press("Shift+ArrowRight");
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await editor(page).focus();
      expect(await copied(page)).toBe("BC");
      await editor(page).evaluate((element, newRange) => {
        (element as HTMLElement).blur();
        const selection = window.getSelection()!;
        const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let target = walk.nextNode();
        while (target && !target.textContent?.includes("Prefix"))
          target = walk.nextNode();
        const at = target!.textContent!.indexOf("Prefix") + 1;
        selection.setBaseAndExtent(target!, at, target!, at + 2);
        (element as HTMLElement).focus();
        if (newRange) {
          const tailWalk = document.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
          );
          let tail = tailWalk.nextNode();
          while (tail && !tail.textContent?.includes("tail"))
            tail = tailWalk.nextNode();
          const tailAt = tail!.textContent!.indexOf("tail");
          selection.setBaseAndExtent(tail!, tailAt, tail!, tailAt + 2);
        }
        const deadline = performance.now() + 250;
        while (performance.now() < deadline) {
          /* emulate a synchronous busy frame */
        }
      }, changed);
      await editor(page).evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      const proof = await caretProof(page, "nonempty-native-refocus");
      const target = changed ? text.indexOf("tail") : from;
      expect(proof.state).toEqual({ anchor: target, head: target + 2 });
      expect(await copied(page)).toBe(changed ? "ta" : "BC");
      await page.keyboard.insertText("Q");
      expect(await source(page)).toBe(
        changed ? text.replace("tail", "Qil") : text.replace("BC", "Q"),
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });

for (const [name, text, expected] of nestedCaretJoinScenes)
  for (const key of ["Backspace", "Delete"] as const)
    test(`nested caret ${key} ${name} preserves structure, typing and undo`, async ({
      page,
    }) => {
      await start(
        page,
        text,
        key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2,
      );
      await editor(page).press(key);
      const afterJoin = await caretProof(page, "after-join-caret");
      expect(afterJoin.state?.head).toBe(expected.indexOf("AB") + 2);
      expect(await source(page)).toBe(expected);
      const afterSource = await caretProof(page, "after-source-caret");
      expect(afterSource.state?.head).toBe(expected.indexOf("AB") + 2);
      const firstLine = expected
        .split("\n")
        .find((line) => line.includes("AB"))!;
      await hybrid(page, firstLine);
      const afterHybrid = await caretProof(page, "after-hybrid-caret");
      expect(afterHybrid.state?.head).toBe(expected.indexOf("AB") + 2);
      await page.keyboard.insertText("Q");
      expect(await source(page)).toBe(expected.replace("AB", "ABQ"));
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(expected);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      const originalLine = text
        .split("\n")
        .find((line) => line.includes(key === "Backspace" ? "CD" : "AB"))!;
      await expect.poll(() => copied(page)).toBe(originalLine);
    });

test("a task-first formula stays intact and navigation enters its literal body", async ({
  page,
}) => {
  const text = "**AB**\n\n> - [x] $$\n>   XY\n>   $$";
  await start(page, text, text.indexOf("AB") + 2);
  await editor(page).press("Delete");
  await page.keyboard.insertText("P");
  expect(await source(page)).toBe(text.replace("XY", "PXY"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});

test("a shared middle Setext item retains both carets and its child", async ({
  page,
}) => {
  const text = "**AB**\n\n- **CD**\n  ---\n\n  **EF**\n\n  - child";
  await start(page, text, text.indexOf("CD"));
  await source(page);
  await editor(page).press("ControlOrMeta+Home");
  for (let index = 0; index < text.indexOf("CD"); index++)
    await editor(page).press("ArrowRight");
  // An independent pointer caret exercises the application's multi-caret path.
  const position = await editor(page).evaluate((element) => {
    const line = [...element.querySelectorAll(".cm-line")].find((node) =>
      node.textContent?.includes("EF"),
    )!;
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf("EF") ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + 0.1, y: rect.top + rect.height / 2 };
    }
    throw new Error("No EF caret coordinate");
  });
  await page.keyboard.down("ControlOrMeta");
  await page.mouse.click(position.x, position.y);
  await page.keyboard.up("ControlOrMeta");
  const combined = "- **CD**\n  **EF**";
  await expect.poll(() => copied(page)).toBe(combined);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor(page).focus();
  await editor(page).evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect.poll(() => copied(page)).toBe(combined);
  await expect(page.locator(".cm-editor .cm-cursor")).toHaveCount(2);
  await editor(page).press("Backspace");
  expect(await source(page)).toBe(
    "**AB**<!---->**CD**<!---->**EF**\n\n- child",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
