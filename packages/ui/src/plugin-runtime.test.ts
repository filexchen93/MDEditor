import { describe, expect, it, vi } from "vitest";
import {
  createPluginGrant,
  createPluginPackage,
  PluginIntegrityError,
  PluginValidationError,
  type PluginDocumentSnapshot,
  type PluginManifest,
} from "@mdeditor/plugin-api";
import {
  assertSelfContainedPluginSource,
  runIsolatedPlugin,
  type PluginWorkerLike,
} from "./plugin-runtime.js";

const manifest: PluginManifest = {
  manifestVersion: 1,
  id: "org.mdeditor.sample",
  name: "示例插件",
  version: "1.0.0",
  entry: "dist/index.mjs",
  permissions: ["document:read", "document:edit"],
};

const snapshot: PluginDocumentSnapshot = {
  id: "doc-1",
  path: "C:\\notes\\demo.md",
  text: "# Hello",
  revision: 3,
  readOnly: false,
};

function createFakeWorker(
  driver: (
    emit: (type: "message" | "error" | "messageerror", event: unknown) => void,
    responses: unknown[],
  ) => void,
) {
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const responses: unknown[] = [];
  let terminated = false;
  const emit = (type: "message" | "error" | "messageerror", event: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener(event);
  };
  const worker: PluginWorkerLike = {
    postMessage: (message) => {
      responses.push(message);
    },
    terminate: () => {
      terminated = true;
    },
    addEventListener: (type, listener) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
  };
  queueMicrotask(() => driver(emit, responses));
  return {
    worker,
    dispose: () => {
      terminated = true;
    },
    isTerminated: () => terminated,
  };
}

describe("isolated plugin runtime", () => {
  it("rejects static and dynamic import syntax while allowing strings and comments", () => {
    expect(() =>
      assertSelfContainedPluginSource(
        '/* import x from "y" */\nconst note = "import()";\nexport async function run() { return { notice: note }; }',
      ),
    ).not.toThrow();
    expect(() =>
      assertSelfContainedPluginSource(
        'import fs from "node:fs";\nexport async function run() {}',
      ),
    ).toThrow(PluginValidationError);
    expect(() =>
      assertSelfContainedPluginSource(
        'export async function run() { await import("https://evil.example/a.js"); }',
      ),
    ).toThrow(PluginValidationError);
    expect(() =>
      assertSelfContainedPluginSource(
        "export async function run() { return import.meta.url; }",
      ),
    ).toThrow(PluginValidationError);
  });

  it("re-verifies SHA-256 integrity right before execution", async () => {
    const pkg = await createPluginPackage(
      manifest,
      'export async function run() { return { notice: "ok" }; }',
    );
    await expect(
      runIsolatedPlugin(
        { ...pkg, source: `${pkg.source}\n// tampered` },
        createPluginGrant(manifest, ["document:read"]),
        {
          readActiveDocument: () => Promise.resolve(snapshot),
          applyDocumentEdits: () => Promise.resolve(snapshot),
        },
      ),
    ).rejects.toThrow(PluginIntegrityError);
  });

  it("enforces host-side permission checks even if a worker spoofs RPC frames", async () => {
    const pkg = await createPluginPackage(
      manifest,
      'export async function run() { return { notice: "ok" }; }',
    );
    const applyDocumentEdits = vi.fn(() => Promise.resolve(snapshot));
    let capturedResponses: unknown[] = [];

    const result = await runIsolatedPlugin(
      pkg,
      createPluginGrant(manifest, ["document:read"]),
      {
        readActiveDocument: () => Promise.resolve(snapshot),
        applyDocumentEdits,
      },
      {
        createWorker: () => {
          const fake = createFakeWorker((emit, responses) => {
            capturedResponses = responses;
            emit("message", {
              data: {
                kind: "rpc-request",
                callId: 1,
                method: "document:applyEdits",
                payload: {
                  expectedRevision: 3,
                  edits: [{ from: 0, to: 0, insert: "hack" }],
                },
              },
            });
            setTimeout(() => {
              emit("message", {
                data: { kind: "plugin-done", notice: "完成\u0000提示" },
              });
            }, 10);
          });
          return { worker: fake.worker, dispose: fake.dispose };
        },
      },
    );

    expect(applyDocumentEdits).not.toHaveBeenCalled();
    expect(capturedResponses).toHaveLength(1);
    const first = capturedResponses[0] as {
      kind: string;
      callId: number;
      ok: boolean;
      error: string;
    };
    expect(first.kind).toBe("rpc-response");
    expect(first.callId).toBe(1);
    expect(first.ok).toBe(false);
    expect(first.error).toContain("document:edit");
    expect(result.notice).toBe("完成提示");
    expect(result.editCount).toBe(0);
  });

  it("forwards validated edits through the host API and counts applied edits", async () => {
    const pkg = await createPluginPackage(
      manifest,
      'export async function run() { return { notice: "ok" }; }',
    );
    const applyDocumentEdits = vi.fn(() =>
      Promise.resolve({ ...snapshot, revision: 4, text: "# Hello!" }),
    );
    let capturedResponses: unknown[] = [];

    const result = await runIsolatedPlugin(
      pkg,
      createPluginGrant(manifest, ["document:read", "document:edit"]),
      {
        readActiveDocument: () => Promise.resolve(snapshot),
        applyDocumentEdits,
      },
      {
        createWorker: () => {
          const fake = createFakeWorker((emit, responses) => {
            capturedResponses = responses;
            emit("message", {
              data: {
                kind: "rpc-request",
                callId: 1,
                method: "document:applyEdits",
                payload: {
                  expectedRevision: 3,
                  edits: [{ from: 7, to: 7, insert: "!" }],
                },
              },
            });
            setTimeout(() => {
              emit("message", {
                data: { kind: "plugin-done", notice: "已追加叹号" },
              });
            }, 10);
          });
          return { worker: fake.worker, dispose: fake.dispose };
        },
      },
    );

    expect(applyDocumentEdits).toHaveBeenCalledOnce();
    expect(capturedResponses).toHaveLength(1);
    const first = capturedResponses[0] as {
      kind: string;
      callId: number;
      ok: boolean;
      value: PluginDocumentSnapshot;
    };
    expect(first.kind).toBe("rpc-response");
    expect(first.callId).toBe(1);
    expect(first.ok).toBe(true);
    expect(first.value).toMatchObject({ revision: 4, text: "# Hello!" });
    expect(result.editCount).toBe(1);
    expect(result.notice).toBe("已追加叹号");
  });

  it("terminates stalled workers cleanly when the execution timeout elapses", async () => {
    const pkg = await createPluginPackage(
      manifest,
      "export async function run() { while (true) {} }",
    );
    let terminated = false;

    await expect(
      runIsolatedPlugin(
        pkg,
        createPluginGrant(manifest, []),
        {
          readActiveDocument: () => Promise.resolve(snapshot),
          applyDocumentEdits: () => Promise.resolve(snapshot),
        },
        {
          timeoutMs: 100,
          createWorker: () => {
            const fake = createFakeWorker(() => {
              // Never settles.
            });
            return {
              worker: fake.worker,
              dispose: () => {
                terminated = true;
                fake.dispose();
              },
            };
          },
        },
      ),
    ).rejects.toThrow(/超时/u);
    expect(terminated).toBe(true);
  });
});
