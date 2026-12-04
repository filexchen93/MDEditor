import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getIdentifier, getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { confirm } from "@tauri-apps/plugin-dialog";

import { AppShell } from "@mdeditor/ui";
import "@mdeditor/ui/styles.css";

import { createDesktopDocumentAdapter } from "./document-adapter.js";

function confirmInDesktop(message: string): Promise<boolean> {
  return confirm(message, { title: "MDEditor", kind: "warning" });
}

function confirmInNativeTest(message: string): Promise<boolean> {
  if (
    (message.includes("自动保存的") &&
      message.endsWith("恢复工作区。是否恢复？")) ||
    (message.startsWith("重新载入“") && message.endsWith("确定继续吗？")) ||
    (message.startsWith("重命名将更新 ") &&
      message.endsWith("确定重命名并更新链接吗？")) ||
    (message.startsWith("移动目录将更新 ") &&
      message.endsWith("确定继续吗？")) ||
    (message.startsWith("移动图片将更新 ") &&
      message.endsWith("确定继续吗？")) ||
    (message.startsWith("复制图片将切换 ") &&
      message.endsWith("原图片会保留，确定继续吗？")) ||
    (message.startsWith("将复制 ") &&
      message.includes("张图片到“") &&
      message.endsWith("原图片会保留，确定继续吗？"))
  ) {
    return Promise.resolve(true);
  }
  return confirmInDesktop(message);
}

async function resolveDesktopConfirmation() {
  if (!isTauri()) return undefined;
  try {
    const identifier = await getIdentifier();
    if (identifier === "io.github.filexchen93.mdeditor.native-test") {
      return confirmInNativeTest;
    }
  } catch {
    // A metadata lookup failure must not prevent the editor from opening.
  }
  return confirmInDesktop;
}

function resolveDesktopFullscreen() {
  if (!isTauri()) return undefined;
  try {
    const appWindow = getCurrentWindow();
    return {
      isFullscreen: () => appWindow.isFullscreen(),
      setFullscreen: (enabled: boolean) => appWindow.setFullscreen(enabled),
    };
  } catch {
    return undefined;
  }
}

const rootElement = document.querySelector<HTMLDivElement>("#root");

if (!rootElement) {
  throw new Error("MDEditor root element was not found");
}

void Promise.all([
  resolveDesktopConfirmation(),
  isTauri() ? getVersion().catch(() => "未知") : Promise.resolve("开发版"),
]).then(([confirmAction, appVersion]) => {
  createRoot(rootElement).render(
    <StrictMode>
      <AppShell
        appVersion={appVersion}
        confirmAction={confirmAction}
        windowFullscreen={resolveDesktopFullscreen()}
        documentAdapter={isTauri() ? createDesktopDocumentAdapter() : undefined}
      />
    </StrictMode>,
  );
});
