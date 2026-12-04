import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const table = "| H | K |\n| :--- | ---: |\n| **ABCD** | *EFGH* |";
const text = table + "\n\n**IJKL**\n\n*MNOP*";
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
// Read only rendered Source coordinates; add the second lane through the real
// Ctrl/Cmd pointer gesture. Do not inject an EditorState or model selection.
async function point(page: Page, at: number) {
  return editor(page).evaluate((element, offset) => {
    let remaining = offset;
    for (const line of element.querySelectorAll(".cm-line")) {
      if (remaining > (line.textContent ?? "").length) {
        remaining -= (line.textContent ?? "").length + 1;
        continue;
      }
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (remaining > (node.textContent ?? "").length) {
          remaining -= (node.textContent ?? "").length;
          continue;
        }
        const range = document.createRange();
        range.setStart(node, remaining);
        range.collapse(true);
        const rect = range.getBoundingClientRect();
        return { x: rect.left + 0.1, y: rect.top + rect.height / 2 };
      }
    }
    throw new Error(`No rendered source coordinate at ${offset}`);
  }, at);
}
async function start(
  page: Page,
  value = text,
  reverse = false,
  firstEmpty = false,
  secondEmpty = false,
  hybrid = true,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(value);
  const a = value.indexOf("CD"),
    b = firstEmpty ? a : value.indexOf("GH");
  const c = value.indexOf("KL"),
    d = secondEmpty ? c : value.indexOf("OP");
  await editor(page).press("ControlOrMeta+Home");
  for (let id = 0; id < (reverse ? b : a); id++)
    await editor(page).press("ArrowRight");
  for (let id = a; id < b; id++)
    await editor(page).press(reverse ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  const anchor = await point(page, reverse ? d : c),
    head = await point(page, reverse ? c : d);
  await page.keyboard.down("ControlOrMeta");
  try {
    await page.mouse.move(anchor.x, anchor.y);
    await page.mouse.down();
    await page.mouse.move(head.x, head.y, { steps: 4 });
    await page.mouse.up();
  } finally {
    await page.keyboard.up("ControlOrMeta");
  }
  const expected =
    firstEmpty && secondEmpty
      ? value.split("\n")[2] + "\n" + value.split("\n")[4]
      : [
          firstEmpty ? "" : value.slice(a, b),
          secondEmpty ? "" : value.slice(c, d),
        ]
          .filter(Boolean)
          .join("\n");
  await expect.poll(() => copied(page)).toBe(expected);
  if (hybrid) {
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await expect(page.locator(".cm-editor")).toHaveClass(/cm-md-hybrid/u);
  }
  await editor(page).focus();
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => copied(page)).toBe(expected);
}
for (const reverse of [false, true]) {
  for (const key of ["Backspace", "Delete", "Enter", "Shift+Enter"]) {
    test(`mixed table/prose ${key}, reverse=${reverse}, keeps two lanes and one undo`, async ({
      page,
    }) => {
      await start(page, text, reverse);
      await editor(page).press(key);
      const breaking = key.includes("Enter");
      const expected =
        table
          .replace("ABCD**", "AB**" + (breaking ? "<br>" : ""))
          .replace("EFGH", "GH") +
        "\n\n**IJ**" +
        (breaking ? (key === "Enter" ? "\n\n" : "\n") : "<!---->") +
        "*OP*";
      expect(await source(page)).toBe(expected);
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await expect
        .poll(() => copied(page))
        .toBe(
          text.slice(text.indexOf("CD"), text.indexOf("GH")) +
            "\n" +
            text.slice(text.indexOf("KL"), text.indexOf("OP")),
        );
    });
  }
}
for (const code of [false, true]) {
  test(`mixed table/prose multiline input preserves linked styles and later typing, code=${code}`, async ({
    page,
  }, testInfo) => {
    const marker = code ? "`" : "**";
    const value =
      table
        .replace("**ABCD**", `[${marker}ABCD${marker}](one.md "first")`)
        .replace("*EFGH*", '[*EFGH*](two.md "second")') +
      '\n\n[**IJKL**](three.md "third")\n\n[*MNOP*](four.md "fourth")\n\nEnd';
    await start(page, value, true);
    await expect(page.locator(".document-notice")).toHaveText("");
    await page.keyboard.insertText("X|Z\nY");
    const replacement =
      table
        .replace(
          "**ABCD**",
          `[${code ? "`ABX\\|Z`<br>`Y`" : "**ABX\\|Z<br>Y**"}](one.md "first")`,
        )
        .replace("*EFGH*", '[*GH*](two.md "second")') +
      '\n\n[**IJX\\|Z**](three.md "third")\n\n[**Y**](three.md "third")[*OP*](four.md "fourth")\n\nEnd';
    await page.keyboard.insertText("Q");
    const expected = replacement
      .replace(code ? "`Y`" : "Y**", code ? "`YQ`" : "YQ**")
      .replace("[**Y**]", "[**YQ**]");
    expect(await source(page)).toBe(expected);
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    await editor(page).press("ControlOrMeta+End");
    await page.locator(".statusbar").click();
    const links = page.locator(".cm-md-table-preview tbody td a");
    await expect(links.first()).toHaveAttribute("href", "one.md");
    await expect(links.first()).toHaveAttribute("title", "first");
    await expect(links.first().locator("br")).toHaveCount(1);
    await expect(links.last()).toHaveAttribute("href", "two.md");
    await expect(editor(page).locator(".cm-md-link")).toHaveText([
      "IJX|Z",
      "YQ",
      "OP",
    ]);
    await expect(editor(page).locator(".cm-md-strong").first()).toHaveCSS(
      "font-weight",
      "750",
    );
    await expect(editor(page).locator(".cm-md-emphasis").last()).toHaveCSS(
      "font-style",
      "italic",
    );
    expect(
      await links.first().evaluate((node) => {
        const br = node.querySelector("br")!;
        const range = document.createRange();
        range.selectNodeContents(br.previousSibling!);
        const top = range.getBoundingClientRect().top;
        range.selectNodeContents(br.nextSibling!);
        return range.getBoundingClientRect().top > top;
      }),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(
        code ? "mixed-table-code-input.png" : "mixed-table-rich-input.png",
      ),
    });
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(replacement);
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(value);
  });
}
for (const key of ["Enter", "Shift+Enter", "Backspace", "Delete"]) {
  test(`mixed table selection and parked prose caret through ${key}`, async ({
    page,
  }) => {
    const value = table + "\n\n**IJKL**";
    await start(page, value, false, false, true);
    await editor(page).press(key);
    const breaking = key.includes("Enter");
    expect(await source(page)).toBe(
      table
        .replace("ABCD**", "AB**" + (breaking ? "<br>" : ""))
        .replace("EFGH", "GH") +
        "\n\n" +
        (key === "Enter"
          ? "**IJ**\n\n**KL**"
          : key === "Shift+Enter"
            ? "**IJ\nKL**"
            : key === "Backspace"
              ? "**IKL**"
              : "**IJL**"),
    );
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(value);
  });
}
test("mixed code-cell and prose carets keep existing suffixes during multiline input", async ({
  page,
}) => {
  const value = table.replace("**ABCD**", "`ABCD`") + "\n\n**IJKL**";
  await start(page, value, false, true, true);
  await page.keyboard.insertText("X|Z\nY");
  expect(await source(page)).toBe(
    table.replace("**ABCD**", "`ABX\\|Z`<br>`YCD`") +
      "\n\n**IJX\\|Z**\n\n**YKL**",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(value);
});
for (const cut of [true, false]) {
  test(`mixed ranges use the system clipboard, cut=${cut}`, async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await start(page, text, true);
    if (cut) {
      await editor(page).press("ControlOrMeta+x");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        text.slice(text.indexOf("CD"), text.indexOf("GH")) +
          "\n" +
          text.slice(text.indexOf("KL"), text.indexOf("OP")),
      );
      expect(await source(page)).toBe(
        table.replace("ABCD", "AB").replace("EFGH", "GH") +
          "\n\n**IJ**<!---->*OP*",
      );
    } else {
      await page.evaluate(() =>
        navigator.clipboard.writeText("[X|Z](new.md)\nY\nZ"),
      );
      await editor(page).press("ControlOrMeta+v");
      expect(await source(page)).toBe(
        table
          .replace("**ABCD**", "**AB**<!---->[X\\|Z](new.md)<br>Y<br>Z")
          .replace("EFGH", "GH") + "\n\n**IJ**\n\n[X|Z](new.md)\nY\nZ\n\n*OP*",
      );
    }
    await editor(page).press("ControlOrMeta+z");
    expect(await source(page)).toBe(text);
  });
}
test("mixed selections retain literal Source mode deletion", async ({
  page,
}) => {
  await start(page, text, false, false, false, false);
  await editor(page).press("Delete");
  expect(await source(page)).toBe(
    "| H | K |\n| :--- | ---: |\n| **ABGH* |\n\n**IJOP*",
  );
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
});
