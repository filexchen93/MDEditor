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
const table = (page: Page) => page.locator(".cm-md-table-preview");
const input = (page: Page) => page.locator(".cm-md-cell-input");
function fixture(prefix: string, continuation: string) {
  return `${prefix}before\n${continuation.trimEnd()}\n${continuation}| H | N |\n${continuation}| --- | ---: |\n${continuation}| A | 1 |\n${continuation}| B | 2 |\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
}
async function hybrid(page: Page) {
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
  await editor(page).press("ControlOrMeta+End");
  await expect(table(page).locator("th")).toHaveCount(2);
  await expect(table(page).locator("td")).toHaveCount(4);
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
async function start(page: Page, text: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  await hybrid(page);
}

for (const [prefix, continuation] of containers) {
  for (const theme of ["- > ", "> > "].includes(prefix)
    ? ["paper", "dark"]
    : ["paper"])
    test(`container geometry ${prefix} ${theme} aligns code, table and prose and keeps literal code editable`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width: 1280, height: 1000 });
      const text = fixture(prefix, continuation).replace(
        `${continuation}| H |`,
        `${continuation}\`\`\`js\n${continuation}  const z = "> literal";\n${continuation}\tkeep\n${continuation}\`\`\`\n${continuation.trimEnd()}\n${continuation}middle\n${continuation.trimEnd()}\n${continuation}| H |`,
      );
      await start(page, text);
      if (theme === "dark") {
        await page
          .locator("details.settings-menu > summary")
          .filter({ hasText: /^设置$/u })
          .click();
        await page.getByLabel("主题", { exact: true }).selectOption(theme);
        await page
          .locator("details.settings-menu > summary")
          .filter({ hasText: /^设置$/u })
          .click();
        await editor(page).press("ControlOrMeta+End");
      }
      await expect(
        editor(page).locator(".cm-md-container-line").first(),
      ).toBeVisible();
      const rows = await editor(page)
        .locator(".cm-md-container-line")
        .evaluateAll((elements) =>
          elements.map((element) => {
            const bounds = element.getBoundingClientRect();
            const style = window.getComputedStyle(element);
            const guide = window.getComputedStyle(element, "::before");
            return {
              text: element.textContent ?? "",
              x: bounds.x,
              y: bounds.y,
              bottom: bounds.bottom,
              width: bounds.width,
              depth: Number(element.getAttribute("data-md-container-depth")),
              quotes: Number(element.getAttribute("data-md-quote-depth")),
              guides:
                guide.backgroundImage.match(/linear-gradient/gu)?.length ?? 0,
              guideX:
                bounds.x +
                Number.parseFloat(style.borderLeftWidth) +
                Number.parseFloat(guide.left),
              guideTop:
                bounds.y +
                Number.parseFloat(style.borderTopWidth) +
                Number.parseFloat(guide.top),
              guideBottom:
                bounds.bottom -
                Number.parseFloat(style.borderBottomWidth) -
                Number.parseFloat(guide.bottom),
              code: element.classList.contains("cm-md-code-block-line"),
              table: element.querySelector(".cm-md-table-preview") !== null,
            };
          }),
        );
      const before = rows.find((row) => row.text.includes("before"))!;
      const quoteCount = [...prefix.matchAll(/>/gu)].length;
      expect(before.quotes).toBe(quoteCount);
      expect(before.depth).toBeGreaterThan(0);
      const relevant = rows.filter(
        (row) =>
          row.code ||
          row.table ||
          ["middle", "after"].some((word) => row.text.includes(word)),
      );
      expect(relevant.some((row) => row.table)).toBe(true);
      expect(relevant.filter((row) => row.code)).toHaveLength(4);
      for (const row of [before, ...relevant]) {
        expect(Math.abs(row.x - before.x)).toBeLessThan(0.75);
        expect(Math.abs(row.guideX - before.guideX)).toBeLessThan(0.75);
        expect(row.guides).toBe(quoteCount);
        expect(row.depth).toBe(before.depth);
        expect(Math.abs(row.guideTop - row.y)).toBeLessThan(0.75);
        expect(Math.abs(row.guideBottom - row.bottom)).toBeLessThan(0.75);
      }
      await page
        .context()
        .grantPermissions(["clipboard-read", "clipboard-write"]);
      await editor(page)
        .locator(".cm-md-code-block-start .md-code-copy")
        .click();
      const clipboardText = await page.evaluate(() =>
        navigator.clipboard.readText(),
      );
      const sourceDom = await source(page);
      await editor(page).press("ControlOrMeta+a");
      const canonicalSource = await editor(page).evaluate((element) => {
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
      const proofFile = info.outputPath("code-copy-proof.json");
      await writeFile(
        proofFile,
        JSON.stringify(
          {
            clipboardText,
            codes: [...clipboardText].map((value) => value.charCodeAt(0)),
            sourceDom,
            canonicalSource,
          },
          null,
          2,
        ),
      );
      await info.attach("code-copy-proof.json", {
        path: proofFile,
        contentType: "application/json",
      });
      expect(sourceDom).toBe(text);
      expect(canonicalSource).toBe(text);
      await hybrid(page);
      await expect
        .poll(() =>
          page.evaluate(async () =>
            [
              ...(await navigator.clipboard.readText()).replace(/\r\n/gu, "\n"),
            ].map((value) => value.charCodeAt(0)),
          ),
        )
        .toEqual(
          [...'  const z = "> literal";\n\tkeep'].map((value) =>
            value.charCodeAt(0),
          ),
        );
      if (["- > ", "> > "].includes(prefix))
        await page.screenshot({
          path: info.outputPath(`container-geometry-${theme}.png`),
        });
      const point = await editor(page)
        .locator(".cm-md-code-block-line")
        .filter({ hasText: "const" })
        .evaluate((element) => {
          const walker = document.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
          );
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (node.textContent !== "const") continue;
            const range = document.createRange();
            range.setStart(node, 3);
            range.setEnd(node, 4);
            const rect = range.getBoundingClientRect();
            return { x: rect.left + 0.5, y: (rect.top + rect.bottom) / 2 };
          }
          throw new Error("Highlighted code keyword was not found");
        });
      await page.mouse.click(point.x, point.y);
      await page.keyboard.insertText("X");
      expect(await source(page)).toBe(text.replace("const", "conXst"));
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });

  test(`nested table ${prefix} exposes real cells, edits content and undoes exactly`, async ({
    page,
  }, info) => {
    const text = fixture(prefix, continuation);
    await start(page, text);
    await expect(table(page).locator("th").first()).toContainText("H");
    await table(page).locator('td[aria-label="B"]').click();
    await expect(input(page)).toHaveValue("B");
    await input(page).fill("中文|🙂\n行");
    expect(await source(page)).toBe(
      text.replace("| B | 2 |", "| 中文\\|🙂<br>行 | 2 |"),
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    if (["- > ", "> > "].includes(prefix)) {
      await hybrid(page);
      await page.screenshot({
        path: info.outputPath("nested-table-preview.png"),
      });
    }
  });

  test(`nested table ${prefix} navigates and extends its last row through Tab`, async ({
    page,
  }) => {
    const text = fixture(prefix, continuation);
    await start(page, text);
    await table(page).locator('th[aria-label="H"]').click();
    await input(page).press("Tab");
    await expect(input(page)).toHaveValue("N");
    await table(page).locator('td[aria-label="2"]').click();
    await input(page).press("Tab");
    await expect(input(page)).toHaveValue("");
    await expect(input(page)).toHaveAttribute("data-row", "3");
    await expect(input(page)).toHaveAttribute("data-column", "0");
    await input(page).fill("new");
    const extended = text.replace(
      "| B | 2 |",
      `| B | 2 |\n${continuation}|  |  |`,
    );
    expect(await source(page)).toBe(
      extended.replace(`${continuation}|  |  |`, `${continuation}| new |  |`),
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(extended);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });

  test(`nested table ${prefix} keeps its column operation and exits to the inner prose`, async ({
    page,
  }) => {
    const text = fixture(prefix, continuation);
    await start(page, text);
    await table(page).locator('td[aria-label="A"]').click();
    await table(page)
      .getByRole("combobox", { name: "表格行列操作" })
      .selectOption("addColumnAfter");
    expect(await source(page)).toBe(
      text
        .replace("| H | N |", "| H |  | N |")
        .replace("| --- | ---: |", "| --- | --- | ---: |")
        .replace("| A | 1 |", "| A |  | 1 |")
        .replace("| B | 2 |", "| B |  | 2 |"),
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
    await hybrid(page);
    await table(page).locator('td[aria-label="2"]').click();
    await input(page).press("ArrowDown");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("Q");
    expect(await source(page)).toBe(text.replace("after", "Qafter"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}

test("a nested task gutter remains interactive and its structural prefix can be edited and undone", async ({
  page,
}) => {
  const text = fixture("> - [x] ", ">   ");
  await start(page, text);
  const checkbox = page.locator('[data-md-task-checkbox="true"]');
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  expect(await source(page)).toBe(text.replace("[x]", "[ ]"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await hybrid(page);
  await checkbox.focus();
  await page.keyboard.press("Space");
  expect(await source(page)).toBe(text.replace("[x]", "[ ]"));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
  await hybrid(page);
  await editor(page).press("ControlOrMeta+Home");
  await expect(editor(page).locator(".cm-line").first()).toHaveText(
    "> - [x] before",
  );
  await expect(editor(page).locator(".cm-line").first()).toHaveAttribute(
    "data-md-prefix-active",
    "true",
  );
  await editor(page).press("ArrowRight");
  await editor(page).press("Backspace");
  expect(await source(page)).toBe(text.slice(1));
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
