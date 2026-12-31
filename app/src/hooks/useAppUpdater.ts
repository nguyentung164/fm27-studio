import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { DownloadEvent, Update } from "@tauri-apps/plugin-updater";
import type { UseToastQueueResult } from "./useToastQueue";

const RELEASES_URL = "https://github.com/nguyentung164/fm27-studio/releases";
export const AUTO_UPDATE_INITIAL_DELAY_MS = 6_000;
export const AUTO_UPDATE_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours
const DOWNLOAD_TIMEOUT_MS = 180_000;

type AppUpdateRelease = Pick<Update, "version" | "currentVersion" | "date" | "body">;

export type AppUpdateNoticeState =
  | { kind: "checking" }
  | { kind: "check-error" }
  | (AppUpdateRelease & (
      | { kind: "downloading"; percent?: number }
      | { kind: "verifying" }
      | { kind: "ready" }
      | { kind: "installing" }
      | { kind: "download-error" }
      | { kind: "install-error" }
    ));

export interface CheckForUpdateOptions {
  silent?: boolean;
}

export type UpdatableHandle = AppUpdateRelease & Pick<Update, "close" | "download" | "install">;

export interface AppUpdaterControllerDeps {
  supported: boolean;
  checkUpdate: () => Promise<UpdatableHandle | null>;
  onNoticeChange: (next: AppUpdateNoticeState | null, dialogOpen: boolean) => void;
  pushToast: UseToastQueueResult["pushToast"];
  onWarn?: (message: string, error: unknown) => void;
}

export function scheduleSilentUpdateChecks(
  onTick: () => void,
  initialDelayMs: number = AUTO_UPDATE_INITIAL_DELAY_MS,
  intervalMs: number = AUTO_UPDATE_INTERVAL_MS
): () => void {
  let intervalId: ReturnType<typeof setInterval> | undefined;
  const startupTimer = globalThis.setTimeout(() => {
    onTick();
    intervalId = globalThis.setInterval(() => {
      onTick();
    }, intervalMs);
  }, initialDelayMs);

  return () => {
    globalThis.clearTimeout(startupTimer);
    if (intervalId !== undefined) {
      globalThis.clearInterval(intervalId);
    }
  };
}

export function createAppUpdaterController(deps: AppUpdaterControllerDeps) {
  let notice: AppUpdateNoticeState | null = null;
  let dialogOpen = false;
  let busy = false;
  let active = true;
  let pendingUpdate: UpdatableHandle | null = null;
  let downloaded = false;

  const releaseInfo = ({ version, currentVersion, date, body }: UpdatableHandle): AppUpdateRelease =>
    ({ version, currentVersion, date, body });

  const setNotice = (next: AppUpdateNoticeState | null) => {
    notice = next;
    if (dialogOpen || next?.kind === "ready") {
      deps.onNoticeChange(next, dialogOpen && next !== null);
    }
  };

  const progressHandler = (update: UpdatableHandle) => {
    const release = releaseInfo(update);
    let total = 0;
    let received = 0;
    let lastPercent = -1;
    return (event: DownloadEvent) => {
      if (!active || pendingUpdate !== update || notice?.kind !== "downloading") return;
      switch (event.event) {
        case "Started":
          total = event.data.contentLength ?? 0;
          break;
        case "Progress":
          received += event.data.chunkLength;
          if (total > 0) {
            const percent = Math.min(100, Math.floor((received * 100) / total));
            if (percent !== lastPercent) {
              lastPercent = percent;
              setNotice({ ...release, kind: "downloading", percent });
            }
          }
          break;
        case "Finished":
          setNotice({ ...release, kind: "verifying" });
          break;
      }
    };
  };

  const downloadPending = async (update: UpdatableHandle) => {
    const release = releaseInfo(update);
    setNotice({ ...release, kind: "downloading" });
    try {
      await update.download(progressHandler(update), {
        timeout: DOWNLOAD_TIMEOUT_MS,
      });
      if (!active) return;
      downloaded = true;
      setNotice({ ...release, kind: "ready" });
    } catch (error) {
      deps.onWarn?.("FM27 Studio update download failed", error);
      if (active) setNotice({ ...release, kind: "download-error" });
    } finally {
      // The plugin can register downloaded bytes after the component unmounts.
      if (!active) await update.close().catch(() => undefined);
    }
  };

  const checkForUpdate = async (options?: CheckForUpdateOptions) => {
    const silent = Boolean(options?.silent);
    if (!deps.supported || !active) return;

    // Let a manual check show the progress of a background check already in flight.
    if (busy) {
      if (!silent && notice) {
        dialogOpen = true;
        deps.onNoticeChange(notice, true);
      }
      return;
    }

    if (downloaded && pendingUpdate) {
      if (!silent) {
        dialogOpen = true;
        setNotice({ ...releaseInfo(pendingUpdate), kind: "ready" });
      }
      return;
    }

    if (silent && dialogOpen) return;
    busy = true;
    dialogOpen = !silent;
    setNotice({ kind: "checking" });
    try {
      const previous = pendingUpdate;
      pendingUpdate = null;
      await previous?.close().catch(() => undefined);
      if (!active) return;
      const update = await deps.checkUpdate();
      if (!active) {
        await update?.close().catch(() => undefined);
      } else if (update) {
        pendingUpdate = update;
        await downloadPending(update);
      } else {
        setNotice(null);
        if (dialogOpen) deps.pushToast("Đã là phiên bản mới nhất", undefined, "success");
        dialogOpen = false;
      }
    } catch (error) {
      if (active) {
        if (dialogOpen) deps.onWarn?.("FM27 Studio update check failed", error);
        setNotice(dialogOpen ? { kind: "check-error" } : null);
      }
    } finally {
      busy = false;
    }
  };

  const install = async () => {
    const update = pendingUpdate;
    if (!active || !update || !downloaded || busy) return;
    busy = true;
    const release = releaseInfo(update);
    setNotice({ ...release, kind: "installing" });
    try {
      await update.install();
    } catch (error) {
      deps.onWarn?.("FM27 Studio update installation failed", error);
      if (active) setNotice({ ...release, kind: "install-error" });
    } finally {
      busy = false;
    }
  };

  const hasReadyUpdate = () => Boolean(downloaded && pendingUpdate);

  /**
   * Called when the user closes the app: quietly installs the downloaded update
   * without relaunching. Returns true when the installer was started.
   */
  const installOnExit = async (): Promise<boolean> => {
    const update = pendingUpdate;
    if (!active || !update || !downloaded || busy) return false;
    busy = true;
    try {
      await update.install({ restartAfterInstall: false });
      return true;
    } catch (error) {
      deps.onWarn?.("FM27 Studio update install-on-exit failed", error);
      return false;
    } finally {
      busy = false;
    }
  };

  const dismiss = () => {
    if (notice?.kind === "installing") return;
    dialogOpen = false;
    if (!busy) notice = null;
    deps.onNoticeChange(null, false);
  };

  const dispose = () => {
    active = false;
    void pendingUpdate?.close().catch(() => undefined);
    pendingUpdate = null;
    downloaded = false;
  };

  return {
    getNotice: () => (dialogOpen || notice?.kind === "ready" ? notice : null),
    getPendingVersion: () => pendingUpdate?.version,
    getReadyVersion: () => (downloaded ? pendingUpdate?.version : undefined),
    hasReadyUpdate,
    isInstalling: () => busy && notice?.kind === "installing",
    checkForUpdate,
    install,
    installOnExit,
    dismiss,
    dispose,
  };
}

