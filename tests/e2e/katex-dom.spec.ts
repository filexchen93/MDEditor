import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const referenceScript = fileURLToPath(
  new URL(
    "../../packages/renderers/node_modules/katex/dist/katex.js",
    import.meta.url,
  ),
);

const cases = [
  ["variable", "x"],
  ["fraction", "x^2 + \\frac{a}{b}"],
  ["matrix", "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}"],
  ["SVG roots and sums", "\\sqrt{x}+\\sum_{i=1}^n i"],
  ["SVG brace", "\\overbrace{a+b}^{n}"],
  ["aligned", "\\begin{aligned}x&=1\\\\y&=2\\end{aligned}"],
  ["color and tag", "\\color{red}{x}\\tag{1}"],
  ["Chinese", "\\text{中文}"],
  ["escaped angle", '\\char"3C'],
  ["unsafe URL", "\\href{javascript:alert(1)}{test}"],
  ["remote image", "\\includegraphics{https://example.com/a.png}"],
  ["HTML extension", "\\htmlClass{evil}{x}"],
  ["unknown command", "\\unknown{x}"],
  ["NUL in comment", "x%\0\ny"],
  ["unpaired surrogate in comment", "x%\ud800\ny"],
  ["generated NUL", '\\char"0'],
  ["generated text NUL", '\\text{\\char"0}'],
  ["generated CR", '\\char"D'],
  ["generated text CR", '\\text{\\char"D}'],
  ["generated leading surrogate", '\\char"D800'],
  ["generated trailing surrogate", '\\char"DFFF'],
  ["generated text surrogate", '\\text{\\char"D800}'],
  ["generated supplementary character", '\\char"1F600'],
  ["generated LF", '\\char"A'],
  ["generated form feed", '\\char"C'],
  ["long before", "x".repeat(33000) + "TARGET\n\nx"],
  ["long after", "x".repeat(33000) + "\n\nTARGET"],
  ["inline sum", "y^2+\\sum_{i=1}^n i", false],
  ["inline explicit display style", "\\displaystyle\\frac{a}{b}", false],
  ["inline generated leading surrogate", '\\char"D800', false],
  ["inline display-only tag", "x\\tag{1}", false],
] as const;

for (const [name, source, displayMode = true] of cases) {
  test(`KaTeX ${name} retains complete HTML and MathML output`, async ({
    page,
  }) => {
    const markdown = !displayMode
      ? `公式：$${source}$\n\n尾段`
      : source.length > 32000
        ? "$$\n" + source + "\n$$"
        : "```katex\n" + source + "\n```\n\nend";
    await page.goto("/");
    await page.addScriptTag({ path: referenceScript });
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown 源码编辑器" });
    await editor.press("ControlOrMeta+a");
    await editor.evaluate((element, text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, markdown);
    await editor.press("ControlOrMeta+End");
    if (source.length > 32000) {
      for (let index = 0; index < 3; index++) await editor.press("ArrowLeft");
    } else if (displayMode) await editor.press("ControlOrMeta+Home");
    await page.getByRole("radio", { name: "混合", exact: true }).click();
    const widget = page.locator('[data-md-complex-widget="katex"]');
    await expect(widget).toHaveCount(1);
    await expect(widget).toHaveAttribute(
      "data-md-render-state",
      /^(ready|error)$/u,
      { timeout: 15_000 },
    );
    const result = await widget.evaluate(
      (element, { source, displayMode }) => {
        const reference = document.createElement("span");
        let error: string | undefined;
        try {
          (
            globalThis as typeof globalThis & {
              katex: {
                render: (
                  source: string,
                  target: HTMLElement,
                  options: Record<string, unknown>,
                ) => void;
              };
            }
          ).katex.render(source, reference, {
            maxExpand: 1000,
            maxSize: 20,
            strict: "error",
            throwOnError: true,
            trust: false,
            displayMode,
            output: "htmlAndMathml",
          });
        } catch (cause) {
          error = cause instanceof Error ? cause.message : String(cause);
        }
        const canonical = (node: Node): unknown => {
          if (node.nodeType === Node.TEXT_NODE)
            return { text: node.textContent };
          if (!(node instanceof Element)) throw new Error("Unexpected node");
          return {
            tag: node.localName,
            namespace: node.namespaceURI,
            // Both public APIs express the same styles and namespaces with
            // different attribute serialization. Keep all other data exact.
            attributes: Array.from(node.attributes)
              .filter(
                (attribute) =>
                  !(attribute.name === "class" && attribute.value === "") &&
                  !(
                    attribute.name === "xmlns" &&
                    attribute.value === node.namespaceURI
                  ),
              )
              .map((attribute) => [
                attribute.namespaceURI,
                attribute.name,
                attribute.name === "style"
                  ? (node as HTMLElement).style.cssText
                  : attribute.value,
              ])
              .sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
            children: Array.from(node.childNodes, canonical),
          };
        };
        const content = element.querySelector(".cm-md-complex-content");
        if (content === null) throw new Error("Missing preview content");
        const expected = Array.from(reference.childNodes, canonical);
        const actual = Array.from(content.childNodes, canonical);
        return {
          state: element.getAttribute("data-md-render-state"),
          error,
          notice: element.querySelector(".cm-md-complex-error")?.textContent,
          expected,
          actual,
          equivalent: JSON.stringify(actual) === JSON.stringify(expected),
          annotation: content.querySelector("annotation")?.textContent,
          unsafe: content.querySelectorAll(
            "script,iframe,img,a[href],.evil,[onerror],[onclick]",
          ).length,
        };
      },
      { source, displayMode },
    );
    expect(result.equivalent).toBe(true);
    if (result.error !== undefined) {
      expect(result.state).toBe("error");
      expect(result.notice).toContain(result.error.slice(0, 240));
      expect(result.actual).toEqual([]);
    } else {
      expect(result.state).toBe("ready");
      expect(result.actual).toEqual(result.expected);
      expect(result.annotation).toBe(source);
    }
    expect(result.unsafe).toBe(0);
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor.press("ControlOrMeta+a");
    expect(
      await editor.evaluate((element) => {
        const data = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent("copy", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
        return data.getData("text/plain");
      }),
    ).toBe(markdown);
  });
}
