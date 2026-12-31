import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTO_UPDATE_INITIAL_DELAY_MS,
  AUTO_UPDATE_INTERVAL_MS,
  createAppUpdaterController,
  scheduleSilentUpdateChecks,
  type AppUpdateNoticeState,
  type UpdatableHandle,
} from "../useAppUpdater";

function makeFakeUpdate(version: string): UpdatableHandle & {
  close: ReturnType<typeof vi.fn>;
  download: ReturnType<typeof vi.fn>;
  install: ReturnType<typeof vi.fn>;
} {
  return {
    version,
    currentVersion: "7.3.8",
    close: vi.fn(async () => {}),
    download: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
  };
}

describe("useAppUpdater silent in-app updates", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("schedules an initial check after startup delay and repeats every 4 hours until cleaned up", () => {
    const onTick = vi.fn();
    const stop = scheduleSilentUpdateChecks(onTick);

    vi.advanceTimersByTime(AUTO_UPDATE_INITIAL_DELAY_MS - 1);
    expect(onTick).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onTick).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(AUTO_UPDATE_INTERVAL_MS);
    expect(onTick).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(AUTO_UPDATE_INTERVAL_MS);
    expect(onTick).toHaveBeenCalledTimes(3);

    stop();
    vi.advanceTimersByTime(AUTO_UPDATE_INTERVAL_MS * 2);
    expect(onTick).toHaveBeenCalledTimes(3);
  });

  it("stays silent when up-to-date or offline during background checks", async () => {
    const notices: Array<AppUpdateNoticeState | null> = [];
    const pushToast = vi.fn(() => "toast-1");
    const checkUpdate = vi
      .fn<() => Promise<UpdatableHandle | null>>()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("offline"));

    const controller = createAppUpdaterController({
      supported: true,
      checkUpdate,
      onNoticeChange: (next) => notices.push(next),
      pushToast,
    });

    const stop = scheduleSilentUpdateChecks(() => {
      void controller.checkForUpdate({ silent: true });
    });

    await vi.advanceTimersByTimeAsync(AUTO_UPDATE_INITIAL_DELAY_MS);
    expect(checkUpdate).toHaveBeenCalledTimes(1);
    expect(controller.getNotice()).toBeNull();
    expect(notices).toEqual([]);
    expect(pushToast).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(AUTO_UPDATE_INTERVAL_MS);
    expect(checkUpdate).toHaveBeenCalledTimes(2);
    expect(controller.getNotice()).toBeNull();
    expect(notices).toEqual([]);
    expect(pushToast).not.toHaveBeenCalled();

    stop();
    controller.dispose();
  });

  it("downloads silently in background, shows ready notice, keeps package on dismiss, and installs quietly on exit", async () => {
    const pushToast = vi.fn(() => "toast-1");
    const pkg = makeFakeUpdate("7.3.9");
    const onNoticeChange = vi.fn();

    const checkUpdate = vi
      .fn<() => Promise<UpdatableHandle | null>>()
      .mockResolvedValueOnce(pkg);

    const controller = createAppUpdaterController({
      supported: true,
      checkUpdate,
      onNoticeChange,
      pushToast,
    });

    const stop = scheduleSilentUpdateChecks(() => {
      void controller.checkForUpdate({ silent: true });
    });

    // Startup silent check finds 7.3.9 and downloads without showing "checking" or "downloading"
    await vi.advanceTimersByTimeAsync(AUTO_UPDATE_INITIAL_DELAY_MS);
    expect(pkg.download).toHaveBeenCalledTimes(1);
    const ready = expect.objectContaining({ kind: "ready", version: "7.3.9", currentVersion: "7.3.8" });
    expect(onNoticeChange).toHaveBeenCalledExactlyOnceWith(ready, false);
    expect(controller.hasReadyUpdate()).toBe(true);
    expect(controller.getReadyVersion()).toBe("7.3.9");

    // Dismissing "Để sau" hides notice but keeps downloaded package ready for exit
    controller.dismiss();
    expect(controller.getNotice()).toBeNull();
    expect(pkg.close).not.toHaveBeenCalled();
    expect(controller.hasReadyUpdate()).toBe(true);

    // Later silent poll does not re-download or re-notify
    await vi.advanceTimersByTimeAsync(AUTO_UPDATE_INTERVAL_MS);
    expect(checkUpdate).toHaveBeenCalledTimes(1);
    expect(controller.getNotice()).toBeNull();

    // Manual check re-shows the ready prompt immediately without re-downloading
    await controller.checkForUpdate();
    expect(checkUpdate).toHaveBeenCalledTimes(1);
    expect(onNoticeChange).toHaveBeenLastCalledWith(ready, true);

    // Closing the app triggers silent install without relaunching
    const started = await controller.installOnExit();
    expect(started).toBe(true);
    expect(pkg.install).toHaveBeenCalledWith({ restartAfterInstall: false });

    stop();
    controller.dispose();
  });

  it("restarts and installs immediately when user clicks install on a downloaded update", async () => {
    const pushToast = vi.fn(() => "toast-1");
    const pkg = makeFakeUpdate("7.3.9");
    const checkUpdate = vi
      .fn<() => Promise<UpdatableHandle | null>>()
      .mockResolvedValueOnce(pkg);

    const controller = createAppUpdaterController({
      supported: true,
      checkUpdate,
      onNoticeChange: () => {},
      pushToast,
    });

    await controller.checkForUpdate({ silent: true });
    expect(controller.hasReadyUpdate()).toBe(true);

    await controller.checkForUpdate();
    await controller.install();
    expect(pkg.download).toHaveBeenCalledTimes(1);
    expect(pkg.install).toHaveBeenCalledWith();
    expect(controller.getNotice()).toMatchObject({ kind: "installing", version: "7.3.9" });

    controller.dispose();
  });

  it("shows toast when manually checked and already up-to-date, and check-error on manual failure", async () => {
    const pushToast = vi.fn(() => "toast-1");
    const checkUpdate = vi
      .fn<() => Promise<UpdatableHandle | null>>()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("network"));

    const controller = createAppUpdaterController({
      supported: true,
      checkUpdate,
      onNoticeChange: () => {},
      pushToast,
    });

    await controller.checkForUpdate();
    expect(controller.getNotice()).toBeNull();
    expect(pushToast).toHaveBeenCalledWith(
      "Đã là phiên bản mới nhất",
      undefined,
      "success"
    );

    await controller.checkForUpdate();
    expect(controller.getNotice()).toEqual({ kind: "check-error" });

    controller.dispose();
  });

  it("opens the dialog on an existing silent download and waits for signature verification", async () => {
    const pkg = makeFakeUpdate("7.3.9");
    const checkUpdate = vi.fn(async () => pkg);
    const onNoticeChange = vi.fn();
    let finishDownload!: () => void;
    const download = new Promise<void>((resolve) => { finishDownload = resolve; });
    let startDownload!: (onEvent: NonNullable<Parameters<UpdatableHandle["download"]>[0]>) => void;
    const started = new Promise<NonNullable<Parameters<UpdatableHandle["download"]>[0]>>(
      (resolve) => { startDownload = resolve; },
    );
    pkg.body = "## Điểm mới";
    pkg.download.mockImplementation((onEvent) => {
      startDownload(onEvent);
      return download;
    });
    const controller = createAppUpdaterController({
      supported: true, checkUpdate, onNoticeChange, pushToast: vi.fn(),
    });

    const silentCheck = controller.checkForUpdate({ silent: true });
    const onEvent = await started;
    onEvent({ event: "Started", data: { contentLength: 100 } });
    onEvent({ event: "Progress", data: { chunkLength: 60 } });
    expect(onNoticeChange).not.toHaveBeenCalled();

    await controller.checkForUpdate();
    expect(checkUpdate).toHaveBeenCalledTimes(1);
    expect(onNoticeChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "downloading", percent: 60, body: pkg.body }), true,
    );
    onEvent({ event: "Finished" });
    expect(onNoticeChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "verifying" }), true,
    );
    expect(controller.hasReadyUpdate()).toBe(false);

    finishDownload();
    await silentCheck;
    expect(onNoticeChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "ready", body: pkg.body }), true,
    );
    controller.dispose();
  });

  it("keeps a failed background download silent and retries it at the next check", async () => {
    const pkg = makeFakeUpdate("7.3.9");
    pkg.download.mockRejectedValueOnce(new Error("offline"));
    const checkUpdate = vi.fn(async () => pkg);
    const onNoticeChange = vi.fn();
    const controller = createAppUpdaterController({
      supported: true, checkUpdate, onNoticeChange, pushToast: vi.fn(),
    });

    await controller.checkForUpdate({ silent: true });
    expect(onNoticeChange).not.toHaveBeenCalled();
    expect(controller.hasReadyUpdate()).toBe(false);

    await controller.checkForUpdate({ silent: true });
    expect(checkUpdate).toHaveBeenCalledTimes(2);
    expect(onNoticeChange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: "ready" }), false,
    );
    controller.dispose();
  });
});
