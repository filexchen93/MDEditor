import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const selector = 'iframe[title="Markdown 实时预览"]';
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const gap = Array.from({ length: 90 }, (_, i) => `Spacer ${i}.\n`).join("\n");
const fixtures = [
  {
    name: "ordinary ATX",
    source: `[toc]\n\n# First\n\n${gap}\n## Last\n\nEnd.`,
    target: "Last",
    labels: ["First", "Last"],
  },
  {
    name: "Setext before ATX",
    source: `[toc]\n\nSetext first\n---\n\n${gap}\n# ATX second\n\nEnd.`,
    target: "ATX second",
    labels: ["Setext first", "ATX second"],
  },
  {
    name: "Setext between ATX",
    source: `[toc]\n\n# ATX first\n\nSetext middle\n---\n\n${gap}\n## ATX last\n\nEnd.`,
    target: "ATX last",
    labels: ["ATX first", "Setext middle", "ATX last"],
  },
  {
    name: "quoted heading before ATX",
    source: `[toc]\n\n# Root\n\n> ## Quoted\n\n${gap}\n## Next\n\nEnd.`,
    target: "Next",
    labels: ["Root", "Quoted", "Next"],
  },
];

async function source(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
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

test("handwritten heading fragments resolve in split preview and downloaded HTML", async ({
  page,
}, info) => {
  const markdown = [
    "[第二章](#CHAPTER-2) · [命名锚点](#chapter) · [中文跳转](#中文)",
    "",
    "# Chapter",
    "",
    "# Chapter",
    "",
    "# 中文",
    "",
    '<span id="chapter">命名目标</span>',
  ].join("\n");
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(markdown);
  await page.getByRole("radio", { name: "双栏", exact: true }).click();
  const preview = page.frameLocator(selector);
  const target = preview
    .getByRole("heading", { name: "Chapter", exact: true })
    .last();
  await preview.getByRole("link", { name: "第二章" }).click();
  await expect(target).toBeFocused();
  await preview.getByRole("link", { name: "命名锚点" }).press("Enter");
  await expect(preview.getByText("命名目标", { exact: true })).toBeFocused();
  await preview.getByRole("link", { name: "中文跳转" }).click();
  await expect(
    preview.getByRole("heading", { name: "中文", exact: true }),
  ).toBeFocused();

  await page.locator(".export-menu > summary").click();
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "导出带样式 HTML", exact: true })
    .click();
  const path = info.outputPath("handwritten-fragments.html");
  await (await pending).saveAs(path);
  const output = await page.context().newPage();
  await output.setContent(await readFile(path, "utf8"));
  const exported = output.getByRole("link", { name: "中文跳转" });
  const targetId = await output
    .getByRole("heading", { name: "中文", exact: true })
    .getAttribute("id");
  await expect(exported).toHaveAttribute("href", "#" + targetId);
  await exported.click();
  await expect
    .poll(() =>
      output.evaluate(() => decodeURIComponent(location.hash.slice(1))),
    )
    .toBe(targetId);
  await output.close();
  expect(await source(page)).toBe(markdown);
});

for (const fixture of fixtures)
  for (const activation of ["click", "keyboard"] as const)
    test(`TOC ${activation} reaches its own ${fixture.name} heading`, async ({
      page,
    }, info) => {
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(fixture.source);
      await page.getByRole("radio", { name: "双栏", exact: true }).click();
      const preview = page.frameLocator(selector);
      const link = preview.getByRole("link", {
        name: fixture.target,
        exact: true,
      });
      if (activation === "click") await link.click();
      else {
        await link.focus();
        await link.press("Enter");
      }
      const heading = preview.getByRole("heading", {
        name: fixture.target,
        exact: true,
      });
      let failure: Error | undefined;
      try {
        await expect(heading).toBeInViewport({ ratio: 1, timeout: 5000 });
        await expect(heading).toBeFocused();
      } catch (error) {
        failure = error instanceof Error ? error : new Error(String(error));
      }
      const geometry = await page
        .locator(selector)
        .evaluate((iframe, title) => {
          const doc = (iframe as HTMLIFrameElement).contentDocument;
          const headings = [
            ...(doc?.querySelectorAll("h1,h2,h3,h4,h5,h6") ?? []),
          ];
          const target = headings.find((h) => h.textContent === title);
          const rect = target?.getBoundingClientRect();
          return {
            url: doc?.URL,
            target: target?.id,
            focused: target !== undefined && doc?.activeElement === target,
            targetTop: rect?.top,
            targetBottom: rect?.bottom,
            height: doc?.defaultView?.innerHeight,
            headings: headings.map((h) => ({ id: h.id, text: h.textContent })),
            labels: [...(doc?.querySelectorAll(".md-toc a") ?? [])].map(
              (a) => a.textContent,
            ),
          };
        }, fixture.target);
      await page.screenshot({ path: info.outputPath("toc-click.png") });
      const actualSource = await source(page);
      await writeFile(
        info.outputPath("navigation.json"),
        JSON.stringify(
          {
            ...geometry,
            sourceSha256: hash(actualSource),
            expectedSourceSha256: hash(fixture.source),
          },
          null,
          2,
        ),
      );
      expect(actualSource).toBe(fixture.source);
      if (failure !== undefined) throw failure;
      expect(geometry.labels).toEqual(fixture.labels);
      expect(new Set(geometry.headings.map((h) => h.id)).size).toBe(
        geometry.headings.length,
      );
    });

