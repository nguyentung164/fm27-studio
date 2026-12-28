import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  Calendar,
  Compass,
  Globe2,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Users,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { ScanItem, ToastMsg, YouthIntakeInfo } from "../types";
import {
  effectivePotential,
  formatIsoDateDisplay,
  formatPotentialBadge,
  isValidIsoDate,
} from "../utils/fieldMeta";
import {
  compareIntakeWindows,
  evaluateIntakeCalendar,
  formatIntakeWindowRange,
  rankNewgenProspects,
  YOUTH_INTAKE_REGIONS,
  type IntakeCalendarSortKey,
  type NewgenProspectTier,
  type YouthIntakeRegion,
  type YouthRatingTier,
} from "../utils/youthIntakeCalendar";
import {
  compareBySortRules,
  usePersistedMultiSort,
  type SortRule,
} from "../utils/tableSort";
import { SortHeaderIndicator } from "./MultiSortBar";
import {
  PersonBulkBar,
  pickMenuTargets,
  usePersonContextMenu,
  useRowSelection,
  type PersonMenuTarget,
} from "./context/PersonContextMenu";

export interface YouthIntakeHubPanelProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  gameDate?: string;
  scannedItems: ScanItem[];
  onOpenRef: (refKey: string, name: string, uid?: number) => void;
  onQuickScanNewgens?: (nation?: string) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => void;
}

type RegionFilter = "all" | YouthIntakeRegion;
type StatusFilter = "all" | "active" | "upcoming";

const BOOST_PA_OPTIONS = [165, 175, 185, 195] as const;
const BOOST_AGE_OPTIONS = [17, 18, 19, 21] as const;
const RADAR_MAX_AGE_OPTIONS = [17, 18, 19, 21] as const;
const RADAR_MIN_PA_OPTIONS = [130, 150, 165, 180] as const;
const MAX_RADAR_DISPLAY_ROWS = 120;

const INTAKE_SORT_KEYS: readonly IntakeCalendarSortKey[] = [
  "nation",
  "region",
  "tier",
  "window",
  "daysAway",
];
const INTAKE_DEFAULT_SORT: readonly SortRule<IntakeCalendarSortKey>[] = [
  { key: "daysAway", dir: "asc" },
];
const INTAKE_ASC_KEYS: readonly IntakeCalendarSortKey[] = [
  "nation",
  "region",
  "window",
  "daysAway",
];

const TIER_LABEL: Readonly<Record<NewgenProspectTier, string>> = {
  generational: "Thế hệ vàng",
  elite: "Siêu triển vọng",
  promising: "Triển vọng",
};

