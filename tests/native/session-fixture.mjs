import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const sessionSource = Array.from(
  { length: 130 },
  (_, index) => `第 ${index + 1} 行：重启后保留阅读位置和光标。`,
).join("\n");
export const sessionDiskAddition = "\n磁盘最新内容，重启应重新读取。";
export function sessionRecordPath(runDirectory) {
  return path.join(runDirectory, "app-data", "state", "session.json");
}
export async function readSessionRecord(runDirectory) {
  try {
    return JSON.parse(await readFile(sessionRecordPath(runDirectory), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}
export function isolatedSessionPath(runDirectory, target) {
  const resolved = path.resolve(target.replace(/^\\\\\?\\/u, ""));
  const relative = path.relative(path.resolve(runDirectory), resolved);
  assert.ok(
    relative !== "" &&
      relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative),
    `Target must stay in isolated test directory: ${target}`,
  );
  return resolved;
}
