import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import {
  seedNativeFiles,
  nativeFixturePath,
} from "../tests/native/fixtures.mjs";
import {
  isolatedSessionPath,
  sessionRecordPath,
  sessionDiskAddition,
} from "../tests/native/session-fixture.mjs";

const resultsRoot = path.resolve("test-results", "native-session");
mkdirSync(resultsRoot, { recursive: true });
const runDirectory = mkdtempSync(path.join(resultsRoot, "run-"));
seedNativeFiles(runDirectory);
for (const phase of ["session-seed", "session-restore"]) {
  const result = spawnSync(
    process.execPath,
    [
      path.resolve("node_modules/@wdio/cli/bin/wdio.js"),
      "run",
      path.resolve("wdio.native.conf.mjs"),
      "--spec",
      path.resolve("tests/native", `${phase}.spec.mjs`),
    ],
    {
      cwd: process.cwd(),
      env: { ...process.env, MDEDITOR_NATIVE_RUN_DIR: runDirectory },
      stdio: "inherit",
    },
  );
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  if (phase === "session-seed") {
    const record = JSON.parse(
      readFileSync(sessionRecordPath(runDirectory), "utf8"),
    );
    appendFileSync(
      isolatedSessionPath(runDirectory, record.activePath),
      sessionDiskAddition,
    );
    unlinkSync(
      isolatedSessionPath(runDirectory, nativeFixturePath(runDirectory)),
    );
  }
}
