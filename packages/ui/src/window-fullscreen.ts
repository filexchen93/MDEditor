import { useCallback, useEffect, useRef, useState } from "react";
import { getShortcutKey } from "./format-shortcuts.js";

export interface WindowFullscreenAdapter {
  readonly isFullscreen: () => Promise<boolean>;
  readonly setFullscreen: (enabled: boolean) => Promise<void>;
}

const runtimePlatform =
  typeof navigator === "undefined" ? "" : navigator.platform;
const macPlatform = (platform: string) => /Mac/u.test(platform);

export function fullscreenShortcut(platform = runtimePlatform): string {
  return macPlatform(platform) ? "⌘ Alt F" : "F11";
}

export function matchFullscreenShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey"
  >,
  platform = runtimePlatform,
): boolean {
  if (event.ctrlKey || event.shiftKey) return false;
  return macPlatform(platform)
    ? event.metaKey && event.altKey && getShortcutKey(event, platform) === "f"
    : !event.metaKey && !event.altKey && event.key === "F11";
}

export function useWindowFullscreen(
  adapter: WindowFullscreenAdapter | undefined,
  onError: (error: unknown) => void,
) {
  const supported = Boolean(
    adapter || (typeof document !== "undefined" && document.fullscreenEnabled),
  );
  const [active, setActive] = useState(false);
  const [changing, setChanging] = useState(false);
  const changingRef = useRef(false);
  const version = useRef(0);

  const synchronize = useCallback(async () => {
    const current = version.current + 1;
    version.current = current;
    const fullscreen = adapter
      ? await adapter.isFullscreen()
      : document.fullscreenElement === document.documentElement;
    if (current === version.current) setActive(fullscreen);
  }, [adapter]);

  useEffect(() => {
    if (!supported) return;
    const refresh = () => void synchronize().catch(() => undefined);
    let frame = 0;
    const onResize = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        refresh();
      });
    };
    refresh();
    if (adapter) {
      window.addEventListener("resize", onResize);
      window.addEventListener("focus", refresh);
    } else document.addEventListener("fullscreenchange", refresh);
    return () => {
      version.current += 1;
      if (frame !== 0) cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("fullscreenchange", refresh);
    };
  }, [adapter, supported, synchronize]);

  const toggle = useCallback(async () => {
    if (!supported || changingRef.current) return;
    changingRef.current = true;
    setChanging(true);
    try {
      if (adapter) await adapter.setFullscreen(!(await adapter.isFullscreen()));
      else if (document.fullscreenElement === document.documentElement)
        await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      await synchronize();
    } catch (error) {
      onError(error);
    } finally {
      changingRef.current = false;
      setChanging(false);
    }
  }, [adapter, onError, supported, synchronize]);

  return { active, changing, supported, toggle };
}
