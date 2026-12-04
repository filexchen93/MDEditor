import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";

type Mode = "混合" | "双栏";
type Kind = "inline" | "block";
interface CopyProbe {
  calls: string[];
  finish: (success: boolean) => void;
  originalButton?: HTMLButtonElement;
}
type ProbeWindow = Window & { codeCopyFocusProbe: CopyProbe };
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const fixture = (kind: Kind) => {
  const copied =
    kind === "inline"
      ? "中文🙂 <value>"
      : '\tconst 消息 = "中文🙂";  \nconsole.log(消息);';
  return {
    copied,
    text: `# Copy focus\n\n${kind === "inline" ? `Before \`${copied}\` after.` : `\`\`\`js\n${copied}\n\`\`\``}\n\nTail`,
    label: kind === "inline" ? "复制行内代码" : "复制代码块",
  };
};
const copyButton = (page: Page, mode: Mode, kind: Kind) => {
  const surface =
    mode === "双栏"
      ? page.frameLocator('iframe[title="Markdown 实时预览"]')
      : page;
  return surface.locator(
    kind === "inline"
      ? ".md-code-copy:not(.md-code-copy-block)"
      : ".md-code-copy-block",
  );
};

async function start(page: Page, mode: Mode, kind: Kind) {
  await page.addInitScript(() => {
    const calls: string[] = [];
    const pending: { resolve: () => void; reject: (error: Error) => void }[] =
      [];
    Object.defineProperty(window, "codeCopyFocusProbe", {
      value: {
        calls,
        finish: (success: boolean) => {
          const next = pending.shift();
          if (!next) throw new Error("No pending clipboard operation");
          if (success) next.resolve();
          else next.reject(new Error("controlled clipboard failure"));
        },
      },
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          calls.push(text);
          return new Promise<void>((resolve, reject) =>
            pending.push({ resolve, reject }),
          );
        },
      },
    });
  });
  const data = fixture(kind);
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill(data.text);
  await editor(page).press("ControlOrMeta+End");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  const button = copyButton(page, mode, kind);
  await expect(button).toHaveCount(1);
  await expect(button).toBeVisible();
  return { ...data, button };
}

const calls = (page: Page) =>
  page.evaluate(() => [...(window as ProbeWindow).codeCopyFocusProbe.calls]);
const finish = (page: Page, success: boolean) =>
  page.evaluate(
    (success) => (window as ProbeWindow).codeCopyFocusProbe.finish(success),
    success,
  );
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
async function history(page: Page, text: string) {
  expect(await source(page)).toBe(text);
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.insertText("续🙂");
  expect(await source(page)).toBe(text + "续🙂");
  await editor(page).press("ControlOrMeta+z");
  expect(await source(page)).toBe(text);
}
async function focusedPending(button: Locator) {
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toBeDisabled();
  expect(
    await button.evaluate((element: HTMLButtonElement) => element.disabled),
  ).toBe(false);
}

for (const mode of ["混合", "双栏"] as const)
  for (const kind of ["inline", "block"] as const) {
    for (const key of ["Enter", "Space"])
      for (const outcome of ["success", "failure"]) {
        test(`keyboard copy ${mode} ${kind} ${key} ${outcome} keeps focus and rejects duplicate activation`, async ({
          page,
        }, info) => {
          const { text, copied, label, button } = await start(page, mode, kind);
          await button.focus();
          await page.keyboard.press(key);
          await expect.poll(() => calls(page)).toEqual([copied]);
          await page.screenshot({ path: info.outputPath("pending.png") });
          await focusedPending(button);
          for (const duplicate of ["Enter", "Space", "Enter"])
            await page.keyboard.press(duplicate);
          expect(await calls(page)).toEqual([copied]);
          await finish(page, outcome === "success");
          await expect(button).toHaveAttribute(
            "aria-label",
            `${label}：${outcome === "success" ? "已复制" : "复制失败，请重试"}`,
          );
          await expect(button).toBeEnabled();
          await expect(button).toBeFocused();
          await page.screenshot({ path: info.outputPath("settled.png") });
          await page.keyboard.press(key);
          await expect.poll(() => calls(page)).toEqual([copied, copied]);
          await focusedPending(button);
          await finish(page, true);
          await expect(button).toHaveAttribute(
            "aria-label",
            `${label}：已复制`,
          );
          await expect(button).toBeFocused();
          expect(await calls(page)).toEqual([copied, copied]);
          await history(page, text);
          await writeFile(
            info.outputPath("focus-proof.json"),
            JSON.stringify(
              {
                mode,
                kind,
                key,
                outcome,
                sourceSha256: hash(text),
                copiedSha256: hash(copied),
                calls: 2,
                duplicateCalls: 0,
                pendingFocus: true,
                settledFocus: true,
                historyPreserved: true,
              },
              null,
              2,
            ),
          );
        });
      }

    test(`pending copy ${mode} ${kind} respects Tab and deliberate editor focus`, async ({
      page,
    }, info) => {
      const { text, copied, button } = await start(page, mode, kind);
      await button.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => calls(page)).toEqual([copied]);
      await focusedPending(button);
      await page.keyboard.press("Tab");
      await expect(button).not.toBeFocused();
      await editor(page).focus();
      await expect(editor(page)).toBeFocused();
      await finish(page, true);
      await expect(button).toBeEnabled();
      await expect(editor(page)).toBeFocused();
      expect(await calls(page)).toEqual([copied]);
      await page.screenshot({ path: info.outputPath("settled.png") });
      await history(page, text);
      await writeFile(
        info.outputPath("focus-proof.json"),
        JSON.stringify(
          {
            mode,
            kind,
            sourceSha256: hash(text),
            tabLeavesButton: true,
            editorFocusRetained: true,
            calls: 1,
            historyPreserved: true,
          },
          null,
          2,
        ),
      );
    });

    test(`mouse copy ${mode} ${kind} leaves the editing caret usable`, async ({
      page,
    }, info) => {
      const { text, copied, button } = await start(page, mode, kind);
      await editor(page).focus();
      await button.click();
      await expect.poll(() => calls(page)).toEqual([copied]);
      await expect(editor(page)).toBeFocused();
      await finish(page, true);
      await expect(button).toBeEnabled();
      await expect(editor(page)).toBeFocused();
      await page.keyboard.insertText("X");
      expect(await source(page)).toBe(text + "X");
      await editor(page).press("ControlOrMeta+z");
      expect(await source(page)).toBe(text);
      await page.screenshot({ path: info.outputPath("settled.png") });
      await writeFile(
        info.outputPath("focus-proof.json"),
        JSON.stringify(
          {
            mode,
            kind,
            sourceSha256: hash(text),
            typedSha256: hash(text + "X"),
            calls: 1,
            editorFocusRetained: true,
            historyPreserved: true,
          },
          null,
          2,
        ),
      );
    });

    test(`disposed copy ${mode} ${kind} cannot steal focus or update a replacement`, async ({
      page,
    }, info) => {
      const { text, copied, label, button } = await start(page, mode, kind);
      await button.evaluate((element: HTMLButtonElement) => {
        const host = element.ownerDocument.defaultView?.parent;
        if (!host) throw new Error("Missing copy control parent window");
        (host as ProbeWindow).codeCopyFocusProbe.originalButton = element;
      });
      const originalText = await button.textContent();
      await button.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => calls(page)).toEqual([copied]);
      await page.getByRole("radio", { name: "源码", exact: true }).click();
      await expect(button).toHaveCount(0);
      await editor(page).focus();
      await finish(page, true);
      await expect(editor(page)).toBeFocused();
      const retired = await page.evaluate(() => {
        const element = (window as ProbeWindow).codeCopyFocusProbe
          .originalButton;
        if (!element) throw new Error("Missing retained copy control");
        return { connected: element.isConnected, text: element.textContent };
      });
      expect(retired.connected).toBe(false);
      expect(retired.text).toBe(originalText);
      await page.getByRole("radio", { name: mode, exact: true }).click();
      const replacement = copyButton(page, mode, kind);
      await expect(replacement).toHaveAttribute("aria-label", label);
      await expect(replacement).toBeEnabled();
      await replacement.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => calls(page)).toEqual([copied, copied]);
      await finish(page, true);
      await expect(replacement).toHaveAttribute(
        "aria-label",
        `${label}：已复制`,
      );
      await expect(replacement).toBeFocused();
      await page.screenshot({ path: info.outputPath("settled.png") });
      await history(page, text);
      await writeFile(
        info.outputPath("focus-proof.json"),
        JSON.stringify(
          {
            mode,
            kind,
            sourceSha256: hash(text),
            originalDisposed: true,
            originalFeedbackUnchanged: true,
            replacementCopied: true,
            calls: 2,
            historyPreserved: true,
          },
          null,
          2,
        ),
      );
    });
  }
