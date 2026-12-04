import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
const indent = (page: Page) =>
  page.locator('[data-format-command="indentList"]');
const outdent = (page: Page) =>
  page.locator('[data-format-command="outdentList"]');

async function source(page: Page) {
  return editor(page)
    .locator(".cm-line")
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const copy = line.cloneNode(true) as HTMLElement;
          copy
            .querySelectorAll<HTMLInputElement>("[data-md-task-checkbox]")
            .forEach((box) => {
              box.replaceWith(box.checked ? "[x]" : "[ ]");
            });
          copy
            .querySelectorAll<HTMLElement>("[data-md-source-mark]")
            .forEach((mark) => {
              mark.textContent = mark.dataset.mdSourceMark ?? "";
            });
          copy
            .querySelectorAll(".cm-placeholder")
            .forEach((node) => node.remove());
          return copy.textContent ?? "";
        })
        .join("\n"),
    );
}
async function start(page: Page, marked: string, mode = "源码") {
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  const at = marked.indexOf("¦");
  await editor(page).fill(marked.replace("¦", ""));
  await editor(page).press("ControlOrMeta+Home");
  for (let i = 0; i < [...marked.slice(0, at)].length; i++)
    await editor(page).press("ArrowRight");
  await page.getByRole("radio", { name: mode, exact: true }).click();
  await editor(page).focus();
}
async function more(page: Page) {
  await page.locator(".format-menu > summary").click();
}

for (const mode of ["源码", "混合"]) {
  test(`Tab moves a complete task subtree, retains typing and independent history in ${mode}`, async ({
    page,
  }) => {
    const before = "- [x] 调研\n- [ ] 编写¦方案\n  - 子任务\n- 发布";
    const after = "- [x] 调研\n  - [ ] 编写方案\n    - 子任务\n- 发布";
    await start(page, before, mode);
    await editor(page).press("Tab");
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => source(page)).toBe(after);
    await page.keyboard.insertText("中文😀");
    await expect
      .poll(() => source(page))
      .toBe(after.replace("编写方案", "编写中文😀方案"));
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe(after);
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe(before.replace("¦", ""));
    await editor(page).press("ControlOrMeta+Shift+z");
    await expect.poll(() => source(page)).toBe(after);
    await editor(page).press("Shift+Tab");
    await expect.poll(() => source(page)).toBe(before.replace("¦", ""));
  });

  test(`More actions move quoted lists, return focus and render nested reading content in ${mode}`, async ({
    page,
  }) => {
    const before = "> - 调研\n> - 编写¦方案\n>   - 子任务\n> - 发布";
    const after = "> - 调研\n>   - 编写方案\n>     - 子任务\n> - 发布";
    await start(page, before, mode);
    await more(page);
    await expect(indent(page)).toBeEnabled();
    await expect(outdent(page)).toBeDisabled();
    await indent(page).click();
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => source(page)).toBe(after);
    await more(page);
    await expect(outdent(page)).toBeEnabled();
    await outdent(page).click();
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => source(page)).toBe(before.replace("¦", ""));
    await editor(page).press("ControlOrMeta+z");
    await expect.poll(() => source(page)).toBe(after);
    await page.getByRole("radio", { name: "双栏", exact: true }).click();
    const preview = page.frameLocator('iframe[title="Markdown 实时预览"]');
    await expect(preview.locator("blockquote > ul > li > ul > li")).toHaveCount(
      1,
    );
    await expect(
      preview.locator("blockquote > ul > li > ul > li > ul > li"),
    ).toHaveText("子任务");
  });
}

test("palette aliases run the list command on its retained caret and disable an ineligible document", async ({
  page,
}) => {
  await start(page, "- 调研\n- 编写¦方案\n- 发布");
  await page.getByRole("button", { name: "命令", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await palette.getByRole("combobox", { name: "搜索命令" }).fill("子列表");
  const command = palette.getByRole("option", {
    name: "格式：增加缩进",
    exact: true,
  });
  await expect(command).toBeEnabled();
  await expect(command).toHaveAttribute("aria-description", "快捷键：Tab");
  await command.click();
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => source(page)).toBe("- 调研\n  - 编写方案\n- 发布");
  await editor(page).press("ControlOrMeta+z");
  await expect.poll(() => source(page)).toBe("- 调研\n- 编写方案\n- 发布");
  await page.locator("details.file-menu > summary").click();
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("button", { name: "命令", exact: true }).click();
  await palette.getByRole("combobox", { name: "搜索命令" }).fill("子列表");
  await expect(command).toBeDisabled();
});

test("first items explain unavailable levels while ordinary text and literal math keep Tab", async ({
  page,
}) => {
  await start(page, "- 首¦项\n- 第二项");
  await more(page);
  await expect(indent(page)).toBeDisabled();
  await expect(indent(page)).toHaveAttribute(
    "aria-description",
    "先将光标放入有前一同级项的列表正文",
  );
  await expect(outdent(page)).toBeDisabled();
  await expect(outdent(page)).toHaveAttribute(
    "aria-description",
    "先将光标放入嵌套列表正文",
  );
  await page.keyboard.press("Escape");
  await editor(page).focus();
  await editor(page).press("Tab");
  await expect.poll(() => source(page)).toBe("- 首项\n- 第二项");
  for (const marked of ["正¦文", "- 首项\n- $x¦y$"]) {
    await start(page, marked);
    await editor(page).press("Tab");
    await expect.poll(() => source(page)).toBe(marked.replace("¦", "\t"));
  }
});

test("modifier bracket shortcuts use the same list hierarchy and history", async ({
  page,
}) => {
  await start(page, "9. 调研\n10. 编写¦方案\n11. 发布");
  await editor(page).press("ControlOrMeta+]");
  await expect
    .poll(() => source(page))
    .toBe("9. 调研\n   10. 编写方案\n11. 发布");
  await editor(page).press("ControlOrMeta+[");
  await expect.poll(() => source(page)).toBe("9. 调研\n10. 编写方案\n11. 发布");
});

for (const width of [320, 360])
  test(`list level controls fit the narrow More menu and have accessible names at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page, "- 调研\n- 编写¦方案\n- 发布", "混合");
    await more(page);
    await expect(indent(page)).toBeVisible();
    await expect(indent(page)).toHaveAccessibleName("增加列表缩进");
    await expect(outdent(page)).toHaveAccessibleName("减少列表缩进");
    expect(
      await page.locator(".format-menu").evaluate((menu) => {
        const action = menu
          .querySelector('[data-format-command="indentList"]')!
          .getBoundingClientRect();
        return (
          action.left >= 0 &&
          action.right <= window.innerWidth &&
          document.documentElement.scrollWidth <= window.innerWidth
        );
      }),
    ).toBe(true);
    const axe = await new AxeBuilder({ page })
      .include(".editor-toolbar")
      .analyze();
    expect(axe.violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`list-menu-${width}.png`),
    });
    await indent(page).click();
    await expect(editor(page)).toBeFocused();
    await expect.poll(() => source(page)).toBe("- 调研\n  - 编写方案\n- 发布");
  });
