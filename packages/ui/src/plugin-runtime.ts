import {
  createPluginHostApi,
  PLUGIN_API_VERSION,
  PluginPermissionError,
  PluginValidationError,
  verifyPluginPackage,
  type PluginEditRequest,
  type PluginGrant,
  type PluginHostCapabilities,
  type PluginPackage,
} from "@mdeditor/plugin-api";

export interface PluginExecutionResult {
  readonly pluginId: string;
  readonly pluginName: string;
  readonly notice: string | null;
  readonly editCount: number;
  readonly durationMs: number;
}

export interface PluginWorkerLike {
  postMessage: (message: unknown) => void;
  terminate: () => void;
  addEventListener: (
    type: "message" | "error" | "messageerror",
    listener: (event: unknown) => void,
  ) => void;
}

export interface RunPluginOptions {
  readonly timeoutMs?: number;
  readonly maximumRpcCalls?: number;
  readonly createWorker?: (workerSource: string) => {
    readonly worker: PluginWorkerLike;
    readonly dispose: () => void;
  };
}

const defaultTimeoutMs = 5_000;
const defaultMaximumRpcCalls = 64;
const maximumNoticeCharacters = 240;

const blockedGlobals = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "BroadcastChannel",
  "indexedDB",
  "caches",
  "Worker",
  "SharedWorker",
  "importScripts",
  "navigator",
  "FileReaderSync",
  "Atomics",
  "SharedArrayBuffer",
  "postMessage",
  "onmessage",
  "onmessageerror",
  "addEventListener",
  "removeEventListener",
  "dispatchEvent",
  "close",
] as const;

function sanitizeNotice(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = [...value]
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint > 0x1f && codePoint !== 0x7f;
    })
    .join("")
    .trim();
  if (cleaned === "") return null;
  return cleaned.slice(0, maximumNoticeCharacters);
}

function isIdentifierChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36
  );
}

/**
 * Reject static/dynamic `import` statements in v1 self-contained plugin bundles
 * so nothing can hoist above the worker lockdown prologue or attempt module
 * loading.
 */
export function assertSelfContainedPluginSource(source: string): void {
  const length = source.length;
  let index = 0;
  let templateDepth = 0;
  const templateBraceDepths: number[] = [];

  while (index < length) {
    const ch = source[index]!;
    const next = source[index + 1];

    // Single-line comment
    if (ch === "/" && next === "/") {
      index += 2;
      while (index < length && source[index] !== "\n") index += 1;
      continue;
    }
    // Block comment
    if (ch === "/" && next === "*") {
      index += 2;
      while (
        index + 1 < length &&
        !(source[index] === "*" && source[index + 1] === "/")
      ) {
        index += 1;
      }
      index += 2;
      continue;
    }
    // Quoted strings
    if (ch === "'" || ch === '"') {
      const quote = ch;
      index += 1;
      while (index < length) {
        if (source[index] === "\\") {
          index += 2;
          continue;
        }
        if (source[index] === quote) {
          index += 1;
          break;
        }
        index += 1;
      }
      continue;
    }
    // Template literal start or resume
    if (ch === "`") {
      index += 1;
      while (index < length) {
        if (source[index] === "\\") {
          index += 2;
          continue;
        }
        if (source[index] === "$" && source[index + 1] === "{") {
          templateDepth += 1;
          templateBraceDepths.push(0);
          index += 2;
          break;
        }
        if (source[index] === "`") {
          index += 1;
          break;
        }
        index += 1;
      }
      continue;
    }
    if (templateDepth > 0) {
      if (ch === "{") {
        templateBraceDepths[templateBraceDepths.length - 1] =
          (templateBraceDepths.at(-1) ?? 0) + 1;
        index += 1;
        continue;
      }
      if (ch === "}") {
        const depth = templateBraceDepths.at(-1) ?? 0;
        if (depth === 0) {
          templateDepth -= 1;
          templateBraceDepths.pop();
          index += 1;
          while (index < length) {
            if (source[index] === "\\") {
              index += 2;
              continue;
            }
            if (source[index] === "$" && source[index + 1] === "{") {
              templateDepth += 1;
              templateBraceDepths.push(0);
              index += 2;
              break;
            }
            if (source[index] === "`") {
              index += 1;
              break;
            }
            index += 1;
          }
          continue;
        }
        templateBraceDepths[templateBraceDepths.length - 1] = depth - 1;
        index += 1;
        continue;
      }
    }

    if (
      source.startsWith("import", index) &&
      (index === 0 || !isIdentifierChar(source.charCodeAt(index - 1))) &&
      (index + 6 >= length || !isIdentifierChar(source.charCodeAt(index + 6)))
    ) {
      // Allow property access such as `obj.import` while blocking statements,
      // `import(...)`, and `import.meta`.
      let lookbehind = index - 1;
      while (lookbehind >= 0 && /\s/u.test(source[lookbehind]!))
        lookbehind -= 1;
      if (lookbehind < 0 || source[lookbehind] !== ".") {
        throw new PluginValidationError(
          "v1 插件必须为单文件自包含模块，不允许使用 import 语句或动态导入",
        );
      }
    }
    index += 1;
  }
}

