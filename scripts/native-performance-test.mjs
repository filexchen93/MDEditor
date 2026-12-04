import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import {
  seedNativeFiles,
  nativeWorkspaceRoot,
} from "../tests/native/fixtures.mjs";
import { createMixedMarkdown } from "../tests/performance/corpora.mjs";

if (process.platform !== "win32")
  throw new Error(
    "The native process-memory benchmark currently targets Windows.",
  );
const resultsRoot = path.resolve("test-results", "native-performance");
mkdirSync(resultsRoot, { recursive: true });
const runDirectory = mkdtempSync(path.join(resultsRoot, "run-"));
const appBinary = path.resolve(
  process.env.MDEDITOR_NATIVE_PERF_BINARY ??
    "apps/desktop/src-tauri/target/debug/mdeditor.exe",
);
const binarySha256 = createHash("sha256")
  .update(readFileSync(appBinary))
  .digest("hex");
seedNativeFiles(runDirectory);
const workspace = nativeWorkspaceRoot(runDirectory);
const corpora = [];
for (const [name, bytes] of [
  ["large-10MiB.md", 10 * 1024 * 1024],
  ...Array.from({ length: 8 }, (_, index) => [
    `tab-${index + 1}.md`,
    1024 * 1024,
  ]),
]) {
  const source = createMixedMarkdown(bytes);
  writeFileSync(path.join(workspace, name), source);
  corpora.push({
    name,
    bytes: Buffer.byteLength(source),
    sha256: createHash("sha256").update(source).digest("hex"),
  });
}
writeFileSync(path.join(workspace, "save-a.md"), "# 并行保存 A\n");
writeFileSync(path.join(workspace, "save-b.md"), "# 并行保存 B\n");
writeFileSync(
  path.join(workspace, "搜索.md"),
  "# 搜索目标\n\nperformance-needle-2026\n",
);
const revision = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
  encoding: "utf8",
}).trim();
const worktreeDirty =
  execFileSync("git", ["status", "--porcelain"], {
    encoding: "utf8",
  }).trim() !== "";
writeFileSync(
  path.join(runDirectory, "manifest.json"),
  JSON.stringify(
    {
      capturedAt: new Date().toISOString(),
      revision,
      worktreeDirty,
      platform: `${os.platform()} ${os.release()} ${os.arch()}`,
      cpu: os.cpus()[0]?.model,
      logicalCpus: os.cpus().length,
      totalMemoryBytes: os.totalmem(),
      node: process.version,
      build:
        process.env.MDEDITOR_NATIVE_PERF_BUILD ??
        (process.env.MDEDITOR_NATIVE_PERF_BINARY
          ? "Explicit executable; build profile not independently verified"
          : "Production frontend, debug Rust with isolated WebDriver feature"),
      applicationBinary: appBinary,
      applicationSha256: binarySha256,
      experimentLabel:
        process.env.MDEDITOR_NATIVE_PERF_LABEL ?? "default-debug",
      powerMode: "not independently recorded",
      corpora,
    },
    null,
    2,
  ),
);
process.stdout.write(`Native application benchmark: ${runDirectory}\n`);
const result = spawnSync(
  process.execPath,
  [
    path.resolve("node_modules/@wdio/cli/bin/wdio.js"),
    "run",
    path.resolve("wdio.performance.conf.mjs"),
  ],
  {
    cwd: process.cwd(),
    env: { ...process.env, MDEDITOR_NATIVE_RUN_DIR: runDirectory },
    stdio: "inherit",
    windowsHide: true,
  },
);
if (result.error) throw result.error;
if (
  createHash("sha256").update(readFileSync(appBinary)).digest("hex") !==
  binarySha256
)
  throw new Error("The benchmark executable changed during the run.");
process.exitCode = result.status ?? 1;
