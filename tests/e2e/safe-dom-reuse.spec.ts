import { expect, test, type Page } from "@playwright/test";

const source = [
  "# 中文🙂复制",
  "",
  '**粗体**、*斜体*、[本地链接](one.md "标题")。',
  "",
  '<span id="safe-target">目标</span><a href="#safe-target">页内链接</a>',
  '<a href="javascript:alert(1)" onclick="alert(1)">危险链接文字</a>',
  '<img src="javascript:alert(1)" onerror="alert(1)">',
  "<script>window.__safeDomAttack = true</script>",
  "",
  "| 名称 | 数量 |",
  "| :--- | ---: |",
  "| 中文 | 12 |",
  "",
  "- [x] 已完成",
  "",
  "```ts",
  'const 中文 = "<script>&";',
  "```",
  "",
  "结尾正文",
].join("\n");

async function start(page: Page, mode: string) {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
  await editor.fill(source);
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await editor.focus();
  await editor.press("ControlOrMeta+a");
  return editor;
}

for (const mode of ["源码", "混合", "双栏"]) {
  for (const cut of [false, true]) {
    test(`safe DOM reuse keeps highlighted rich ${cut ? "cut" : "copy"} in ${mode}`, async ({
      page,
    }, info) => {
      const editor = await start(page, mode);
      const copied = await editor.evaluate((element, cut) => {
        const prototype = HTMLTemplateElement.prototype;
        const own = Object.getOwnPropertyDescriptor(prototype, "innerHTML");
        const descriptor =
          own ??
          Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML")!;
        let templateParses = 0;
        const data = new DataTransfer();
        const event = new ClipboardEvent(cut ? "cut" : "copy", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        });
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
        const html = data.getData("text/html");
        const template = document.createElement("template");
        template.innerHTML = html;
        const content = template.content;
        return {
          plain: data.getData("text/plain"),
          markdown: data.getData("application/x-mdeditor-markdown"),
          html,
          templateParses,
          prevented: event.defaultPrevented,
          code: content.querySelector("pre code")?.textContent,
          highlighted: content.querySelectorAll("code.md-code-highlight span")
            .length,
          strong: content.querySelector("strong")?.textContent,
          emphasis: content.querySelector("em")?.textContent,
          cell: content.querySelector("td")?.textContent,
          checked: content.querySelector<HTMLInputElement>(
            'input[type="checkbox"]',
          )?.checked,
          localLink: content
            .querySelector('a[href="one.md"]')
            ?.getAttribute("title"),
          target: content.querySelector('a[href^="#"]')?.getAttribute("href"),
          targetPresent:
            content.getElementById("user-content-safe-target") !== null,
          dangerous: content.querySelectorAll(
            'script,iframe,object,embed,style,[onclick],[onerror],[style],a[href^="javascript:"],img[src^="javascript:"]',
          ).length,
          attackRan: "__safeDomAttack" in window,
        };
      }, cut);
      await info.attach("copy-result.json", {
        body: JSON.stringify(copied),
        contentType: "application/json",
      });
      expect(copied).toMatchObject({
        plain: source,
        markdown: source,
        prevented: true,
        code: 'const 中文 = "<script>&";\n',
        strong: "粗体",
        emphasis: "斜体",
        cell: "中文",
        checked: true,
        localLink: "标题",
        target: "#user-content-safe-target",
        targetPresent: true,
        dangerous: 0,
        attackRan: false,
      });
      expect(copied.highlighted).toBeGreaterThan(0);
      if (cut) {
        const remaining = await editor.evaluate((element) => {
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
        expect(remaining).toBe("");
        await editor.press("ControlOrMeta+z");
      } else {
        await editor.press("ControlOrMeta+z");
        await editor.press("ControlOrMeta+Shift+z");
      }
      await editor.press("ControlOrMeta+a");
      const restored = await editor.evaluate((element) => {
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
      expect(restored).toBe(source);
      // Rich output still includes highlighted code; constructing another full
      // template after sanitization repeats allocation without new input.
      expect(copied.templateParses).toBe(1);
    });
  }
}