export function useAppUpdater(pushToast: UseToastQueueResult["pushToast"]) {
  const [view, setView] = useState<{
    notice: AppUpdateNoticeState | null;
    dialogOpen: boolean;
    readyVersion?: string;
  }>({ notice: null, dialogOpen: false });
  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;

  const supported =
    isTauri() && typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

  const controllerRef = useRef<ReturnType<typeof createAppUpdaterController> | null>(null);
  useEffect(() => {
    const controller = createAppUpdaterController({
      supported,
      checkUpdate: async () => {
        const { check } = await import("@tauri-apps/plugin-updater");
        return check({ timeout: 12_000 });
      },
      onNoticeChange: (notice, dialogOpen) =>
        setView({ notice, dialogOpen, readyVersion: controller.getReadyVersion() }),
      pushToast: (...args) => pushToastRef.current(...args),
      onWarn: (msg, err) => console.warn(msg, err),
    });
    controllerRef.current = controller;
    return () => {
      controllerRef.current = null;
      controller.dispose();
    };
  }, [supported]);

  const checkForUpdate = useCallback((options?: CheckForUpdateOptions) => {
    return controllerRef.current?.checkForUpdate(options) ?? Promise.resolve();
  }, []);

  // Silent automatic check once shortly after startup, then every 4 hours
  useEffect(() => {
    if (!supported) return;
    return scheduleSilentUpdateChecks(() => {
      void checkForUpdate({ silent: true });
    });
  }, [checkForUpdate, supported]);

  // Install a downloaded update quietly when the main window is closed
  useEffect(() => {
    if (!supported) return;
    let disposed = false;
    let closingForUpdate = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      if (win.label !== "main") return;
      const un = await win.onCloseRequested(async (event) => {
        const controller = controllerRef.current;
        if (closingForUpdate || controller?.isInstalling()) {
          event.preventDefault();
          return;
        }
        if (!controller?.hasReadyUpdate()) return;
        event.preventDefault();
        closingForUpdate = true;
        const started = await controller.installOnExit();
        // Installer exits the process on success; otherwise just close normally.
        if (!started) {
          await win.destroy().catch(() => undefined);
          closingForUpdate = false;
        }
      });
      if (disposed) un();
      else unlisten = un;
    })().catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [supported]);

  const install = useCallback(() => {
    return controllerRef.current?.install() ?? Promise.resolve();
  }, []);

  const dismiss = useCallback(() => {
    controllerRef.current?.dismiss();
  }, []);

  const openReleases = useCallback(async () => {
    const version = controllerRef.current?.getPendingVersion();
    const url = version
      ? `${RELEASES_URL}/tag/v${encodeURIComponent(version)}`
      : `${RELEASES_URL}/latest`;
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
    } catch {
      pushToastRef.current("Không mở được GitHub Releases", url, "warning");
    }
  }, []);

  return { supported, ...view, checkForUpdate, install, dismiss, openReleases };
}
