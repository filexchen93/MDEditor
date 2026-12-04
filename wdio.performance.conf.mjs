import path from "node:path";
import { existsSync } from "node:fs";
import { config as nativeConfig } from "./wdio.native.conf.mjs";
import { nativeWorkspaceRoot } from "./tests/native/fixtures.mjs";

const startup = path.join(
  nativeWorkspaceRoot(process.env.MDEDITOR_NATIVE_RUN_DIR),
  "large-10MiB.md",
);
const appBinaryPath = path.resolve(
  process.env.MDEDITOR_NATIVE_PERF_BINARY ??
    "apps/desktop/src-tauri/target/debug/mdeditor.exe",
);
if (!existsSync(startup))
  throw new Error(
    "Run pnpm benchmark:native to prepare the isolated large-file corpus.",
  );
export const config = {
  ...nativeConfig,
  specs: [
    process.env.MDEDITOR_NATIVE_PERF_TYPING === "1"
      ? "./tests/performance/native-typing.spec.mjs"
      : "./tests/performance/native-app.spec.mjs",
  ],
  capabilities: nativeConfig.capabilities.map((capability) => ({
    ...capability,
    "tauri:options": {
      ...capability["tauri:options"],
      application: appBinaryPath,
    },
  })),
  mochaOpts: { ...nativeConfig.mochaOpts, timeout: 180_000 },
  services: nativeConfig.services.map(([name, options]) => [
    name,
    { ...options, appBinaryPath, appArgs: [startup] },
  ]),
};
