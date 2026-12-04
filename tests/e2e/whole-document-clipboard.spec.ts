import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const fixture = [
  "# 中文😀复制",
  "",
  "**粗体**、*斜体* 和 [共享链接][ref]。",
  "",
  "| 名称 | 数量 |",
  "| :--- | ---: |",
  "| 中文 | 12 |",
  "",
  "- [x] 已完成",
  "",
  "$x+y$",
  "",
  '<span id="copy-target">目标</span><a href="#copy-target">页内链接</a>',
  "<script>window.__wholeCopyAttack = true</script>",
  '<img src="javascript:alert(1)" onerror="window.__wholeCopyAttack = true">',
  '<a href="javascript:alert(1)" onclick="alert(1)">危险地址文字</a>',
  "",
  '[ref]: one.md "中文标题"',
  "",
  "结尾正文",
].join("\n");

async function setup(
  page: Page,
  text: string,
  mode = "源码",
  preferred = false,
) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(text);
  if (preferred) {
    await page
      .locator(".settings-menu > summary")
      .filter({ hasText: /^设置$/ })
      .click();
    await page.getByRole("tab", { name: "编辑", exact: true }).click();
    await page
      .getByRole("checkbox", {
        name: "复制时以 Markdown 作为纯文本",
        exact: true,
      })
      .check();
    await page
      .locator(".settings-menu > summary")
      .filter({ hasText: /^设置$/ })
      .click();
  }
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await editor(page).focus();
  await editor(page).press("ControlOrMeta+a");
}