function getGradeBadgeClass(grade: string, dark: boolean): string {
  const trimmed = grade.trim();
  if (/^a/i.test(trimmed)) {
    return dark
      ? "bg-emerald-500/18 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (/^b/i.test(trimmed)) {
    return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (/^c/i.test(trimmed)) {
    return dark
      ? "bg-amber-500/18 text-amber-300"
      : "bg-amber-500/16 text-amber-800";
  }
  return "surface-elevated ink-secondary";
}

function getYouthRatingTierClass(tier: YouthRatingTier, dark: boolean): string {
  if (tier === "S") {
    return dark
      ? "bg-amber-500/18 text-amber-300"
      : "bg-amber-500/16 text-amber-800";
  }
  if (tier === "A") {
    return "bg-accent-soft text-accent";
  }
  return dark
    ? "bg-slate-500/20 text-slate-300"
    : "bg-slate-500/14 text-slate-700";
}

function getProspectTierClass(tier: NewgenProspectTier, dark: boolean): string {
  if (tier === "generational") {
    return dark
      ? "bg-amber-500/20 text-amber-300"
      : "bg-amber-500/16 text-amber-800";
  }
  if (tier === "elite") {
    return "bg-accent-soft text-accent";
  }
  return dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/14 text-sky-700";
}

export const YouthIntakeHubPanel: React.FC<YouthIntakeHubPanelProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  gameDate,
  scannedItems,
  onOpenRef,
  onQuickScanNewgens,
  onToast,
}) => {
  // ---- Section 1: Club Youth Intake & Boost ----
  const [intake, setIntake] = useState<YouthIntakeInfo | null>(null);
  const [intakeLoading, setIntakeLoading] = useState(false);
  const [intakeError, setIntakeError] = useState<string | null>(null);

  const [boostPa, setBoostPa] = useState<number>(185);
  const [boostMaxAge, setBoostMaxAge] = useState<number>(19);
  const [boostEliteMentality, setBoostEliteMentality] = useState<boolean>(true);
  const [boosting, setBoosting] = useState(false);
  const [boostMessage, setBoostMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const intakeSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadYouthIntake = useCallback(async () => {
    if (!connected) return;
    intakeSeqRef.current += 1;
    const seq = intakeSeqRef.current;
    setIntakeLoading(true);
    setIntakeError(null);

    try {
      const res = await bridgeApi.getYouthIntake();
      if (!mountedRef.current || intakeSeqRef.current !== seq) return;
      if (res.ok) {
        setIntake(res);
        setIntakeError(null);
      } else {
        setIntakeError(
          res.error || "Không thể đọc thông tin lứa Youth Intake của CLB."
        );
      }
    } catch (e) {
      if (!mountedRef.current || intakeSeqRef.current !== seq) return;
      setIntakeError(
        e instanceof Error
          ? e.message
          : "Không thể kết nối Bridge để tải dự báo lứa trẻ."
      );
    } finally {
      if (mountedRef.current && intakeSeqRef.current === seq) {
        setIntakeLoading(false);
      }
    }
  }, [connected]);

  useEffect(() => {
    if (!connected) return;
    void loadYouthIntake();
  }, [connected, loadYouthIntake]);

  const handleBoostYouth = useCallback(async () => {
    if (!connected || readOnlyMode || boosting) return;
    setBoosting(true);
    setBoostMessage(null);

    const minDetermination = boostEliteMentality ? 17 : 15;
    const minProfessionalism = boostEliteMentality ? 17 : 15;
    const minConsistency = boostEliteMentality ? 15 : 13;

    try {
      const res = await bridgeApi.boostYouthIntake({
        targetPa: boostPa,
        maxAge: boostMaxAge,
        minDetermination,
        minProfessionalism,
        minConsistency,
      });
      if (!mountedRef.current) return;

      if (res.ok) {
        const boostedCount = res.boostedPlayers ?? res.applied ?? 0;
        const totalCandidates = res.candidates ?? boostedCount;
        const detail = `Đã buff ${boostedCount}/${totalCandidates} cầu thủ ≤${boostMaxAge} tuổi lên PA ≥ ${boostPa} (Det/Pro ≥ ${minDetermination}, Cons ≥ ${minConsistency}).`;
        setBoostMessage({ tone: "success", text: detail });
        onToast?.("Golden Generation hoàn tất!", detail, "success");
        void loadYouthIntake();
      } else {
        const errMsg =
          res.error ||
          res.message ||
          "Không thể buff lứa trẻ — kiểm tra kết nối game hoặc trạng thái CLB.";
        setBoostMessage({ tone: "error", text: errMsg });
        onToast?.("Không thể Buff lứa trẻ", errMsg, "error");
      }
    } catch (e) {
      if (!mountedRef.current) return;
      const errMsg = e instanceof Error ? e.message : String(e);
      setBoostMessage({ tone: "error", text: errMsg });
      onToast?.("Lỗi Buff lứa trẻ", errMsg, "error");
    } finally {
      if (mountedRef.current) {
        setBoosting(false);
      }
    }
  }, [
    connected,
    readOnlyMode,
    boosting,
    boostPa,
    boostMaxAge,
    boostEliteMentality,
    onToast,
    loadYouthIntake,
  ]);

  // ---- Section 2: Global Youth Intake Calendar ----
  const [regionFilter, setRegionFilter] = useState<RegionFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const evaluatedCalendar = useMemo(
    () => evaluateIntakeCalendar(gameDate),
    [gameDate]
  );

  const calendarStats = useMemo(() => {
    let active = 0;
    let upcoming = 0;
    for (const item of evaluatedCalendar) {
      if (item.status === "active") active += 1;
      else if (item.status === "upcoming") upcoming += 1;
    }
    return { active, upcoming, total: evaluatedCalendar.length };
  }, [evaluatedCalendar]);

  const filteredCalendar = useMemo(() => {
    return evaluatedCalendar.filter((item) => {
      if (regionFilter !== "all" && item.region !== regionFilter) {
        return false;
      }
      if (statusFilter === "active" && item.status !== "active") {
        return false;
      }
      if (statusFilter === "upcoming" && item.status !== "upcoming") {
        return false;
      }
      return true;
    });
  }, [evaluatedCalendar, regionFilter, statusFilter]);

  const intakeSort = usePersistedMultiSort<IntakeCalendarSortKey>({
    storageKey: "fm27.youthIntake.calendar.sort",
    validKeys: INTAKE_SORT_KEYS,
    defaultRules: INTAKE_DEFAULT_SORT,
    defaultAscKeys: INTAKE_ASC_KEYS,
  });

  const sortedCalendar = useMemo(
    () =>
      [...filteredCalendar].sort((a, b) =>
        compareBySortRules(a, b, intakeSort.rules, compareIntakeWindows, (x, y) =>
          x.nation.localeCompare(y.nation, "vi")
        )
      ),
    [filteredCalendar, intakeSort.rules]
  );

  const renderIntakeSortTh = (
    key: IntakeCalendarSortKey,
    label: string,
    className = ""
  ) => {
    const idx = intakeSort.getRuleIndex(key);
    const rule = intakeSort.getRule(key);
    return (
      <th
        className={`sticky top-0 z-[1] surface-elevated py-2 px-2 select-none ${className}`}
        aria-sort={
          idx < 0 ? "none" : rule?.dir === "asc" ? "ascending" : "descending"
        }
      >
        <button
          type="button"
          onClick={(e) => intakeSort.onHeaderClick(key, e)}
          title="Nhấn để sắp xếp · Shift+Click để sắp xếp nhiều cột"
          className={`group/sort inline-flex items-center gap-1 cursor-pointer uppercase tracking-wider hover:text-[var(--ink-primary)] transition ${
            idx >= 0 ? "text-accent" : ""
          }`}
        >
          <span>{label}</span>
          <SortHeaderIndicator
            ruleIndex={idx}
            dir={rule?.dir}
            showOrderNumber={intakeSort.rules.length > 1}
          />
        </button>
      </th>
    );
  };

  // ---- Section 3: Scanned Newgen / Wonderkid Radar ----
  const [radarMaxAge, setRadarMaxAge] = useState<number>(21);
  const [radarMinPa, setRadarMinPa] = useState<number>(150);
  const [radarNationQuery, setRadarNationQuery] = useState<string>("");

  const hasFlaggedNewgens = useMemo(
    () =>
      scannedItems.some(
        (item) =>
          item &&
          (item.kind === "player" || item.isPlayer === true) &&
          item.isNewgen === true
      ),
    [scannedItems]
  );

  const rankedProspects = useMemo(
    () =>
      rankNewgenProspects(scannedItems, {
        maxAge: radarMaxAge,
        minPa: radarMinPa,
        nationQuery: radarNationQuery.trim() || undefined,
      }),
    [scannedItems, radarMaxAge, radarMinPa, radarNationQuery]
  );

  const visibleProspects = useMemo(
    () => rankedProspects.slice(0, MAX_RADAR_DISPLAY_ROWS),
    [rankedProspects]
  );

  // Right-click menu + multi-select (Shortlist / Scout / Transfer…)
  const personMenu = usePersonContextMenu();
  const radarSel = useRowSelection();
  const toRadarTarget = useCallback(
    (p: { refKey: string; name: string; uid?: number; clubName?: string }): PersonMenuTarget => ({
      refKey: p.refKey,
      name: p.name,
      uid: p.uid,
      clubName: p.clubName,
      kind: "player",
    }),
    []
  );
  const selectedRadarTargets = useMemo(
    () =>
      rankedProspects
        .filter((p) => radarSel.selected.has(p.refKey))
        .map(toRadarTarget),
    [rankedProspects, radarSel.selected, toRadarTarget]
  );
  const allRadarChecked =
    visibleProspects.length > 0 &&
    visibleProspects.every((p) => radarSel.selected.has(p.refKey));
  const someRadarChecked = visibleProspects.some((p) =>
    radarSel.selected.has(p.refKey)
  );

  const formattedGameDate = useMemo(() => {
    if (!gameDate) return "";
    return isValidIsoDate(gameDate) ? formatIsoDateDisplay(gameDate) : gameDate;
  }, [gameDate]);

  return (
    <div className="space-y-4 min-w-0">
      {/* =================================================================== */}
      {/* Section 1: Lứa Youth Intake CLB của bạn                             */}
      {/* =================================================================== */}
      <section className="surface-card rounded-2xl p-4 space-y-3.5 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="text-[14px] font-bold ink-primary tracking-tight">
                  Lứa Youth Intake CLB của bạn
                </h2>
                {intake?.clubName && (
                  <span className="px-2 py-0.5 rounded-full surface-elevated text-[10.5px] font-semibold ink-primary truncate max-w-[220px]">
                    {intake.clubName}
                  </span>
                )}
                {intake?.grade && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${getGradeBadgeClass(
                      intake.grade,
                      dark
                    )}`}
                  >
                    Hạng {intake.grade}
                  </span>
                )}
                {intake?.setupCategory && (
                  <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-semibold ink-secondary">
                    {intake.setupCategory}
                  </span>
                )}
                {intake?.status && (
                  <span className="px-2 py-0.5 rounded-full surface-well text-[10px] font-semibold ink-muted">
                    {intake.status}
                  </span>
                )}
              </div>
              <p className="text-[11.5px] ink-muted mt-0.5">
                Dự báo chất lượng học viện, số ứng viên thử việc sắp ra lò và
                công cụ buff Thế Hệ Vàng trực tiếp trong game.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!connected || intakeLoading}
            onClick={() => void loadYouthIntake()}
            className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                intakeLoading ? "animate-spin text-accent" : ""
              }`}
            />
            <span>{intakeLoading ? "Đang tải..." : "Làm mới"}</span>
          </button>
        </div>

        {/* Intake metrics & preview */}
        {!connected ? (
          <div className="surface-well rounded-xl px-3.5 py-3 text-[12px] ink-muted flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              Kết nối với FM27 Bridge để xem dự báo Youth Intake của CLB hiện
              tại và sử dụng tính năng Buff lứa trẻ.
            </span>
          </div>
        ) : intakeLoading && !intake ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="h-14 rounded-xl skeleton" />
            <div className="h-14 rounded-xl skeleton" />
            <div className="h-14 rounded-xl skeleton" />
            <div className="h-14 rounded-xl skeleton" />
          </div>
        ) : intakeError && !intake ? (
          <div className="surface-well rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span
              className={`text-[12px] font-medium ${
                dark ? "text-rose-400" : "text-rose-600"
              }`}
            >
              {intakeError}
            </span>
            <button
              type="button"
              disabled={!connected || intakeLoading}
              onClick={() => void loadYouthIntake()}
              className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
            >
              Thử lại
            </button>
          </div>
        ) : intake ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                  Đếm ngược ra lò
                </div>
                <div className="text-[15px] font-bold tabular-nums text-accent mt-0.5">
                  {intake.daysUntilIntake >= 0
                    ? `${intake.daysUntilIntake} ngày`
                    : "Chưa rõ"}
                </div>
              </div>

              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                  Ngày đón lứa trẻ
                </div>
                <div className="text-[14px] font-bold tabular-nums ink-primary mt-0.5 truncate">
                  {intake.intakeDate
                    ? isValidIsoDate(intake.intakeDate)
                      ? formatIsoDateDisplay(intake.intakeDate)
                      : intake.intakeDate
                    : "—"}
                </div>
              </div>

              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                  Ứng viên thử việc
                </div>
                <div className="text-[15px] font-bold tabular-nums ink-primary mt-0.5 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 ink-muted" />
                  <span>{intake.candidatesCount} cầu thủ</span>
                </div>
              </div>

              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                  Học viện / Đánh giá
                </div>
                <div className="text-[14px] font-bold tabular-nums ink-primary mt-0.5 truncate">
                  {intake.setupCategory || intake.grade || "—"}
                  {intake.rating > 0 ? ` · ${intake.rating}` : ""}
                </div>
              </div>
            </div>

            {(intake.previewTitle ||
              intake.previewDescription ||
              intake.feedback) && (
              <div className="surface-well rounded-xl p-3 space-y-1">
                {intake.previewTitle && (
                  <div className="text-[12.5px] font-bold ink-primary">
                    {intake.previewTitle}
                  </div>
                )}
                {intake.previewDescription && (
                  <p className="text-[12px] ink-secondary leading-relaxed">
                    {intake.previewDescription}
                  </p>
                )}
                {intake.feedback && (
                  <p className="text-[11.5px] text-accent font-medium">
                    &ldquo;{intake.feedback}&rdquo;
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="surface-well rounded-xl px-3.5 py-2.5 text-[12px] ink-muted">
            Chưa có dữ liệu dự báo Youth Intake cho CLB hiện tại. Nhấn &ldquo;Làm
            mới&rdquo; để đồng bộ lại từ FM27.
          </div>
        )}

        {/* Inline Boost Youth Intake Controls */}
        <div className="surface-elevated rounded-xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Zap className="w-4 h-4 text-accent shrink-0" />
              <div className="min-w-0">
                <div className="text-[12.5px] font-bold ink-primary">
                  Buff lứa Youth Intake (Thế Hệ Vàng)
                </div>
                <div className="text-[11px] ink-muted">
                  Nâng PA mục tiêu, Quyết tâm &amp; Chuyên nghiệp cho toàn bộ cầu
                  thủ trẻ trong CLB.
                </div>
              </div>
            </div>

            {readOnlyMode && (
              <span
                className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold ${
                  dark
                    ? "bg-amber-500/18 text-amber-300"
                    : "bg-amber-500/16 text-amber-800"
                }`}
              >
                Chế độ Chỉ Đọc đang khóa ghi
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Target PA selector */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold ink-secondary">
                PA mục tiêu:
              </span>
              <div className="inline-flex items-center gap-1">
                {BOOST_PA_OPTIONS.map((pa) => (
                  <button
                    key={pa}
                    type="button"
                    disabled={boosting}
                    onClick={() => setBoostPa(pa)}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer transition-colors disabled:opacity-45 ${
                      boostPa === pa
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    ≥ {pa}
                  </button>
                ))}
              </div>
            </div>

            {/* Max Age selector */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold ink-secondary">
                Tuổi tối đa:
              </span>
              <div className="inline-flex items-center gap-1">
                {BOOST_AGE_OPTIONS.map((age) => (
                  <button
                    key={age}
                    type="button"
                    disabled={boosting}
                    onClick={() => setBoostMaxAge(age)}
                    className={`h-7 px-2 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer transition-colors disabled:opacity-45 ${
                      boostMaxAge === age
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    ≤ {age}t
                  </button>
                ))}
              </div>
            </div>

            {/* Mentality preset toggle */}
            <button
              type="button"
              disabled={boosting}
              onClick={() => setBoostEliteMentality((v) => !v)}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-45 ${
                boostEliteMentality
                  ? "bg-accent-soft text-accent"
                  : "surface-well ink-secondary"
              }`}
              title="Bật để nâng Determination ≥ 17, Professionalism ≥ 17, Consistency ≥ 15"
            >
              {boostEliteMentality
                ? "Tâm lý đỉnh cao (17/17/15)"
                : "Tâm lý tiêu chuẩn (15/15/13)"}
            </button>

            <div className="flex-1" />

            <button
              type="button"
              disabled={!connected || readOnlyMode || boosting}
              onClick={() => void handleBoostYouth()}
              title={
                readOnlyMode
                  ? "Chế độ Chỉ Đọc đang bật — tắt Chỉ Đọc để buff lứa trẻ"
                  : !connected
                  ? "Chưa kết nối FM27 Bridge"
                  : `Buff tất cả cầu thủ ≤ ${boostMaxAge} tuổi lên PA ≥ ${boostPa}`
              }
              className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl text-[12px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
            >
              {boosting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {boosting ? "Đang buff lứa trẻ..." : "Buff Youth Intake"}
              </span>
            </button>
          </div>

          {boostMessage && (
            <div
              className={`surface-well rounded-lg px-3 py-2 text-[11.5px] font-medium ${
                boostMessage.tone === "success"
                  ? "text-accent"
                  : dark
                  ? "text-rose-400"
                  : "text-rose-600"
              }`}
            >
              {boostMessage.text}
            </div>
          )}
        </div>
      </section>

      {/* =================================================================== */}
      {/* Section 2: Lịch Youth Intake Toàn Cầu                               */}
      {/* =================================================================== */}
      <section className="surface-card rounded-2xl p-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Globe2 className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[14px] font-bold ink-primary tracking-tight">
                  Lịch Youth Intake Toàn Cầu
                </h2>
                {formattedGameDate && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full surface-elevated text-[10.5px] font-semibold tabular-nums ink-secondary">
                    <Calendar className="w-3 h-3 text-accent" />
                    <span>Ngày game: {formattedGameDate}</span>
                  </span>
                )}
              </div>
              <p className="text-[11.5px] ink-muted mt-0.5">
                {calendarStats.active} quốc gia đang ra lò ·{" "}
                {calendarStats.upcoming} quốc gia sắp tới trong 45 ngày · Tổng{" "}
                {calendarStats.total} nền bóng đá trọng điểm.
              </p>
            </div>
          </div>

          {/* Status Filter Chips */}
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                {
                  id: "active",
                  label: `Đang ra lò (${calendarStats.active})`,
                },
                {
                  id: "upcoming",
                  label: `Sắp tới ≤45 ngày (${calendarStats.upcoming})`,
                },
                { id: "all", label: `Tất cả (${calendarStats.total})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                  statusFilter === opt.id
                    ? "bg-accent-soft text-accent"
                    : "surface-elevated ink-secondary hover:ink-primary"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Region Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", ...YOUTH_INTAKE_REGIONS] as const).map((region) => {
            const label = region === "all" ? "Tất cả khu vực" : region;
            const active = regionFilter === region;
            return (
              <button
                key={region}
                type="button"
                onClick={() => setRegionFilter(region)}
                className={`h-7 px-2.5 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                  active
                    ? "bg-accent-soft text-accent"
                    : "surface-well ink-secondary hover:ink-primary"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Nation Intake Table (sortable) */}
        {filteredCalendar.length === 0 ? (
          <div className="surface-well rounded-xl px-4 py-6 text-center space-y-2">
            <div className="text-[12.5px] font-semibold ink-secondary">
              Không có quốc gia nào khớp bộ lọc hiện tại.
            </div>
            <button
              type="button"
              onClick={() => {
                setRegionFilter("all");
                setStatusFilter("all");
              }}
              className="btn-tonal h-7 px-3 rounded-lg text-[11px] font-semibold cursor-pointer"
            >
              Xem toàn bộ {calendarStats.total} quốc gia
            </button>
          </div>
        ) : (
          <div className="surface-well rounded-xl overflow-hidden">
            <div className="overflow-auto max-h-[560px]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="text-[10.5px] font-bold ink-muted">
                    {renderIntakeSortTh("nation", "Quốc gia", "pl-3")}
                    {renderIntakeSortTh("region", "Khu vực")}
                    {renderIntakeSortTh("tier", "Hạng", "w-20")}
                    {renderIntakeSortTh("window", "Thời gian", "w-32")}
                    {renderIntakeSortTh("daysAway", "Còn lại", "w-32")}
                    <th className="sticky top-0 z-[1] surface-elevated py-2 pl-2 pr-3 text-right uppercase tracking-wider w-40">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedCalendar.map((item) => {
                    const isActive = item.status === "active";
                    const isUpcoming = item.status === "upcoming";
                    return (
                      <tr
                        key={`${item.englishName}_${item.startMonth}_${item.startDay}`}
                        className={`row-zebra text-[12px] ${
                          isActive ? "bg-accent-soft" : ""
                        }`}
                      >
                        <td className="py-1.5 pl-3 pr-2 min-w-0">
                          <div className="font-bold ink-primary truncate">
                            {item.nation}
                          </div>
                          {item.englishName !== item.nation && (
                            <div className="text-[10.5px] ink-muted truncate">
                              {item.englishName}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 px-2 ink-secondary whitespace-nowrap">
                          {item.region}
                        </td>
                        <td className="py-1.5 px-2">
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold whitespace-nowrap ${getYouthRatingTierClass(
                              item.youthRatingTier,
                              dark
                            )}`}
                            title={`Đánh giá chất lượng lò đào tạo quốc gia hạng ${item.youthRatingTier}`}
                          >
                            Hạng {item.youthRatingTier}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 font-semibold tabular-nums ink-secondary whitespace-nowrap">
                          {formatIntakeWindowRange(item)}
                        </td>
                        <td className="py-1.5 px-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums whitespace-nowrap ${
                              isActive
                                ? "bg-accent-soft text-accent"
                                : isUpcoming
                                ? dark
                                  ? "bg-amber-500/18 text-amber-300"
                                  : "bg-amber-500/16 text-amber-800"
                                : "surface-elevated ink-muted"
                            }`}
                          >
                            {isActive
                              ? "Đang ra lò"
                              : `Còn ${item.daysAway} ngày`}
                          </span>
                        </td>
                        <td className="py-1.5 pl-2 pr-3 text-right">
                          <button
                            type="button"
                            disabled={!onQuickScanNewgens || !connected}
                            onClick={() =>
                              onQuickScanNewgens?.(item.englishName)
                            }
                            title={
                              !connected
                                ? "Kết nối FM27 để quét Newgen"
                                : `Quét nhanh Newgen tại ${item.nation} (${item.englishName})`
                            }
                            className="btn-tonal inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            <Search className="w-3 h-3 text-accent" />
                            <span>Quét Newgen</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* =================================================================== */}
      {/* Section 3: Radar Newgen / Wonderkid đã quét                         */}
      {/* =================================================================== */}
      <section className="surface-card rounded-2xl p-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Compass className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[14px] font-bold ink-primary tracking-tight">
                  Radar Newgen / Wonderkid đã quét
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-bold tabular-nums">
                  {rankedProspects.length} triển vọng
                </span>
                <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-semibold ink-muted">
                  {hasFlaggedNewgens
                    ? "Chuẩn cờ Newgen"
                    : "Chế độ Wonderkid trẻ"}
                </span>
              </div>
              <p className="text-[11.5px] ink-muted mt-0.5">
                Xếp hạng theo PA thực tế và biên độ phát triển (+headroom). Nhấp
                vào cầu thủ để mở nhanh trong trình chỉnh sửa.
              </p>
            </div>
          </div>

          {onQuickScanNewgens && (
            <button
              type="button"
              disabled={!connected}
              onClick={() => onQuickScanNewgens(undefined)}
              className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-accent" />
              <span>Quét Newgen toàn cầu</span>
            </button>
          )}
        </div>

        {/* Radar Inline Filter Controls */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Max Age chips */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold ink-secondary">
              Tuổi tối đa:
            </span>
            <div className="inline-flex items-center gap-1">
              {RADAR_MAX_AGE_OPTIONS.map((age) => (
                <button
                  key={age}
                  type="button"
                  onClick={() => setRadarMaxAge(age)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer transition-colors ${
                    radarMaxAge === age
                      ? "bg-accent-soft text-accent"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  ≤ {age}
                </button>
              ))}
            </div>
          </div>

          {/* Min PA chips */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold ink-secondary">
              PA tối thiểu:
            </span>
            <div className="inline-flex items-center gap-1">
              {RADAR_MIN_PA_OPTIONS.map((pa) => (
                <button
                  key={pa}
                  type="button"
                  onClick={() => setRadarMinPa(pa)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer transition-colors ${
                    radarMinPa === pa
                      ? "bg-accent-soft text-accent"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  ≥ {pa}
                </button>
              ))}
            </div>
          </div>

          {/* Nation search */}
          <div className="surface-well rounded-lg h-7 px-2.5 inline-flex items-center gap-1.5 min-w-[175px] flex-1 max-w-[260px]">
            <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
            <input
              type="text"
              value={radarNationQuery}
              onChange={(e) => setRadarNationQuery(e.target.value)}
              placeholder="Lọc quốc tịch (VD: Brazil, Anh...)"
              className="w-full bg-transparent text-[11.5px] ink-primary placeholder:ink-muted focus:outline-none"
            />
            {radarNationQuery && (
              <button
                type="button"
                onClick={() => setRadarNationQuery("")}
                className="ink-muted hover:ink-primary cursor-pointer"
                aria-label="Xóa lọc quốc tịch"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Prospects Table */}
        {visibleProspects.length === 0 ? (
          <div className="surface-well rounded-xl px-4 py-7 text-center space-y-2">
            <Award className="w-6 h-6 ink-muted mx-auto opacity-70" />
            <div className="text-[12.5px] font-semibold ink-secondary">
              {scannedItems.length === 0
                ? "Chưa có dữ liệu cầu thủ đã quét."
                : `Không tìm thấy triển vọng ≤${radarMaxAge} tuổi có PA ≥ ${radarMinPa}${
                    radarNationQuery.trim()
                      ? ` thuộc "${radarNationQuery.trim()}"`
                      : ""
                  }.`}
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              {scannedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setRadarMaxAge(21);
                    setRadarMinPa(130);
                    setRadarNationQuery("");
                  }}
                  className="btn-tonal h-7 px-3 rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  Nới rộng bộ lọc (≤21t, PA ≥130)
                </button>
              )}
              {onQuickScanNewgens && connected && (
                <button
                  type="button"
                  onClick={() =>
                    onQuickScanNewgens(radarNationQuery.trim() || undefined)
                  }
                  className="btn-primary h-7 px-3 rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  Quét Newgen ngay
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="surface-well rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="surface-elevated text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                    <th className="py-2 pl-3 pr-1 w-7">
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả triển vọng đang hiển thị"
                        className="accent-[var(--accent)] cursor-pointer align-middle"
                        checked={allRadarChecked}
                        ref={(el) => {
                          if (el) el.indeterminate = someRadarChecked && !allRadarChecked;
                        }}
                        onChange={(e) =>
                          radarSel.setAll(
                            visibleProspects.map((p) => p.refKey),
                            e.target.checked
                          )
                        }
                      />
                    </th>
                    <th className="py-2 pl-1 pr-2">Tên</th>
                    <th className="py-2 px-2 text-center w-14">Tuổi</th>
                    <th className="py-2 px-2">Vị trí</th>
                    <th className="py-2 px-2">Quốc tịch</th>
                    <th className="py-2 px-2">CLB</th>
                    <th className="py-2 px-2 text-right">
                      CA / PA (+headroom)
                    </th>
                    <th className="py-2 pl-2 pr-3 text-right">
                      Hạng triển vọng
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleProspects.map((p) => {
                    const ca = p.ca ?? 0;
                    const rawPa = p.pa ?? 0;
                    const effPa = effectivePotential(rawPa);
                    const paBadge = formatPotentialBadge(rawPa);

                    const checked = radarSel.selected.has(p.refKey);
                    const starred = personMenu.isShortlisted(p);
                    return (
                      <tr
                        key={`${p.refKey}_${p.uid}`}
                        onClick={() => onOpenRef(p.refKey, p.name, p.uid)}
                        onContextMenu={(e) =>
                          personMenu.open(
                            e,
                            pickMenuTargets(toRadarTarget(p), selectedRadarTargets),
                            { hideOpen: false }
                          )
                        }
                        className={`row-zebra row-interactive cursor-pointer text-[12px] ${
                          checked ? "bg-accent-soft" : ""
                        }`}
                      >
                        <td
                          className="py-2 pl-3 pr-1 w-7"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Chọn ${p.name}`}
                            className="accent-[var(--accent)] cursor-pointer align-middle"
                            checked={checked}
                            onChange={() => radarSel.toggle(p.refKey)}
                          />
                        </td>
                        <td className="py-2 pl-1 pr-2 font-semibold ink-primary max-w-[220px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="truncate">{p.name}</span>
                            {p.isNewgen && (
                              <span className="px-1.5 py-0.5 rounded bg-accent-soft text-accent text-[9.5px] font-bold shrink-0">
                                NG
                              </span>
                            )}
                            {starred && (
                              <Star
                                className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0"
                                aria-label="Đã có trong Shortlist đang dùng"
                              />
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-center tabular-nums font-semibold ink-secondary">
                          {p.age ?? "—"}
                        </td>
                        <td className="py-2 px-2 ink-secondary truncate max-w-[110px]">
                          {p.position || "—"}
                        </td>
                        <td className="py-2 px-2 ink-secondary truncate max-w-[130px]">
                          {p.nationality || "—"}
                        </td>
                        <td className="py-2 px-2 ink-muted truncate max-w-[160px]">
                          {p.clubName || "Tự do"}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                          <span className="font-semibold ink-secondary">
                            {ca}
                          </span>
                          <span className="ink-muted mx-1">/</span>
                          <span
                            className="font-bold ink-primary"
                            title={
                              paBadge.isDynamic
                                ? `PA động ${paBadge.label} (ước tính ${effPa})`
                                : `PA cố định ${rawPa}`
                            }
                          >
                            {paBadge.isDynamic ? `${effPa}*` : effPa}
                          </span>
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-accent-soft text-accent text-[10.5px] font-bold">
                            +{p.headroom}
                          </span>
                        </td>
                        <td className="py-2 pl-2 pr-3 text-right whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold ${getProspectTierClass(
                              p.tier,
                              dark
                            )}`}
                          >
                            {TIER_LABEL[p.tier]}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rankedProspects.length > MAX_RADAR_DISPLAY_ROWS && (
              <div className="px-3 py-2 text-[11px] ink-muted text-center surface-elevated">
                Đang hiển thị top {MAX_RADAR_DISPLAY_ROWS} /{" "}
                {rankedProspects.length} triển vọng. Dùng bộ lọc PA hoặc quốc
                tịch để thu hẹp.
              </div>
            )}
          </div>
        )}
        <PersonBulkBar
          targets={selectedRadarTargets}
          onClear={radarSel.clear}
          disabled={!connected || readOnlyMode}
        />
      </section>
    </div>
  );
};

export default YouthIntakeHubPanel;
