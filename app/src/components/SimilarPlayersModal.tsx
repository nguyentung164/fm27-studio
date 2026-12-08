import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  ExternalLink,
  GitCompareArrows,
  Globe,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import type {
  EntityResponse,
  SimilarPlayerMatch,
  SimilarPlayersResponse,
} from "../types";
import {
  formatIsoDateDisplay,
  formatPotentialBadge,
  formatWeeklyWage,
} from "../utils/fieldMeta";
import { getWomenBadgeClass, inferIsWomenEntity } from "../utils/gender";

export interface SimilarPlayersModalProps {
  open: boolean;
  entity: EntityResponse;
  dark: boolean;
  currencySymbol?: string;
  onClose: () => void;
  onFindSimilar: (
    refKey: string,
    opts?: {
      maxAge?: number;
      minPa?: number;
      freeAgent?: boolean;
      contractMonths?: number;
      limit?: number;
      gender?: "same" | "all" | "male" | "female";
    }
  ) => Promise<SimilarPlayersResponse>;
  onOpenMatch: (match: SimilarPlayerMatch) => void;
  onCompareMatch: (match: SimilarPlayerMatch) => void;
}

type ContractFilter = "all" | "free" | "expiring12";
type SimilarGenderFilter = "same" | "all" | "male" | "female";
type OpenFilterMenu = "age" | "pa" | "contract" | "gender" | null;

const SIMILAR_GENDER_OPTIONS: ReadonlyArray<{
  label: string;
  value: SimilarGenderFilter;
}> = [
  { label: "Cùng giới", value: "same" },
  { label: "Chỉ Nam", value: "male" },
  { label: "Chỉ Nữ (Women)", value: "female" },
  { label: "Nam & Nữ", value: "all" },
];

const AGE_FILTER_OPTIONS: ReadonlyArray<{
  label: string;
  value: number | undefined;
}> = [
  { label: "Mọi tuổi", value: undefined },
  { label: "≤ 21t", value: 21 },
  { label: "≤ 23t", value: 23 },
  { label: "≤ 25t", value: 25 },
  { label: "≤ 28t", value: 28 },
];

const MIN_PA_OPTIONS: ReadonlyArray<{
  label: string;
  value: number | undefined;
}> = [
  { label: "Mọi PA", value: undefined },
  { label: "PA 140+", value: 140 },
  { label: "PA 160+", value: 160 },
  { label: "PA 175+", value: 175 },
];

const CONTRACT_OPTIONS: ReadonlyArray<{
  label: string;
  value: ContractFilter;
}> = [
  { label: "Tất cả", value: "all" },
  { label: "Tự do", value: "free" },
  { label: "Sắp hết HĐ (≤12th)", value: "expiring12" },
];

const ATTR_KEY_VI_MAP: Readonly<Record<string, string>> = {
  vision: "Tầm nhìn",
  passing: "Chuyền bóng",
  finishing: "Dứt điểm",
  pace: "Tốc độ",
  acceleration: "Tăng tốc",
  dribbling: "Rê bóng",
  firsttouch: "Bước một",
  technique: "Kỹ thuật",
  composure: "Bình tĩnh",
  decisions: "Quyết định",
  anticipation: "Phán đoán",
  offtheball: "Chạy chỗ",
  movement: "Chạy chỗ",
  tackling: "Tắc bóng",
  marking: "Kèm người",
  positioning: "Chọn vị trí",
  strength: "Sức mạnh",
  stamina: "Sức bền",
  workrate: "Năng nổ",
  reflexes: "Phản xạ",
  handling: "Bắt bóng",
  aerialreach: "Tầm với",
  oneonones: "1 đối 1",
  commandofarea: "Chỉ huy vòng cấm",
  kicking: "Phát bóng",
  communication: "Giao tiếp",
  throwing: "Ném bóng",
  concentration: "Tập trung",
  agility: "Khéo léo",
  jumpingreach: "Bật nhảy",
  jumping: "Bật nhảy",
  balance: "Thăng bằng",
  naturalfitness: "Thể lực tự nhiên",
  crossing: "Tạt bóng",
  heading: "Đánh đầu",
  longshots: "Sút xa",
  corners: "Phạt góc",
  freekicks: "Đá phạt",
  freekicktaking: "Đá phạt",
  penaltytaking: "Phạt đền",
  penalties: "Phạt đền",
  longthrows: "Ném biên",
  aggression: "Quyết liệt",
  bravery: "Dũng cảm",
  determination: "Quyết tâm",
  flair: "Ngẫu hứng",
  leadership: "Lãnh đạo",
  teamwork: "Đồng đội",
  punching: "Đấm bóng",
  punchingtendency: "Đấm bóng",
  rushingout: "Băng ra",
  rushingouttendency: "Băng ra",
  eccentricity: "Độ lập dị",
};

