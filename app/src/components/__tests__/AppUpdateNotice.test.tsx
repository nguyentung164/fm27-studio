import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppUpdateNotice, BridgeSyncNotice } from "../AppUpdateNotice";
import { AppUpdateDialog } from "../AppUpdateDialog";

const noop = () => {};

describe("AppUpdateNotice", () => {
  it("offers update details and explains installation on close", () => {
    const html = renderToStaticMarkup(
      <AppUpdateNotice version="7.3.9" onOpenDetails={noop} onDismiss={noop} />
    );
    expect(html).toContain("Bản v7.3.9 đã sẵn sàng");
    expect(html).toContain("Xem chi tiết cập nhật");
    expect(html).toContain("cập nhật khi bạn đóng ứng dụng");
  });
});

describe("AppUpdateDialog", () => {
  const actions = {
    onCheck: noop, onInstall: noop, onOpenReleases: noop, onDismiss: noop,
  };
  const release = {
    version: "7.3.9", currentVersion: "7.3.8", date: "2026-12-31T00:00:00Z",
    body: "## Mới\n- **Chào mừng** và `Bridge`\n<script>alert(1)</script>",
  };

  it("shows versions, date, formatted notes and install choices in the dialog", () => {
    const html = renderToStaticMarkup(
      <AppUpdateDialog notice={{ ...release, kind: "ready" }} fmProcessRunning={true} {...actions} />
    );
    expect(html).toContain("<dialog");
    expect(html).toContain("v7.3.8");
    expect(html).toContain("v7.3.9");
    expect(html).toContain('dateTime="2026-12-31T00:00:00Z"');
    expect(html).toContain("<ul");
    expect(html).toContain("<strong>Chào mừng</strong>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Lưu game rồi đóng FM27");
    expect(html).toContain("Khởi động lại &amp; cập nhật ngay");
    expect(html).toContain("Cài ngầm khi đóng app");
  });

  it("shows download progress and directs users to GitHub when notes are absent", () => {
    const html = renderToStaticMarkup(
      <AppUpdateDialog
        notice={{ kind: "downloading", version: "7.3.9", currentVersion: "7.3.8", percent: 64 }}
        fmProcessRunning={false}
        {...actions}
      />
    );
    expect(html).toContain('value="64"');
    expect(html).toContain("64%");
    expect(html).toContain("Xem ghi chú phát hành trên GitHub");
    expect(html).toContain("Đóng dialog cập nhật");
    expect(html).not.toContain("Khởi động lại &amp; cập nhật ngay");
  });
});

describe("BridgeSyncNotice", () => {
  it("offers Lưu & thoát FM27 when connected and ready", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{ kind: "waiting-game-close", version: "7.3.6", installedVersion: "7.3.5" }}
        canSaveAndQuit={true}
        onSaveAndCloseThenSync={noop}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onLaunchGame={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Cần cập nhật Bridge DLL v7.3.6");
    expect(html).toContain("Lưu &amp; thoát FM27");
  });

  it("offers Đóng FM27 & cập nhật when game is running without live save connection", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{ kind: "waiting-game-close", version: "7.3.6" }}
        canSaveAndQuit={false}
        onSaveAndCloseThenSync={noop}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onLaunchGame={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Đóng FM27 &amp; cập nhật");
  });

  it("shows waiting spinner state while FM27 is saving and exiting", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{ kind: "waiting-game-close", version: "7.3.6", saving: true }}
        canSaveAndQuit={true}
        onSaveAndCloseThenSync={noop}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onLaunchGame={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Đang chờ FM27 đóng");
    expect(html).toContain("Đang lưu &amp; thoát FM27");
  });

  it("offers Mở lại FM27 once Bridge DLL auto-sync finishes", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{ kind: "synced-ready-launch", version: "7.3.6" }}
        canSaveAndQuit={false}
        onSaveAndCloseThenSync={noop}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onLaunchGame={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Đã cập nhật Bridge DLL v7.3.6");
    expect(html).toContain("Mở lại FM27");
  });

  it("shows retry and folder picker on sync error", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{ kind: "error", version: "7.3.6", message: "Thiếu quyền ghi" }}
        canSaveAndQuit={false}
        onSaveAndCloseThenSync={noop}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onLaunchGame={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Chưa cập nhật được Bridge DLL");
    expect(html).toContain("Thiếu quyền ghi");
    expect(html).toContain("Thử lại");
    expect(html).toContain("Chọn thư mục FM27");
  });

  it("offers 1-click BepInEx 6 & Bridge install when BepInEx is missing", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{ kind: "needs-bepinex", version: "7.3.6", gameRoot: "D:\\Games\\FM27" }}
        canSaveAndQuit={false}
        onSaveAndCloseThenSync={noop}
        onInstallBepInEx={noop}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onLaunchGame={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Chưa cài BepInEx 6 cho FM27");
    expect(html).toContain("Cài BepInEx 6 &amp; Bridge");
    expect(html).toContain("Chọn thư mục khác");
  });

  it("offers a recheck instead of the Windows installer after manual setup", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{ kind: "needs-bepinex", version: "7.3.6", gameRoot: "/Games/FM27" }}
        canSaveAndQuit={false}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Cài BepInEx 6 thủ công");
    expect(html).toContain("Kiểm tra lại");
    expect(html).not.toContain("Cài BepInEx 6 &amp; Bridge");
  });

  it("does not offer automatic launch when only manual launch is supported", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{ kind: "synced-ready-launch", version: "7.3.6" }}
        canSaveAndQuit={false}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Đã cập nhật Bridge DLL");
    expect(html).not.toContain("Mở lại FM27");
  });

  it("shows missing Doorstop detail when a game update wiped winhttp.dll", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{
          kind: "needs-bepinex",
          version: "7.3.6",
          gameRoot: "B:\\_AntiDenuvo\\Football Manager 27",
          message:
            "BepInEx 6 trong thư mục FM27 bị thiếu tệp khởi chạy (winhttp.dll) — thường xảy ra sau khi cập nhật game. Hãy bấm Cài BepInEx 6 & Bridge để khôi phục.",
        }}
        canSaveAndQuit={false}
        onSaveAndCloseThenSync={noop}
        onInstallBepInEx={noop}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onLaunchGame={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("winhttp.dll");
    expect(html).toContain("Cài BepInEx 6 &amp; Bridge");
  });

  it("shows download progress bar while installing BepInEx 6", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{
          kind: "installing-bepinex",
          version: "7.3.6",
          stage: "downloading",
          percent: 45,
          message: "Đang tải BepInEx 6.0.0-be.791 (45%)…",
        }}
        canSaveAndQuit={false}
        onSaveAndCloseThenSync={noop}
        onInstallBepInEx={noop}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onLaunchGame={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Đang cài BepInEx 6 &amp; Bridge");
    expect(html).toContain("45%");
    expect(html).not.toContain("Đóng thông báo Bridge");
  });

  it("offers Mở game FM27 once BepInEx 6 & Bridge are installed", () => {
    const html = renderToStaticMarkup(
      <BridgeSyncNotice
        notice={{ kind: "bepinex-installed", version: "7.3.6", bepinexVersion: "6.0.0-be.791" }}
        canSaveAndQuit={false}
        onSaveAndCloseThenSync={noop}
        onInstallBepInEx={noop}
        onRetrySync={noop}
        onPickGameFolder={noop}
        onLaunchGame={noop}
        onDismiss={noop}
      />
    );
    expect(html).toContain("Đã cài BepInEx 6 &amp; Bridge v7.3.6");
    expect(html).toContain("Mở game FM27");
  });
});
