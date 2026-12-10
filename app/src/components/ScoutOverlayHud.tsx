import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Building2,
  Calendar,
  Crown,
  Dumbbell,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Radar,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import type {
  EntityKind,
  RamClubFinancesResponse,
  RamPersonIntelResponse,
  ViewedEntity,
  WagePeriod,
} from "../types";
import { formatWageByPeriod } from "../utils/displayUnits";
import { formatIsoDateDisplay } from "../utils/fieldMeta";
import {
  extractPersonIntelExtended,
  getEntityKindShortLabel,
  getSugarDaddyLabel,
  getTransferEmbargoLabel,
} from "../utils/personIntel";
import { formatMoney } from "../utils/text";
import { ClubCrest, GameAvatar } from "./GameAvatar";

export interface ScoutOverlayHudProps {
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  wagePeriod?: WagePeriod;
  onExit: () => void;
  onOpenInFullApp: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
}

const POLL_INTERVAL_MS = 1800;

function mapViewedKindToEntityKind(kind?: ViewedEntity["kind"]): EntityKind {
  if (kind === "club") return "club";
  if (kind === "competition") return "competition";
  if (kind === "nation") return "nation";
  if (kind === "national_team") return "national_team";
  return "person";
}

function isPersonViewed(kind?: ViewedEntity["kind"]): boolean {
  return kind === "player" || kind === "staff";
}

function buildEntityIdentity(v: ViewedEntity | null): string {
  if (!v || !v.found) return "";
  const kind = v.kind ?? "unknown";
  const refKey = (v.refKey ?? "").trim();
  const uid = typeof v.uid === "number" && Number.isFinite(v.uid) ? Math.trunc(v.uid) : 0;
  return `${kind}::${refKey}::${uid}`;
}

function readOptionalFiniteInt(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) {
    return Math.trunc(val);
  }
  return null;
}

function readDeterminationFromExtended(
  raw: Record<string, unknown> | undefined | null
): number | null {
  if (!raw || typeof raw !== "object") return null;
  const topDet = readOptionalFiniteInt(raw.determination);
  if (topDet !== null && topDet > 0) return topDet;
  if (raw.personality && typeof raw.personality === "object") {
    const pDet = readOptionalFiniteInt(
      (raw.personality as Record<string, unknown>).determination
    );
    if (pDet !== null && pDet > 0) return pDet;
  }
  if (raw.player && typeof raw.player === "object") {
    const plDet = readOptionalFiniteInt(
      (raw.player as Record<string, unknown>).determination
    );
    if (plDet !== null && plDet > 0) return plDet;
  }
  return null;
}

function getHiddenChipClass(
  value: number | null,
  dark: boolean,
  inverted = false
): string {
  if (value === null || !Number.isFinite(value) || value <= 0) {
    return "surface-well ink-muted";
  }
  const effective = inverted ? 21 - value : value;
  if (effective >= 15) {
    return dark
      ? "bg-emerald-500/18 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (effective >= 11) {
    return dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/14 text-sky-700";
  }
  if (effective >= 7) {
    return dark
      ? "bg-amber-500/16 text-amber-300"
      : "bg-amber-500/15 text-amber-800";
  }
  return dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700";
}

function getAbilityPillClass(value: number | null, dark: boolean): string {
  if (value === null || !Number.isFinite(value)) {
    return "surface-well ink-muted";
  }
  if (value < 0) {
    return dark
      ? "bg-violet-500/20 text-violet-300"
      : "bg-violet-500/15 text-violet-700";
  }
  if (value >= 160) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (value >= 135) {
    return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (value >= 110) {
    return "bg-accent-soft text-accent";
  }
  return "surface-well ink-secondary";
}

function formatFacilityScore(val: number | undefined | null): string {
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) return "—";
  return `${Math.trunc(val)}/20`;
}

