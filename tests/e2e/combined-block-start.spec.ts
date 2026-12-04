import { expect, test } from "@playwright/test";

const source = [
  "[TOC]",
  "",
  "# 中文🙂整篇复制",
  "",
  ...Array.from({ length: 12 }, (_, index) =>
    [
      `## 条目 ${index + 1}`,
      "",
      "正文 **粗体** 与 [安全链接](one.md)，引用脚注[^注]。",
      "",
      "> [!NOTE]",
      "> 中文提示",
      "",
      "$$",
      "x+y",
      "$$",
      "",
    ].join("\n"),
  ),
  "[^注]: 注释中文🙂",
  "",
  "```ts",
  'const 中文 = "<script>&";',
  "```",
  "",
  '<a href="javascript:alert(1)" onclick="alert(1)">危险地址文字</a>',
  "结尾正文",
].join("\n");

for (const mode of ["源码", "混合", "双栏"])
  for (const cut of [false, true]) {
    test(`combined starts preserve ${cut ? "cut" : "copy"} boundaries and rich data in ${mode}`, async ({
      page,
    }, info) => {
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
      await editor.fill(source);
      await page.getByRole("radio", { name: mode, exact: true }).click();
      await editor.focus();
      await editor.press("ControlOrMeta+a");
      const copied = await editor.evaluate((element, cut) => {
        const descriptor = Object.getOwnPropertyDescriptor(
            String.prototype,
            "indexOf",
          )!,
          native = descriptor.value as (
            this: string,
            marker: string,
            from?: number,
          ) => number;
        let markerInputUnits = 0,
          markerCalls = 0;
        Object.defineProperty(String.prototype, "indexOf", {
          ...descriptor,
          value: function (this: string, marker: string, from?: number) {
            if (["[t", "[T", "[^"].includes(marker)) {
              markerInputUnits += Math.max(0, this.length - (from ?? 0));
              markerCalls++;
            }
            return native.call(this, marker, from);
          },
        });
        const data = new DataTransfer(),
          event = new ClipboardEvent(cut ? "cut" : "copy", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          });
        try {
          element.dispatchEvent(event);
        } finally {
          Object.defineProperty(String.prototype, "indexOf", descriptor);
        }
        const html = data.getData("text/html"),
          template = document.createElement("template");
        template.innerHTML = html;
        const content = template.content;
        return {
          plain: data.getData("text/plain"),
          markdown: data.getData("application/x-mdeditor-markdown"),
          html,
          markerInputUnits,
          markerCalls,
          prevented: event.defaultPrevented,
          tocLinks: content.querySelectorAll(".md-toc a").length,
          alerts: [...content.querySelectorAll(".md-alert-note")].map(
            (e) => e.textContent,
          ),
          math: [...content.querySelectorAll(".md-math-block code")].map(
            (e) => e.textContent,
          ),
          note: content.querySelector(".md-footnotes")?.textContent,
          code: content.querySelector("pre code")?.textContent,
          highlighted: content.querySelectorAll("code.md-code-highlight span")
            .length,
          unsafe: content.querySelectorAll(
            'script,[onclick],[onerror],a[href^="javascript:"]',
          ).length,
        };
      }, cut);
      await info.attach("combined-copy-result.json", {
        body: JSON.stringify(copied),
        contentType: "application/json",
      });
      expect(copied.plain).toBe(source);
      expect(copied.markdown).toBe(source);
      expect(copied.prevented).toBe(true);
      expect(copied.tocLinks).toBe(13);
      expect(copied.alerts).toHaveLength(12);
      for (const alert of copied.alerts) expect(alert).toContain("中文提示");
      expect(copied.math).toEqual(Array.from({ length: 12 }, () => "x+y"));
      expect(copied.note).toContain("注释中文🙂");
      expect(copied.code).toBe('const 中文 = "<script>&";\n');
      expect(copied.highlighted).toBeGreaterThan(0);
      expect(copied.unsafe).toBe(0);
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
      // An earlier active boundary must not trigger full-tail searches for
      // other absent markers. Native timing is measured separately.
      expect(copied.markerInputUnits).toBeLessThanOrEqual(source.length * 10);
    });
  }
