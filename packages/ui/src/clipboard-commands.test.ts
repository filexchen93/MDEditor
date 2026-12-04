import { describe, expect, it, vi } from "vitest";
import {
  createClipboardCommands,
  readLinkAddressFromClipboard,
} from "./clipboard-commands.js";
import { filterCommands } from "./command-model.js";

describe("clipboard link addresses", () => {
  it("accepts a single destination and recognizes only indexed relative paths", async () => {
    const readText = vi.fn<() => Promise<string>>();
    const browser = { clipboard: { readText } } as unknown as Navigator;
    const linked = (address: string) => address === "../说明 文档.md#标题";
    for (const address of [
      "https://example.com/a(b)?x=1&y=2",
      "mailto:user@example.com",
      "#%E6%A0%87%E9%A2%98",
      "../说明 文档.md#标题",
    ]) {
      readText.mockResolvedValueOnce(" " + address + "\n");
      expect(await readLinkAddressFromClipboard(browser, true, linked)).toBe(
        address,
      );
    }
    for (const address of [
      "普通文本",
      "https://example.com/one two",
      "https://example.com\n第二条",
      "# 标题",
      "#错误%ZZ",
      "../未收录.md",
      "javascript:alert(1)",
      "https://",
    ]) {
      readText.mockResolvedValueOnce(address);
      expect(
        await readLinkAddressFromClipboard(browser, true, linked),
      ).toBeNull();
    }
  });

  it("keeps opening a link independent of denied or unavailable clipboard access", async () => {
    const readText = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new Error("denied"));
    const query = vi.fn().mockResolvedValue({ state: "prompt" });
    const browser = {
      clipboard: { readText },
      permissions: { query },
    } as unknown as Navigator;
    expect(
      await readLinkAddressFromClipboard(browser, false, () => false),
    ).toBeNull();
    expect(readText).not.toHaveBeenCalled();
    expect(
      await readLinkAddressFromClipboard(browser, true, () => false),
    ).toBeNull();
    expect(readText).toHaveBeenCalledTimes(1);
  });
});

describe("dedicated copy discovery", () => {
  it.each([
    ["复制为Markdown", "markdown"],
    ["复制源码", "markdown"],
    ["复制为HTML", "html"],
    ["复制网页代码", "html"],
    ["copy html", "html"],
    ["无格式复制", "plain"],
    ["copy as plain text", "plain"],
  ])("finds %s", (query, format) => {
    const run = vi.fn();
    const commands = filterCommands(
      createClipboardCommands(run, false, "Ctrl/⌘ Shift C"),
      query,
    );
    expect(commands.map((command) => command.id)).toEqual([`copy-${format}`]);
    commands[0]!.run();
    expect(run).toHaveBeenCalledExactlyOnceWith(format);
  });
  it("uses the persisted shortcut and keeps availability independent of document editability", () => {
    const commands = createClipboardCommands(vi.fn(), false, "Ctrl/⌘ Alt C");
    expect(commands[0]!.shortcut).toBe("Ctrl/⌘ Alt C");
    expect(commands.every((command) => !command.disabled)).toBe(true);
    expect(
      createClipboardCommands(vi.fn(), true, "Ctrl/⌘ Alt C").every(
        (command) => command.disabled,
      ),
    ).toBe(true);
  });
});
