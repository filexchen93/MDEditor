import { expect, test, type Page } from "@playwright/test";

type Confirmation = {
  resolve: (answer: boolean) => void;
  reject: (error: Error) => void;
  message: string;
};
declare global {
  interface Window {
    closeConfirmations: Confirmation[];
  }
}
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Markdown 源码编辑器" });
async function source(page: Page) {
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
async function start(page: Page, mode = "源码") {
  await page.addInitScript(() => {
    window.closeConfirmations = [];
    window.confirm = ((message: string) =>
      new Promise<boolean>((resolve, reject) =>
        window.closeConfirmations.push({ resolve, reject, message }),
      )) as unknown as typeof window.confirm;
  });
  await page.goto("/");
  await page.getByRole("radio", { name: "源码", exact: true }).click();
  await editor(page).fill("Original dirty document");
  await expect(page.getByRole("tab")).toHaveCount(1);
  await page.getByRole("radio", { name: mode, exact: true }).click();
}
async function add(page: Page, text: string) {
  await page.locator(".file-menu > summary").click();
  await page
    .getByRole("group", { name: "文件操作", exact: true })
    .getByRole("button", { name: "新建", exact: true })
    .click();
  if (text) await editor(page).fill(text);
}
async function request(page: Page, index = 1) {
  await page
    .getByRole("button", { name: `关闭 未命名 ${index}`, exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => window.closeConfirmations.length))
    .toBeGreaterThan(0);
}
async function answer(page: Page, accepted: boolean, index = 0) {
  await page.evaluate(
    ({ accepted, index }) =>
      window.closeConfirmations[index]!.resolve(accepted),
    { accepted, index },
  );
}
for (const mode of ["源码", "混合"])
  test(`close confirmation retains a newer dirty document in ${mode}`, async ({
    page,
  }) => {
    await start(page, mode);
    await request(page);
    await add(page, "New independent dirty document");
    await expect(page.getByRole("tab")).toHaveCount(2);
    await answer(page, true);
    await expect(page.getByRole("tab")).toHaveCount(1);
    await expect(editor(page)).toHaveText("New independent dirty document");
  });
test("canceling close retains both documents and the newer active document", async ({
  page,
}) => {
  await start(page);
  await request(page);
  await add(page, "New independent dirty document");
  await answer(page, false);
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(editor(page)).toHaveText("New independent dirty document");
});
test("close confirmation does not discard edits made while waiting", async ({
  page,
}) => {
  await start(page);
  await request(page);
  await editor(page).fill("New revision while confirmation waits");
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(editor(page)).toHaveText(
    "New revision while confirmation waits",
  );
  await request(page);
  await expect
    .poll(() => page.evaluate(() => window.closeConfirmations.length))
    .toBe(2);
  await answer(page, true, 1);
  await expect(page.getByRole("tab")).toHaveCount(0);
});
test("repeated close requests share the pending confirmation", async ({
  page,
}) => {
  await start(page);
  await request(page);
  await request(page);
  expect(await page.evaluate(() => window.closeConfirmations.length)).toBe(1);
  await add(page, "Other dirty document");
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(editor(page)).toHaveText("Other dirty document");
});
test("close uses the latest last-tab status after another tab closes", async ({
  page,
}) => {
  await start(page);
  await add(page, "");
  await page.getByRole("tab").first().click();
  await request(page);
  await page
    .getByRole("button", { name: "关闭 未命名 2", exact: true })
    .click();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect.poll(() => source(page)).toBe("");
});
test("failed confirmation preserves content and permits a later close", async ({
  page,
}) => {
  await start(page);
  await request(page);
  await page.evaluate(() =>
    window.closeConfirmations[0]!.reject(new Error("confirmation unavailable")),
  );
  await expect(
    page.getByText("无法显示关闭确认：confirmation unavailable", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(editor(page)).toHaveText("Original dirty document");
  await request(page);
  await expect
    .poll(() => page.evaluate(() => window.closeConfirmations.length))
    .toBe(2);
  await answer(page, true, 1);
  await expect(page.getByRole("tab")).toHaveCount(0);
});
test("an unchanged confirmed document still closes normally", async ({
  page,
}) => {
  await start(page);
  await request(page);
  await answer(page, true);
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect.poll(() => source(page)).toBe("");
});
test("closing retains a new tab created in the confirmation reply task", async ({
  page,
}) => {
  await start(page);
  await request(page);
  await page.locator(".file-menu > summary").click();
  await page
    .getByRole("group", { name: "文件操作", exact: true })
    .getByRole("button", { name: "新建", exact: true })
    .evaluate((element) => {
      (element as HTMLButtonElement).click();
      window.closeConfirmations[0]!.resolve(true);
    });
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect.poll(() => source(page)).toBe("");
});
