import {
  createPluginGrant,
  parsePluginPackage,
  verifyPluginPackage,
  type PluginGrant,
  type PluginPackage,
  type PluginPermission,
} from "@mdeditor/plugin-api";

export interface InstalledPluginRecord {
  readonly pkg: PluginPackage;
  readonly installedAt: string;
}

export interface StoredPluginGrant {
  readonly pluginId: string;
  readonly integrity: string;
  readonly permissions: readonly PluginPermission[];
  readonly updatedAt: string;
}

export interface PluginRegistryState {
  readonly plugins: readonly InstalledPluginRecord[];
  readonly grants: Readonly<Record<string, StoredPluginGrant>>;
}

export const EMPTY_PLUGIN_REGISTRY: PluginRegistryState = Object.freeze({
  plugins: Object.freeze([]),
  grants: Object.freeze({}),
});

export const MAXIMUM_INSTALLED_PLUGINS = 16;
export const MAXIMUM_PLUGIN_LIBRARY_BYTES = 1024 * 1024;

const pluginPackagesStorageKey = "mdeditor.plugins.v1";
const pluginGrantsStorageKey = "mdeditor.plugin-grants.v1";

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function libraryBytes(plugins: readonly InstalledPluginRecord[]): number {
  return plugins.reduce(
    (sum, item) => sum + new TextEncoder().encode(item.pkg.source).byteLength,
    0,
  );
}

export function pluginPermissionLabel(permission: PluginPermission): string {
  return permission === "document:read" ? "读取当前文档" : "修改当前文档";
}

export function pluginPermissionDescription(
  permission: PluginPermission,
): string {
  return permission === "document:read"
    ? "允许插件获取当前活动标签页的 Markdown 文本与修订号快照。"
    : "允许插件以可撤销的局部事务修改当前可写文档（只读文档始终拒绝）。";
}

export function parsePluginRegistry(
  serializedPackages: string | null,
  serializedGrants: string | null,
): PluginRegistryState {
  const plugins: InstalledPluginRecord[] = [];
  const seenIds = new Set<string>();

  if (serializedPackages !== null) {
    try {
      const parsed = JSON.parse(serializedPackages) as unknown;
      if (Array.isArray(parsed)) {
        for (const candidate of parsed) {
          if (plugins.length >= MAXIMUM_INSTALLED_PLUGINS) break;
          if (typeof candidate !== "object" || candidate === null) continue;
          const record = candidate as Record<string, unknown>;
          try {
            const pkg = parsePluginPackage(record.pkg);
            if (seenIds.has(pkg.manifest.id)) continue;
            seenIds.add(pkg.manifest.id);
            plugins.push({
              pkg,
              installedAt: isIsoDate(record.installedAt)
                ? record.installedAt
                : new Date(0).toISOString(),
            });
          } catch {
            // Skip malformed plugin records instead of breaking startup.
          }
        }
      }
    } catch {
      return EMPTY_PLUGIN_REGISTRY;
    }
  }

  if (libraryBytes(plugins) > MAXIMUM_PLUGIN_LIBRARY_BYTES) {
    return EMPTY_PLUGIN_REGISTRY;
  }

  const byId = new Map(plugins.map((item) => [item.pkg.manifest.id, item]));
  const grants: Record<string, StoredPluginGrant> = {};

  if (serializedGrants !== null) {
    try {
      const parsed = JSON.parse(serializedGrants) as unknown;
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        for (const [pluginId, rawGrant] of Object.entries(
          parsed as Record<string, unknown>,
        )) {
          const installed = byId.get(pluginId);
          if (
            installed === undefined ||
            typeof rawGrant !== "object" ||
            rawGrant === null
          ) {
            continue;
          }
          const candidate = rawGrant as Record<string, unknown>;
          if (
            candidate.pluginId !== pluginId ||
            candidate.integrity !== installed.pkg.integrity ||
            !Array.isArray(candidate.permissions)
          ) {
            continue;
          }
          try {
            const validated = createPluginGrant(
              installed.pkg.manifest,
              candidate.permissions as PluginPermission[],
            );
            grants[pluginId] = Object.freeze({
              pluginId,
              integrity: installed.pkg.integrity,
              permissions: validated.permissions,
              updatedAt: isIsoDate(candidate.updatedAt)
                ? candidate.updatedAt
                : new Date(0).toISOString(),
            });
          } catch {
            // Drop any grant that exceeds or violates the manifest contract.
          }
        }
      }
    } catch {
      // Malformed grant store falls back to zero granted permissions.
    }
  }

  return Object.freeze({
    plugins: Object.freeze(plugins),
    grants: Object.freeze(grants),
  });
}