export const ScoutOverlayHud: React.FC<ScoutOverlayHudProps> = ({
  dark,
  connected,
  currencySymbol,
  wagePeriod = "weekly",
  onExit,
  onOpenInFullApp,
}) => {
  const [paused, setPaused] = useState(false);
  const [viewed, setViewed] = useState<ViewedEntity | null>(null);
  const [personIntel, setPersonIntel] = useState<RamPersonIntelResponse | null>(
    null
  );
  const [clubFinances, setClubFinances] =
    useState<RamClubFinancesResponse | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const pollInFlightRef = useRef(false);
  const detailSeqRef = useRef(0);
  const lastEntityIdRef = useRef("");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      detailSeqRef.current += 1;
    };
  }, []);

  const fetchEntityDetails = useCallback(async (target: ViewedEntity) => {
    const seq = ++detailSeqRef.current;
    const refKey = (target.refKey ?? "").trim();
    const uid =
      typeof target.uid === "number" && Number.isFinite(target.uid) && target.uid > 0
        ? Math.trunc(target.uid)
        : undefined;

    if (isPersonViewed(target.kind)) {
      if (!refKey && !uid) {
        if (mountedRef.current && detailSeqRef.current === seq) {
          setPersonIntel(null);
          setClubFinances(null);
          setIsDetailLoading(false);
        }
        return;
      }
      if (mountedRef.current) {
        setIsDetailLoading(true);
      }
      try {
        const intel = await bridgeApi.getRamPersonIntel({
          ...(refKey ? { refKey } : {}),
          ...(uid !== undefined ? { uid } : {}),
        });
        if (!mountedRef.current || detailSeqRef.current !== seq) return;
        setClubFinances(null);
        setPersonIntel(intel && intel.ok ? intel : null);
      } catch {
        if (!mountedRef.current || detailSeqRef.current !== seq) return;
        setPersonIntel(null);
      } finally {
        if (mountedRef.current && detailSeqRef.current === seq) {
          setIsDetailLoading(false);
        }
      }
      return;
    }

    if (target.kind === "club") {
      if (!refKey && !uid) {
        if (mountedRef.current && detailSeqRef.current === seq) {
          setPersonIntel(null);
          setClubFinances(null);
          setIsDetailLoading(false);
        }
        return;
      }
      if (mountedRef.current) {
        setIsDetailLoading(true);
      }
      try {
        const finances = await bridgeApi.getRamClubFinances({
          ...(uid !== undefined ? { uid } : {}),
          ...(refKey ? { clubRefKey: refKey } : {}),
        });
        if (!mountedRef.current || detailSeqRef.current !== seq) return;
        setPersonIntel(null);
        setClubFinances(finances && finances.ok ? finances : null);
      } catch {
        if (!mountedRef.current || detailSeqRef.current !== seq) return;
        setClubFinances(null);
      } finally {
        if (mountedRef.current && detailSeqRef.current === seq) {
          setIsDetailLoading(false);
        }
      }
      return;
    }

    if (mountedRef.current && detailSeqRef.current === seq) {
      setPersonIntel(null);
      setClubFinances(null);
      setIsDetailLoading(false);
    }
  }, []);

  const pollViewed = useCallback(
    async (forceDetailRefresh = false) => {
      if (!connected || !mountedRef.current) return;
      if (pollInFlightRef.current) return;

      pollInFlightRef.current = true;
      if (forceDetailRefresh && mountedRef.current) {
        setIsRefreshing(true);
      }

      try {
        const res = await bridgeApi.getViewed();
        if (!mountedRef.current) return;

        setPollError(null);

        if (!res || !res.found) {
          if (lastEntityIdRef.current !== "") {
            lastEntityIdRef.current = "";
            detailSeqRef.current += 1;
            setPersonIntel(null);
            setClubFinances(null);
            setIsDetailLoading(false);
          }
          setViewed(null);
          return;
        }

        const nextId = buildEntityIdentity(res);
        const changed = nextId !== lastEntityIdRef.current;

        setViewed(res);

        if (changed || forceDetailRefresh) {
          lastEntityIdRef.current = nextId;
          if (changed) {
            setPersonIntel(null);
            setClubFinances(null);
          }
          await fetchEntityDetails(res);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setPollError(
          err instanceof Error ? err.message : "Không thể đọc trạng thái FM27"
        );
      } finally {
        pollInFlightRef.current = false;
        if (mountedRef.current) {
          setIsRefreshing(false);
        }
      }
    },
    [connected, fetchEntityDetails]
  );

  // Reset state cleanly when bridge disconnects
  useEffect(() => {
    if (!connected) {
      detailSeqRef.current += 1;
      lastEntityIdRef.current = "";
      pollInFlightRef.current = false;
      setViewed(null);
      setPersonIntel(null);
      setClubFinances(null);
      setIsRefreshing(false);
      setIsDetailLoading(false);
      setPollError(null);
    }
  }, [connected]);

  // Auto-poll every 1.8s when connected and not paused
  useEffect(() => {
    if (!connected || paused) return;

    void pollViewed(false);
    const timer = window.setInterval(() => {
      void pollViewed(false);
    }, POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [connected, paused, pollViewed]);

  const extended = useMemo(
    () => extractPersonIntelExtended(personIntel?.extended),
    [personIntel?.extended]
  );

  const personMetrics = useMemo(() => {
    if (!viewed || !isPersonViewed(viewed.kind)) return null;

    const viewedCa = readOptionalFiniteInt(viewed.ca);
    const ramCa = readOptionalFiniteInt(extended.player?.ca);
    const ca =
      viewedCa !== null && viewedCa > 0
        ? viewedCa
        : ramCa !== null && ramCa > 0
        ? ramCa
        : viewedCa ?? ramCa;

    const viewedPa = readOptionalFiniteInt(viewed.pa);
    const ramPa = readOptionalFiniteInt(extended.player?.pa);
    const pa =
      viewedPa !== null && viewedPa !== 0
        ? viewedPa
        : ramPa !== null && ramPa !== 0
        ? ramPa
        : viewedPa ?? ramPa;

    const headroom =
      ca !== null && ca > 0 && pa !== null && pa > 0 ? pa - ca : null;

    const pro = extended.personality?.professionalism ?? 0;
    const amb = extended.personality?.ambition ?? 0;
    const det = readDeterminationFromExtended(personIntel?.extended);
    const detOrAmb = det !== null ? Math.max(det, amb) : amb;

    const con = extended.player?.consistency ?? 0;
    const impM = extended.player?.importantMatches ?? 0;
    const injP = extended.player?.injuryProneness ?? 0;

    let alert: {
      label: string;
      tone: "trap" | "good" | "injury";
      title: string;
    } | null = null;

    const isPaTrap =
      headroom !== null &&
      headroom >= 20 &&
      ((pro > 0 && pro <= 9) || injP >= 15);

    if (isPaTrap) {
      const reasons: string[] = [];
      if (pro > 0 && pro <= 9) reasons.push(`Pro ${pro}/20`);
      if (injP >= 15) reasons.push(`InjP ${injP}/20`);
      alert = {
        label: "Bẫy PA",
        tone: "trap",
        title: `Khoảng trống +${headroom} PA nhưng ${reasons.join(" · ")} — khó đạt trần tiềm năng`,
      };
    } else if (injP >= 15) {
      alert = {
        label: "Dễ chấn thương",
        tone: "injury",
        title: `Chỉ số dễ chấn thương cao (${injP}/20)`,
      };
    } else if (pro >= 15 && detOrAmb >= 14) {
      alert = {
        label: "Tiềm năng chuẩn",
        tone: "good",
        title: `Thái độ tập luyện xuất sắc (Pro ${pro}/20 · ${
          det !== null ? `Det ${det}/20` : `Amb ${amb}/20`
        })`,
      };
    }

    const contract = personIntel?.contract ?? null;
    const secondaryContract = personIntel?.secondaryContract ?? null;

    return {
      ca,
      pa,
      headroom,
      pro,
      amb,
      con,
      impM,
      injP,
      alert,
      contract,
      secondaryContract,
    };
  }, [viewed, extended, personIntel]);

  const handleOpenViewedInFullApp = useCallback(() => {
    if (viewed && viewed.found) {
      const entityKind = mapViewedKindToEntityKind(viewed.kind);
      const fallbackRef =
        typeof viewed.uid === "number" && viewed.uid > 0
          ? `${entityKind === "club" ? "c" : "p"}_${Math.trunc(viewed.uid)}`
          : "";
      const refKey = (viewed.refKey ?? "").trim() || fallbackRef;
      if (refKey) {
        const displayName =
          (viewed.name ?? "").trim() ||
          (viewed.uid ? `${getEntityKindShortLabel(entityKind)} #${viewed.uid}` : "Hồ sơ FM27");
        onOpenInFullApp(refKey, entityKind, displayName, viewed.uid);
      }
    }
    onExit();
  }, [viewed, onOpenInFullApp, onExit]);

  const isPollingActive = connected && !paused;
  const activeLatencyMs = isPersonViewed(viewed?.kind)
    ? personIntel?.elapsedMs
    : viewed?.kind === "club"
    ? clubFinances?.elapsedMs
    : undefined;

  const effectiveUid =
    typeof viewed?.uid === "number" && Number.isFinite(viewed.uid) && viewed.uid > 0
      ? Math.trunc(viewed.uid)
      : undefined;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden surface-canvas select-none">
      {/* Slim Draggable Title Strip */}
      <header
        data-tauri-drag-region
        className="px-2.5 py-1.5 surface-card flex items-center justify-between gap-2 shrink-0 min-w-0"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-1.5 min-w-0 flex-1"
        >
          <span
            className="relative flex h-2 w-2 shrink-0"
            title={
              !connected
                ? "Chưa kết nối FM27 Bridge"
                : paused
                ? "Đang tạm dừng tự đọc"
                : "Đang tự đọc FM27 mỗi 1.8 giây"
            }
          >
            {isPollingActive && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                !connected
                  ? "bg-rose-500"
                  : paused
                  ? "bg-amber-400"
                  : "bg-emerald-500"
              }`}
            />
          </span>

          <Radar className="w-3.5 h-3.5 text-accent shrink-0" />
          <span
            data-tauri-drag-region
            className="text-[11.5px] font-bold ink-primary tracking-tight truncate leading-none"
          >
            Scout Overlay
          </span>

          {paused && connected ? (
            <span
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold leading-none shrink-0 ${
                dark
                  ? "bg-amber-500/18 text-amber-300"
                  : "bg-amber-500/15 text-amber-800"
              }`}
            >
              Tạm dừng
            </span>
          ) : typeof activeLatencyMs === "number" && Number.isFinite(activeLatencyMs) ? (
            <span
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold tabular-nums leading-none shrink-0 ${
                dark
                  ? "bg-emerald-500/16 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
              }`}
              title="Tốc độ đọc RAM trực tiếp"
            >
              {activeLatencyMs < 1 ? "<1ms" : `${Math.round(activeLatencyMs)}ms`}
            </span>
          ) : null}
        </div>

        {/* Interactive Action Strip (non-draggable) */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-tauri-drag-region="false"
            onClick={() => setPaused((p) => !p)}
            disabled={!connected}
            title={
              paused
                ? "Tiếp tục tự động đọc mỗi 1.8s"
                : "Tạm dừng tự động đọc"
            }
            aria-label={paused ? "Tiếp tục tự đọc" : "Tạm dừng tự đọc"}
            className={`w-6 h-6 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              paused && connected
                ? dark
                  ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                  : "bg-amber-500/16 text-amber-800 hover:bg-amber-500/25"
                : "btn-tonal"
            }`}
          >
            {paused ? (
              <Play className="w-3 h-3" />
            ) : (
              <Pause className="w-3 h-3" />
            )}
          </button>

          <button
            type="button"
            data-tauri-drag-region="false"
            onClick={() => void pollViewed(true)}
            disabled={!connected || isRefreshing}
            title="Đọc lại hồ sơ đang xem trong FM27"
            aria-label="Làm mới"
            className="btn-tonal w-6 h-6 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <RefreshCw
              className={`w-3 h-3 ${
                isRefreshing || isDetailLoading ? "animate-spin text-accent" : ""
              }`}
            />
          </button>

          <button
            type="button"
            data-tauri-drag-region="false"
            onClick={handleOpenViewedInFullApp}
            title={
              viewed?.found
                ? `Mở ${viewed.name || "hồ sơ này"} trong giao diện đầy đủ`
                : "Quay lại giao diện đầy đủ"
            }
            className="btn-tonal h-6 rounded-lg px-2 text-[10.5px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-2.5 h-2.5 shrink-0" />
            <span>Mở rộng</span>
          </button>

          <button
            type="button"
            data-tauri-drag-region="false"
            onClick={onExit}
            title="Đóng Scout Overlay (Esc)"
            aria-label="Đóng Scout Overlay"
            className="btn-ghost w-6 h-6 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Ultra-Compact Content */}
      <main className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 flex flex-col justify-center gap-1.5 min-w-0">
        {!connected ? (
          <div className="surface-elevated rounded-xl px-3 py-2.5 flex items-center gap-2.5">
            <span
              className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${
                dark
                  ? "bg-rose-500/18 text-rose-300"
                  : "bg-rose-500/14 text-rose-700"
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-bold ink-primary leading-tight">
                Chưa kết nối FM27 Bridge
              </div>
              <p className="text-[10.5px] ink-muted leading-snug mt-0.5">
                Mở hồ sơ cầu thủ hoặc CLB bất kỳ trong FM27 — thanh nổi sẽ tự đọc tức thì.
              </p>
            </div>
          </div>
        ) : !viewed || !viewed.found ? (
          <div className="surface-elevated rounded-xl px-3 py-2.5 flex items-center gap-2.5">
            <span className="h-7 w-7 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
              {isRefreshing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Radar className="w-3.5 h-3.5" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-bold ink-primary leading-tight">
                Sẵn sàng quét trực tiếp
              </div>
              <p className="text-[10.5px] ink-muted leading-snug mt-0.5">
                Mở hồ sơ cầu thủ hoặc CLB bất kỳ trong FM27 — thanh nổi sẽ tự đọc tức thì.
              </p>
            </div>
          </div>
        ) : isPersonViewed(viewed.kind) && personMetrics ? (
          <>
            {/* Person Row 1: Identity + CA / PA (+headroom) */}
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <GameAvatar
                  uid={effectiveUid}
                  refKey={viewed.refKey}
                  name={viewed.name || "FM27"}
                  kind="person"
                  size="xs"
                  dark={dark}
                  enabled={connected}
                />
                <button
                  type="button"
                  onClick={handleOpenViewedInFullApp}
                  title={`Mở ${viewed.name || "cầu thủ"} trong giao diện đầy đủ`}
                  className="text-[13px] font-bold ink-primary hover:text-accent transition-colors truncate text-left leading-tight cursor-pointer"
                >
                  {viewed.name || "Nhân sự FM27"}
                </button>
                {personIntel?.isNewgen && (
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold leading-none shrink-0 ${
                      dark
                        ? "bg-violet-500/20 text-violet-300"
                        : "bg-violet-500/15 text-violet-700"
                    }`}
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    Newgen
                  </span>
                )}
                {viewed.kind === "staff" && (
                  <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold leading-none surface-well ink-secondary shrink-0">
                    Nhân sự
                  </span>
                )}
                {effectiveUid && (
                  <span className="text-[10px] font-mono-code ink-muted tabular-nums shrink-0">
                    #{effectiveUid}
                  </span>
                )}
              </div>

              {/* CA / PA / Headroom pills */}
              <div className="flex items-center gap-1 shrink-0">
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums leading-none ${getAbilityPillClass(
                    personMetrics.ca,
                    dark
                  )}`}
                  title="Current Ability (CA)"
                >
                  CA {personMetrics.ca ?? "—"}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums leading-none ${getAbilityPillClass(
                    personMetrics.pa,
                    dark
                  )}`}
                  title="Potential Ability (PA)"
                >
                  PA {personMetrics.pa ?? "—"}
                </span>
                {personMetrics.headroom !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-extrabold tabular-nums leading-none ${
                      personMetrics.headroom >= 20
                        ? dark
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-emerald-500/15 text-emerald-700"
                        : personMetrics.headroom > 0
                        ? dark
                          ? "bg-sky-500/16 text-sky-300"
                          : "bg-sky-500/14 text-sky-700"
                        : "surface-well ink-muted"
                    }`}
                    title={`Khoảng trống phát triển (PA - CA = ${personMetrics.headroom})`}
                  >
                    {personMetrics.headroom > 0
                      ? `+${personMetrics.headroom}`
                      : "Max"}
                  </span>
                )}
              </div>
            </div>

            {/* Person Row 2: 5 Key Hidden Chips + Trap / Quality Alert */}
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="grid grid-cols-5 gap-1 flex-1 min-w-0">
                {(
                  [
                    {
                      key: "Pro",
                      val: personMetrics.pro,
                      inverted: false,
                      title: "Chuyên nghiệp (Professionalism)",
                    },
                    {
                      key: "Amb",
                      val: personMetrics.amb,
                      inverted: false,
                      title: "Tham vọng (Ambition)",
                    },
                    {
                      key: "Con",
                      val: personMetrics.con,
                      inverted: false,
                      title: "Ổn định (Consistency)",
                    },
                    {
                      key: "ImpM",
                      val: personMetrics.impM,
                      inverted: false,
                      title: "Trận đấu lớn (Important Matches)",
                    },
                    {
                      key: "InjP",
                      val: personMetrics.injP,
                      inverted: true,
                      title: "Dễ chấn thương (Injury Proneness — thấp tốt hơn)",
                    },
                  ] as const
                ).map((chip) => (
                  <div
                    key={chip.key}
                    title={`${chip.title}: ${chip.val > 0 ? `${chip.val}/20` : "Chưa có dữ liệu"}`}
                    className={`rounded-lg px-1.5 py-1 flex items-center justify-between gap-1 text-[10.5px] leading-none min-w-0 ${getHiddenChipClass(
                      chip.val,
                      dark,
                      chip.inverted
                    )}`}
                  >
                    <span className="font-semibold opacity-85 truncate">
                      {chip.key}
                    </span>
                    <span className="font-extrabold tabular-nums shrink-0">
                      {chip.val > 0 ? chip.val : "—"}
                    </span>
                  </div>
                ))}
              </div>

              {personMetrics.alert && (
                <span
                  title={personMetrics.alert.title}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold leading-none shrink-0 whitespace-nowrap ${
                    personMetrics.alert.tone === "good"
                      ? dark
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-emerald-500/15 text-emerald-700"
                      : personMetrics.alert.tone === "trap"
                      ? dark
                        ? "bg-rose-500/22 text-rose-300"
                        : "bg-rose-500/15 text-rose-700"
                      : dark
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-amber-500/16 text-amber-800"
                  }`}
                >
                  {personMetrics.alert.tone === "good" ? (
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                  )}
                  <span>{personMetrics.alert.label}</span>
                </span>
              )}
            </div>

            {/* Person Row 3: Contract Summary */}
            <div className="surface-elevated rounded-lg px-2 py-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10.5px] min-w-0">
              {isDetailLoading && !personIntel ? (
                <span className="inline-flex items-center gap-1.5 ink-muted">
                  <Loader2 className="w-3 h-3 animate-spin text-accent" />
                  Đang đọc hợp đồng & chỉ số ẩn RAM...
                </span>
              ) : personMetrics.contract ? (
                <>
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="font-bold ink-primary tabular-nums">
                      {formatWageByPeriod(
                        personMetrics.contract.weeklyWage,
                        currencySymbol,
                        wagePeriod
                      ) ?? "—"}
                    </span>
                    <span className="inline-flex items-center gap-1 ink-secondary tabular-nums">
                      <Calendar className="w-2.5 h-2.5 ink-muted shrink-0" />
                      {personMetrics.contract.expiryDateIso
                        ? formatIsoDateDisplay(personMetrics.contract.expiryDateIso)
                        : "—"}
                    </span>
                    {personMetrics.contract.isRolling && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold leading-none ${
                          dark
                            ? "bg-amber-500/18 text-amber-300"
                            : "bg-amber-500/15 text-amber-800"
                        }`}
                      >
                        Rolling
                      </span>
                    )}
                    {(personMetrics.contract.contractKind === "loan" ||
                      personMetrics.contract.transferType === 4 ||
                      personMetrics.secondaryContract?.contractKind === "loan") && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold leading-none ${
                          dark
                            ? "bg-sky-500/18 text-sky-300"
                            : "bg-sky-500/14 text-sky-700"
                        }`}
                      >
                        Cho mượn
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {typeof personMetrics.contract.bonusCount === "number" &&
                      personMetrics.contract.bonusCount >= 0 && (
                        <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold tabular-nums surface-well ink-secondary leading-none">
                          Bonus {personMetrics.contract.bonusCount}
                        </span>
                      )}
                    {typeof personMetrics.contract.clauseCount === "number" &&
                      personMetrics.contract.clauseCount >= 0 && (
                        <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold tabular-nums surface-well ink-secondary leading-none">
                          Clause {personMetrics.contract.clauseCount}
                        </span>
                      )}
                  </div>
                </>
              ) : (
                <span className="ink-muted">
                  Chưa có hợp đồng hiệu lực (Tự do / Không có dữ liệu HĐ)
                </span>
              )}
            </div>
          </>
        ) : viewed.kind === "club" ? (
          (() => {
            const balance = clubFinances?.balance ?? viewed.balance;
            const transferBudget =
              clubFinances?.transferBudget ?? viewed.transferBudget;
            const wageBudget = clubFinances?.wageBudget;
            const formattedWageBudget =
              formatWageByPeriod(wageBudget, currencySymbol, wagePeriod) ??
              (typeof wageBudget === "number" && Number.isFinite(wageBudget)
                ? formatMoney(wageBudget, currencySymbol)
                : "—");
            const sugar = getSugarDaddyLabel(clubFinances?.sugarDaddy);
            const embargo = getTransferEmbargoLabel(
              clubFinances?.transferEmbargoType
            );
            const inAdmin = Boolean(clubFinances?.inAdministration);
            const rep =
              clubFinances?.worldReputation ??
              clubFinances?.reputation ??
              viewed.reputation;

            return (
              <>
                {/* Club Row 1: Identity + Rep */}
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <ClubCrest
                      uid={effectiveUid}
                      refKey={viewed.refKey}
                      name={viewed.name || "CLB"}
                      size="xs"
                      dark={dark}
                      enabled={connected}
                    />
                    <button
                      type="button"
                      onClick={handleOpenViewedInFullApp}
                      title={`Mở ${viewed.name || "CLB"} trong giao diện đầy đủ`}
                      className="text-[13px] font-bold ink-primary hover:text-accent transition-colors truncate text-left leading-tight cursor-pointer"
                    >
                      {viewed.name || "Câu lạc bộ FM27"}
                    </button>
                    {effectiveUid && (
                      <span className="text-[10px] font-mono-code ink-muted tabular-nums shrink-0">
                        #{effectiveUid}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {typeof rep === "number" && rep > 0 && (
                      <span
                        className="px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums surface-well ink-secondary leading-none"
                        title="Danh tiếng CLB"
                      >
                        Rep {rep.toLocaleString("en-US")}
                      </span>
                    )}
                  </div>
                </div>

                {/* Club Row 2: Balance, Transfer Budget, Wage Budget */}
                <div className="grid grid-cols-3 gap-1.5 min-w-0">
                  <div className="surface-elevated rounded-lg px-2 py-1 min-w-0">
                    <div className="text-[9.5px] ink-muted leading-none">
                      Số dư
                    </div>
                    <div
                      className={`text-[11.5px] font-extrabold tabular-nums truncate mt-0.5 leading-tight ${
                        typeof balance === "number" && balance < 0
                          ? dark
                            ? "text-rose-300"
                            : "text-rose-700"
                          : "ink-primary"
                      }`}
                    >
                      {formatMoney(balance, currencySymbol)}
                    </div>
                  </div>

                  <div className="surface-elevated rounded-lg px-2 py-1 min-w-0">
                    <div className="text-[9.5px] ink-muted leading-none">
                      Quỹ CN
                    </div>
                    <div className="text-[11.5px] font-extrabold tabular-nums ink-primary truncate mt-0.5 leading-tight">
                      {formatMoney(transferBudget, currencySymbol)}
                    </div>
                  </div>

                  <div className="surface-elevated rounded-lg px-2 py-1 min-w-0">
                    <div className="text-[9.5px] ink-muted leading-none">
                      Quỹ lương
                    </div>
                    <div className="text-[11.5px] font-extrabold tabular-nums ink-primary truncate mt-0.5 leading-tight">
                      {formattedWageBudget}
                    </div>
                  </div>
                </div>

                {/* Club Row 3: Facilities + Avg Attendance + Sugar Daddy / Embargo */}
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] min-w-0">
                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md surface-well ink-primary font-bold tabular-nums leading-none"
                      title={`Cơ sở tập luyện: ${formatFacilityScore(
                        clubFinances?.trainingFacilities
                      )} · Đào tạo trẻ: ${formatFacilityScore(
                        clubFinances?.youthFacilities
                      )}${
                        typeof clubFinances?.juniorCoaching === "number"
                          ? ` · HL trẻ: ${clubFinances.juniorCoaching}/20`
                          : ""
                      }${
                        typeof clubFinances?.youthRecruitment === "number"
                          ? ` · Tuyển trẻ: ${clubFinances.youthRecruitment}/20`
                          : ""
                      }`}
                    >
                      <Dumbbell className="w-2.5 h-2.5 text-accent shrink-0" />
                      TRN {formatFacilityScore(clubFinances?.trainingFacilities)} ·
                      YTH {formatFacilityScore(clubFinances?.youthFacilities)}
                    </span>

                    {typeof clubFinances?.avgAttendance === "number" &&
                      clubFinances.avgAttendance > 0 && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md surface-well ink-secondary font-semibold tabular-nums leading-none"
                          title="Khán giả trung bình"
                        >
                          <Users className="w-2.5 h-2.5 ink-muted shrink-0" />
                          {Math.trunc(clubFinances.avgAttendance).toLocaleString(
                            "en-US"
                          )}
                        </span>
                      )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                    <span
                      title={`Nhà tài trợ / Sugar Daddy: ${sugar.label}`}
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-semibold leading-none ${
                        sugar.tone === "emerald"
                          ? dark
                            ? "bg-emerald-500/18 text-emerald-300"
                            : "bg-emerald-500/14 text-emerald-700"
                          : sugar.tone === "amber"
                          ? dark
                            ? "bg-amber-500/18 text-amber-300"
                            : "bg-amber-500/15 text-amber-800"
                          : "surface-well ink-muted"
                      }`}
                    >
                      <Crown className="w-2.5 h-2.5 shrink-0" />
                      {sugar.tone === "muted"
                        ? "Tự chủ"
                        : sugar.label.split(" (")[0]}
                    </span>

                    <span
                      title={embargo.label}
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-semibold leading-none ${
                        embargo.active
                          ? dark
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-rose-500/15 text-rose-700"
                          : dark
                          ? "bg-emerald-500/14 text-emerald-300"
                          : "bg-emerald-500/12 text-emerald-700"
                      }`}
                    >
                      <Ban className="w-2.5 h-2.5 shrink-0" />
                      {embargo.active ? "Cấm CN" : "Mở CN"}
                    </span>

                    {inAdmin && (
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-bold leading-none ${
                          dark
                            ? "bg-rose-500/26 text-rose-200"
                            : "bg-rose-500/18 text-rose-800"
                        }`}
                        title="CLB đang trong tình trạng quản trị phá sản"
                      >
                        Phá sản
                      </span>
                    )}
                  </div>
                </div>
              </>
            );
          })()
        ) : (
          /* Other viewed entity kinds: competition, nation, national_team */
          <div className="surface-elevated rounded-xl px-3 py-2 flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="h-7 w-7 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <Building2 className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-accent-soft text-accent leading-none shrink-0">
                    {getEntityKindShortLabel(
                      mapViewedKindToEntityKind(viewed.kind)
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={handleOpenViewedInFullApp}
                    className="text-[12.5px] font-bold ink-primary hover:text-accent truncate cursor-pointer"
                  >
                    {viewed.name || "Đối tượng FM27"}
                  </button>
                </div>
                <div className="text-[10px] ink-muted tabular-nums mt-0.5">
                  {effectiveUid ? `#${effectiveUid}` : viewed.refKey || "—"}
                  {typeof viewed.reputation === "number" && viewed.reputation > 0
                    ? ` · Danh tiếng ${viewed.reputation.toLocaleString("en-US")}`
                    : ""}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOpenViewedInFullApp}
              className="btn-primary h-7 px-2.5 rounded-lg text-[10.5px] font-semibold shrink-0 cursor-pointer"
            >
              Xem chi tiết
            </button>
          </div>
        )}

        {pollError && connected && (
          <div
            className={`px-2 py-1 rounded-lg text-[10px] flex items-center gap-1.5 truncate ${
              dark
                ? "bg-amber-500/14 text-amber-300"
                : "bg-amber-500/14 text-amber-800"
            }`}
            title={pollError}
          >
            <AlertTriangle className="w-3 h-3 shrink-0" />
            <span className="truncate">{pollError}</span>
          </div>
        )}
      </main>
    </div>
  );
};

export default ScoutOverlayHud;