export function buildPluginWorkerSource(
  pkg: PluginPackage,
  grant: PluginGrant,
  hostSymbol: string,
): string {
  const metadata = JSON.stringify({
    apiVersion: PLUGIN_API_VERSION,
    plugin: {
      id: pkg.manifest.id,
      name: pkg.manifest.name,
      version: pkg.manifest.version,
    },
    permissions: grant.permissions,
  });
  const blocked = JSON.stringify(blockedGlobals);

  return `const ${hostSymbol} = (() => {
  const send = globalThis.postMessage.bind(globalThis);
  const listen = globalThis.addEventListener.bind(globalThis);
  const blocked = ${blocked};
  let target = globalThis;
  while (target && target !== Object.prototype) {
    for (const name of blocked) {
      try {
        if (name in target) {
          Object.defineProperty(target, name, {
            value: undefined,
            writable: false,
            configurable: false,
          });
        }
      } catch {
        // Non-configurable engine properties remain untouched.
      }
    }
    target = Object.getPrototypeOf(target);
  }

  let nextCallId = 1;
  const pending = new Map();
  listen("message", (event) => {
    const data = event && event.data;
    if (!data || typeof data !== "object" || data.kind !== "rpc-response") return;
    const entry = pending.get(data.callId);
    if (!entry) return;
    pending.delete(data.callId);
    if (data.ok) entry.resolve(data.value);
    else entry.reject(new Error(typeof data.error === "string" ? data.error : "插件宿主调用失败"));
  });

  const callHost = (method, payload) =>
    new Promise((resolve, reject) => {
      const callId = nextCallId++;
      pending.set(callId, { resolve, reject });
      send({ kind: "rpc-request", callId, method, payload });
    });

  const meta = ${metadata};
  const documentApi = {};
  if (meta.permissions.includes("document:read")) {
    documentApi.readActive = () => callHost("document:readActive");
  }
  if (meta.permissions.includes("document:edit")) {
    documentApi.applyEdits = (request) => callHost("document:applyEdits", request);
  }
  const api = Object.freeze({
    apiVersion: meta.apiVersion,
    plugin: Object.freeze(meta.plugin),
    permissions: Object.freeze(meta.permissions),
    document: Object.freeze(documentApi),
  });

  return Object.freeze({
    execute: async (entry) => {
      try {
        if (typeof entry !== "function") {
          throw new Error("插件入口未导出 run(api) 函数");
        }
        const output = await entry(api);
        const notice =
          output && typeof output === "object" && typeof output.notice === "string"
            ? output.notice
            : null;
        send({ kind: "plugin-done", notice });
      } catch (error) {
        send({
          kind: "plugin-error",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },
  });
})();
${pkg.source}
;void ${hostSymbol}.execute(typeof run === "function" ? run : undefined);
`;
}

function createBrowserModuleWorker(workerSource: string): {
  readonly worker: PluginWorkerLike;
  readonly dispose: () => void;
} {
  if (typeof Worker !== "function" || typeof Blob !== "function") {
    throw new Error("当前运行环境不支持隔离 Web Worker");
  }
  const blob = new Blob([workerSource], { type: "text/javascript" });
  const url = URL.createObjectURL(blob);
  const worker = new Worker(url, { type: "module" });
  return {
    worker,
    dispose: () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    },
  };
}