function translateAttrKey(rawKey: string): string {
  const trimmed = (rawKey ?? "").trim();
  if (!trimmed) return "—";
  const withoutPrefix = trimmed.replace(/^Attribute/i, "");
  const normalized = withoutPrefix.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  return ATTR_KEY_VI_MAP[normalized] ?? (withoutPrefix || trimmed);
}

function similarityTone(pct: number, dark: boolean): string {
  if (pct >= 90) {
    return dark
      ? "bg-emerald-500/18 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (pct >= 80) {
    return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  return dark
    ? "bg-amber-500/18 text-amber-300"
    : "bg-amber-500/16 text-amber-800";
}

function formatScanDurationMs(ms?: number): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function sanitizeContractDate(raw?: string): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed === "—") return null;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(trimmed);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    if (!Number.isFinite(year) || year < 2020 || year > 2100) return null;
    const formatted = formatIsoDateDisplay(trimmed);
    return formatted && formatted !== "—" ? formatted : null;
  }

  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const year = parseInt(dmyMatch[3], 10);
    if (!Number.isFinite(year) || year < 2020 || year > 2100) return null;
    return trimmed;
  }

  const yearMatch = /\b(\d{4})\b/.exec(trimmed);
  if (!yearMatch) return null;
  const year = parseInt(yearMatch[1], 10);
  if (!Number.isFinite(year) || year < 2020 || year > 2100) return null;
  const formatted = formatIsoDateDisplay(trimmed);
  return formatted && formatted !== "—" ? formatted : null;
}

