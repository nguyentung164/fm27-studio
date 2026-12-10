import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  FolderOpen,
  Image as ImageIcon,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Shirt,
  Sparkles,
  Trophy,
  User,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import {
  fetchImageStatus,
  isDesktopAssetPickerAvailable,
  pickAssetFolder,
  rescanGameAssets,
  saveAssetPaths,
  type ImageStatusResponse,
} from "../utils/gameImages";

export interface AssetSettingsModalProps {
  open: boolean;
  dark: boolean;
  onClose: () => void;
  onStatusUpdated?: (status: ImageStatusResponse) => void;
}

function formatSummaryCounts(status: ImageStatusResponse): string {
  const parts: string[] = [
    `${status.indexedFaces.toLocaleString("en-US")} cầu thủ`,
    `${status.indexedLogos.toLocaleString("en-US")} logo CLB/Giải`,
    `${status.indexedKits.toLocaleString("en-US")} áo đấu`,
  ];
  return parts.join(" · ");
}

export const AssetSettingsModal: React.FC<AssetSettingsModalProps> = ({
  open,
  dark,
  onClose,
  onStatusUpdated,
}) => {
  const [status, setStatus] = useState<ImageStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [bridgeImageStatus, setBridgeImageStatus] =
    useState<ImageStatusResponse | null>(null);
  const [loadingBridgeStatus, setLoadingBridgeStatus] = useState(false);
  const [bridgeChecked, setBridgeChecked] = useState(false);
  const [addrDataInput, setAddrDataInput] = useState("");
  const [graphicsInput, setGraphicsInput] = useState("");
  const [pickingField, setPickingField] = useState<"addrData" | "graphics" | null>(
    null
  );
  const [saving, setSaving] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const busyRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const bridgeReqSeqRef = useRef(0);

  const desktopAvailable = isDesktopAssetPickerAvailable();
  const busy = saving || rescanning || pickingField !== null;
  busyRef.current = busy;

  const loadBridgeImageStatus = useCallback(async () => {
    const reqId = ++bridgeReqSeqRef.current;
    setLoadingBridgeStatus(true);
    try {
      const res = await bridgeApi.getImageStatus();
      if (!openRef.current || reqId !== bridgeReqSeqRef.current) return;
      setBridgeImageStatus(res);
      setBridgeChecked(true);
    } catch {
      if (!openRef.current || reqId !== bridgeReqSeqRef.current) return;
      setBridgeImageStatus(null);
      setBridgeChecked(true);
    } finally {
      if (openRef.current && reqId === bridgeReqSeqRef.current) {
        setLoadingBridgeStatus(false);
      }
    }
  }, []);

  // Fetch latest asset status whenever the modal opens
  useEffect(() => {
    if (!open) {
      bridgeReqSeqRef.current += 1;
      setErrorMsg(null);
      setSuccessMsg(null);
      setPickingField(null);
      setLoadingBridgeStatus(false);
      return;
    }

    const controller = new AbortController();
    let active = true;
    setLoadingStatus(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    void fetchImageStatus(controller.signal)
      .then((res) => {
        if (!active) return;
        setStatus(res);
        setAddrDataInput(res?.customAddrDataRoot ?? "");
        setGraphicsInput(res?.customGraphicsRoot ?? "");
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });

    void loadBridgeImageStatus();

    return () => {
      active = false;
      controller.abort();
    };
  }, [open, loadBridgeImageStatus]);

  // Escape key closes modal safely when not running an async operation
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        if (!busyRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const handlePickFolder = async (target: "addrData" | "graphics") => {
    if (busy || !desktopAvailable) return;
    setPickingField(target);
    setErrorMsg(null);
    setSuccessMsg(null);

    const title =
      target === "addrData"
        ? "Chọn thư mục cài game FM27 hoặc thư mục AddrData"
        : "Chọn thư mục Facepack / Logopack (graphics)";
    const initialDir =
      target === "addrData"
        ? addrDataInput.trim() || status?.addrDataRoot || undefined
        : graphicsInput.trim() || status?.graphicsRoot || undefined;

    try {
      const picked = await pickAssetFolder(title, initialDir);
      if (!openRef.current) return;
      if (picked) {
        if (target === "addrData") {
          setAddrDataInput(picked);
        } else {
          setGraphicsInput(picked);
        }
      }
    } finally {
      if (openRef.current) {
        setPickingField(null);
      }
    }
  };

  const handleRescan = async () => {
    if (busy) return;
    setRescanning(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await rescanGameAssets();
      if (!openRef.current) return;
      setStatus(updated);
      onStatusUpdated?.(updated);
      setSuccessMsg(
        `Đã quét lại kho ảnh thành công (${formatSummaryCounts(
          updated
        )}). Toàn bộ ảnh đại diện đã tự động làm mới.`
      );
    } catch (err) {
      if (!openRef.current) return;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không thể quét lại kho ảnh FM27."
      );
    } finally {
      if (openRef.current) {
        setRescanning(false);
      }
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await saveAssetPaths(addrDataInput, graphicsInput);
      if (!openRef.current) return;
      setStatus(updated);
      setAddrDataInput(updated.customAddrDataRoot ?? "");
      setGraphicsInput(updated.customGraphicsRoot ?? "");
      onStatusUpdated?.(updated);
      setSuccessMsg(
        `Đã lưu cấu hình & quét lại kho ảnh (${formatSummaryCounts(
          updated
        )}). Ảnh mới đã được áp dụng ngay lập tức.`
      );
    } catch (err) {
      if (!openRef.current) return;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không thể lưu cấu hình thư mục ảnh FM27."
      );
    } finally {
      if (openRef.current) {
        setSaving(false);
      }
    }
  };

  const officialPlayers = status?.indexedPlayers ?? 0;
  const customFaces = status?.customFaces ?? 0;
  const totalPlayers = status?.indexedFaces ?? officialPlayers + customFaces;

  const officialClubs = status?.indexedClubs ?? 0;
  const customLogos = status?.customLogos ?? 0;
  const totalClubLogos = officialClubs + customLogos;

  const officialCompetitions = status?.indexedCompetitions ?? 0;

  const customKits = status?.customKits ?? 0;
  const totalKits = status?.indexedKits ?? 0;
  const officialKits = Math.max(0, totalKits - customKits);

  const cachedImages = status?.cachedImages ?? 0;
  const generation = status?.generation ?? 0;

  const hasAnyAssets = Boolean(
    status?.ok &&
      (status.detected ||
        status.graphicsPackDetected ||
        totalPlayers > 0 ||
        (status.indexedLogos ?? 0) > 0 ||
        totalKits > 0)
  );

  const hasUnsavedChanges =
    addrDataInput.trim() !== (status?.customAddrDataRoot ?? "").trim() ||
    graphicsInput.trim() !== (status?.customGraphicsRoot ?? "").trim();

  const positiveToneClass = dark
    ? "bg-emerald-500/15 text-emerald-300"
    : "bg-emerald-500/12 text-emerald-700";
  const errorToneClass = dark
    ? "bg-rose-500/15 text-rose-300"
    : "bg-rose-500/12 text-rose-700";
  const warningToneClass = dark
    ? "bg-amber-500/15 text-amber-300"
    : "bg-amber-500/14 text-amber-700";

  const statCards = [
    {
      key: "players",
      label: "Cầu thủ",
      value: totalPlayers,
      detail: `Gốc ${officialPlayers.toLocaleString("en-US")} · Facepack ${customFaces.toLocaleString("en-US")}`,
      icon: User,
    },
    {
      key: "clubs",
      label: "Logo CLB",
      value: totalClubLogos,
      detail: `Gốc ${officialClubs.toLocaleString("en-US")} · Pack ${customLogos.toLocaleString("en-US")}`,
      icon: Shield,
    },
    {
      key: "competitions",
      label: "Logo giải đấu",
      value: officialCompetitions,
      detail:
        customLogos > 0
          ? "Ảnh gốc AddrData · Hỗ trợ Pack"
          : "Từ kho ảnh gốc FM27",
      icon: Trophy,
    },
    {
      key: "kits",
      label: "Áo đấu 2D",
      value: totalKits,
      detail: `Gốc ${officialKits.toLocaleString("en-US")} · Pack ${customKits.toLocaleString("en-US")}`,
      icon: Shirt,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Kho ảnh FM27 & Facepack"
        className="surface-modal rounded-[20px] w-full max-w-[660px] max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-accent">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Kho ảnh FM27 · Độc lập ngoài tiến trình</span>
              {loadingStatus && !status ? (
                <span className="px-1.5 py-0.5 rounded-md surface-well ink-muted text-[9.5px] font-semibold normal-case tracking-normal">
                  Đang kiểm tra...
                </span>
              ) : hasAnyAssets ? (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold normal-case tracking-normal ${positiveToneClass}`}
                >
                  Đang hoạt động
                </span>
              ) : (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold normal-case tracking-normal ${warningToneClass}`}
                >
                  Đang dùng chữ lồng
                </span>
              )}
              {hasUnsavedChanges && (
                <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[9.5px] font-bold normal-case tracking-normal">
                  Chưa lưu
                </span>
              )}
            </div>

            <h3 className="text-[16.5px] font-bold tracking-[-0.02em] ink-primary mt-1 leading-snug">
              Kho ảnh FM27 &amp; Facepack
            </h3>

            <p className="text-[11.5px] ink-muted mt-0.5 leading-relaxed">
              Giải mã ảnh 100% ngoài tiến trình FM27 (an toàn bộ nhớ tuyệt đối).
              Ảnh từ Facepack / Logopack tùy chỉnh trong{" "}
              <span className="font-mono-code ink-secondary">graphics</span>{" "}
              luôn được ưu tiên hiển thị trước ảnh gốc FM27.
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Đóng cài đặt kho ảnh"
            className="btn-ghost w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form
          onSubmit={(e) => void handleSave(e)}
          className="flex flex-col flex-1 min-h-0"
        >
          <div className="px-5 pb-4 overflow-y-auto space-y-4 flex-1 min-h-0">
            {/* Live 4-Card Stats Grid */}
            <div className="space-y-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {statCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <div
                      key={card.key}
                      className="surface-elevated rounded-xl px-3 py-2.5 flex flex-col justify-between gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[11px] font-semibold ink-secondary truncate">
                          {card.label}
                        </span>
                        <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                      </div>

                      {loadingStatus && !status ? (
                        <div className="space-y-1.5 pt-0.5">
                          <div className="h-5 w-16 rounded-md skeleton" />
                          <div className="h-3 w-full rounded skeleton" />
                        </div>
                      ) : (
                        <div>
                          <div className="text-[18px] font-extrabold tracking-[-0.02em] ink-primary tabular-nums leading-tight">
                            {card.value.toLocaleString("en-US")}
                          </div>
                          <div
                            className="text-[10px] ink-muted tabular-nums mt-0.5 truncate"
                            title={card.detail}
                          >
                            {card.detail}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* RAM Cache & Detection Status Strip */}
              <div className="surface-well rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md surface-elevated ink-primary font-semibold tabular-nums">
                    <Cpu className="w-3 h-3 text-accent shrink-0" />
                    <span>
                      Bộ nhớ đệm RAM: {cachedImages.toLocaleString("en-US")} ảnh
                    </span>
                  </span>

                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium ${
                      status?.detected
                        ? positiveToneClass
                        : "surface-elevated ink-muted"
                    }`}
                  >
                    {status?.detected
                      ? "Đã nhận diện ảnh gốc FM27"
                      : "Chưa thấy AddrData FM27"}
                  </span>

                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium ${
                      status?.graphicsPackDetected
                        ? positiveToneClass
                        : "surface-elevated ink-muted"
                    }`}
                  >
                    {status?.graphicsPackDetected
                      ? "Đã nhận diện Facepack / Logopack"
                      : "Chưa có gói graphics"}
                  </span>
                </div>

                {generation > 0 && (
                  <span className="text-[10.5px] font-mono-code ink-muted tabular-nums">
                    Gen #{generation}
                  </span>
                )}
              </div>
            </div>

            {/* Browser-mode informational notice */}
            {!desktopAvailable && (
              <div
                className={`rounded-xl px-3 py-2 flex items-start gap-2 text-[11.5px] leading-relaxed ${warningToneClass}`}
              >
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Bạn đang mở giao diện trên trình duyệt. Trình chọn thư mục và
                  lưu đường dẫn tùy chỉnh chỉ hoạt động trên ứng dụng Desktop
                  FM27 Studio, nhưng bạn vẫn có thể bấm{" "}
                  <strong>Quét lại ảnh ngay</strong> để làm mới ảnh trực tiếp.
                </span>
              </div>
            )}

            {/* Directory Configuration Fields */}
            <div className="space-y-3.5">
              {/* Field 1: FM27 Game Install / AddrData */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="asset-addrdata-input"
                    className="text-[12px] font-semibold ink-primary"
                  >
                    Thư mục cài game FM27 (
                    <span className="font-mono-code text-[11.5px]">
                      AddrData
                    </span>{" "}
                    hoặc thư mục gốc)
                  </label>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                      addrDataInput.trim()
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-muted"
                    }`}
                  >
                    {addrDataInput.trim() ? "Đường dẫn tùy chỉnh" : "Tự động"}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="surface-well h-9 px-3 rounded-xl flex items-center gap-2 flex-1 min-w-0">
                    <FolderOpen className="w-3.5 h-3.5 ink-muted shrink-0" />
                    <input
                      id="asset-addrdata-input"
                      type="text"
                      value={addrDataInput}
                      disabled={busy}
                      onChange={(e) => {
                        setAddrDataInput(e.target.value);
                        setErrorMsg(null);
                        setSuccessMsg(null);
                      }}
                      placeholder="Để trống để tự động tìm thư mục cài đặt FM27..."
                      className="flex-1 min-w-0 bg-transparent outline-none font-mono-code text-[11.5px] ink-primary placeholder:font-sans placeholder:text-[var(--ink-muted)] disabled:opacity-55"
                    />
                  </div>

                  {desktopAvailable && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePickFolder("addrData")}
                      className="btn-tonal h-9 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {pickingField === "addrData" ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>Chọn thư mục</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busy || addrDataInput.length === 0}
                    onClick={() => {
                      setAddrDataInput("");
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    title="Xóa đường dẫn tùy chỉnh để tự động nhận diện"
                    className="btn-ghost h-9 px-2.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    <span>Tự động</span>
                  </button>
                </div>

                <div className="text-[11px] ink-muted flex items-start gap-1.5 leading-relaxed px-0.5">
                  <span className="shrink-0">Đang nhận diện:</span>
                  {status?.addrDataRoot ? (
                    <span
                      className="font-mono-code ink-secondary break-all"
                      title={status.addrDataRoot}
                    >
                      {status.addrDataRoot}
                    </span>
                  ) : (
                    <span className="italic">
                      Chưa phát hiện thư mục ảnh gốc FM27
                    </span>
                  )}
                </div>
              </div>

              {/* Field 2: Facepack / Logopack Graphics Folder */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="asset-graphics-input"
                    className="text-[12px] font-semibold ink-primary"
                  >
                    Thư mục Facepack / Logopack (
                    <span className="font-mono-code text-[11.5px]">
                      graphics
                    </span>
                    )
                  </label>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                      graphicsInput.trim()
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-muted"
                    }`}
                  >
                    {graphicsInput.trim() ? "Đường dẫn tùy chỉnh" : "Tự động"}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="surface-well h-9 px-3 rounded-xl flex items-center gap-2 flex-1 min-w-0">
                    <FolderOpen className="w-3.5 h-3.5 ink-muted shrink-0" />
                    <input
                      id="asset-graphics-input"
                      type="text"
                      value={graphicsInput}
                      disabled={busy}
                      onChange={(e) => {
                        setGraphicsInput(e.target.value);
                        setErrorMsg(null);
                        setSuccessMsg(null);
                      }}
                      placeholder="Để trống để tự động tìm thư mục graphics..."
                      className="flex-1 min-w-0 bg-transparent outline-none font-mono-code text-[11.5px] ink-primary placeholder:font-sans placeholder:text-[var(--ink-muted)] disabled:opacity-55"
                    />
                  </div>

                  {desktopAvailable && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePickFolder("graphics")}
                      className="btn-tonal h-9 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {pickingField === "graphics" ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>Chọn thư mục</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busy || graphicsInput.length === 0}
                    onClick={() => {
                      setGraphicsInput("");
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    title="Xóa đường dẫn tùy chỉnh để tự động nhận diện"
                    className="btn-ghost h-9 px-2.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    <span>Tự động</span>
                  </button>
                </div>

                <div className="text-[11px] ink-muted flex items-start gap-1.5 leading-relaxed px-0.5">
                  <span className="shrink-0">Đang nhận diện:</span>
                  {status?.graphicsRoot ? (
                    <span
                      className="font-mono-code ink-secondary break-all"
                      title={status.graphicsRoot}
                    >
                      {status.graphicsRoot}
                    </span>
                  ) : (
                    <span className="italic">
                      Chưa phát hiện thư mục graphics tùy chỉnh
                    </span>
                  )}
                </div>

                <div className="surface-well rounded-xl px-3 py-2 flex items-start gap-2 text-[11px] ink-muted">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-accent" />
                  <span className="leading-relaxed">
                    FM27 Studio tự động đọc mọi gói Facepack, Logopack và Kitpack
                    theo chuẩn{" "}
                    <span className="font-mono-code ink-secondary">
                      Documents\Sports Interactive\Football Manager
                      27\graphics\config.xml
                    </span>{" "}
                    (kể cả các thư mục con). Thay đổi có hiệu lực ngay mà không
                    cần khởi động lại ứng dụng.
                  </span>
                </div>
              </div>
            </div>

            {/* Live FM27 Bridge Image Status Diagnostics Card */}
            <div className="surface-elevated rounded-2xl p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                    <ImageIcon className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="text-[12.5px] font-bold ink-primary leading-tight">
                        Trạng thái Ảnh từ FM27 Bridge
                      </h4>
                      {loadingBridgeStatus && !bridgeChecked ? (
                        <span className="px-1.5 py-0.5 rounded-md surface-well ink-muted text-[9.5px] font-semibold">
                          Đang kiểm tra...
                        </span>
                      ) : !bridgeImageStatus || !bridgeImageStatus.ok ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md surface-well ink-muted text-[9.5px] font-semibold">
                          <WifiOff className="w-2.5 h-2.5 shrink-0" />
                          <span>Ngoại tuyến</span>
                        </span>
                      ) : bridgeImageStatus.graphicsPackDetected ? (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold ${positiveToneClass}`}
                        >
                          <Wifi className="w-2.5 h-2.5 shrink-0" />
                          <span>Đã nhận Graphics Pack</span>
                        </span>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold ${warningToneClass}`}
                        >
                          <Wifi className="w-2.5 h-2.5 shrink-0" />
                          <span>Chưa có Graphics Pack</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] ink-muted leading-tight mt-0.5 font-mono-code">
                      GET /api/image/status
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={loadingBridgeStatus}
                  onClick={() => void loadBridgeImageStatus()}
                  className="btn-tonal h-7.5 px-2.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3 h-3 shrink-0 ${
                      loadingBridgeStatus ? "animate-spin" : ""
                    }`}
                  />
                  <span>Tải lại</span>
                </button>
              </div>

              {loadingBridgeStatus && !bridgeChecked ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div key={idx} className="h-11 rounded-xl skeleton" />
                  ))}
                </div>
              ) : !bridgeImageStatus || !bridgeImageStatus.ok ? (
                <div className="surface-well rounded-xl px-3 py-2 text-[11px] ink-muted leading-relaxed">
                  FM27 Bridge hiện chưa trực tuyến hoặc chưa phản hồi{" "}
                  <span className="font-mono-code ink-secondary">
                    /api/image/status
                  </span>
                  . Kho ảnh độc lập ngoài tiến trình phía trên vẫn hoạt động bình thường.
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
                    <div className="surface-well rounded-xl px-2.5 py-2">
                      <div className="text-[9.5px] font-semibold ink-muted uppercase tracking-wide">
                        Khuôn mặt
                      </div>
                      <div className="text-[14px] font-extrabold ink-primary font-mono-code mt-0.5">
                        {bridgeImageStatus.indexedFaces.toLocaleString("en-US")}
                      </div>
                    </div>

                    <div className="surface-well rounded-xl px-2.5 py-2">
                      <div className="text-[9.5px] font-semibold ink-muted uppercase tracking-wide">
                        Logo
                      </div>
                      <div className="text-[14px] font-extrabold ink-primary font-mono-code mt-0.5">
                        {bridgeImageStatus.indexedLogos.toLocaleString("en-US")}
                      </div>
                    </div>

                    <div className="surface-well rounded-xl px-2.5 py-2">
                      <div className="text-[9.5px] font-semibold ink-muted uppercase tracking-wide">
                        Áo đấu
                      </div>
                      <div className="text-[14px] font-extrabold ink-primary font-mono-code mt-0.5">
                        {bridgeImageStatus.indexedKits.toLocaleString("en-US")}
                      </div>
                    </div>

                    <div className="surface-well rounded-xl px-2.5 py-2">
                      <div className="text-[9.5px] font-semibold ink-muted uppercase tracking-wide">
                        Cache ảnh
                      </div>
                      <div className="text-[14px] font-extrabold text-accent font-mono-code mt-0.5">
                        {bridgeImageStatus.cachedImages.toLocaleString("en-US")}
                      </div>
                    </div>
                  </div>

                  <div className="surface-well rounded-xl px-3 py-1.5 text-[10.5px] ink-muted flex items-start gap-1.5 leading-relaxed">
                    <span className="shrink-0">graphicsRoot:</span>
                    {bridgeImageStatus.graphicsRoot ? (
                      <span
                        className="font-mono-code ink-secondary break-all"
                        title={bridgeImageStatus.graphicsRoot}
                      >
                        {bridgeImageStatus.graphicsRoot}
                      </span>
                    ) : (
                      <span className="italic">
                        Chưa phát hiện thư mục graphics trên FM27 Bridge
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Inline Error Banner */}
            {errorMsg && (
              <div
                role="alert"
                className={`rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] font-medium leading-relaxed ${errorToneClass}`}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">{errorMsg}</span>
              </div>
            )}

            {/* Inline Success Banner */}
            {successMsg && (
              <div
                role="status"
                className={`rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] font-medium leading-relaxed ${positiveToneClass}`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">{successMsg}</span>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="px-5 py-3.5 surface-well shrink-0 rounded-b-[20px] flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRescan()}
              className="btn-tonal h-9 px-4 rounded-xl text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  rescanning ? "animate-spin" : ""
                }`}
              />
              <span>{rescanning ? "Đang quét lại..." : "Quét lại ảnh ngay"}</span>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="btn-ghost h-9 px-4 rounded-xl text-[12.5px] font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer disabled:opacity-45"
              >
                Đóng
              </button>

              <button
                type="submit"
                disabled={busy}
                className="btn-primary outline-none inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl text-[12.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Save className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {saving ? "Đang lưu & quét..." : "Lưu & Quét lại"}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