export async function runIsolatedPlugin(
  pkg: PluginPackage,
  grant: PluginGrant,
  capabilities: PluginHostCapabilities,
  options: RunPluginOptions = {},
): Promise<PluginExecutionResult> {
  const startedAt = performance.now();
  // Always re-verify package integrity right before execution.
  const verified = await verifyPluginPackage(pkg);
  assertSelfContainedPluginSource(verified.source);

  let editCount = 0;
  const hostApi = createPluginHostApi(verified.manifest, grant, {
    readActiveDocument: () => capabilities.readActiveDocument(),
    applyDocumentEdits: async (request) => {
      const updated = await capabilities.applyDocumentEdits(request);
      editCount += 1;
      return updated;
    },
  });

  const hostSymbol = `__mdeditor_host_${globalThis.crypto.randomUUID().replaceAll("-", "")}`;
  if (verified.source.includes(hostSymbol)) {
    throw new PluginValidationError("插件源码包含非法宿主保留标识");
  }

  const workerSource = buildPluginWorkerSource(verified, grant, hostSymbol);
  const timeoutMs = Math.max(
    100,
    Math.min(15_000, options.timeoutMs ?? defaultTimeoutMs),
  );
  const maximumRpcCalls = Math.max(
    1,
    options.maximumRpcCalls ?? defaultMaximumRpcCalls,
  );
  const workerFactory = options.createWorker ?? createBrowserModuleWorker;
  const { worker, dispose } = workerFactory(workerSource);

  return new Promise<PluginExecutionResult>((resolve, reject) => {
    let settled = false;
    let rpcCalls = 0;

    const finish = (outcome: () => void) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      dispose();
      outcome();
    };

    const timer = globalThis.setTimeout(() => {
      finish(() =>
        reject(
          new Error(
            `插件“${verified.manifest.name}”执行超时（超过 ${Math.round(timeoutMs / 1000)} 秒），已强制中止。`,
          ),
        ),
      );
    }, timeoutMs);

    worker.addEventListener("error", (event) => {
      const message =
        typeof event === "object" &&
        event !== null &&
        "message" in event &&
        typeof (event as { message?: unknown }).message === "string" &&
        (event as { message: string }).message !== ""
          ? (event as { message: string }).message
          : "插件脚本运行出错";
      finish(() => reject(new Error(message)));
    });

    worker.addEventListener("messageerror", () => {
      finish(() => reject(new Error("插件返回了无法反序列化的消息")));
    });

    worker.addEventListener("message", (event) => {
      if (settled) return;
      const data =
        typeof event === "object" && event !== null && "data" in event
          ? event.data
          : null;
      if (typeof data !== "object" || data === null) return;
      const message = data as Record<string, unknown>;

      if (message.kind === "plugin-done") {
        finish(() =>
          resolve({
            pluginId: verified.manifest.id,
            pluginName: verified.manifest.name,
            notice: sanitizeNotice(message.notice),
            editCount,
            durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
          }),
        );
        return;
      }

      if (message.kind === "plugin-error") {
        const errorText =
          typeof message.error === "string" && message.error.trim() !== ""
            ? message.error.trim()
            : "插件执行失败";
        finish(() => reject(new Error(errorText)));
        return;
      }

      if (message.kind === "rpc-request") {
        const callId = message.callId;
        const method = message.method;
        rpcCalls += 1;
        if (rpcCalls > maximumRpcCalls) {
          finish(() =>
            reject(
              new Error(
                `插件“${verified.manifest.name}”宿主调用次数超过上限（${maximumRpcCalls} 次），已中止。`,
              ),
            ),
          );
          return;
        }

        const handleRpc = async (): Promise<unknown> => {
          if (method === "document:readActive") {
            if (hostApi.document.readActive === undefined) {
              throw new PluginPermissionError(
                verified.manifest.id,
                "document:read",
              );
            }
            return hostApi.document.readActive();
          }
          if (method === "document:applyEdits") {
            if (hostApi.document.applyEdits === undefined) {
              throw new PluginPermissionError(
                verified.manifest.id,
                "document:edit",
              );
            }
            return hostApi.document.applyEdits(
              message.payload as PluginEditRequest,
            );
          }
          throw new PluginValidationError(
            `Unknown plugin RPC method: ${String(method)}`,
          );
        };

        void handleRpc()
          .then((value) => {
            if (!settled) {
              worker.postMessage({
                kind: "rpc-response",
                callId,
                ok: true,
                value,
              });
            }
          })
          .catch((error: unknown) => {
            if (!settled) {
              worker.postMessage({
                kind: "rpc-response",
                callId,
                ok: false,
                error: error instanceof Error ? error.message : String(error),
              });
            }
          });
      }
    });
  });
}
