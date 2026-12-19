import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function sourceHash(page: Page) {
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).press("ControlOrMeta+a");
  return hash(
    await editor(page).evaluate((element) => {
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
  );
}

for (const mib of [1, 10])
  for (const scenario of [
    {
      name: "trailing newline",
      ending: "\n",
      tag: "p",
      tail: "",
      layout: "源码",
    },
    {
      name: "soft continuation",
      ending: "\n**尾段🙂**\n",
      tag: "p",
      tail: "尾段🙂",
      layout: "混合",
    },
    {
      name: "multiline Setext heading",
      ending: "\n尾段🙂\n---\n",
      tag: "h2",
      tail: "尾段🙂",
      layout: "双栏",
    },
  ])
    test(`${mib} MiB ${scenario.name} previews complete text and preserves editing`, async ({
      page,
    }) => {
      const prefix = "中文🙂 " + "a".repeat(mib * 1024 * 1024);
      const source = prefix + scenario.ending;
      await page.goto("/");
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await editor(page).fill(source);
      await page
        .getByRole("radio", { name: scenario.layout, exact: true })
        .click();
      await page.getByRole("radio", { name: "双栏", exact: true }).click();
      const preview = page.locator('iframe[title="Markdown 实时预览"]');
      await preview.waitFor();
      const handle = await preview.elementHandle();
      const frame = await handle?.contentFrame();
      expect(frame).toBeTruthy();
      await frame!.waitForURL("about:srcdoc", { waitUntil: "load" });
      const text = await page
        .frameLocator('iframe[title="Markdown 实时预览"]')
        .locator(scenario.tag)
        .first()
        .textContent();
      expect(hash(text?.slice(0, prefix.length) ?? "")).toBe(hash(prefix));
      expect(text?.endsWith(scenario.tail)).toBe(true);
      expect([
        prefix.length + scenario.tail.length,
        prefix.length + scenario.tail.length + 1,
      ]).toContain(text?.length);
      expect(await sourceHash(page)).toBe(hash(source));
      await editor(page).press("ControlOrMeta+End");
      await page.keyboard.insertText("续🙂");
      expect(await sourceHash(page)).toBe(hash(source + "续🙂"));
      await editor(page).press("ControlOrMeta+z");
      expect(await sourceHash(page)).toBe(hash(source));
    });

for (const styled of [false, true])
  test(`10 MiB Setext heading reaches actual HTML, styled=${styled}`, async ({
    page,
  }, info) => {
    const prefix = "中文🙂 " + "a".repeat(10 * 1024 * 1024);
    const source = prefix + "\n尾段🙂\n---\n";
    await page.goto("/");
    await page.getByRole("radio", { name: "源码", exact: true }).click();
    await editor(page).fill(source);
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
    const text = await output.locator("h2").textContent();
    const prefixSha256 = hash(text?.slice(0, prefix.length) ?? "");
    expect(prefixSha256).toBe(hash(prefix));
    expect(text?.endsWith("尾段🙂")).toBe(true);
    expect([prefix.length + 4, prefix.length + 5]).toContain(text?.length);
    await output.close();
    expect(await sourceHash(page)).toBe(hash(source));
    await writeFile(
      info.outputPath("output-proof.json"),
      JSON.stringify(
        {
          styled,
          bytes: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          sourceSha256: hash(source),
          prefixSha256,
          headingCharacters: text?.length,
        },
        null,
        2,
      ) + "\n",
    );
  });