for (const fixture of fixtures)
  for (const styled of [false, true])
    test(`actual HTML styled=${styled} keeps ${fixture.name} TOC targets`, async ({
      page,
    }, info) => {
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(fixture.source);
      await page.locator(".export-menu > summary").click();
      const pending = page.waitForEvent("download");
      await page
        .getByRole("button", {
          name: styled ? "导出带样式 HTML" : "导出无样式 HTML",
          exact: true,
        })
        .click();
      const file = info.outputPath("actual.html");
      await (await pending).saveAs(file);
      const bytes = await readFile(file);
      const output = await page.context().newPage();
      await output.setContent(bytes.toString("utf8"));
      const targets = await output.locator(".md-toc a").evaluateAll((links) =>
        links.map((link) => {
          const fragment = decodeURIComponent(
            (link.getAttribute("href") ?? "").slice(1),
          );
          const target = link.ownerDocument.getElementById(fragment);
          return {
            label: link.textContent,
            id: fragment,
            target: target?.textContent,
          };
        }),
      );
      expect(targets.map((entry) => entry.label)).toEqual(fixture.labels);
      for (const entry of targets) expect(entry.target).toBe(entry.label);
      await output
        .getByRole("link", { name: fixture.target, exact: true })
        .click();
      await expect(
        output.getByRole("heading", { name: fixture.target, exact: true }),
      ).toBeInViewport({ ratio: 1 });
      const headingIds = await output
        .locator("h1,h2,h3,h4,h5,h6")
        .evaluateAll((headings) => headings.map((heading) => heading.id));
      expect(new Set(headingIds).size).toBe(headingIds.length);
      await output.screenshot({ path: info.outputPath("export-target.png") });
      await output.close();
      expect(await source(page)).toBe(fixture.source);
      await writeFile(
        info.outputPath("output-proof.json"),
        JSON.stringify(
          {
            styled,
            sha256: createHash("sha256").update(bytes).digest("hex"),
            sourceSha256: hash(fixture.source),
            targets,
            headingIds,
          },
          null,
          2,
        ),
      );
    });

for (const kind of ["empty", "missing", "malformed"] as const)
  test(`internal ${kind} fragment preserves the preview document`, async ({
    page,
  }) => {
    const fragment =
      kind === "empty" ? "" : kind === "missing" ? "missing" : "bad%ZZ";
    const text = `# Start\n\n<p id="bad%ZZ">Malformed target</p>\n\n${gap}\n[Navigation](#${fragment})`;
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill(text);
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const preview = page.frameLocator(selector);
    const original = await preview
      .getByRole("heading", { name: "Start", exact: true })
      .elementHandle();
    await preview
      .getByRole("link", { name: "Navigation", exact: true })
      .click();
    expect(await original.evaluate((element) => element.isConnected)).toBe(
      true,
    );
    expect(
      await preview.locator("body").evaluate((body) => body.ownerDocument.URL),
    ).toBe("about:srcdoc");
    if (kind === "empty")
      await expect(
        preview.getByRole("heading", { name: "Start", exact: true }),
      ).toBeInViewport({ ratio: 1 });
    if (kind === "malformed")
      await expect(
        preview.getByText("Malformed target", { exact: true }),
      ).toBeInViewport({ ratio: 1 });
    expect(await source(page)).toBe(text);
  });
