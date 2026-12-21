import { describe, expect, it } from "vitest";
import {
  createPluginPackage,
  PluginIntegrityError,
  type PluginManifest,
} from "@mdeditor/plugin-api";
import {
  EMPTY_PLUGIN_REGISTRY,
  getEffectivePluginGrant,
  installPluginPackage,
  parsePluginRegistry,
  setPluginPermissions,
  uninstallPlugin,
} from "./plugin-registry.js";

const manifest: PluginManifest = {
  manifestVersion: 1,
  id: "org.mdeditor.demo-heading",
  name: "标题整理",
  version: "1.0.0",
  entry: "dist/index.mjs",
  permissions: ["document:read", "document:edit"],
};

describe("plugin registry and independent grant store", () => {
  it("installs verified packages with zero permissions by default and persists explicit grants", async () => {
    const pkg = await createPluginPackage(
      manifest,
      "export async function run(api) { return { notice: api.plugin.name }; }",
    );
    const installed = await installPluginPackage(EMPTY_PLUGIN_REGISTRY, pkg);
    expect(installed.replaced).toBe(false);
    expect(installed.state.plugins).toHaveLength(1);
    expect(
      getEffectivePluginGrant(installed.state, manifest.id).permissions,
    ).toEqual([]);

    const granted = setPluginPermissions(installed.state, manifest.id, [
      "document:read",
    ]);
    expect(getEffectivePluginGrant(granted, manifest.id).permissions).toEqual([
      "document:read",
    ]);

    const restored = parsePluginRegistry(
      JSON.stringify(granted.plugins),
      JSON.stringify(granted.grants),
    );
    expect(restored.plugins).toHaveLength(1);
    expect(getEffectivePluginGrant(restored, manifest.id).permissions).toEqual([
      "document:read",
    ]);
  });

  it("revokes prior grants when an upgraded package has a new integrity digest", async () => {
    const v1 = await createPluginPackage(
      manifest,
      'export async function run() { return { notice: "v1" }; }',
    );
    const v2 = await createPluginPackage(
      { ...manifest, version: "1.1.0" },
      'export async function run() { return { notice: "v2" }; }',
    );
    const step1 = await installPluginPackage(EMPTY_PLUGIN_REGISTRY, v1);
    const step2 = setPluginPermissions(step1.state, manifest.id, [
      "document:read",
      "document:edit",
    ]);
    expect(getEffectivePluginGrant(step2, manifest.id).permissions).toEqual([
      "document:read",
      "document:edit",
    ]);

    const upgraded = await installPluginPackage(step2, v2);
    expect(upgraded.replaced).toBe(true);
    expect(
      getEffectivePluginGrant(upgraded.state, manifest.id).permissions,
    ).toEqual([]);
  });

  it("rejects tampered packages on install and drops tampered grants on restore", async () => {
    const pkg = await createPluginPackage(
      manifest,
      'export async function run() { return { notice: "ok" }; }',
    );
    await expect(
      installPluginPackage(EMPTY_PLUGIN_REGISTRY, {
        ...pkg,
        source: 'export async function run() { return { notice: "evil" }; }',
      }),
    ).rejects.toThrow(PluginIntegrityError);

    const installed = await installPluginPackage(EMPTY_PLUGIN_REGISTRY, pkg);
    const forgedGrant = {
      [manifest.id]: {
        pluginId: manifest.id,
        integrity: `sha256-${"0".repeat(64)}`,
        permissions: ["document:edit"],
        updatedAt: new Date().toISOString(),
      },
    };
    const restored = parsePluginRegistry(
      JSON.stringify(installed.state.plugins),
      JSON.stringify(forgedGrant),
    );
    expect(getEffectivePluginGrant(restored, manifest.id).permissions).toEqual(
      [],
    );
  });

  it("removes both package and persisted grant on uninstall", async () => {
    const pkg = await createPluginPackage(
      manifest,
      'export async function run() { return { notice: "ok" }; }',
    );
    const installed = await installPluginPackage(EMPTY_PLUGIN_REGISTRY, pkg);
    const granted = setPluginPermissions(installed.state, manifest.id, [
      "document:read",
    ]);
    const removed = uninstallPlugin(granted, manifest.id);
    expect(removed.plugins).toHaveLength(0);
    expect(removed.grants).toEqual({});
  });
});
