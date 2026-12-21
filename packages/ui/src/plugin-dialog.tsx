import { useEffect, useId, useRef, useState } from "react";
import {
  PLUGIN_PACKAGE_LIMITS,
  type PluginPermission,
} from "@mdeditor/plugin-api";
import { useDialogComposition } from "./dialog-composition.js";
import {
  getEffectivePluginGrant,
  pluginPermissionDescription,
  pluginPermissionLabel,
  type PluginRegistryState,
} from "./plugin-registry.js";

export interface PluginRunFeedback {
  readonly ok: boolean;
  readonly message: string;
}

export function PluginManagerDialog({
  registry,
  busy,
  documentUnavailable,
  runningPluginId,
  onInstall,
  onSetPermissions,
  onRun,
  onUninstall,
  onClose,
}: {
  readonly registry: PluginRegistryState;
  readonly busy: boolean;
  readonly documentUnavailable: boolean;
  readonly runningPluginId: string | null;
  readonly onInstall: (rawPackage: unknown) => Promise<string>;
  readonly onSetPermissions: (
    pluginId: string,
    permissions: readonly PluginPermission[],
  ) => string | null;
  readonly onRun: (pluginId: string) => Promise<PluginRunFeedback>;
  readonly onUninstall: (pluginId: string) => string | null;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const composition = useDialogComposition(dialog, onClose);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    importButton.current?.focus();
  }, []);

  async function handleFileImport(file: File | null) {
    if (file === null) return;
    setError(null);
    setStatus("");
    setConfirmRemoveId(null);
    if (file.size > PLUGIN_PACKAGE_LIMITS.maximumPackageBytes) {
      setError(
        `插件包超过 ${Math.round(PLUGIN_PACKAGE_LIMITS.maximumPackageBytes / 1024)} KiB 上限。`,
      );
      return;
    }
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const message = await onInstall(parsed);
      setStatus(message);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "插件包解析或完整性校验失败",
      );
    }
  }

  return (
    <dialog
      ref={dialog}
      className="writing-insertion plugin-manager-dialog"
      aria-labelledby={titleId}
      {...composition}
    >
      <div className="plugin-manager-body">
        <div className="dialog-heading">
          <h2 id={titleId}>插件管理</h2>
          <button type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <p className="plugin-manager-intro">
          第三方插件在隔离 Worker 中运行，不接触编辑器 DOM
          或文件系统；新安装插件默认零权限，安装与每次执行前都会校验 SHA-256
          完整性。
        </p>
        <div className="plugin-manager-import">
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            aria-label="选择插件包文件"
            className="plugin-file-input"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0] ?? null;
              event.currentTarget.value = "";
              void handleFileImport(file);
            }}
          />
          <button
            ref={importButton}
            type="button"
            disabled={busy || runningPluginId !== null}
            onClick={() => fileInput.current?.click()}
          >
            导入插件包（.json）
          </button>
        </div>
        {error ? (
          <p role="alert" className="writing-insertion-error">
            {error}
          </p>
        ) : null}
        {status ? <p role="status">{status}</p> : null}
        {registry.plugins.length === 0 ? (
          <p className="plugin-manager-empty">
            尚未安装插件。可导入包含 manifest、source 与 sha256 integrity 的 v1
            插件包。
          </p>
        ) : (
          <ul className="plugin-manager-list" aria-label="已安装插件">
            {registry.plugins.map(({ pkg }) => {
              const { manifest } = pkg;
              const effectiveGrant = getEffectivePluginGrant(
                registry,
                manifest.id,
              );
              const isRunning = runningPluginId === manifest.id;
              const confirmingRemove = confirmRemoveId === manifest.id;
              return (
                <li key={manifest.id} className="plugin-card">
                  <div className="plugin-card-header">
                    <strong>{manifest.name}</strong>
                    <span className="plugin-card-meta">
                      {manifest.id} · v{manifest.version}
                    </span>
                  </div>
                  <div className="plugin-card-meta">
                    入口：{manifest.entry} · SHA-256：
                    <code>{pkg.integrity.slice(7, 19)}…</code>
                  </div>
                  <fieldset
                    className="plugin-permissions"
                    aria-label={`${manifest.name} 权限`}
                  >
                    <legend>授权权限</legend>
                    {manifest.permissions.length === 0 ? (
                      <p className="plugin-card-meta">该插件未声明文档权限。</p>
                    ) : (
                      manifest.permissions.map((permission) => {
                        const granted =
                          effectiveGrant.permissions.includes(permission);
                        return (
                          <label
                            key={permission}
                            className="plugin-permission-option"
                          >
                            <input
                              type="checkbox"
                              checked={granted}
                              disabled={busy || runningPluginId !== null}
                              onChange={(event) => {
                                const next = event.currentTarget.checked
                                  ? [...effectiveGrant.permissions, permission]
                                  : effectiveGrant.permissions.filter(
                                      (item) => item !== permission,
                                    );
                                const problem = onSetPermissions(
                                  manifest.id,
                                  next,
                                );
                                if (problem) {
                                  setError(problem);
                                  setStatus("");
                                } else {
                                  setError(null);
                                  setStatus(
                                    event.currentTarget.checked
                                      ? `已授予“${manifest.name}”${pluginPermissionLabel(permission)}权限。`
                                      : `已撤销“${manifest.name}”${pluginPermissionLabel(permission)}权限。`,
                                  );
                                }
                              }}
                            />
                            <span>
                              <strong>
                                {pluginPermissionLabel(permission)}
                              </strong>
                              <small className="plugin-permission-hint">
                                {pluginPermissionDescription(permission)}
                              </small>
                            </span>
                          </label>
                        );
                      })
                    )}
                  </fieldset>
                  <div className="writing-insertion-actions">
                    <button
                      type="button"
                      disabled={
                        busy || runningPluginId !== null || documentUnavailable
                      }
                      onClick={() => {
                        setError(null);
                        setStatus("");
                        setConfirmRemoveId(null);
                        void onRun(manifest.id).then((feedback) => {
                          if (feedback.ok) setStatus(feedback.message);
                          else setError(feedback.message);
                        });
                      }}
                    >
                      {isRunning ? "运行中…" : "运行插件"}
                    </button>
                    <button
                      type="button"
                      disabled={busy || runningPluginId !== null}
                      onClick={() => {
                        if (!confirmingRemove) {
                          setConfirmRemoveId(manifest.id);
                          setError(null);
                          setStatus(`将卸载插件“${manifest.name}”并清除授权。`);
                          return;
                        }
                        const problem = onUninstall(manifest.id);
                        setConfirmRemoveId(null);
                        if (problem) {
                          setError(problem);
                          setStatus("");
                        } else {
                          setError(null);
                          setStatus(`已卸载插件“${manifest.name}”。`);
                        }
                      }}
                    >
                      {confirmingRemove ? "确认卸载" : "卸载"}
                    </button>
                    {confirmingRemove ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmRemoveId(null);
                          setStatus("");
                        }}
                      >
                        取消卸载
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </dialog>
  );
}
