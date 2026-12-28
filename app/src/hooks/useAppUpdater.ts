import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { Update } from "@tauri-apps/plugin-updater";
import type { UseToastQueueResult } from "./useToastQueue";

const RELEASES_URL = "https://github.com/nguyentung164/fm27-studio/releases";

export type AppUpdateNoticeState =
  | { kind: "checking" }
  | { kind: "check-error" }
  | { kind: "available"; version: string; failed?: boolean }
  | { kind: "downloading"; version: string; percent?: number }
  | { kind: "installing"; version: string };

export function useAppUpdater(pushToast: UseToastQueueResult["pushToast"]) {
  const [notice, setNotice] = useState<AppUpdateNoticeState | null>(null);
  const busy = useRef(false);
  const mounted = useRef(false);
  const pendingUpdate = useRef<Update | null>(null);
  const supported =
    isTauri() && typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void pendingUpdate.current?.close().catch(() => undefined);
      pendingUpdate.current = null;
    };
  }, []);

  const checkForUpdate = async () => {
    if (!supported || busy.current) return;
    busy.current = true;
    setNotice({ kind: "checking" });
    try {
      await pendingUpdate.current?.close().catch(() => undefined);
      pendingUpdate.current = null;
      const { check } = await import("@tauri-apps/plugin-updater");
      const update = await check({ timeout: 12_000 });
      if (!mounted.current) {
        await update?.close();
      } else if (update) {
        pendingUpdate.current = update;
        setNotice({ kind: "available", version: update.version });
      } else {
        setNotice(null);
        pushToast("Đã là phiên bản mới nhất", undefined, "success");
      }
    } catch (error) {
      console.warn("FM27 Studio update check failed", error);
      if (mounted.current) setNotice({ kind: "check-error" });
    } finally {
      busy.current = false;
    }
  };

  const install = async () => {
    const update = pendingUpdate.current;
    if (!update || busy.current) return;
    busy.current = true;
    const { version } = update;
    let total = 0;
    let received = 0;
    let lastPercent = -1;
    setNotice({ kind: "downloading", version });
    try {
      await update.downloadAndInstall((event) => {
        if (!mounted.current) return;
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
                setNotice({ kind: "downloading", version, percent });
              }
            }
            break;
          case "Finished":
            setNotice({ kind: "installing", version });
            break;
        }
      }, { timeout: 120_000 });
    } catch (error) {
      console.warn("FM27 Studio update installation failed", error);
      if (mounted.current) setNotice({ kind: "available", version, failed: true });
    } finally {
      busy.current = false;
    }
  };

  const dismiss = () => {
    if (busy.current) return;
    void pendingUpdate.current?.close().catch(() => undefined);
    pendingUpdate.current = null;
    setNotice(null);
  };

  const openReleases = async () => {
    const version = pendingUpdate.current?.version;
    const url = version
      ? `${RELEASES_URL}/tag/v${encodeURIComponent(version)}`
      : `${RELEASES_URL}/latest`;
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
    } catch {
      pushToast("Không mở được GitHub Releases", url, "warning");
    }
  };

  return { supported, notice, checkForUpdate, install, dismiss, openReleases };
}
