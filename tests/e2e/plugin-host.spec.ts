import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });

function makePluginBundle(
  source: string,
  overrides: Partial<{
    id: string;
    name: string;
    version: string;
    permissions: string[];
    integrity: string;
  }> = {},
) {
  const integrity =
    overrides.integrity ??
    `sha256-${createHash("sha256").update(source, "utf8").digest("hex")}`;
  return JSON.stringify({
    manifest: {
      manifestVersion: 1,
      id: overrides.id ?? "org.mdeditor.heading-tagger",
      name: overrides.name ?? "标题标注插件",
      version: overrides.version ?? "1.0.0",
      entry: "dist/index.mjs",
      permissions: overrides.permissions ?? ["document:read", "document:edit"],
    },
    source,
    integrity,
  });
}

async function copySource(page: Page): Promise<string> {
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
    return data.getData("text/plain").replace(/\r\n?/gu, "\n");
  });
}

test("isolated plugin host verifies integrity, enforces explicit grants, isolates globals, and applies undoable edits under desktop CSP", async ({
  page,
}) => {
  const config = JSON.parse(
    await readFile(
      new URL("../../apps/desktop/src-tauri/tauri.conf.json", import.meta.url),
      "utf8",
    ),
  ) as { app: { security: { csp: string } } };
  const appUrl = `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? "5173"}/`;
  await page.route(appUrl, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "content-security-policy": `${config.app.security.csp}; script-src 'self' 'unsafe-inline'`,
      },
    });
  });

  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("# 原始标题\n\n正文内容");

  // Open Plugin Manager via Command Palette.
  await page.keyboard.press("ControlOrMeta+Shift+p");
  const paletteInput = page.getByRole("combobox", { name: "搜索命令" });
  await paletteInput.fill("管理插件");
  await page
    .getByRole("option", { name: /插件：管理插件与权限/u })
    .first()
    .click();

  const dialog = page.getByRole("dialog", { name: "插件管理" });
  await expect(dialog).toBeVisible();

  const fileInput = dialog.locator('input[type="file"]');

  // 1. Reject tampered integrity digest on import.
  const tamperedJson = makePluginBundle(
    'export async function run() { return { notice: "tampered" }; }',
    { integrity: `sha256-${"0".repeat(64)}` },
  );
  await fileInput.setInputFiles({
    name: "tampered.json",
    mimeType: "application/json",
    buffer: Buffer.from(tamperedJson, "utf8"),
  });
  await expect(dialog.getByRole("alert")).toContainText("integrity mismatch");
  await expect(dialog.locator(".plugin-card")).toHaveCount(0);

  // 2. Import valid SHA-256 plugin package -> defaults to 0 permissions.
  const pluginSource = `
export async function run(api) {
  const isolated =
    typeof document === "undefined" &&
    typeof window === "undefined" &&
    typeof fetch === "undefined" &&
    typeof XMLHttpRequest === "undefined" &&
    typeof indexedDB === "undefined";
  if (!isolated) throw new Error("isolation-failed");
  if (!api.document.readActive) {
    throw new Error("missing-read-permission");
  }
  const doc = await api.document.readActive();
  if (!doc) throw new Error("no-active-doc");
  if (!api.document.applyEdits) {
    return { notice: "只读摘要：" + doc.text.length + " 字符（隔离通过）" };
  }
  const suffix = "\\n\\n> 插件附加标记";
  const next = await api.document.applyEdits({
    expectedRevision: doc.revision,
    edits: [{ from: doc.text.length, to: doc.text.length, insert: suffix }],
  });
  return { notice: "插件已更新至修订 " + next.revision };
}
`;
  await fileInput.setInputFiles({
    name: "heading-tagger.json",
    mimeType: "application/json",
    buffer: Buffer.from(makePluginBundle(pluginSource), "utf8"),
  });
  await expect(dialog.locator(".plugin-card")).toHaveCount(1);
  const readCheckbox = dialog.getByRole("checkbox", { name: /读取当前文档/u });
  const editCheckbox = dialog.getByRole("checkbox", { name: /修改当前文档/u });
  await expect(readCheckbox).not.toBeChecked();
  await expect(editCheckbox).not.toBeChecked();

  // 3. Running with zero permissions fails explicitly.
  await dialog.getByRole("button", { name: "运行插件" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "missing-read-permission",
  );

  // 4. Grant read-only permission -> verifies Worker isolation and reads snapshot.
  await readCheckbox.check();
  await dialog.getByRole("button", { name: "运行插件" }).click();
  await expect(dialog.getByRole("status")).toContainText(
    "只读摘要：12 字符（隔离通过）",
  );

  // 5. Grant edit permission -> executes via Command Palette, edits, and undoes cleanly.
  await editCheckbox.check();
  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(dialog).toBeHidden();
  expect(await copySource(page)).toBe("# 原始标题\n\n正文内容");

  await page.keyboard.press("ControlOrMeta+Shift+p");
  await page.getByRole("combobox", { name: "搜索命令" }).fill("标题标注插件");
  await page
    .getByRole("option", { name: /插件：运行 标题标注插件/u })
    .first()
    .click();

  await expect(page.getByText(/插件已更新至修订 \d+/u)).toBeVisible();
  expect(await copySource(page)).toBe(
    "# 原始标题\n\n正文内容\n\n> 插件附加标记",
  );

  // Single undo reverts the plugin edit cleanly.
  await editor(page).press("ControlOrMeta+z");
  expect(await copySource(page)).toBe("# 原始标题\n\n正文内容");

  // 6. Uninstall removes plugin and clears grant.
  await page.keyboard.press("ControlOrMeta+Shift+p");
  await page.getByRole("combobox", { name: "搜索命令" }).fill("管理插件");
  await page
    .getByRole("option", { name: /插件：管理插件与权限/u })
    .first()
    .click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "卸载" }).click();
  await dialog.getByRole("button", { name: "确认卸载" }).click();
  await expect(dialog.locator(".plugin-card")).toHaveCount(0);
});
