import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { bridgeApi, desktopApi } from "../api";
import type {
  BepInExInstallProgress,
  BridgeSyncResult,
  BridgeSyncStatus,
} from "../types";
import type { UseToastQueueResult } from "./useToastQueue";

export type BridgeSyncNoticeState =
  | {
      kind: "waiting-game-close";
      version: string;
      installedVersion?: string;
      saving?: boolean;
    }
  | { kind: "needs-bepinex"; version: string; gameRoot: string; message?: string }
  | {
      kind: "installing-bepinex";
      version: string;
      stage: string;
      percent?: number;
      message: string;
    }
  | { kind: "bepinex-installed"; version: string; bepinexVersion: string }
  | { kind: "syncing"; version: string }
  | { kind: "synced-ready-launch"; version: string }
  | { kind: "error"; version: string; message: string };

export interface UseBridgeSyncOptions {
  pushToast: UseToastQueueResult["pushToast"];
  fmProcessRunning: boolean;
  isConnected: boolean;
  gameReady: boolean;
  onRefreshGameLaunch?: () => Promise<void> | void;
}

export function useBridgeSync({
  pushToast,
  fmProcessRunning,
  isConnected,
  gameReady,
  onRefreshGameLaunch,
}: UseBridgeSyncOptions) {
  const [status, setStatus] = useState<BridgeSyncStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [installingBepInEx, setInstallingBepInEx] = useState(false);
  const [bepinexProgress, setBepinexProgress] =
    useState<BepInExInstallProgress | null>(null);
  const [notice, setNotice] = useState<BridgeSyncNoticeState | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const noticedDismissedRef = useRef(false);
  const awaitingGameCloseRef = useRef(false);
  const supported = isTauri();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshStatus = useCallback(async (): Promise<BridgeSyncStatus | null> => {
    if (!supported) return null;
    const st = await desktopApi.getBridgeSyncStatus();
    if (mountedRef.current && st) {
      setStatus(st);
    }
    return st;
  }, [supported]);

  const performSync = useCallback(
    async (opts?: {
      closeGameFirst?: boolean;
      forceClose?: boolean;
      silentIfUpToDate?: boolean;
      showLaunchPromptOnSuccess?: boolean;
    }): Promise<BridgeSyncResult | null> => {
      if (!supported || busyRef.current) return null;
      busyRef.current = true;
      setBusy(true);
      const targetVersion = status?.bundledVersion || status?.appVersion || "";
      if (opts?.closeGameFirst || opts?.showLaunchPromptOnSuccess) {
        setNotice({ kind: "syncing", version: targetVersion });
      }
      try {
        const res = await desktopApi.syncBridgeDll({
          closeGameFirst: opts?.closeGameFirst,
          forceClose: opts?.forceClose,
        });
        if (!mountedRef.current) return res;
        setStatus(res.status);
        const ver = res.installedVersion || res.bundledVersion || targetVersion;

        if (res.updated) {
          awaitingGameCloseRef.current = false;
          noticedDismissedRef.current = false;
          if (opts?.showLaunchPromptOnSuccess || res.closedGame) {
            setNotice({ kind: "synced-ready-launch", version: ver });
          } else {
            setNotice(null);
            pushToast(
              `Đã tự động cập nhật Bridge DLL v${ver}`,
              "FM27StudioBridge.dll đã đồng bộ với app — bạn có thể mở FM27 ngay.",
              "success"
            );
          }
          void onRefreshGameLaunch?.();
        } else if (res.alreadyUpToDate) {
          awaitingGameCloseRef.current = false;
          setNotice(null);
          if (!opts?.silentIfUpToDate) {
            pushToast(
              `Bridge DLL đã ở bản mới nhất (v${ver})`,
              res.targetDllPath || undefined,
              "success"
            );
          }
        } else if (res.waitingForGameClose) {
          awaitingGameCloseRef.current = true;
          if (!noticedDismissedRef.current || opts?.closeGameFirst) {
            setNotice({
              kind: "waiting-game-close",
              version: ver,
              installedVersion: res.status.installedVersion || undefined,
            });
          }
        } else if (res.needsBepinex) {
          setNotice({
            kind: "needs-bepinex",
            version: ver,
            gameRoot: res.status.gameRoot,
            message: res.status.message,
          });
        } else if (res.needsGameDir) {
          setNotice(null);
          if (!opts?.silentIfUpToDate) {
            pushToast("Cần chọn thư mục FM27", res.message, "warning");
          }
        } else if (!res.ok) {
          setNotice({ kind: "error", version: ver, message: res.message });
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (mountedRef.current) {
          setNotice({ kind: "error", version: targetVersion, message: msg });
        }
        return null;
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [onRefreshGameLaunch, pushToast, status?.appVersion, status?.bundledVersion, supported]
  );

  // Startup auto-check & zero-click auto-sync when FM27 is not running
  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const st = await desktopApi.getBridgeSyncStatus();
        if (cancelled || !mountedRef.current || !st) return;
        setStatus(st);
        if (st.canAutoSync) {
          await performSync({ silentIfUpToDate: true, showLaunchPromptOnSuccess: false });
        } else if (st.state === "waiting_for_game_close") {
          awaitingGameCloseRef.current = true;
          setNotice({
            kind: "waiting-game-close",
            version: st.bundledVersion,
            installedVersion: st.installedVersion || undefined,
          });
        } else if (st.state === "needs_bepinex" && st.gameRoot) {
          setNotice({
            kind: "needs-bepinex",
            version: st.bundledVersion,
            gameRoot: st.gameRoot,
            message: st.message,
          });
        }
      })();
    }, 550);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // Run once on mount when desktop support is available
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported]);

  // Wait for FM27 to close before replacing its Bridge DLL.
  const isWaitingForClose =
    status?.state === "waiting_for_game_close" || awaitingGameCloseRef.current;

  useEffect(() => {
    if (!supported || !isWaitingForClose) return;
    let disposed = false;

    const checkAndAutoDeploy = async () => {
      if (disposed || busyRef.current) return;
      const st = await desktopApi.getBridgeSyncStatus();
      if (disposed || !mountedRef.current || !st) return;
      setStatus(st);
      if (st.canAutoSync) {
        await performSync({ silentIfUpToDate: true, showLaunchPromptOnSuccess: true });
      } else if (st.isUpToDate) {
        awaitingGameCloseRef.current = false;
        setNotice(null);
      }
    };

    if (!fmProcessRunning) {
      void checkAndAutoDeploy();
    }

    const interval = window.setInterval(() => {
      void checkAndAutoDeploy();
    }, 2000);

    return () => {
      disposed = true;
      window.clearInterval(interval);
    };
  }, [fmProcessRunning, isWaitingForClose, performSync, supported]);

  const installBepInExAndBridge = useCallback(async (options?: { hideConsole?: boolean }) => {
    if (!supported || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setInstallingBepInEx(true);
    const targetVersion = status?.bundledVersion || status?.appVersion || "";
    setBepinexProgress({
      stage: "downloading",
      percent: 0,
      downloadedBytes: 0,
      message: "Đang tải BepInEx 6…",
    });
    setNotice({
      kind: "installing-bepinex",
      version: targetVersion,
      stage: "downloading",
      percent: 0,
      message: "Đang tải BepInEx 6…",
    });

    const unlisten = await desktopApi.onBepInExInstallProgress((progress) => {
      if (!mountedRef.current) return;
      setBepinexProgress(progress);
      setNotice({
        kind: "installing-bepinex",
        version: targetVersion,
        stage: progress.stage,
        percent:
          typeof progress.percent === "number" ? progress.percent : undefined,
        message: progress.message,
      });
    });

    try {
      const res = await desktopApi.installBepInExAndBridge({
        hideConsole: options?.hideConsole,
      });
      if (!mountedRef.current) return;
      setStatus(res.status);
      setNotice({
        kind: "bepinex-installed",
        version: res.bridgeVersion || targetVersion,
        bepinexVersion: res.bepinexVersion,
      });
      void onRefreshGameLaunch?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (mountedRef.current) {
        setNotice({
          kind: "error",
          version: targetVersion,
          message: msg,
        });
      }
    } finally {
      unlisten();
      busyRef.current = false;
      if (mountedRef.current) {
        setBusy(false);
        setInstallingBepInEx(false);
        setBepinexProgress(null);
      }
    }
  }, [onRefreshGameLaunch, status?.appVersion, status?.bundledVersion, supported]);

  const saveAndCloseThenSync = useCallback(async () => {
    if (!supported || busyRef.current) return;
    const ver = status?.bundledVersion || status?.appVersion || "";
    const installedVer = status?.installedVersion || undefined;

    if (isConnected && gameReady) {
      awaitingGameCloseRef.current = true;
      setNotice({
        kind: "waiting-game-close",
        version: ver,
        installedVersion: installedVer,
        saving: true,
      });
      try {
        const res = await bridgeApi.simQuitGame({
          saveBeforeQuit: true,
          mode: "exit",
        });
        if (res.ok) {
          pushToast(
            "Đang lưu & thoát FM27",
            `App sẽ tự động cập nhật Bridge DLL lên v${ver} ngay khi FM27 đóng xong.`,
            "info"
          );
          return;
        }
        pushToast(
          "Không thể lưu tự động trước khi thoát",
          res.error || "Hãy lưu game thủ công và đóng FM27 — app sẽ tự cập nhật Bridge ngay sau đó.",
          "warning"
        );
        if (mountedRef.current) {
          setNotice({
            kind: "waiting-game-close",
            version: ver,
            installedVersion: installedVer,
            saving: false,
          });
        }
      } catch (err) {
        pushToast(
          "Không thể gửi lệnh lưu & thoát FM27",
          err instanceof Error ? err.message : String(err),
          "warning"
        );
        if (mountedRef.current) {
          setNotice({
            kind: "waiting-game-close",
            version: ver,
            installedVersion: installedVer,
            saving: false,
          });
        }
      }
      return;
    }

    await performSync({ closeGameFirst: true, showLaunchPromptOnSuccess: true });
  }, [
    gameReady,
    isConnected,
    performSync,
    pushToast,
    status?.appVersion,
    status?.bundledVersion,
    status?.installedVersion,
    supported,
  ]);

  const pickGameFolderAndSync = useCallback(async () => {
    if (!supported || busyRef.current) return;
    try {
      const picked = await desktopApi.pickFolderDialog(
        "Chọn thư mục cài đặt Football Manager 27",
        status?.gameRoot || undefined
      );
      if (!picked) return;
      const existingLaunch = await desktopApi.getGameLaunchStatus();
      await desktopApi.setGameLaunchConfig(picked, existingLaunch?.customArgs ?? "");
      void onRefreshGameLaunch?.();
      const refreshed = await refreshStatus();
      if (refreshed?.canAutoSync) {
        await performSync({ silentIfUpToDate: false, showLaunchPromptOnSuccess: false });
      } else if (refreshed?.state === "needs_bepinex") {
        setNotice({
          kind: "needs-bepinex",
          version: refreshed.bundledVersion,
          gameRoot: refreshed.gameRoot,
          message: refreshed.message,
        });
      } else if (refreshed?.state === "waiting_for_game_close") {
        awaitingGameCloseRef.current = true;
        setNotice({
          kind: "waiting-game-close",
          version: refreshed.bundledVersion,
          installedVersion: refreshed.installedVersion || undefined,
        });
      } else if (refreshed) {
        pushToast(
          "Đã lưu thư mục FM27",
          refreshed.message,
          refreshed.isUpToDate ? "success" : "warning"
        );
      }
    } catch (err) {
      pushToast(
        "Không thể chọn thư mục FM27",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    }
  }, [onRefreshGameLaunch, performSync, pushToast, refreshStatus, status?.gameRoot, supported]);

  // Re-check BepInEx/Bridge integrity when FM27 is running without a live bridge connection
  // (e.g., user updated FM27 while Studio was already open and the update wiped `winhttp.dll`).
  useEffect(() => {
    if (!supported || isConnected || busyRef.current) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        if (cancelled || busyRef.current) return;
        const st = await desktopApi.getBridgeSyncStatus();
        if (cancelled || !mountedRef.current || !st) return;
        setStatus(st);
        if (st.state === "needs_bepinex" && st.gameRoot && !noticedDismissedRef.current) {
          setNotice({
            kind: "needs-bepinex",
            version: st.bundledVersion,
            gameRoot: st.gameRoot,
            message: st.message,
          });
        }
      })();
    }, fmProcessRunning ? 2500 : 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fmProcessRunning, isConnected, supported]);

  const ensureSyncedBeforeLaunch = useCallback(async () => {
    if (!supported || busyRef.current) return;
    const st = await desktopApi.getBridgeSyncStatus();
    if (!st) return;
    if (mountedRef.current) setStatus(st);
    if (st.canAutoSync) {
      await performSync({ silentIfUpToDate: true, showLaunchPromptOnSuccess: false });
    } else if (st.state === "needs_bepinex" && st.gameRoot) {
      setNotice({
        kind: "needs-bepinex",
        version: st.bundledVersion,
        gameRoot: st.gameRoot,
        message: st.message,
      });
    }
  }, [performSync, supported]);

  const dismissNotice = useCallback(() => {
    if (busyRef.current) return;
    noticedDismissedRef.current = true;
    setNotice(null);
  }, []);

  return {
    supported,
    status,
    busy,
    installingBepInEx,
    bepinexProgress,
    notice,
    refreshStatus,
    syncNow: () => performSync({ silentIfUpToDate: false, showLaunchPromptOnSuccess: false }),
    closeAndSync: () => performSync({ closeGameFirst: true, showLaunchPromptOnSuccess: true }),
    installBepInExAndBridge,
    saveAndCloseThenSync,
    pickGameFolderAndSync,
    ensureSyncedBeforeLaunch,
    dismissNotice,
  };
}
