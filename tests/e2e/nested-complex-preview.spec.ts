import { expect, test, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
const containers = [
  ["> ", "> "],
  ["> > ", "> > "],
  ["- ", "  "],
  ["- > ", "  > "],
  ["> 3. ", ">    "],
  ["- - ", "    "],
  ["> - [x] ", ">   "],
] as const;
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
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
async function start(page: Page, text: string) {
  await page.goto("/");
  await source(page);
  await editor(page).fill(text);
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  await editor(page).focus();
  await editor(page).press("ControlOrMeta+End");
}
for (const math of [false, true])
  test(`nested ${math ? "formula" : "diagram"} asynchronous preview leaves the prose caret at the end`, async ({
    page,
  }, info) => {
    const opening = math ? "$$" : "```mermaid",
      closing = math ? "$$" : "```";
    const body = math
      ? "x + y"
      : "graph TD\n> > A[开始] --> B[中间]\n> > B --> C[完成]";
    const text = `> > before\n> >\n> > ${opening}\n> > ${body}\n> > ${closing}\n> >\n> > after\n\nEnd`;
    await start(page, text);
    const preview = page.locator(".cm-md-complex-widget");
    await expect(preview).toHaveAttribute("data-md-render-state", "ready");
    await editor(page).evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const proof = await editor(page).evaluate((element) => {
      const data = new DataTransfer();
      element.dispatchEvent(
        new ClipboardEvent("copy", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
      const selection = window.getSelection();
      const line = selection?.anchorNode?.parentElement?.closest(".cm-line");
      const lineRect = line?.getBoundingClientRect();
      const cursorRects = [
        ...(element.closest(".cm-editor")?.querySelectorAll(".cm-cursor") ??
          []),
      ].map((cursor) => {
        const rect = cursor.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom };
      });
      return {
        plain: data.getData("text/plain"),
        collapsed: selection?.isCollapsed,
        anchorText: selection?.anchorNode?.textContent,
        anchorOffset: selection?.anchorOffset,
        line: selection?.anchorNode?.parentElement?.closest(".cm-line")
          ?.textContent,
        lineBounds: lineRect
          ? { top: lineRect.top, bottom: lineRect.bottom }
          : null,
        cursorRects,
      };
    });
    const proofPath = info.outputPath("post-render-caret.json");
    await writeFile(proofPath, JSON.stringify(proof, null, 2));
    await info.attach("post-render-caret", {
      path: proofPath,
      contentType: "application/json",
    });
    expect(proof.plain).toBe("End");
    expect(proof.collapsed).toBe(true);
    expect(proof.cursorRects).toHaveLength(1);
    expect(proof.cursorRects[0]!.top).toBeGreaterThanOrEqual(
      proof.lineBounds!.top - 2,
    );
    expect(proof.cursorRects[0]!.bottom).toBeLessThanOrEqual(
      proof.lineBounds!.bottom + 2,
    );
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe(text + "Q");
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
for (const [prefix, continuation] of containers)
  for (const kind of ["dollar", "fenced", "mermaid"]) {
    test(`nested ${kind} ${prefix} renders its full body and activates the first source body position`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width: 1280, height: 1000 });
      const math = kind !== "mermaid",
        opening =
          kind === "dollar" ? "$$" : "```" + (math ? "latex" : "mermaid"),
        closing = kind === "dollar" ? "$$" : "```";
      const body = math
        ? "  x^2 + y^2\n  = z^2"
        : "graph TD\n  A[开始] --> B[中间]\n  B --> C[完成]";
      const text = `${prefix}before\n${continuation.trimEnd()}\n${continuation}${opening}\n${body
        .split("\n")
        .map((line) => continuation + line)
        .join(
          "\n",
        )}\n${continuation}${closing}\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
      await start(page, text);
      const preview = page.locator(
        `.cm-md-complex-widget[data-md-complex-widget="${math ? "katex" : "mermaid"}"]`,
      );
      await expect(preview).toHaveCount(1);
      await expect(preview).toHaveAttribute("data-md-render-state", "ready");
      await expect(preview).toHaveAttribute(
        "data-md-source-block",
        text.slice(
          text.indexOf(opening),
          text.lastIndexOf(closing) + closing.length,
        ),
      );
      if (math) {
        await expect(preview.locator(".katex")).toHaveCount(1);
        await expect(preview).toContainText("z");
      } else {
        await expect(preview.locator("svg")).toHaveCount(1);
        for (const label of ["开始", "中间", "完成"])
          await expect(preview).toContainText(label);
      }
      if (["- > ", "> > "].includes(prefix) && kind !== "fenced") {
        await editor(page).evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        await page.screenshot({
          path: info.outputPath(`${kind}-container.png`),
          fullPage: true,
        });
      }
      await preview.press("Enter");
      await expect(editor(page)).toBeFocused();
      await page.keyboard.insertText("X");
      const at = text.indexOf(body.split("\n")[0]!);
      expect(await source(page)).toBe(text.slice(0, at) + "X" + text.slice(at));
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });
  }
test("a formula at the start of task content keeps its checkbox and literal editing", async ({
  page,
}) => {
  const text = "> - [x] $$\n>   x + y\n>   $$\n\nEnd";
  await start(page, text);
  const preview = page.locator(
    '.cm-md-complex-widget[data-md-complex-widget="katex"]',
  );
  await expect(preview).toHaveAttribute("data-md-render-state", "ready");
  await expect(page.locator("[data-md-task-checkbox]")).toHaveCount(1);
  await preview.press("Enter");
  await page.keyboard.insertText("*");
  expect(await source(page)).toBe(text.replace("x + y", "*x + y"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("styled-looking formula content ignores prose formatting without losing source", async ({
  page,
}) => {
  const text = "- > before\n  >\n  > $$\n  > **x** + y\n  > $$\n\nEnd";
  await page.goto("/");
  await source(page);
  await editor(page).fill(text);
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < text.indexOf("**x**") + 2; id++)
    await editor(page).press("ArrowRight");
  await editor(page).press("Shift+ArrowRight");
  await page.getByRole("radio", { name: "混合", exact: true }).click();
  await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  const bold = page.getByRole("button", {
    name: "粗体（Ctrl/⌘ B）",
    exact: true,
  });
  await expect(bold).toHaveAttribute("aria-pressed", "false");
  await bold.click();
  expect(await source(page)).toBe(text);
});
