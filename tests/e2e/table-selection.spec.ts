import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function start(
  page: Page,
  text: string,
  backward = false,
  hybrid = true,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  const from = text.indexOf("CD"),
    to = text.indexOf("GH");
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < (backward ? to : from); id++)
    await editor(page).press("ArrowRight");
  for (let id = from; id < to; id++)
    await editor(page).press(backward ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  if (hybrid)
    await page.getByRole("radio", { name: "混合", exact: true }).click();
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  if (hybrid)
    await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  const copied = await editor(page).evaluate((element) => {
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
  expect(copied).toBe(text.slice(from, to));
}
async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const copy = line.cloneNode(true) as HTMLElement;
          copy
            .querySelectorAll(".cm-placeholder")
            .forEach((node) => node.remove());
          return copy.textContent ?? "";
        })
        .join("\n"),
    );
}
const skeleton = "| H | K |\n| :--- | ---: |\n";
for (const backward of [false, true]) {
  for (const key of ["Backspace", "Delete", "Enter", "Shift+Enter"]) {
    test(`same table ${key}, reverse=${backward}, retains columns, styles and one undo`, async ({
      page,
    }) => {
      const text = skeleton + "| **ABCD** | *EFGH* |";
      await start(page, text, backward);
      await editor(page).press(key);
      expect(await source(page)).toBe(
        skeleton +
          "| **AB**" +
          (key.includes("Enter") ? "<br>" : "") +
          " | *GH* |",
      );
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
    });
  }
}
for (const header of [false, true]) {
  test(`same table row range preserves the skeleton, header=${header}`, async ({
    page,
  }) => {
    const text =
      (header
        ? "| **ABCD** | selected |\n| :--- | ---: |\n"
        : skeleton + "| **ABCD** | selected |\n") +
      "| selected | *EFGH* |\n| keep | row |";
    await start(page, text, true);
    await editor(page).press("Delete");
    expect(await source(page)).toBe(
      (header
        ? "| **AB** |  |\n| :--- | ---: |\n"
        : skeleton + "| **AB** |  |\n") + "|  | *GH* |\n| keep | row |",
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}
for (const code of [false, true]) {
  test(`same table multiline input retains link, actual line break and later typing, code=${code}`, async ({
    page,
  }, testInfo) => {
    const marker = code ? "`" : "**";
    const text =
      skeleton +
      `| [${marker}ABCD${marker}](one.md "first") | [*EFGH*](two.md "second") |\n| keep | row |\n\nEnd`;
    await start(page, text, true);
    await page.keyboard.insertText("X|Z\nY");
    await page.keyboard.insertText("Q");
    const content = code ? "`ABX\\|Z`<br>`YQ`" : "**ABX\\|Z<br>YQ**";
    const expected =
      skeleton +
      `| [${content}](one.md "first") | [*GH*](two.md "second") |\n| keep | row |\n\nEnd`;
    expect(await source(page)).toBe(expected);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await editor(page).press("ControlOrMeta+End");
    await page.locator(".statusbar").click();
    const link = page
      .locator(".cm-md-table-preview tbody tr")
      .first()
      .locator("td a")
      .first();
    await expect
      .poll(() =>
        link.evaluate((element) => {
          const copy = element.cloneNode(true) as HTMLElement;
          copy.querySelectorAll("button").forEach((button) => button.remove());
          return copy.textContent;
        }),
      )
      .toBe("ABX|ZYQ");
    await expect(link).toHaveAttribute("href", "one.md");
    await expect(link).toHaveAttribute("title", "first");
    await expect(link.locator("br")).toHaveCount(1);
    if (code) {
      expect(
        await link.locator("code").evaluateAll((elements) =>
          elements.map((element) => {
            const copy = element.cloneNode(true) as HTMLElement;
            copy
              .querySelectorAll("button")
              .forEach((button) => button.remove());
            return copy.textContent;
          }),
        ),
      ).toEqual(["ABX|Z", "YQ"]);
    } else {
      await expect(link.locator("strong")).toHaveCSS("font-weight", "700");
    }
    const below = await link.evaluate((element) => {
      const br = element.querySelector("br")!;
      const range = document.createRange();
      range.selectNodeContents(br.previousSibling!);
      const first = range.getBoundingClientRect().top;
      range.selectNodeContents(br.nextSibling!);
      return range.getBoundingClientRect().top > first;
    });
    expect(below).toBe(true);
    await expect(
      page
        .locator(".cm-md-table-preview tbody tr")
        .first()
        .locator("td a")
        .last(),
    ).toHaveAttribute("href", "two.md");
    expect(
      await page
        .locator(".cm-md-table-preview tbody tr")
        .last()
        .locator("td")
        .evaluateAll((elements) =>
          elements.map((element) => {
            const copy = element.cloneNode(true) as HTMLElement;
            copy
              .querySelectorAll("button")
              .forEach((button) => button.remove());
            return copy.textContent?.trim();
          }),
        ),
    ).toEqual(["keep", "row"]);
    await page.screenshot({
      path: testInfo.outputPath(
        code ? "same-table-code-input.png" : "same-table-rich-input.png",
      ),
    });
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(expected.replace("YQ", "Y"));
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}
test("system Markdown paste keeps its own target within the starting cell", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const text =
    skeleton + '| [**ABCD**](one.md "first") | [*EFGH*](two.md "second") |';
  await start(page, text, true);
  await page.evaluate(() => navigator.clipboard.writeText("[X|Z](new.md)\nY"));
  await editor(page).press("ControlOrMeta+v");
  expect(await source(page)).toBe(
    skeleton +
      '| [**AB**](one.md "first")<!---->[X\\|Z](new.md)<br>Y | [*GH*](two.md "second") |',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("system cut copies exact source and keeps the table and both styled fragments", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const text = skeleton + "| **ABCD** | *EFGH* |";
  await start(page, text, true);
  await editor(page).press("ControlOrMeta+x");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    text.slice(text.indexOf("CD"), text.indexOf("GH")),
  );
  expect(await source(page)).toBe(skeleton + "| **AB** | *GH* |");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("one-cell range retains two independent linked styles while typing", async ({
  page,
}) => {
  const text =
    skeleton + '| [**ABCD**](one.md "first")[*EFGH*](two.md "second") | keep |';
  await start(page, text);
  await page.keyboard.insertText("X");
  expect(await source(page)).toBe(
    skeleton + '| [**ABX**](one.md "first")[*GH*](two.md "second") | keep |',
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
test("Source mode keeps literal same-table source deletion", async ({
  page,
}) => {
  const text = skeleton + "| **ABCD** | *EFGH* |";
  await start(page, text, false, false);
  await editor(page).press("Delete");
  expect(await source(page)).toBe(skeleton + "| **ABGH* |");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