export function loadPluginRegistry(): PluginRegistryState {
  try {
    return parsePluginRegistry(
      globalThis.localStorage?.getItem(pluginPackagesStorageKey) ?? null,
      globalThis.localStorage?.getItem(pluginGrantsStorageKey) ?? null,
    );
  } catch {
    return EMPTY_PLUGIN_REGISTRY;
  }
}

export function savePluginRegistry(state: PluginRegistryState): void {
  if (state.plugins.length > MAXIMUM_INSTALLED_PLUGINS) {
    throw new Error(`最多安装 ${MAXIMUM_INSTALLED_PLUGINS} 个插件`);
  }
  if (libraryBytes(state.plugins) > MAXIMUM_PLUGIN_LIBRARY_BYTES) {
    throw new Error("已安装插件总大小超过 1 MiB 限制");
  }
  try {
    globalThis.localStorage?.setItem(
      pluginPackagesStorageKey,
      JSON.stringify(state.plugins),
    );
    globalThis.localStorage?.setItem(
      pluginGrantsStorageKey,
      JSON.stringify(state.grants),
    );
  } catch {
    throw new Error("无法保存插件与授权记录；浏览器存储空间可能不足");
  }
}

export async function installPluginPackage(
  state: PluginRegistryState,
  rawPackage: unknown,
  now: Date = new Date(),
): Promise<{
  readonly state: PluginRegistryState;
  readonly record: InstalledPluginRecord;
  readonly replaced: boolean;
}> {
  const pkg = await verifyPluginPackage(rawPackage);
  const existingIndex = state.plugins.findIndex(
    (item) => item.pkg.manifest.id === pkg.manifest.id,
  );
  if (existingIndex < 0 && state.plugins.length >= MAXIMUM_INSTALLED_PLUGINS) {
    throw new Error(`最多安装 ${MAXIMUM_INSTALLED_PLUGINS} 个插件`);
  }

  const record: InstalledPluginRecord = Object.freeze({
    pkg,
    installedAt: now.toISOString(),
  });
  const plugins = [...state.plugins];
  if (existingIndex < 0) plugins.push(record);
  else plugins.splice(existingIndex, 1, record);

  if (libraryBytes(plugins) > MAXIMUM_PLUGIN_LIBRARY_BYTES) {
    throw new Error("已安装插件总大小超过 1 MiB 限制");
  }

  // Upgrading or replacing a plugin with a different SHA-256 digest revokes
  // prior grants so the user must explicitly review and re-authorize it.
  const grants = { ...state.grants };
  const previousGrant = grants[pkg.manifest.id];
  if (
    previousGrant !== undefined &&
    previousGrant.integrity !== pkg.integrity
  ) {
    delete grants[pkg.manifest.id];
  }

  return {
    state: Object.freeze({
      plugins: Object.freeze(plugins),
      grants: Object.freeze(grants),
    }),
    record,
    replaced: existingIndex >= 0,
  };
}

export function setPluginPermissions(
  state: PluginRegistryState,
  pluginId: string,
  permissions: readonly PluginPermission[],
  now: Date = new Date(),
): PluginRegistryState {
  const installed = state.plugins.find(
    (item) => item.pkg.manifest.id === pluginId,
  );
  if (installed === undefined) {
    throw new Error(`未找到已安装插件：${pluginId}`);
  }
  const grant = createPluginGrant(installed.pkg.manifest, permissions);
  const grants: Record<string, StoredPluginGrant> = {
    ...state.grants,
    [pluginId]: Object.freeze({
      pluginId,
      integrity: installed.pkg.integrity,
      permissions: grant.permissions,
      updatedAt: now.toISOString(),
    }),
  };
  return Object.freeze({
    plugins: state.plugins,
    grants: Object.freeze(grants),
  });
}

export function getEffectivePluginGrant(
  state: PluginRegistryState,
  pluginId: string,
): PluginGrant {
  const installed = state.plugins.find(
    (item) => item.pkg.manifest.id === pluginId,
  );
  if (installed === undefined) {
    throw new Error(`未找到已安装插件：${pluginId}`);
  }
  const stored = state.grants[pluginId];
  if (stored === undefined || stored.integrity !== installed.pkg.integrity) {
    return createPluginGrant(installed.pkg.manifest, []);
  }
  return createPluginGrant(installed.pkg.manifest, stored.permissions);
}

export function uninstallPlugin(
  state: PluginRegistryState,
  pluginId: string,
): PluginRegistryState {
  const grants = { ...state.grants };
  delete grants[pluginId];
  return Object.freeze({
    plugins: Object.freeze(
      state.plugins.filter((item) => item.pkg.manifest.id !== pluginId),
    ),
    grants: Object.freeze(grants),
  });
}