export function SimilarPlayersModal({
  open,
  entity,
  dark,
  currencySymbol = "£",
  onClose,
  onFindSimilar,
  onOpenMatch,
  onCompareMatch,
}: SimilarPlayersModalProps) {
  const [maxAge, setMaxAge] = useState<number | undefined>(undefined);
  const [minPa, setMinPa] = useState<number | undefined>(undefined);
  const [contractFilter, setContractFilter] = useState<ContractFilter>("all");
  const [genderFilter, setGenderFilter] = useState<SimilarGenderFilter>("same");
  const [openMenu, setOpenMenu] = useState<OpenFilterMenu>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SimilarPlayersResponse | null>(null);

  const reqIdRef = useRef(0);
  const filterBarRef = useRef<HTMLDivElement | null>(null);
  const openMenuRef = useRef<OpenFilterMenu>(null);
  openMenuRef.current = openMenu;
  const onFindSimilarRef = useRef(onFindSimilar);
  onFindSimilarRef.current = onFindSimilar;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Reset cached results when source player changes
  useEffect(() => {
    reqIdRef.current += 1;
    setResult(null);
    setError(null);
    setLoading(false);
    setOpenMenu(null);
  }, [entity.refKey]);

  // Close open filter dropdown when modal closes
  useEffect(() => {
    if (!open) {
      setOpenMenu(null);
    }
  }, [open]);

  // Close open filter dropdown on outside click
  useEffect(() => {
    if (!open || openMenu === null) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (
        filterBarRef.current &&
        !filterBarRef.current.contains(e.target as Node)
      ) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [open, openMenu]);

  // Close dropdown first (if open), otherwise close modal on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (openMenuRef.current !== null) {
          setOpenMenu(null);
          return;
        }
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [open]);

  // Auto-fetch on open, entity change, filter change, or manual re-scan
  useEffect(() => {
    if (!open) {
      reqIdRef.current += 1;
      setLoading(false);
      return;
    }

    const seq = ++reqIdRef.current;
    setLoading(true);
    setError(null);

    const opts: {
      maxAge?: number;
      minPa?: number;
      freeAgent?: boolean;
      contractMonths?: number;
      limit?: number;
      gender?: SimilarGenderFilter;
    } = {
      // Passing 0 for "Mọi tuổi" ensures Bridge uses UnlimitedAge (99) instead of its 23yo default
      maxAge: maxAge ?? 0,
      ...(minPa !== undefined ? { minPa } : {}),
      ...(contractFilter === "free" ? { freeAgent: true } : {}),
      ...(contractFilter === "expiring12" ? { contractMonths: 12 } : {}),
      gender: genderFilter,
      limit: 20,
    };

    let active = true;
    void (async () => {
      try {
        const res = await onFindSimilarRef.current(entity.refKey, opts);
        if (!active || reqIdRef.current !== seq) return;
        if (!res || !res.ok) {
          setResult(null);
          setError(
            res?.error?.trim() ||
              "Không thể quét cầu thủ tương đồng từ FM27 Bridge."
          );
          return;
        }
        setResult(res);
      } catch (err) {
        if (!active || reqIdRef.current !== seq) return;
        setResult(null);
        setError(
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : "Lỗi kết nối khi tìm bản sao cầu thủ."
        );
      } finally {
        if (active && reqIdRef.current === seq) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      reqIdRef.current += 1;
    };
  }, [open, entity.refKey, maxAge, minPa, contractFilter, genderFilter, reloadNonce]);

  if (!open) return null;

  const sourceCa =
    result?.source?.ca ??
    (typeof entity.ca === "number" && entity.ca > 0 ? entity.ca : undefined);
  const sourcePa =
    result?.source?.pa ??
    (typeof entity.pa === "number" && entity.pa !== 0 ? entity.pa : undefined);
  const sourcePaText =
    sourcePa !== undefined ? formatPotentialBadge(sourcePa).label : "—";
  const hasActiveFilter =
    maxAge !== undefined ||
    minPa !== undefined ||
    contractFilter !== "all" ||
    genderFilter !== "same";

  const activeAgeLabel =
    AGE_FILTER_OPTIONS.find((opt) => opt.value === maxAge)?.label ?? "Mọi tuổi";
  const activePaLabel =
    MIN_PA_OPTIONS.find((opt) => opt.value === minPa)?.label ?? "Mọi PA";
  const activeContractLabel =
    CONTRACT_OPTIONS.find((opt) => opt.value === contractFilter)?.label ??
    "Tất cả";
  const activeGenderLabel =
    SIMILAR_GENDER_OPTIONS.find((opt) => opt.value === genderFilter)?.label ??
    "Cùng giới";
  const sourceIsWomen = inferIsWomenEntity({
    name: entity.name,
    kind: entity.kind,
    isFemale: result?.source?.isFemale ?? entity.isFemale,
  });

  const handleResetFilters = () => {
    setMaxAge(undefined);
    setMinPa(undefined);
    setContractFilter("all");
    setGenderFilter("same");
    setOpenMenu(null);
  };

  const triggerClass = (filtered: boolean) =>
    `h-8 px-2.5 rounded-lg text-[11.5px] inline-flex items-center gap-1 transition whitespace-nowrap cursor-pointer ${
      filtered
        ? "bg-accent-soft text-accent font-semibold hover:bg-[var(--accent-soft-hover)]"
        : "btn-tonal"
    }`;

  const optionClass = (selected: boolean) =>
    `w-full h-8 flex items-center justify-between gap-3 px-2.5 rounded-lg text-[11.5px] text-left transition whitespace-nowrap cursor-pointer ${
      selected
        ? "bg-accent-soft text-accent font-semibold"
        : "ink-primary hover:bg-[var(--bg-row-hover)] font-medium"
    }`;

  const coverageParts: string[] = [];
  if (
    typeof result?.eliteClubsScanned === "number" &&
    result.eliteClubsScanned > 0
  ) {
    coverageParts.push(`${result.eliteClubsScanned} CLB hàng đầu`);
  }
  if (typeof result?.bandsScanned === "number" && result.bandsScanned > 0) {
    coverageParts.push(`${result.bandsScanned} vùng DB`);
  }

  const turboMeta = result as
    | (SimilarPlayersResponse & {
        ramTurbo?: boolean;
        ramScanMs?: number;
        elapsedMs?: number;
      })
    | null;
  const isRamTurbo = Boolean(
    result && (turboMeta?.ramTurbo || result.scanned >= 50_000)
  );
  const ramScanMs =
    typeof turboMeta?.ramScanMs === "number" &&
    Number.isFinite(turboMeta.ramScanMs)
      ? turboMeta.ramScanMs
      : undefined;
  const elapsedMs =
    typeof turboMeta?.elapsedMs === "number" &&
    Number.isFinite(turboMeta.elapsedMs)
      ? turboMeta.elapsedMs
      : undefined;
  const ramTurboDuration = formatScanDurationMs(elapsedMs ?? ramScanMs);
  const ramTurboTooltip = result
    ? (() => {
        const parts = [
          `RAM Turbo World Scanner · Quét toàn bộ ${result.scanned.toLocaleString("en-US")} nhân sự trực tiếp trong RAM FM27`,
        ];
        const ramStr = formatScanDurationMs(ramScanMs);
        const elapsedStr = formatScanDurationMs(elapsedMs);
        if (ramStr && elapsedStr && ramStr !== elapsedStr) {
          parts.push(`Quét RAM ${ramStr} · Tổng ${elapsedStr}`);
        } else if (elapsedStr) {
          parts.push(`Hoàn tất trong ${elapsedStr}`);
        } else if (ramStr) {
          parts.push(`Quét RAM trong ${ramStr}`);
        }
        return parts.join(" — ");
      })()
    : undefined;

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Tìm truyền nhân / Bản sao"
    >
      <div className="surface-modal rounded-2xl w-full max-w-[780px] max-h-[88vh] flex flex-col overflow-hidden animate-enter min-w-0">
        {/* ===============================================================
            COMPACT MODAL HEADER
           =============================================================== */}
        <div className="px-4 py-3 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <ScanSearch className="w-4 h-4 text-accent shrink-0" />
              <h2 className="text-[15.5px] font-bold ink-primary tracking-tight">
                Tìm truyền nhân / Bản sao
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-bold uppercase tracking-wider">
                <Sparkles className="w-2.5 h-2.5 shrink-0" />
                Radar AI
              </span>
            </div>

            {/* Source Player Badge Strip */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="surface-elevated px-2 py-0.5 rounded-full font-bold ink-primary max-w-[240px] truncate">
                {entity.name}
              </span>
              {sourceIsWomen && (
                <span
                  title="Cầu thủ nữ (Women's Football)"
                  className={`px-2 py-0.5 rounded-full font-bold whitespace-nowrap ${getWomenBadgeClass(
                    dark
                  )}`}
                >
                  Nữ
                </span>
              )}
              {result?.source?.position && (
                <span className="bg-accent-soft text-accent px-2 py-0.5 rounded-full font-bold">
                  {result.source.position}
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-full font-bold tabular-nums ${
                  dark
                    ? "bg-emerald-500/16 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                CA {sourceCa ?? "—"}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-bold tabular-nums ${
                  dark
                    ? "bg-sky-500/16 text-sky-300"
                    : "bg-sky-500/14 text-sky-700"
                }`}
              >
                PA {sourcePaText}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ===============================================================
            1-ROW COMPACT FILTER DROPDOWNS + TELEMETRY STRIP
           =============================================================== */}
        <div
          className={`relative z-20 px-4 py-2 space-y-1.5 shrink-0 ${
            dark ? "bg-white/[0.03]" : "bg-black/[0.03]"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Left: 3 Tonal Filter Dropdowns + Optional Clear */}
            <div
              ref={filterBarRef}
              className="flex flex-wrap items-center gap-1.5"
            >
              {/* Age Filter Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={openMenu === "age"}
                  onClick={() =>
                    setOpenMenu((prev) => (prev === "age" ? null : "age"))
                  }
                  className={triggerClass(maxAge !== undefined)}
                >
                  <span
                    className={
                      maxAge !== undefined
                        ? "opacity-80 font-medium"
                        : "ink-muted"
                    }
                  >
                    Tuổi:
                  </span>
                  <span>{activeAgeLabel}</span>
                  <ChevronDown
                    className={`w-3 h-3 shrink-0 opacity-75 transition-transform ${
                      openMenu === "age" ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {openMenu === "age" && (
                  <div
                    role="listbox"
                    aria-label="Lọc theo độ tuổi"
                    className="surface-modal absolute left-0 top-[calc(100%+5px)] z-30 min-w-[152px] rounded-xl p-1 space-y-0.5 animate-enter"
                  >
                    {AGE_FILTER_OPTIONS.map((opt) => {
                      const selected = maxAge === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            setMaxAge(opt.value);
                            setOpenMenu(null);
                          }}
                          className={optionClass(selected)}
                        >
                          <span>{opt.label}</span>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Min PA Filter Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={openMenu === "pa"}
                  onClick={() =>
                    setOpenMenu((prev) => (prev === "pa" ? null : "pa"))
                  }
                  className={triggerClass(minPa !== undefined)}
                >
                  <span
                    className={
                      minPa !== undefined
                        ? "opacity-80 font-medium"
                        : "ink-muted"
                    }
                  >
                    PA:
                  </span>
                  <span>{activePaLabel}</span>
                  <ChevronDown
                    className={`w-3 h-3 shrink-0 opacity-75 transition-transform ${
                      openMenu === "pa" ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {openMenu === "pa" && (
                  <div
                    role="listbox"
                    aria-label="Lọc theo tiềm năng PA"
                    className="surface-modal absolute left-0 top-[calc(100%+5px)] z-30 min-w-[152px] rounded-xl p-1 space-y-0.5 animate-enter"
                  >
                    {MIN_PA_OPTIONS.map((opt) => {
                      const selected = minPa === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            setMinPa(opt.value);
                            setOpenMenu(null);
                          }}
                          className={optionClass(selected)}
                        >
                          <span>{opt.label}</span>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Contract Filter Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={openMenu === "contract"}
                  onClick={() =>
                    setOpenMenu((prev) =>
                      prev === "contract" ? null : "contract"
                    )
                  }
                  className={triggerClass(contractFilter !== "all")}
                >
                  <span
                    className={
                      contractFilter !== "all"
                        ? "opacity-80 font-medium"
                        : "ink-muted"
                    }
                  >
                    Hợp đồng:
                  </span>
                  <span>{activeContractLabel}</span>
                  <ChevronDown
                    className={`w-3 h-3 shrink-0 opacity-75 transition-transform ${
                      openMenu === "contract" ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {openMenu === "contract" && (
                  <div
                    role="listbox"
                    aria-label="Lọc theo tình trạng hợp đồng"
                    className="surface-modal absolute left-0 top-[calc(100%+5px)] z-30 min-w-[186px] rounded-xl p-1 space-y-0.5 animate-enter"
                  >
                    {CONTRACT_OPTIONS.map((opt) => {
                      const selected = contractFilter === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            setContractFilter(opt.value);
                            setOpenMenu(null);
                          }}
                          className={optionClass(selected)}
                        >
                          <span>{opt.label}</span>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Gender Filter Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={openMenu === "gender"}
                  onClick={() =>
                    setOpenMenu((prev) => (prev === "gender" ? null : "gender"))
                  }
                  className={triggerClass(genderFilter !== "same")}
                >
                  <span
                    className={
                      genderFilter !== "same"
                        ? "opacity-80 font-medium"
                        : "ink-muted"
                    }
                  >
                    Giới tính:
                  </span>
                  <span>{activeGenderLabel}</span>
                  <ChevronDown
                    className={`w-3 h-3 shrink-0 opacity-75 transition-transform ${
                      openMenu === "gender" ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {openMenu === "gender" && (
                  <div
                    role="listbox"
                    aria-label="Lọc theo giới tính bóng đá Nam / Nữ"
                    className="surface-modal absolute left-0 top-[calc(100%+5px)] z-30 min-w-[168px] rounded-xl p-1 space-y-0.5 animate-enter"
                  >
                    {SIMILAR_GENDER_OPTIONS.map((opt) => {
                      const selected = genderFilter === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            setGenderFilter(opt.value);
                            setOpenMenu(null);
                          }}
                          className={optionClass(selected)}
                        >
                          <span>{opt.label}</span>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {hasActiveFilter && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleResetFilters}
                  className="btn-ghost inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg text-[11.5px] font-medium cursor-pointer disabled:opacity-45"
                >
                  <RotateCcw className="w-3 h-3 shrink-0" />
                  Xóa lọc
                </button>
              )}
            </div>

            {/* Right: Compact Rescan Button */}
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setOpenMenu(null);
                setReloadNonce((n) => n + 1);
              }}
              className="btn-tonal inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 shrink-0"
            >
              <RefreshCw
                className={`w-3 h-3 shrink-0 ${loading ? "animate-spin" : ""}`}
              />
              Quét lại
            </button>
          </div>

          {/* Compact 1-Line Scan Telemetry Summary */}
          <div className="text-[11px] ink-secondary flex flex-wrap items-center gap-1.5 min-w-0 leading-tight">
            {loading ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
                <span className="truncate">
                  Đang quét cơ sở dữ liệu cầu thủ để so khớp 16 chỉ số cốt lõi...
                </span>
              </>
            ) : result ? (
              isRamTurbo ? (
                <>
                  <span
                    title={ramTurboTooltip}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold leading-none shrink-0 tabular-nums"
                  >
                    <Zap className="w-3 h-3 shrink-0" />
                    <span>
                      RAM Turbo · {result.scanned.toLocaleString("en-US")} cầu thủ
                      {ramTurboDuration ? ` · ${ramTurboDuration}` : ""}
                    </span>
                  </span>
                  <span className="tabular-nums truncate">
                    <strong className="text-accent">
                      {result.matches.length}
                    </strong>{" "}
                    bản sao phù hợp
                  </span>
                </>
              ) : (
                <span className="tabular-nums truncate">
                  Đã quét{" "}
                  <strong className="ink-primary">
                    {result.scanned.toLocaleString("en-US")}
                  </strong>{" "}
                  cầu thủ
                  {coverageParts.length > 0 && (
                    <span className="ink-muted">
                      {" "}
                      ({coverageParts.join(" · ")})
                    </span>
                  )}{" "}
                  ·{" "}
                  <strong className="text-accent">
                    {result.matches.length}
                  </strong>{" "}
                  bản sao phù hợp
                </span>
              )
            ) : (
              <span className="ink-muted">
                Sẵn sàng quét hồ sơ cầu thủ tương đồng
              </span>
            )}
          </div>
        </div>

        {/* ===============================================================
            SCROLLABLE BODY: LOADING / ERROR / EMPTY / COMPACT MATCH CARDS
           =============================================================== */}
        <div className="relative z-0 flex-1 min-h-0 overflow-y-auto px-4 py-3">
          <div className="space-y-2 min-h-[190px]">
          {loading && (
            <div className="space-y-2" aria-busy="true">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="skeleton rounded-xl h-[88px] w-full"
                />
              ))}
            </div>
          )}

          {!loading && error && (
            <div
              className={`rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                dark
                  ? "bg-rose-500/14 text-rose-200"
                  : "bg-rose-500/12 text-rose-800"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[13px] font-bold">
                    Không thể tìm bản sao lúc này
                  </div>
                  <div className="text-[11.5px] opacity-90 break-words">
                    {error}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="btn-primary inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl text-[12px] whitespace-nowrap cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                Thử lại
              </button>
            </div>
          )}

          {!loading && !error && result && result.matches.length === 0 && (
            <div className="py-8 px-4 flex flex-col items-center text-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
                <ScanSearch className="w-5 h-5" />
              </div>
              <div className="max-w-md space-y-1">
                <div className="text-[13.5px] font-bold ink-primary">
                  Không tìm thấy bản sao phù hợp với bộ lọc hiện tại
                </div>
                <p className="text-[11.5px] ink-secondary leading-relaxed">
                  Đã quét {result.scanned.toLocaleString()} cầu thủ nhưng chưa
                  có ứng viên nào đạt đủ điều kiện độ tuổi, PA và hợp đồng. Hãy
                  nới lỏng bộ lọc để mở rộng phạm vi tìm kiếm.
                </p>
              </div>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="btn-primary inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl text-[12px] whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  Xóa toàn bộ bộ lọc
                </button>
              )}
            </div>
          )}

          {!loading &&
            !error &&
            result &&
            result.matches.map((match) => {
              const simPct = Math.round(match.similarityPct);
              const wageText = formatWeeklyWage(match.wage, currencySymbol);
              const paBadge = formatPotentialBadge(match.pa);
              const isFreeAgent = !match.clubName || !match.clubName.trim();
              const contractDisplay = sanitizeContractDate(match.contractExpiry);

              return (
                <div
                  key={`${match.refKey}-${match.uid}`}
                  className={`rounded-xl p-3 space-y-2 transition ${
                    dark
                      ? "bg-white/[0.04] hover:bg-white/[0.065]"
                      : "bg-black/[0.03] hover:bg-black/[0.055]"
                  }`}
                >
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
                    {/* Compact Similarity % Badge */}
                    <div
                      className={`w-12 h-12 shrink-0 rounded-xl text-center flex flex-col items-center justify-center ${similarityTone(
                        simPct,
                        dark
                      )}`}
                      title={`Độ tương đồng ${simPct}%`}
                    >
                      <span className="text-[15px] font-extrabold leading-none tabular-nums">
                        {simPct}%
                      </span>
                      <span className="text-[8.5px] font-semibold mt-0.5 opacity-80 leading-none">
                        Khớp
                      </span>
                    </div>

                    {/* Tight 2-Line Player Identity & Key Numbers */}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-[13.5px] font-bold ink-primary truncate max-w-full leading-tight">
                          {match.name}
                        </span>
                        {inferIsWomenEntity({
                          name: match.name,
                          kind: "person",
                          isFemale: match.isFemale,
                        }) && (
                          <span
                            title="Cầu thủ nữ (Women's Football)"
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none whitespace-nowrap ${getWomenBadgeClass(
                              dark
                            )}`}
                          >
                            Nữ
                          </span>
                        )}
                        <span className="surface-elevated px-1.5 py-0.5 rounded-full text-[10.5px] font-semibold ink-secondary tabular-nums leading-none">
                          {match.age}t
                        </span>
                        {match.position && (
                          <span className="bg-accent-soft text-accent px-1.5 py-0.5 rounded-full text-[10.5px] font-bold leading-none">
                            {match.position}
                          </span>
                        )}
                        {match.nationality && (
                          <span className="inline-flex items-center gap-1 text-[11px] ink-muted truncate">
                            <Globe className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{match.nationality}</span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] ink-secondary">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold truncate max-w-[190px] ${
                            isFreeAgent
                              ? dark
                                ? "text-emerald-300"
                                : "text-emerald-700"
                              : "ink-primary"
                          }`}
                        >
                          <Building2 className="w-3 h-3 shrink-0 opacity-75" />
                          <span className="truncate">
                            {isFreeAgent ? "Cầu thủ tự do" : match.clubName}
                          </span>
                        </span>

                        <span className="tabular-nums font-bold ink-primary">
                          CA {match.ca}{" "}
                          <span className="ink-muted font-normal">/</span> PA{" "}
                          <span
                            className={
                              paBadge.isDynamic
                                ? dark
                                  ? "text-amber-300"
                                  : "text-amber-700"
                                : dark
                                ? "text-sky-300"
                                : "text-sky-700"
                            }
                          >
                            {paBadge.label}
                          </span>
                        </span>

                        {match.value?.trim() && (
                          <span className="tabular-nums">
                            <strong className="ink-primary">
                              {match.value.trim()}
                            </strong>
                          </span>
                        )}

                        {wageText && (
                          <span className="tabular-nums ink-muted">
                            {wageText}
                          </span>
                        )}

                        {contractDisplay && (
                          <span className="inline-flex items-center gap-1 tabular-nums ink-muted">
                            <Calendar className="w-2.5 h-2.5 shrink-0" />
                            HĐ {contractDisplay}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Right-Aligned Compact Actions */}
                    <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenMatch(match);
                          onClose();
                        }}
                        className="btn-tonal hover:bg-accent-soft! hover:text-accent! flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3 text-accent shrink-0" />
                        Mở Trình sửa
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onCompareMatch(match);
                          onClose();
                        }}
                        title="So sánh A vs B"
                        className="btn-tonal flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer"
                      >
                        <GitCompareArrows className="w-3 h-3 text-accent shrink-0" />
                        So sánh
                      </button>
                    </div>
                  </div>

                  {/* Top Matching Attributes Micro Pills */}
                  {match.topMatchingAttrs &&
                    match.topMatchingAttrs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {match.topMatchingAttrs.map((attr) => {
                          const label = translateAttrKey(attr.key);
                          return (
                            <span
                              key={attr.key}
                              title={`${label}: Nguồn ${attr.sourceVal} vs Bản sao ${attr.targetVal}`}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] tabular-nums ${
                                dark
                                  ? "bg-white/[0.06] ink-secondary"
                                  : "bg-black/[0.055] ink-secondary"
                              }`}
                            >
                              <span className="font-semibold ink-primary">
                                {label}
                              </span>
                              <span className="font-bold text-accent">
                                {attr.sourceVal}
                              </span>
                              <span className="ink-muted text-[9.5px]">vs</span>
                              <span className="font-bold ink-primary">
                                {attr.targetVal}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