async function copy(page: Page, cut = false) {
  return editor(page).evaluate((element, cut) => {
    const prototype = HTMLTemplateElement.prototype;
    const own = Object.getOwnPropertyDescriptor(prototype, "innerHTML");
    const descriptor =
      own ?? Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML")!;
    let templateParses = 0;
    const data = new DataTransfer();
    const event = new ClipboardEvent(cut ? "cut" : "copy", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    const before = document.getSelection()?.toString();
    Object.defineProperty(prototype, "innerHTML", {
      configurable: true,
      get() {
        return descriptor.get!.call(this) as string;
      },
      set(value: string) {
        templateParses++;
        descriptor.set!.call(this, value);
      },
    });
    try {
      element.dispatchEvent(event);
    } finally {
      if (own) Object.defineProperty(prototype, "innerHTML", own);
      else Reflect.deleteProperty(prototype, "innerHTML");
    }
    return {
      plain: data.getData("text/plain"),
      markdown: data.getData("application/x-mdeditor-markdown"),
      html: data.getData("text/html"),
      prevented: event.defaultPrevented,
      selectionUnchanged: before === document.getSelection()?.toString(),
      templateParses,
    };
  }, cut);
}

async function audit(page: Page, html: string) {
  return page.evaluate((html) => {
    const template = document.createElement("template");
    template.innerHTML = html;
    const content = template.content;
    return {
      unsafeElements: content.querySelectorAll(
        "script,iframe,object,embed,style",
      ).length,
      unsafeAttributes: [...content.querySelectorAll("*")].flatMap((node) =>
        [...node.attributes].filter(
          (attr) =>
            /^on/iu.test(attr.name) ||
            /^(?:style|srcdoc)$/iu.test(attr.name) ||
            (/^(?:href|src|xlink:href)$/iu.test(attr.name) &&
              /^\s*(?:javascript|vbscript):/iu.test(attr.value)),
        ),
      ).length,
      ids: [...content.querySelectorAll("[id]")].map((node) => node.id),
      targetHref: content.querySelector('a[href^="#"]')?.getAttribute("href"),
      strong: content.querySelector("strong")?.textContent,
      emphasis: content.querySelector("em")?.textContent,
      table: content.querySelector("td")?.textContent,
      checked: content.querySelector<HTMLInputElement>('input[type="checkbox"]')
        ?.checked,
      math: content.querySelector(".md-math > code")?.textContent,
      attackRan: "__wholeCopyAttack" in window,
    };
  }, html);
}

async function expectEmptySource(page: Page) {
  await expect
    .poll(() =>
      editor(page)
        .locator(".cm-line")
        .evaluateAll((lines) =>
          lines
            .map((line) => {
              const copy = line.cloneNode(true) as HTMLElement;
              copy
                .querySelectorAll(".cm-placeholder")
                .forEach((node) => node.remove());
              return copy.textContent;
            })
            .join("\n"),
        ),
    )
    .toBe("");
}

for (const mode of ["源码", "混合", "双栏"])
  for (const preferred of [false, true])
    test(`whole ${mode} copy keeps rich content and safety with plain preference ${preferred}`, async ({
      page,
    }, testInfo) => {
      await setup(page, fixture, mode, preferred);
      const copied = await copy(page);
      await testInfo.attach("copy-work.json", {
        body: JSON.stringify(copied),
        contentType: "application/json",
      });
      expect(copied.plain).toBe(fixture);
      expect(copied.markdown).toBe(fixture);
      expect(copied.prevented).toBe(true);
      expect(copied.selectionUnchanged).toBe(true);
      expect(copied.html).toContain('href="one.md"');
      expect(copied.html).toContain('title="中文标题"');
      const result = await audit(page, copied.html);
      expect(result).toMatchObject({
        unsafeElements: 0,
        unsafeAttributes: 0,
        strong: "粗体",
        emphasis: "斜体",
        table: "中文",
        checked: true,
        math: "x+y",
        attackRan: false,
      });
      expect(result.ids).toContain("user-content-copy-target");
      expect(result.targetHref).toBe("#user-content-copy-target");
      // One safe-render template pass; a second whole-output parse duplicates
      // the large allocation without adding another trust boundary.
      expect(copied.templateParses).toBe(1);
      await editor(page).press("ControlOrMeta+z");
      await expectEmptySource(page);
      await editor(page).press("ControlOrMeta+Shift+z");
      await editor(page).press("ControlOrMeta+a");
      expect((await copy(page)).plain).toBe(fixture);
    });

for (const mode of ["源码", "混合"])
  test(`whole ${mode} cut keeps rich data and one undo restores exact source`, async ({
    page,
  }) => {
    await setup(page, fixture, mode);
    const copied = await copy(page, true);
    expect(copied.plain).toBe(fixture);
    expect(copied.markdown).toBe(fixture);
    expect((await audit(page, copied.html)).unsafeAttributes).toBe(0);
    expect(copied.templateParses).toBe(1);
    await expectEmptySource(page);
    await editor(page).press("ControlOrMeta+z");
    await editor(page).press("ControlOrMeta+a");
    expect((await copy(page)).plain).toBe(fixture);
  });

test("whole copy retains highlighted code and literal unsafe-looking punctuation", async ({
  page,
}) => {
  const text = '```ts\nconst 中文 = "<script>&";\n```\n';
  await setup(page, text);
  const copied = await copy(page);
  expect(copied.plain).toBe(text);
  const code = await page.evaluate((html) => {
    const template = document.createElement("template");
    template.innerHTML = html;
    return {
      text: template.content.querySelector("code")?.textContent,
      spans: template.content.querySelectorAll("code.md-code-highlight span")
        .length,
    };
  }, copied.html);
  expect(code.text).toBe('const 中文 = "<script>&";\n');
  expect(code.spans).toBeGreaterThan(0);
  expect(copied.templateParses).toBe(1);
  expect((await audit(page, copied.html)).unsafeElements).toBe(0);
});

for (const [text, expected] of [
  [
    'before [**ABCD**][ref] after\n\n[ref]: one.md "标题"',
    "<strong>BC</strong>",
  ],
  ["before [**ABCD**](javascript:alert%281%29) after", "<strong>BC</strong>"],
  ['before <span onclick="alert(1)">ABCD</span> after', "BC"],
] as const)
  test(`partial selection still has final safety filtering: ${text}`, async ({
    page,
  }) => {
    await setup(page, text);
    await editor(page).press("ControlOrMeta+Home");
    for (let index = 0; index < text.indexOf("BC"); index++)
      await editor(page).press("ArrowRight");
    await editor(page).press("Shift+ArrowRight");
    await editor(page).press("Shift+ArrowRight");
    const copied = await copy(page);
    expect(copied.plain).toBe("BC");
    expect(copied.html).toContain(expected);
    expect(await audit(page, copied.html)).toMatchObject({
      unsafeElements: 0,
      unsafeAttributes: 0,
    });
  });
