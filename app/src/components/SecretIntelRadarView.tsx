import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Award,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Compass,
  Crown,
  Flame,
  Gauge,
  Globe,
  Info,
  Loader2,
  Lock,
  MapPin,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  Thermometer,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  Wind,
  XCircle,
  Zap,
} from "lucide-react";
import { AppSelect, type AppSelectOption } from "./ui/AppSelect";
import { ClubCrest, GameAvatar } from "./GameAvatar";
import { usePersonContextMenu } from "./context/PersonContextMenu";
import { formatMoney } from "../utils/text";
import {
  classifySugarDaddyTier,
  computeAttributeGapVerdicts,
  filterSugarDaddyClubs,
  formatWeatherSummaryVi,
  normalizeOddsPercentages,
  parseWorkPermitVerdict,
  rankLoanRecallUrgency,
  type AttributeGapSeverity,
  type ClubGenderFilter,
  type ClubSortDirection,
  type FixtureConditionsResponse,
  type LoanAlertSeverity,
  type SecretIntelActionOp,
  type SecretIntelActionResponse,
  type SecretIntelClubItem,
  type SecretIntelRadarResponse,
  type SugarDaddyFilterMode,
  type SugarDaddySortKey,
  type WorkPermitIntelResponse,
} from "../utils/secretIntel";

// ---------------------------------------------------------------------------
// Public Component Prop Interfaces (Decoupled from api.ts)
// ---------------------------------------------------------------------------

export interface SecretIntelPlayerCandidate {
  refKey: string;
  uid?: number;
  name: string;
  position?: string;
  club?: string;
  age?: number;
  ca?: number;
  pa?: number;
  nationality?: string;
}

export interface FixtureConditionsCardProps {
  dark: boolean;
  connected?: boolean;
  conditions?: FixtureConditionsResponse | null;
  loading?: boolean;
  compact?: boolean;
  onRefresh?: () => void;
  onFetchConditions?: () => Promise<FixtureConditionsResponse | null>;
}

export interface SecretIntelRadarViewProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  currencySymbol?: string;
  squad?: ReadonlyArray<SecretIntelPlayerCandidate>;
  onFetchRadar: (limit?: number) => Promise<SecretIntelRadarResponse | null>;
  onFetchWorkPermit: (refKey: string) => Promise<WorkPermitIntelResponse | null>;
  onFetchFixtureConditions: () => Promise<FixtureConditionsResponse | null>;
  onRunAction: (
    op: SecretIntelActionOp,
    refKey?: string
  ) => Promise<SecretIntelActionResponse | null>;
  onSearchPlayers?: (query: string) => Promise<SecretIntelPlayerCandidate[]>;
  onOpenEntity?: (
    refKey: string,
    name: string,
    kind?: "person" | "club"
  ) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
}

type RadarSubTab = "sugar" | "loans" | "workpermit" | "gaps";
type ClubRadarSection = "sugar" | "crisis" | "richest";
type LoanSeverityFilter = "all" | LoanAlertSeverity | "recallable";

// ---------------------------------------------------------------------------
// Zero-Border Tonal Pill Helpers (Dark & Light Safe)
// ---------------------------------------------------------------------------

function tonePillClass(
  tone: "emerald" | "amber" | "rose" | "sky" | "neutral",
  dark: boolean
): string {
  switch (tone) {
    case "emerald":
      return dark
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700";
    case "amber":
      return dark
        ? "bg-amber-500/20 text-amber-300"
        : "bg-amber-500/15 text-amber-800";
    case "rose":
      return dark
        ? "bg-rose-500/20 text-rose-300"
        : "bg-rose-500/14 text-rose-700";
    case "sky":
      return dark
        ? "bg-sky-500/20 text-sky-300"
        : "bg-sky-500/14 text-sky-700";
    case "neutral":
    default:
      return dark
        ? "bg-white/[0.08] text-slate-300"
        : "bg-slate-900/[0.06] text-slate-600";
  }
}

function loanSeverityBadge(
  severity: LoanAlertSeverity,
  dark: boolean
): { label: string; cls: string } {
  switch (severity) {
    case "critical":
      return {
        label: "Nên gọi về sớm",
        cls: tonePillClass("rose", dark),
      };
    case "warning":
      return {
        label: "Cần theo dõi",
        cls: tonePillClass("amber", dark),
      };
    case "ok":
    default:
      return {
        label: "Ổn định",
        cls: tonePillClass("emerald", dark),
      };
  }
}

function gapSeverityStyle(
  severity: AttributeGapSeverity,
  dark: boolean
): { label: string; badgeCls: string; barCls: string; valueCls: string } {
  switch (severity) {
    case "critical":
      return {
        label: "Lỗ hổng lớn",
        badgeCls: tonePillClass("rose", dark),
        barCls: "bg-rose-500",
        valueCls: dark ? "text-rose-300" : "text-rose-700",
      };
    case "warning":
      return {
        label: "Dưới chuẩn",
        badgeCls: tonePillClass("amber", dark),
        barCls: "bg-amber-500",
        valueCls: dark ? "text-amber-300" : "text-amber-700",
      };
    case "strength":
      return {
        label: "Vượt chuẩn Elite",
        badgeCls: tonePillClass("emerald", dark),
        barCls: "bg-emerald-500",
        valueCls: dark ? "text-emerald-300" : "text-emerald-700",
      };
    case "ok":
    default:
      return {
        label: "Đạt chuẩn",
        badgeCls: tonePillClass("sky", dark),
        barCls: "bg-sky-500",
        valueCls: dark ? "text-sky-300" : "text-sky-700",
      };
  }
}

function renderWeatherIcon(
  severity: "calm" | "caution" | "harsh",
  precipLabel: string
): React.ReactNode {
  const low = precipLabel.toLowerCase();
  if (low.includes("tuyết") || low.includes("snow")) {
    return <CloudSnow className="w-4 h-4 text-sky-400" />;
  }
  if (low.includes("mưa lớn") || low.includes("bão") || severity === "harsh") {
    return <CloudLightning className="w-4 h-4 text-rose-400" />;
  }
  if (low.includes("mưa") || low.includes("rain")) {
    return <CloudRain className="w-4 h-4 text-sky-400" />;
  }
  if (severity === "caution") {
    return <Cloud className="w-4 h-4 text-amber-400" />;
  }
  return <Sun className="w-4 h-4 text-amber-400" />;
}

function formatRamErrorVi(raw?: string): string {
  const code = (raw ?? "").trim().toLowerCase();
  if (!code) {
    return "Thử nới lỏng bộ lọc hoặc nhấn Quét Radar để làm mới.";
  }
  if (code.includes("not_ready") || code.includes("not_initialized") || code.includes("initializing")) {
    return "Động cơ đọc RAM FM27 đang khởi tạo — hãy đợi vài giây rồi nhấn Quét Radar.";
  }
  if (code.includes("no_save") || code.includes("not_loaded") || code.includes("no_game")) {
    return "Chưa có file save đang mở trong FM27.";
  }
  if (code.includes("timeout")) {
    return "Hết thời gian chờ khi quét CLB từ RAM — vui lòng thử lại.";
  }
  if (code.includes("disabled") || code.includes("unsupported")) {
    return "Tính năng đọc RAM đang tắt hoặc chưa hỗ trợ phiên bản FM27 này.";
  }
  if (/^[a-z0-9_:-]+$/.test(code)) {
    return "Động cơ đọc RAM chưa sẵn sàng — hãy nhấn Quét Radar lại sau vài giây.";
  }
  return raw!.trim();
}

function formatWpCost(raw?: string): string {
  const s = (raw ?? "").trim();
  if (!s || s === "0") return "—";
  return s;
}

// ---------------------------------------------------------------------------
// Export 1: Reusable Pre-Match FixtureConditionsCard
// ---------------------------------------------------------------------------

export const FixtureConditionsCard: React.FC<FixtureConditionsCardProps> = ({
  dark,
  connected = true,
  conditions: controlledConditions,
  loading: controlledLoading,
  compact = false,
  onRefresh,
  onFetchConditions,
}) => {
  const [internalData, setInternalData] =
    useState<FixtureConditionsResponse | null>(null);
  const [internalLoading, setInternalLoading] = useState(false);

  const mountedRef = useRef(true);
  const onFetchConditionsRef = useRef(onFetchConditions);
  onFetchConditionsRef.current = onFetchConditions;
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const hasFetcher = Boolean(onFetchConditions);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isControlled = controlledConditions !== undefined;
  const data = isControlled ? controlledConditions : internalData;
  const isLoading =
    controlledLoading !== undefined ? controlledLoading : internalLoading;

  const loadSelf = useCallback(async () => {
    const fn = onFetchConditionsRef.current;
    if (!fn || !connected) return;
    setInternalLoading(true);
    try {
      const res = await fn();
      if (mountedRef.current) setInternalData(res);
    } catch (err) {
      if (mountedRef.current) {
        setInternalData({
          ok: false,
          hasFixture: false,
          error:
            err instanceof Error
              ? err.message
              : "Không thể tải điều kiện trận đấu từ FM27.",
        });
      }
    } finally {
      if (mountedRef.current) setInternalLoading(false);
    }
  }, [connected]);

  useEffect(() => {
    if (!isControlled && hasFetcher && connected) {
      void loadSelf();
    }
  }, [isControlled, hasFetcher, connected, loadSelf]);

  const handleRefreshClick = () => {
    if (onRefreshRef.current) onRefreshRef.current();
    else void loadSelf();
  };

  const weatherSummary = useMemo(
    () => formatWeatherSummaryVi(data?.weather),
    [data?.weather]
  );
  const odds = useMemo(
    () => normalizeOddsPercentages(data?.odds),
    [data?.odds]
  );

  const weatherTone: "emerald" | "amber" | "rose" =
    weatherSummary.severity === "harsh"
      ? "rose"
      : weatherSummary.severity === "caution"
      ? "amber"
      : "emerald";

  if (isLoading && !data) {
    return (
      <div className="surface-card rounded-2xl p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 ink-secondary text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-accent" />
          <span>Đang đọc điều kiện trận đấu kế tiếp (Odds 1X2, Thời tiết, Trọng tài)...</span>
        </div>
      </div>
    );
  }

  if (!data || !data.ok || !data.hasFixture) {
    return (
      <div className="surface-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl surface-well flex items-center justify-center ink-muted">
            <Compass className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-semibold ink-primary">
              Bản tin Điều kiện Trận đấu Kế tiếp
            </div>
            <div className="text-xs ink-muted">
              {!connected
                ? "Kết nối FM27 Bridge để xem tỷ lệ 1X2, thời tiết và trọng tài trận sắp tới."
                : data?.error || "Hiện chưa có lịch thi đấu kế tiếp cho đội đang dẫn dắt."}
            </div>
          </div>
        </div>
        {(onRefresh || onFetchConditions) && connected && (
          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={isLoading}
            className="btn-tonal px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Tải lại
          </button>
        )}
      </div>
    );
  }

  const matchTitle =
    data.fixtureName ||
    [data.homeTeamName, data.awayTeamName].filter(Boolean).join(" vs ") ||
    "Trận đấu kế tiếp";

  return (
    <div
      className={`surface-card rounded-2xl ${
        compact ? "p-4 space-y-3" : "p-5 space-y-4"
      } animate-enter`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center -space-x-1.5 shrink-0">
            {data.homeTeamName && (
              <ClubCrest
                uid={data.homeTeamUid}
                name={data.homeTeamName}
                size={compact ? "sm" : "md"}
                dark={dark}
              />
            )}
            {data.awayTeamName && (
              <ClubCrest
                uid={data.awayTeamUid}
                name={data.awayTeamName}
                size={compact ? "sm" : "md"}
                dark={dark}
              />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                Pre-Match Briefing
              </span>
              {data.competitionName && (
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-lg ${tonePillClass(
                    "neutral",
                    dark
                  )}`}
                >
                  {data.competitionName}
                </span>
              )}
              {data.importanceReason && (
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg ${tonePillClass(
                    "amber",
                    dark
                  )}`}
                >
                  {data.importanceReason}
                </span>
              )}
            </div>
            <h3
              className={`${
                compact ? "text-sm" : "text-base"
              } font-bold ink-primary truncate mt-0.5`}
            >
              {matchTitle}
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ink-secondary mt-0.5">
              {(data.fixtureDate || data.fixtureDateRaw) && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <CalendarClock className="w-3.5 h-3.5 ink-muted" />
                  {data.fixtureDate || data.fixtureDateRaw}
                  {data.kickoffTime ? ` · ${data.kickoffTime}` : ""}
                </span>
              )}
              {data.daysText && (
                <span className="text-accent font-medium">{data.daysText}</span>
              )}
            </div>
          </div>
        </div>

        {(onRefresh || onFetchConditions) && (
          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={isLoading}
            className="btn-ghost px-2.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
            title="Làm mới điều kiện trận đấu"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            {!compact && "Làm mới"}
          </button>
        )}
      </div>

      {/* Odds 1X2 Bar */}
      <div className="surface-well rounded-xl p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold ink-primary inline-flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-accent" />
            Dự đoán Tỷ lệ 1X2 (Pre-Match Odds)
          </span>
          {data.odds?.fansVoted && (
            <span className="text-[11px] ink-muted">{data.odds.fansVoted}</span>
          )}
        </div>

        {odds.hasOdds ? (
          <>
            <div className="h-2.5 w-full rounded-full overflow-hidden flex gap-0.5 surface-elevated">
              <div
                style={{ width: `${odds.homePct}%` }}
                className="h-full bg-emerald-500 transition-all duration-300"
                title={`Chủ nhà: ${odds.homePct}%`}
              />
              <div
                style={{ width: `${odds.drawPct}%` }}
                className="h-full bg-amber-400 transition-all duration-300"
                title={`Hòa: ${odds.drawPct}%`}
              />
              <div
                style={{ width: `${odds.awayPct}%` }}
                className="h-full bg-sky-500 transition-all duration-300"
                title={`Đội khách: ${odds.awayPct}%`}
              />
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                <span className="ink-secondary truncate">
                  1 · {data.homeTeamName || "Chủ nhà"}
                </span>
                <span className="font-bold ink-primary ml-auto">
                  {odds.homePct}%
                </span>
              </div>
              <div className="flex items-center justify-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                <span className="ink-secondary">X · Hòa</span>
                <span className="font-bold ink-primary">{odds.drawPct}%</span>
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <span className="w-2 h-2 rounded-full bg-sky-500 shrink-0" />
                <span className="ink-secondary truncate">
                  2 · {data.awayTeamName || "Khách"}
                </span>
                <span className="font-bold ink-primary">{odds.awayPct}%</span>
              </div>
            </div>
          </>
        ) : (
          <div className="text-xs ink-muted">
            FM27 chưa công bố tỷ lệ 1X2 cho trận đấu này.
          </div>
        )}
      </div>

      {/* Weather + Wind + Venue + Referee Grid */}
      <div
        className={`grid gap-2.5 ${
          compact ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
        }`}
      >
        <div className="surface-elevated rounded-xl p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] ink-muted">
            <span className="inline-flex items-center gap-1">
              <Thermometer className="w-3.5 h-3.5" />
              Nhiệt độ & Thời tiết
            </span>
            {renderWeatherIcon(weatherSummary.severity, weatherSummary.precipLabel)}
          </div>
          <div className="text-sm font-bold ink-primary tabular-nums">
            {weatherSummary.tempLabel}
          </div>
          <div className="text-[11px] ink-secondary truncate">
            {weatherSummary.precipLabel}
          </div>
        </div>

        <div className="surface-elevated rounded-xl p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] ink-muted">
            <span className="inline-flex items-center gap-1">
              <Wind className="w-3.5 h-3.5" />
              Gió & Dự báo
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${tonePillClass(
                weatherTone,
                dark
              )}`}
            >
              {weatherSummary.severity === "harsh"
                ? "Khắc nghiệt"
                : weatherSummary.severity === "caution"
                ? "Lưu ý"
                : "Thuận lợi"}
            </span>
          </div>
          <div className="text-sm font-bold ink-primary truncate">
            {weatherSummary.windLabel}
          </div>
          <div className="text-[11px] ink-secondary truncate" title={weatherSummary.detail}>
            {weatherSummary.detail}
          </div>
        </div>

        <div className="surface-elevated rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-1 text-[11px] ink-muted">
            <MapPin className="w-3.5 h-3.5" />
            Địa điểm / Sân vận động
          </div>
          <div className="text-sm font-bold ink-primary truncate">
            {data.venue || "Chưa rõ"}
          </div>
          <div className="text-[11px] ink-secondary truncate">
            {data.stadiumName || (data.venueShort ? `Ký hiệu: ${data.venueShort}` : "Sân thi đấu chính thức")}
          </div>
        </div>

        <div className="surface-elevated rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-1 text-[11px] ink-muted">
            <UserCheck className="w-3.5 h-3.5" />
            Trọng tài chính
          </div>
          <div className="text-sm font-bold ink-primary truncate">
            {data.refereeName || "Chưa phân công"}
          </div>
          <div className="text-[11px] ink-secondary truncate">
            {data.refereeUid ? `UID #${data.refereeUid}` : "Cập nhật sát ngày đấu"}
          </div>
        </div>
      </div>

      {/* Tactical Weather Hint */}
      <div className="surface-well rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-xs">
        <Sparkles className="w-4 h-4 text-accent shrink-0 mt-0.5" />
        <div className="ink-secondary leading-relaxed">
          <span className="font-semibold ink-primary">Gợi ý chiến thuật: </span>
          {weatherSummary.tacticalHint}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Export 2: Main 4-Subtab SecretIntelRadarView
// ---------------------------------------------------------------------------

const SUGAR_TIER_OPTIONS: AppSelectOption[] = [
  { value: "all", label: "Tất cả Sugar Daddy" },
  { value: "foreground", label: "Foreground (Bơm tiền mạnh)" },
  { value: "background", label: "Background (Hậu thuẫn ổn định)" },
  { value: "underwriter", label: "Underwriter (Gánh lỗ cuối mùa)" },
];

const CLUB_GENDER_OPTIONS: AppSelectOption[] = [
  { value: "all", label: "Nam & Nữ" },
  { value: "male", label: "Chỉ CLB Nam" },
  { value: "female", label: "Chỉ CLB Nữ" },
];

const SUGAR_SORT_OPTIONS: AppSelectOption[] = [
  { value: "tier", label: "Hạng Chủ sở hữu / Khủng hoảng" },
  { value: "transferBudget", label: "Quỹ chuyển nhượng" },
  { value: "balance", label: "Số dư ngân hàng" },
  { value: "reputation", label: "Danh tiếng" },
  { value: "facilities", label: "Cơ sở vật chất" },
  { value: "name", label: "Tên CLB" },
];

const LIMIT_OPTIONS: AppSelectOption[] = [
  { value: "40", label: "Top 40 CLB" },
  { value: "60", label: "Top 60 CLB" },
  { value: "100", label: "Top 100 CLB" },
  { value: "150", label: "Top 150 CLB" },
];

export const SecretIntelRadarView: React.FC<SecretIntelRadarViewProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  currencySymbol = "£",
  squad = [],
  onFetchRadar,
  onFetchWorkPermit,
  onFetchFixtureConditions,
  onRunAction,
  onSearchPlayers,
  onOpenEntity,
  onToast,
}) => {
  const personMenu = usePersonContextMenu();
  const [subTab, setSubTab] = useState<RadarSubTab>("sugar");

  // Radar state
  const [radarLimit, setRadarLimit] = useState<string>("60");
  const [radarData, setRadarData] = useState<SecretIntelRadarResponse | null>(
    null
  );
  const [radarLoading, setRadarLoading] = useState(false);

  // Fixture conditions state
  const [conditionsData, setConditionsData] =
    useState<FixtureConditionsResponse | null>(null);
  const [conditionsLoading, setConditionsLoading] = useState(false);

  // Subtab 1: Sugar Daddy & Crisis filters
  const [clubSection, setClubSection] = useState<ClubRadarSection>("sugar");
  const [sugarTierFilter, setSugarTierFilter] =
    useState<SugarDaddyFilterMode>("all");
  const [clubGenderFilter, setClubGenderFilter] =
    useState<ClubGenderFilter>("all");
  const [clubSortBy, setClubSortBy] = useState<SugarDaddySortKey>("tier");
  const [clubSortDir, setClubSortDir] = useState<ClubSortDirection>("desc");
  const [clubQuery, setClubQuery] = useState("");

  const handleSelectClubSection = useCallback((section: ClubRadarSection) => {
    setClubSection(section);
    if (section === "richest") {
      setClubSortBy("transferBudget");
      setClubSortDir("desc");
    } else {
      setClubSortBy("tier");
      setClubSortDir("desc");
    }
  }, []);

  const handleClubHeaderSort = useCallback((col: SugarDaddySortKey) => {
    const normalized: SugarDaddySortKey =
      col === "budget"
        ? "transferBudget"
        : col === "sugar_daddy"
        ? "tier"
        : col;
    setClubSortBy((prev) => {
      if (prev === normalized) {
        setClubSortDir((d) => (d === "desc" ? "asc" : "desc"));
        return prev;
      }
      setClubSortDir(normalized === "name" ? "asc" : "desc");
      return normalized;
    });
  }, []);

  const handleClubSortDropdownChange = useCallback((val: string) => {
    const next = val as SugarDaddySortKey;
    setClubSortBy(next);
    setClubSortDir(next === "name" ? "asc" : "desc");
  }, []);

  const renderClubSortIcon = (col: SugarDaddySortKey) => {
    const normalized: SugarDaddySortKey =
      col === "budget"
        ? "transferBudget"
        : col === "sugar_daddy"
        ? "tier"
        : col;
    if (clubSortBy !== normalized) {
      return (
        <ArrowUpDown className="w-3 h-3 opacity-35 group-hover/sort:opacity-75 shrink-0 transition-opacity" />
      );
    }
    return clubSortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-accent shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-accent shrink-0" />
    );
  };

  // Subtab 2: Loan Watch state
  const [loanFilter, setLoanFilter] = useState<LoanSeverityFilter>("all");
  const [loanQuery, setLoanQuery] = useState("");
  const [recallingKey, setRecallingKey] = useState<string | null>(null);

  // Subtab 3: Work Permit calculator state
  const [wpQuery, setWpQuery] = useState("");
  const [wpSearching, setWpSearching] = useState(false);
  const [wpSearchResults, setWpSearchResults] = useState<
    SecretIntelPlayerCandidate[]
  >([]);
  const [wpManualRefKey, setWpManualRefKey] = useState("");
  const [wpLoading, setWpLoading] = useState(false);
  const [wpIntel, setWpIntel] = useState<WorkPermitIntelResponse | null>(null);
  const [wpApplying, setWpApplying] = useState(false);

  // Action feedback banner
  const [actionToast, setActionToast] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [debugBusyOp, setDebugBusyOp] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const radarSeqRef = useRef(0);
  const condSeqRef = useRef(0);
  const wpSeqRef = useRef(0);
  const wpSearchSeqRef = useRef(0);

  const onFetchRadarRef = useRef(onFetchRadar);
  onFetchRadarRef.current = onFetchRadar;
  const onFetchWorkPermitRef = useRef(onFetchWorkPermit);
  onFetchWorkPermitRef.current = onFetchWorkPermit;
  const onFetchFixtureConditionsRef = useRef(onFetchFixtureConditions);
  onFetchFixtureConditionsRef.current = onFetchFixtureConditions;
  const onRunActionRef = useRef(onRunAction);
  onRunActionRef.current = onRunAction;
  const onSearchPlayersRef = useRef(onSearchPlayers);
  onSearchPlayersRef.current = onSearchPlayers;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadRadar = useCallback(
    async (overrideLimit?: number) => {
      if (!connected) return;
      const seq = ++radarSeqRef.current;
      setRadarLoading(true);
      try {
        const parsedLim =
          overrideLimit ?? (Number.parseInt(radarLimit, 10) || 60);
        const res = await onFetchRadarRef.current(parsedLim);
        if (!mountedRef.current || seq !== radarSeqRef.current) return;
        if (res) setRadarData(res);
      } catch (err) {
        if (!mountedRef.current || seq !== radarSeqRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Lỗi kết nối khi quét SI Secret Intel Radar.";
        setActionToast({ ok: false, text: msg });
        onToastRef.current?.("Lỗi quét Intel Radar", msg, "error");
      } finally {
        if (mountedRef.current && seq === radarSeqRef.current) {
          setRadarLoading(false);
        }
      }
    },
    [connected, radarLimit]
  );

  const loadConditions = useCallback(async () => {
    if (!connected) return;
    const seq = ++condSeqRef.current;
    setConditionsLoading(true);
    try {
      const res = await onFetchFixtureConditionsRef.current();
      if (!mountedRef.current || seq !== condSeqRef.current) return;
      if (res) setConditionsData(res);
    } catch (err) {
      if (!mountedRef.current || seq !== condSeqRef.current) return;
      setConditionsData({
        ok: false,
        hasFixture: false,
        error:
          err instanceof Error
            ? err.message
            : "Không thể tải điều kiện trận đấu kế tiếp.",
      });
    } finally {
      if (mountedRef.current && seq === condSeqRef.current) {
        setConditionsLoading(false);
      }
    }
  }, [connected]);

  useEffect(() => {
    if (!connected) return;
    void loadRadar();
  }, [connected, radarLimit, loadRadar]);

  useEffect(() => {
    if (!connected) return;
    void loadConditions();
  }, [connected, loadConditions]);

  // Trigger live Work Permit evaluation
  const evaluateWorkPermit = useCallback(
    async (refKey: string) => {
      const cleanKey = refKey.trim();
      if (!cleanKey || !connected) return;
      const seq = ++wpSeqRef.current;
      setWpLoading(true);
      setActionToast(null);
      try {
        const res = await onFetchWorkPermitRef.current(cleanKey);
        if (!mountedRef.current || seq !== wpSeqRef.current) return;
        if (res) setWpIntel(res);
      } catch (err) {
        if (!mountedRef.current || seq !== wpSeqRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Không thể kiểm tra Work Permit từ FM27.";
        setWpIntel({
          ok: false,
          points: null,
          workPermitChance: "",
          requiresPlayingWorkPermit: null,
          status: "",
          wouldBeGranted: null,
          feedback: "",
          criteriaIntro: "",
          criteria: [],
          escExplanation: "",
          escSlotsAllowed: null,
          escSlotsEmpty: null,
          escSlotsFull: null,
          applicationCost: "",
          appealCost: "",
          verdict: "unknown",
          verdictLabel: "",
          verdictSummary: "",
          error: msg,
        });
        setActionToast({ ok: false, text: msg });
        onToastRef.current?.("Lỗi kiểm tra Work Permit", msg, "error");
      } finally {
        if (mountedRef.current && seq === wpSeqRef.current) {
          setWpLoading(false);
        }
      }
    },
    [connected]
  );

  // Search players for Work Permit (used by both 300ms debounced type-ahead and explicit submit)
  const runWpSearch = useCallback(
    async (rawQuery: string) => {
      const q = rawQuery.trim();
      const seq = ++wpSearchSeqRef.current;
      if (!q) {
        setWpSearchResults([]);
        setWpSearching(false);
        return;
      }
      const searchFn = onSearchPlayersRef.current;
      if (searchFn) {
        setWpSearching(true);
        try {
          const hits = await searchFn(q);
          if (mountedRef.current && seq === wpSearchSeqRef.current) {
            setWpSearchResults(hits ?? []);
          }
        } catch (err) {
          if (mountedRef.current && seq === wpSearchSeqRef.current) {
            setWpSearchResults([]);
            const msg =
              err instanceof Error
                ? err.message
                : "Lỗi tìm kiếm cầu thủ từ FM27.";
            setActionToast({ ok: false, text: msg });
          }
        } finally {
          if (mountedRef.current && seq === wpSearchSeqRef.current) {
            setWpSearching(false);
          }
        }
      } else {
        const localPool: SecretIntelPlayerCandidate[] = [
          ...squad,
          ...(radarData?.loanWatch ?? []).map((lw) => ({
            refKey: lw.refKey,
            uid: lw.uid,
            name: lw.name,
            position: lw.position,
            club: lw.loanClubName,
            age: lw.age,
            ca: lw.ca,
            pa: lw.pa,
          })),
        ];
        const low = q.toLowerCase();
        setWpSearchResults(
          localPool.filter((p) => p.name.toLowerCase().includes(low)).slice(0, 15)
        );
      }
    },
    [squad, radarData?.loanWatch]
  );

  const handleWpSearch = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      await runWpSearch(wpQuery);
    },
    [runWpSearch, wpQuery]
  );

  // Smooth 300ms debounced search-as-you-type for Work Permit player picker
  useEffect(() => {
    if (subTab !== "workpermit") return;
    const q = wpQuery.trim();
    if (!q || !connected) {
      wpSearchSeqRef.current += 1;
      setWpSearchResults([]);
      setWpSearching(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void runWpSearch(q);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [wpQuery, subTab, connected, runWpSearch]);

  // Execute recall / work permit / SI debug dump
  const handleRecallLoan = async (refKey: string, playerName: string) => {
    if (!connected || !refKey) return;
    if (readOnlyMode) {
      setActionToast({
        ok: false,
        text: "Đang bật chế độ Chỉ đọc — tắt Read-Only Mode để gửi lệnh gọi về cầu thủ.",
      });
      return;
    }
    setRecallingKey(refKey);
    setActionToast(null);
    try {
      const res = await onRunActionRef.current("recall_loan", refKey);
      if (!mountedRef.current) return;
      if (res?.ok) {
        setActionToast({
          ok: true,
          text: `Đã gửi lệnh gọi về sớm (Recall) cho ${playerName}. Đang cập nhật lại danh sách cho mượn...`,
        });
        onToastRef.current?.("Đã gửi lệnh Recall", playerName, "success");
        void loadRadar();
      } else {
        setActionToast({
          ok: false,
          text:
            res?.error ||
            `Không thể gọi về ${playerName} (kiểm tra điều khoản gọi về hoặc ngoài kỳ chuyển nhượng).`,
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg =
        err instanceof Error ? err.message : `Lỗi khi gọi về ${playerName}.`;
      setActionToast({ ok: false, text: msg });
      onToastRef.current?.("Lỗi gửi lệnh Recall", msg, "error");
    } finally {
      if (mountedRef.current) setRecallingKey(null);
    }
  };

  const handleApplyWorkPermit = async (refKey: string, playerName: string) => {
    if (!connected || !refKey) return;
    if (readOnlyMode) {
      setActionToast({
        ok: false,
        text: "Đang bật chế độ Chỉ đọc — tắt Read-Only Mode để nộp đơn Work Permit.",
      });
      return;
    }
    setWpApplying(true);
    setActionToast(null);
    try {
      const res = await onRunActionRef.current("apply_work_permit", refKey);
      if (!mountedRef.current) return;
      if (res?.ok) {
        setActionToast({
          ok: true,
          text: `Đã gửi đơn xin Work Permit cho ${playerName}. Đang làm mới trạng thái GBE...`,
        });
        onToastRef.current?.("Đã nộp đơn Work Permit", playerName, "success");
        void evaluateWorkPermit(refKey);
      } else {
        setActionToast({
          ok: false,
          text:
            res?.error ||
            `FM27 không cho phép nộp đơn Work Permit cho ${playerName} ở thời điểm hiện tại.`,
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg =
        err instanceof Error
          ? err.message
          : `Lỗi khi nộp đơn Work Permit cho ${playerName}.`;
      setActionToast({ ok: false, text: msg });
      onToastRef.current?.("Lỗi nộp đơn Work Permit", msg, "error");
    } finally {
      if (mountedRef.current) setWpApplying(false);
    }
  };

  const handleTriggerDebugDump = async (
    op:
      | "trigger_sugar_daddy_dump"
      | "trigger_takeover_dump"
      | "trigger_sack_chances_dump",
    label: string
  ) => {
    if (!connected) return;
    if (readOnlyMode) {
      setActionToast({
        ok: false,
        text: "Đang bật chế độ Chỉ đọc — tắt Read-Only Mode để kích hoạt sự kiện SI Native.",
      });
      return;
    }
    setDebugBusyOp(op);
    setActionToast(null);
    try {
      const res = await onRunActionRef.current(op);
      if (!mountedRef.current) return;
      if (res?.ok) {
        setActionToast({
          ok: true,
          text: `Đã kích hoạt sự kiện SI Native "${label}" thành công.`,
        });
        onToastRef.current?.("Đã kích hoạt sự kiện SI", label, "success");
      } else {
        setActionToast({
          ok: false,
          text: res?.error || `Không thể kích hoạt "${label}".`,
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg =
        err instanceof Error ? err.message : `Lỗi khi kích hoạt "${label}".`;
      setActionToast({ ok: false, text: msg });
      onToastRef.current?.("Lỗi kích hoạt sự kiện SI", msg, "error");
    } finally {
      if (mountedRef.current) setDebugBusyOp(null);
    }
  };

  // Derived data via pure helpers
  const displayedClubs = useMemo<SecretIntelClubItem[]>(() => {
    if (!radarData) return [];
    const source =
      clubSection === "sugar"
        ? radarData.sugarDaddies ?? []
        : clubSection === "crisis"
        ? radarData.crisisClubs ?? []
        : radarData.richestClubs ?? [];

    return filterSugarDaddyClubs(source, {
      tier: clubSection === "sugar" ? sugarTierFilter : "all",
      gender: clubGenderFilter,
      query: clubQuery,
      sortBy: clubSortBy,
      sortDir: clubSortDir,
    });
  }, [
    radarData,
    clubSection,
    sugarTierFilter,
    clubGenderFilter,
    clubQuery,
    clubSortBy,
    clubSortDir,
  ]);

  const rankedLoans = useMemo(
    () =>
      rankLoanRecallUrgency(radarData?.loanWatch ?? [], {
        severity: loanFilter,
        query: loanQuery,
      }),
    [radarData?.loanWatch, loanFilter, loanQuery]
  );

  const loanStats = useMemo(() => {
    const all = rankLoanRecallUrgency(radarData?.loanWatch ?? []);
    return {
      total: all.length,
      critical: all.filter((x) => x.severity === "critical").length,
      warning: all.filter((x) => x.severity === "warning").length,
      recallable: all.filter((x) => x.player.canRecall).length,
    };
  }, [radarData?.loanWatch]);

  const gapVerdict = useMemo(
    () =>
      computeAttributeGapVerdicts(
        radarData?.squadAttributeGaps?.items ?? [],
        radarData?.squadAttributeGaps?.benchmark ?? 14.5
      ),
    [radarData?.squadAttributeGaps]
  );

  const parsedWp = useMemo(() => parseWorkPermitVerdict(wpIntel), [wpIntel]);

  const managedClub = radarData?.managedClub;

  const subTabs: Array<{
    id: RadarSubTab;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
    badgeTone?: "emerald" | "amber" | "rose" | "sky" | "neutral";
  }> = [
    {
      id: "sugar",
      label: "Sugar Daddy & Đổi chủ",
      icon: <Crown className="w-4 h-4" />,
      badge: radarData?.sugarDaddies?.length ?? undefined,
      badgeTone: "amber",
    },
    {
      id: "loans",
      label: "Theo dõi Cho mượn & Gọi về",
      icon: <RotateCcw className="w-4 h-4" />,
      badge: loanStats.critical > 0 ? `${loanStats.critical} gấp` : loanStats.total || undefined,
      badgeTone: loanStats.critical > 0 ? "rose" : "sky",
    },
    {
      id: "workpermit",
      label: "Máy tính Work Permit",
      icon: <ShieldCheck className="w-4 h-4" />,
    },
    {
      id: "gaps",
      label: "Lỗ hổng Chỉ số & Điều kiện Trận",
      icon: <Gauge className="w-4 h-4" />,
      badge: gapVerdict.criticalCount > 0 ? `${gapVerdict.criticalCount} yếu` : undefined,
      badgeTone: gapVerdict.criticalCount > 0 ? "rose" : "emerald",
    },
  ];

  return (
    <div className="space-y-5 animate-enter">
      {/* Hero Banner */}
      <div className="surface-hero rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Radar className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold ink-primary tracking-tight">
                  SI Secret Intel Radar
                </h2>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg ${tonePillClass(
                    radarData?.ramReady ? "emerald" : "amber",
                    dark
                  )}`}
                >
                  {radarData?.ramReady
                    ? `RAM Turbo · ${radarData.ramScanMs ?? 0}ms`
                    : "Native Intel"}
                </span>
                {typeof radarData?.clubsScanned === "number" &&
                  radarData.clubsScanned > 0 && (
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-lg tabular-nums ${tonePillClass(
                        "neutral",
                        dark
                      )}`}
                    >
                      Đã quét {radarData.clubsScanned.toLocaleString("en-US")} CLB
                    </span>
                  )}
                {readOnlyMode && (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-lg ${tonePillClass(
                      "amber",
                      dark
                    )}`}
                  >
                    <Lock className="w-3 h-3" />
                    Chỉ đọc
                  </span>
                )}
              </div>
              <p className="text-xs ink-secondary mt-1 max-w-2xl leading-relaxed">
                Tình báo thế giới ẩn FM27: săn CLB có Sugar Daddy, CLB khủng hoảng tài chính / cấm chuyển nhượng,
                cảnh báo gọi về cầu thủ cho mượn, máy tính Work Permit (GBE / ESC), lỗ hổng chỉ số đội hình và điều kiện trận kế tiếp.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              value={radarLimit}
              onChange={(val) => {
                setRadarLimit(val);
              }}
              options={LIMIT_OPTIONS}
              size="sm"
              aria-label="Giới hạn số lượng CLB"
            />
            <button
              type="button"
              onClick={() => {
                void loadRadar();
                void loadConditions();
              }}
              disabled={!connected || radarLoading}
              className="btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${radarLoading ? "animate-spin" : ""}`}
              />
              Quét Radar
            </button>
          </div>
        </div>

        {/* Top KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="surface-card rounded-xl p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] ink-muted">CLB Sugar Daddy</div>
              <div className="text-xl font-bold ink-primary tabular-nums mt-0.5">
                {radarData?.sugarDaddies?.length ?? 0}
              </div>
              <div className="text-[11px] ink-secondary">
                {(radarData?.sugarDaddies ?? []).filter((c) => c.sugarDaddy === 1).length}{" "}
                Foreground
              </div>
            </div>
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${tonePillClass("amber", dark)}`}>
              <Crown className="w-4 h-4" />
            </div>
          </div>

          <div className="surface-card rounded-xl p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] ink-muted">CLB Khủng hoảng / Cấm CN</div>
              <div className="text-xl font-bold ink-primary tabular-nums mt-0.5">
                {radarData?.crisisClubs?.length ?? 0}
              </div>
              <div className="text-[11px] ink-secondary">
                {(radarData?.crisisClubs ?? []).filter((c) => c.inAdministration).length}{" "}
                đang phá sản
              </div>
            </div>
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${tonePillClass("rose", dark)}`}>
              <AlertOctagon className="w-4 h-4" />
            </div>
          </div>

          <div className="surface-card rounded-xl p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] ink-muted">Cho mượn cần gọi về</div>
              <div className="text-xl font-bold ink-primary tabular-nums mt-0.5">
                {loanStats.critical}
              </div>
              <div className="text-[11px] ink-secondary">
                {loanStats.total} cầu thủ đang cho mượn
              </div>
            </div>
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${tonePillClass(loanStats.critical > 0 ? "rose" : "emerald", dark)}`}>
              <RotateCcw className="w-4 h-4" />
            </div>
          </div>

          <div className="surface-card rounded-xl p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] ink-muted">Độ mạnh Chỉ số vs Elite</div>
              <div className="text-xl font-bold ink-primary tabular-nums mt-0.5">
                {gapVerdict.averageScore > 0 ? gapVerdict.averageScore.toFixed(1) : "—"}
                <span className="text-xs font-normal ink-muted"> / {gapVerdict.benchmark}</span>
              </div>
              <div className="text-[11px] ink-secondary">
                {gapVerdict.criticalCount > 0
                  ? `${gapVerdict.criticalCount} lỗ hổng nghiêm trọng`
                  : `${gapVerdict.strengthCount} chỉ số vượt chuẩn`}
              </div>
            </div>
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${tonePillClass(gapVerdict.criticalCount > 0 ? "amber" : "emerald", dark)}`}>
              <Gauge className="w-4 h-4" />
            </div>
          </div>
        </div>

        {/* 4 Sub-tabs Navigation */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {subTabs.map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all ${
                  active
                    ? "bg-accent shadow-sm"
                    : "surface-well ink-secondary hover:ink-primary"
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                      active
                        ? "bg-black/15 text-[var(--accent-fg)]"
                        : tonePillClass(t.badgeTone ?? "neutral", dark)
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Action Feedback Toast */}
      {actionToast && (
        <div
          className={`rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs font-medium ${tonePillClass(
            actionToast.ok ? "emerald" : "rose",
            dark
          )}`}
        >
          <div className="flex items-center gap-2">
            {actionToast.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{actionToast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionToast(null)}
            className="btn-ghost px-2 py-1 rounded-lg text-[11px]"
          >
            Đóng
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBTAB 1: Sugar Daddy & Takeover / Crisis Radar                    */}
      {/* ================================================================= */}
      {subTab === "sugar" && (
        <div className="space-y-4">
          {/* Live Managed Club Takeover & Speculation Status */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-accent" />
                <h3 className="text-sm font-bold ink-primary">
                  Tình báo Nội bộ CLB {managedClub?.name ? `— ${managedClub.name}` : ""}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!connected || readOnlyMode || debugBusyOp !== null}
                  onClick={() =>
                    void handleTriggerDebugDump(
                      "trigger_sugar_daddy_dump",
                      "Dump Sugar Daddies"
                    )
                  }
                  className="btn-tonal px-2.5 py-1.5 rounded-xl text-[11px] font-medium inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
                  title={
                    readOnlyMode
                      ? "Đang bật chế độ Chỉ đọc"
                      : "Kích hoạt EventFmxGlobalDebugOutputSugarDaddiesInfo trong FM27"
                  }
                >
                  {debugBusyOp === "trigger_sugar_daddy_dump" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Terminal className="w-3 h-3" />
                  )}
                  SI Sugar Daddy Dump
                </button>
                <button
                  type="button"
                  disabled={!connected || readOnlyMode || debugBusyOp !== null}
                  onClick={() =>
                    void handleTriggerDebugDump(
                      "trigger_takeover_dump",
                      "Dump Board Takeovers"
                    )
                  }
                  className="btn-tonal px-2.5 py-1.5 rounded-xl text-[11px] font-medium inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
                  title={
                    readOnlyMode
                      ? "Đang bật chế độ Chỉ đọc"
                      : "Kích hoạt EventFmxGlobalDebugOutputCurrentBoardTakeovers"
                  }
                >
                  {debugBusyOp === "trigger_takeover_dump" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Terminal className="w-3 h-3" />
                  )}
                  SI Takeover Dump
                </button>
                <button
                  type="button"
                  disabled={!connected || readOnlyMode || debugBusyOp !== null}
                  onClick={() =>
                    void handleTriggerDebugDump(
                      "trigger_sack_chances_dump",
                      "Dump Board Sack Chances"
                    )
                  }
                  className="btn-tonal px-2.5 py-1.5 rounded-xl text-[11px] font-medium inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
                  title={
                    readOnlyMode
                      ? "Đang bật chế độ Chỉ đọc"
                      : "Kích hoạt EventFmxGlobalDebugBoardSackingManagerChances"
                  }
                >
                  {debugBusyOp === "trigger_sack_chances_dump" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Terminal className="w-3 h-3" />
                  )}
                  SI Sack Risk Dump
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div className="surface-elevated rounded-xl p-3 space-y-1">
                <div className="text-[11px] ink-muted">Trạng thái Đổi chủ (Takeover)</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-lg text-xs font-semibold ${tonePillClass(
                      managedClub?.isInTakeoverProcess
                        ? "amber"
                        : managedClub?.chairmanLookingToSell
                        ? "sky"
                        : "emerald",
                      dark
                    )}`}
                  >
                    {managedClub?.isInTakeoverProcess
                      ? "Đang trong tiến trình Đổi chủ!"
                      : managedClub?.chairmanLookingToSell
                      ? "Chủ tịch muốn bán CLB"
                      : "Sở hữu ổn định"}
                  </span>
                  {managedClub?.isEmergingSugarDaddy && (
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold ${tonePillClass(
                        "amber",
                        dark
                      )}`}
                    >
                      Emerging Sugar Daddy
                    </span>
                  )}
                </div>
                {managedClub?.sugarDaddyDebug && (
                  <div className="text-[11px] ink-secondary truncate" title={managedClub.sugarDaddyDebug}>
                    {managedClub.sugarDaddyDebug}
                  </div>
                )}
              </div>

              <div className="surface-elevated rounded-xl p-3 space-y-1">
                <div className="text-[11px] ink-muted">Đồn đoán Truyền thông về HLV</div>
                <div className="text-xs font-medium ink-primary leading-relaxed line-clamp-2">
                  {managedClub?.managerMediaSpeculation ||
                    "Không có tin đồn sa thải hay biến động truyền thông."}
                </div>
              </div>

              <div className="surface-elevated rounded-xl p-3 space-y-1">
                <div className="text-[11px] ink-muted">Trạng thái Cấm CN & ESC Nội bộ</div>
                <div className="text-xs font-medium ink-primary leading-relaxed line-clamp-2">
                  {managedClub?.embargoDebug ||
                    managedClub?.escDebugSummary ||
                    "Không có lệnh cấm chuyển nhượng nào đang áp dụng."}
                </div>
              </div>
            </div>
          </div>

          {/* World Club Radar Switcher & Filters */}
          <div className="surface-card rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectClubSection("sugar")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    clubSection === "sugar"
                      ? "bg-accent text-[var(--accent-fg)]"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <Crown className="w-3.5 h-3.5" />
                  Sugar Daddy ({radarData?.sugarDaddies?.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectClubSection("crisis")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    clubSection === "crisis"
                      ? "bg-rose-500 text-white"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <AlertOctagon className="w-3.5 h-3.5" />
                  Khủng hoảng / Cấm CN ({radarData?.crisisClubs?.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectClubSection("richest")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    clubSection === "richest"
                      ? "bg-emerald-600 text-white"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <Wallet className="w-3.5 h-3.5" />
                  Quỹ CN Khủng ({radarData?.richestClubs?.length ?? 0})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="surface-well rounded-xl px-3 py-1.5 flex items-center gap-2 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 ink-muted" />
                  <input
                    type="text"
                    value={clubQuery}
                    onChange={(e) => setClubQuery(e.target.value)}
                    placeholder="Lọc tên CLB..."
                    className="bg-transparent outline-none text-xs ink-primary w-full placeholder:ink-muted"
                  />
                </div>

                {clubSection === "sugar" && (
                  <AppSelect
                    value={sugarTierFilter}
                    onChange={(v) => setSugarTierFilter(v as SugarDaddyFilterMode)}
                    options={SUGAR_TIER_OPTIONS}
                    size="sm"
                    aria-label="Hạng Sugar Daddy"
                  />
                )}

                <AppSelect
                  value={clubGenderFilter}
                  onChange={(v) => setClubGenderFilter(v as ClubGenderFilter)}
                  options={CLUB_GENDER_OPTIONS}
                  size="sm"
                  aria-label="Giới tính CLB"
                />

                <AppSelect
                  value={clubSortBy}
                  onChange={handleClubSortDropdownChange}
                  options={SUGAR_SORT_OPTIONS}
                  size="sm"
                  aria-label="Sắp xếp CLB"
                />
              </div>
            </div>

            {/* Table */}
            {radarLoading && !radarData ? (
              <div className="py-12 flex items-center justify-center gap-2 text-sm ink-secondary">
                <Loader2 className="w-5 h-5 animate-spin text-accent" />
                <span>Đang quét toàn bộ CLB trong RAM...</span>
              </div>
            ) : displayedClubs.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <Globe className="w-8 h-8 ink-muted mx-auto opacity-60" />
                <div className="text-sm font-medium ink-primary">
                  Không tìm thấy CLB nào khớp bộ lọc
                </div>
                <div className="text-xs ink-muted">
                  {formatRamErrorVi(radarData?.ramError)}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="ink-muted text-[11px] uppercase tracking-wider">
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleClubHeaderSort("name")}
                          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            clubSortBy === "name" ? "text-accent" : "hover:ink-primary"
                          }`}
                        >
                          <span>CLB</span>
                          {renderClubSortIcon("name")}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleClubHeaderSort("tier")}
                          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            clubSortBy === "tier" ? "text-accent" : "hover:ink-primary"
                          }`}
                        >
                          <span>
                            {clubSection === "crisis"
                              ? "Tình trạng Khủng hoảng"
                              : "Hạng Chủ sở hữu"}
                          </span>
                          {renderClubSortIcon("tier")}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleClubHeaderSort("transferBudget")}
                          className={`group/sort inline-flex items-center justify-end gap-1 cursor-pointer transition-colors ${
                            clubSortBy === "transferBudget"
                              ? "text-accent"
                              : "hover:ink-primary"
                          }`}
                        >
                          <span>Quỹ CN</span>
                          {renderClubSortIcon("transferBudget")}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleClubHeaderSort("balance")}
                          className={`group/sort inline-flex items-center justify-end gap-1 cursor-pointer transition-colors ${
                            clubSortBy === "balance" ? "text-accent" : "hover:ink-primary"
                          }`}
                        >
                          <span>Số dư NH</span>
                          {renderClubSortIcon("balance")}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleClubHeaderSort("reputation")}
                          className={`group/sort inline-flex items-center justify-end gap-1 cursor-pointer transition-colors ${
                            clubSortBy === "reputation"
                              ? "text-accent"
                              : "hover:ink-primary"
                          }`}
                        >
                          <span>Danh tiếng</span>
                          {renderClubSortIcon("reputation")}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleClubHeaderSort("facilities")}
                          className={`group/sort inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                            clubSortBy === "facilities"
                              ? "text-accent"
                              : "hover:ink-primary"
                          }`}
                        >
                          <span>Cơ sở vật chất</span>
                          {renderClubSortIcon("facilities")}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-right">Mở</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedClubs.map((club) => {
                      const tier = classifySugarDaddyTier(club.sugarDaddy);
                      return (
                        <tr
                          key={club.refKey || `club_${club.uid}`}
                          className="row-zebra row-interactive rounded-xl cursor-pointer"
                          onClick={() =>
                            onOpenEntity?.(club.refKey, club.name, "club")
                          }
                        >
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              <ClubCrest
                                uid={club.uid}
                                refKey={club.refKey}
                                name={club.name}
                                size="sm"
                                dark={dark}
                              />
                              <div className="min-w-0">
                                <div className="font-semibold ink-primary truncate max-w-[220px]">
                                  {club.name}
                                </div>
                                <div className="text-[11px] ink-muted flex items-center gap-1.5">
                                  <span className="font-mono-code">#{club.uid}</span>
                                  {club.isFemale && (
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] ${tonePillClass("sky", dark)}`}>
                                      Nữ
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {club.inAdministration && (
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold ${tonePillClass(
                                    "rose",
                                    dark
                                  )}`}
                                >
                                  Phá sản (Administration)
                                </span>
                              )}
                              {club.transferEmbargoType > 0 && (
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold ${tonePillClass(
                                    "amber",
                                    dark
                                  )}`}
                                >
                                  {club.transferEmbargoLabel}
                                </span>
                              )}
                              {club.sugarDaddy > 0 && (
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold ${tonePillClass(
                                    tier.tone,
                                    dark
                                  )}`}
                                >
                                  {tier.label}
                                </span>
                              )}
                              {!club.inAdministration &&
                                club.transferEmbargoType <= 0 &&
                                club.sugarDaddy <= 0 && (
                                  <span className="ink-muted">Chủ sở hữu tiêu chuẩn</span>
                                )}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-semibold tabular-nums ink-primary">
                            {formatMoney(club.transferBudget, currencySymbol)}
                          </td>

                          <td
                            className={`py-2.5 px-3 text-right font-medium tabular-nums ${
                              club.balance < 0
                                ? dark
                                  ? "text-rose-300"
                                  : "text-rose-600"
                                : "ink-secondary"
                            }`}
                          >
                            {formatMoney(club.balance, currencySymbol)}
                          </td>

                          <td className="py-2.5 px-3 text-right tabular-nums ink-secondary">
                            {club.reputation > 0
                              ? club.reputation.toLocaleString("en-US")
                              : "—"}
                          </td>

                          <td className="py-2.5 px-3 text-center tabular-nums ink-secondary">
                            {club.trainingFacilities != null ||
                            club.youthFacilities != null ? (
                              <span>
                                T:{club.trainingFacilities ?? "—"} / Y:
                                {club.youthFacilities ?? "—"}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right">
                            {onOpenEntity && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenEntity(club.refKey, club.name, "club");
                                }}
                                className="btn-ghost p-1.5 rounded-lg inline-flex items-center justify-center"
                                title="Mở hồ sơ CLB"
                              >
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBTAB 2: Loan Watch & Early Recall Alerts                         */}
      {/* ================================================================= */}
      {subTab === "loans" && (
        <div className="surface-card rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: `Tất cả (${loanStats.total})` },
                  { id: "critical", label: `Gọi về gấp (${loanStats.critical})` },
                  { id: "warning", label: `Cần theo dõi (${loanStats.warning})` },
                  { id: "recallable", label: `Có thể Recall (${loanStats.recallable})` },
                  { id: "ok", label: "Ổn định" },
                ] as Array<{ id: LoanSeverityFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLoanFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    loanFilter === f.id
                      ? "bg-accent"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="surface-well rounded-xl px-3 py-1.5 flex items-center gap-2 min-w-[220px]">
              <Search className="w-3.5 h-3.5 ink-muted" />
              <input
                type="text"
                value={loanQuery}
                onChange={(e) => setLoanQuery(e.target.value)}
                placeholder="Tìm cầu thủ hoặc CLB mượn..."
                className="bg-transparent outline-none text-xs ink-primary w-full placeholder:ink-muted"
              />
            </div>
          </div>

          {rankedLoans.length === 0 ? (
            <div className="py-12 text-center space-y-1.5">
              <Users className="w-8 h-8 ink-muted mx-auto opacity-60" />
              <div className="text-sm font-medium ink-primary">
                Không có cầu thủ cho mượn nào phù hợp bộ lọc
              </div>
              <div className="text-xs ink-muted">
                CLB hiện có {loanStats.total} cầu thủ đang cho mượn được theo dõi.
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {rankedLoans.map(({ player, severity, urgencyScore, recommendRecall }) => {
                const badge = loanSeverityBadge(severity, dark);
                const busy = recallingKey === player.refKey;

                return (
                  <div
                    key={player.refKey || `loan_${player.uid}`}
                    className="surface-elevated rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    onContextMenu={
                      player.refKey
                        ? (e) =>
                            personMenu.open(e, {
                              refKey: player.refKey,
                              name: player.name,
                              uid: player.uid,
                              isMine: true,
                            })
                        : undefined
                    }
                  >
                    {/* Player Identity */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <GameAvatar
                        uid={player.uid}
                        refKey={player.refKey}
                        name={player.name}
                        kind="person"
                        size="md"
                        dark={dark}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenEntity?.(player.refKey, player.name, "person")
                            }
                            className="text-sm font-bold ink-primary hover:text-accent transition-colors text-left"
                          >
                            {player.name}
                          </button>
                          <span className="text-xs ink-muted tabular-nums">
                            {player.age > 0 ? `${player.age}t` : ""}
                            {player.position ? ` · ${player.position}` : ""}
                          </span>
                          {(player.ca > 0 || player.pa > 0) && (
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold tabular-nums ${tonePillClass(
                                "sky",
                                dark
                              )}`}
                            >
                              CA {player.ca} / PA {player.pa}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </div>

                        {/* Loan Club + Position + Happiness */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ink-secondary">
                          <span className="inline-flex items-center gap-1.5">
                            <ClubCrest
                              uid={player.loanClubUid}
                              refKey={player.loanClubRefKey}
                              name={player.loanClubName || "CLB mượn"}
                              size="xs"
                              dark={dark}
                            />
                            <span className="font-medium ink-primary">
                              {player.loanClubName || "Chưa rõ CLB mượn"}
                            </span>
                          </span>
                          {player.lastPositionPlayed && (
                            <span>
                              Vị trí gần nhất:{" "}
                              <strong className="ink-primary">
                                {player.lastPositionPlayed}
                              </strong>
                            </span>
                          )}
                          {player.happiness && (
                            <span>
                              Tâm lý:{" "}
                              <strong className="ink-primary">
                                {player.happiness}
                              </strong>
                            </span>
                          )}
                        </div>

                        {/* Alert Reason & Report Comment */}
                        <div className="text-xs ink-secondary flex items-start gap-1.5">
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              severity === "critical"
                                ? "text-rose-400"
                                : severity === "warning"
                                ? "text-amber-400"
                                : "text-emerald-400"
                            }`}
                          />
                          <span>{player.alertReason}</span>
                        </div>
                        {player.reportComments && (
                          <div className="text-[11px] ink-muted italic">
                            “{player.reportComments}”
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Stats + 1-Click Recall Action */}
                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="grid grid-cols-4 gap-2 surface-well rounded-xl px-3 py-2 text-center tabular-nums">
                        <div>
                          <div className="text-[10px] ink-muted">Trận</div>
                          <div className="text-xs font-bold ink-primary">
                            {player.appearances}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] ink-muted">Bàn</div>
                          <div className="text-xs font-bold ink-primary">
                            {player.goals}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] ink-muted">KT</div>
                          <div className="text-xs font-bold ink-primary">
                            {player.assists}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] ink-muted">Điểm TB</div>
                          <div
                            className={`text-xs font-bold ${
                              player.averageRating >= 7.0
                                ? dark
                                  ? "text-emerald-300"
                                  : "text-emerald-700"
                                : player.averageRating > 0 &&
                                  player.averageRating < 6.5
                                ? dark
                                  ? "text-rose-300"
                                  : "text-rose-600"
                                : "ink-primary"
                            }`}
                          >
                            {player.averageRating > 0
                              ? player.averageRating.toFixed(2)
                              : "—"}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className="text-[11px] ink-muted tabular-nums"
                          title="Mức độ khẩn cấp gọi về (0-100)"
                        >
                          Ưu tiên {urgencyScore}
                        </span>
                        <button
                          type="button"
                          disabled={!connected || readOnlyMode || !player.canRecall || busy}
                          onClick={() =>
                            void handleRecallLoan(player.refKey, player.name)
                          }
                          className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                            recommendRecall && !readOnlyMode
                              ? "bg-rose-500 hover:bg-rose-600 text-white"
                              : player.canRecall && !readOnlyMode
                              ? "btn-tonal"
                              : "surface-well ink-muted opacity-60 cursor-not-allowed"
                          }`}
                          title={
                            readOnlyMode
                              ? "Đang bật chế độ Chỉ đọc — thao tác ghi đã bị khóa"
                              : player.canRecall
                              ? "Gửi lệnh PersonRecallPlayerFromLoan để gọi về sớm"
                              : "Hợp đồng cho mượn hiện không cho phép gọi về"
                          }
                        >
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                          Gọi về sớm (Recall)
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBTAB 3: Work Permit (GBE / ESC) Calculator                       */}
      {/* ================================================================= */}
      {subTab === "workpermit" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Player Search & Quick Pick */}
          <div className="lg:col-span-5 surface-card rounded-2xl p-4 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
                <Shield className="w-4 h-4 text-accent" />
                Chọn cầu thủ kiểm tra Work Permit
              </h3>
              <p className="text-xs ink-muted">
                Tìm bất kỳ cầu thủ nào trong save để tính điểm GBE, khả năng được cấp và suất ESC của CLB đang dẫn dắt.
              </p>
            </div>

            <form onSubmit={(e) => void handleWpSearch(e)} className="flex gap-2">
              <div className="surface-well rounded-xl px-3 py-2 flex items-center gap-2 flex-1">
                <Search className="w-4 h-4 ink-muted shrink-0" />
                <input
                  type="text"
                  value={wpQuery}
                  onChange={(e) => setWpQuery(e.target.value)}
                  placeholder="Nhập tên cầu thủ (VD: Endrick, Estevao)..."
                  className="bg-transparent outline-none text-xs ink-primary w-full placeholder:ink-muted"
                />
              </div>
              <button
                type="submit"
                disabled={!connected || wpSearching || !wpQuery.trim()}
                className="btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                {wpSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                Tìm
              </button>
            </form>

            {/* Search results */}
            {wpSearchResults.length > 0 && (
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                <div className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
                  Kết quả tìm kiếm ({wpSearchResults.length})
                </div>
                {wpSearchResults.map((cand) => (
                  <button
                    key={cand.refKey}
                    type="button"
                    onClick={() => void evaluateWorkPermit(cand.refKey)}
                    onContextMenu={(e) =>
                      personMenu.open(e, {
                        refKey: cand.refKey,
                        name: cand.name,
                        uid: cand.uid,
                        clubName: cand.club,
                      })
                    }
                    className="w-full surface-elevated hover:bg-accent-soft rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <GameAvatar
                        uid={cand.uid}
                        refKey={cand.refKey}
                        name={cand.name}
                        kind="person"
                        size="xs"
                        dark={dark}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold ink-primary truncate">
                          {cand.name}
                        </div>
                        <div className="text-[11px] ink-muted truncate">
                          {[cand.position, cand.club, cand.age ? `${cand.age}t` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-accent shrink-0">
                      Kiểm tra →
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Quick pick from Squad / Loan Watch */}
            {(squad.length > 0 || (radarData?.loanWatch?.length ?? 0) > 0) && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
                  Chọn nhanh từ Đội hình / Cho mượn
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                  {[
                    ...squad.slice(0, 12),
                    ...(radarData?.loanWatch ?? []).slice(0, 6).map((lw) => ({
                      refKey: lw.refKey,
                      uid: lw.uid,
                      name: lw.name,
                      position: lw.position,
                    })),
                  ].map((p) => (
                    <button
                      key={p.refKey}
                      type="button"
                      onClick={() => void evaluateWorkPermit(p.refKey)}
                      className="btn-tonal px-2.5 py-1 rounded-xl text-[11px] font-medium truncate max-w-[170px]"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Direct refKey power input */}
            <div className="surface-well rounded-xl p-3 space-y-2">
              <div className="text-[11px] font-semibold ink-muted">
                Hoặc kiểm tra trực tiếp theo RefKey / UID
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={wpManualRefKey}
                  onChange={(e) => setWpManualRefKey(e.target.value)}
                  placeholder="VD: p_2000123456 hoặc p_12345_678"
                  className="bg-transparent outline-none text-xs font-mono-code ink-primary flex-1 placeholder:ink-muted"
                />
                <button
                  type="button"
                  disabled={!connected || wpLoading || !wpManualRefKey.trim()}
                  onClick={() => void evaluateWorkPermit(wpManualRefKey)}
                  className="btn-tonal px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0"
                >
                  Tính GBE
                </button>
              </div>
            </div>
          </div>

          {/* Right: Work Permit Result Panel */}
          <div className="lg:col-span-7 surface-card rounded-2xl p-5 space-y-4">
            {wpLoading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-sm ink-secondary">
                <Loader2 className="w-6 h-6 animate-spin text-accent" />
                <span>Đang đọc dữ liệu WorkPermitData & điểm GBE từ FM27...</span>
              </div>
            ) : !wpIntel || !wpIntel.ok ? (
              <div className="py-14 text-center space-y-2">
                <ShieldCheck className="w-10 h-10 ink-muted mx-auto opacity-50" />
                <div className="text-sm font-semibold ink-primary">
                  Máy tính Work Permit (GBE / ESC)
                </div>
                <div className="text-xs ink-muted max-w-md mx-auto">
                  {wpIntel?.error
                    ? `Lỗi: ${wpIntel.error}`
                    : "Tìm và chọn một cầu thủ ở khung bên trái để mô phỏng kết quả xin Work Permit với CLB hiện tại (BuyingTeam)."}
                </div>
              </div>
            ) : (
              <>
                {/* Player + Verdict Banner */}
                <div className="surface-elevated rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {wpIntel.player && (
                      <GameAvatar
                        uid={wpIntel.player.uid}
                        refKey={wpIntel.player.refKey}
                        name={wpIntel.player.name}
                        kind="person"
                        size="md"
                        dark={dark}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-bold ink-primary truncate">
                          {wpIntel.player?.name || "Cầu thủ"}
                        </h4>
                        {wpIntel.player &&
                          (wpIntel.player.ca > 0 || wpIntel.player.pa > 0) && (
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold tabular-nums ${tonePillClass(
                                "sky",
                                dark
                              )}`}
                            >
                              CA {wpIntel.player.ca} / PA {wpIntel.player.pa}
                            </span>
                          )}
                      </div>
                      <div className="text-xs ink-secondary">
                        {[
                          wpIntel.player?.position,
                          wpIntel.player?.age ? `${wpIntel.player.age} tuổi` : "",
                          wpIntel.player?.nationality,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                  </div>

                  {wpIntel.player?.refKey && (
                    <button
                      type="button"
                      disabled={!connected || readOnlyMode || wpApplying}
                      onClick={() =>
                        void handleApplyWorkPermit(
                          wpIntel.player!.refKey,
                          wpIntel.player!.name
                        )
                      }
                      title={
                        readOnlyMode
                          ? "Đang bật chế độ Chỉ đọc — thao tác ghi đã bị khóa"
                          : "Gửi đơn xin Work Permit cho cầu thủ này trong FM27"
                      }
                      className="btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {wpApplying ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      Nộp đơn Work Permit
                    </button>
                  )}
                </div>

                {/* Verdict Callout */}
                <div
                  className={`rounded-2xl p-4 space-y-1.5 ${tonePillClass(
                    parsedWp.tone,
                    dark
                  )}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-bold flex items-center gap-2">
                      {parsedWp.tone === "emerald" ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : parsedWp.tone === "rose" ? (
                        <ShieldAlert className="w-4 h-4" />
                      ) : (
                        <Info className="w-4 h-4" />
                      )}
                      {parsedWp.label}
                    </div>
                    {wpIntel.workPermitChance && (
                      <span className="text-xs font-semibold opacity-90">
                        Xác suất FM27: {wpIntel.workPermitChance}
                      </span>
                    )}
                  </div>
                  <div className="text-xs opacity-90 leading-relaxed">
                    {parsedWp.summary}
                  </div>
                </div>

                {/* GBE Points + ESC Slot Gauges */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* GBE Points Meter */}
                  <div className="surface-well rounded-xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold ink-primary">
                        Điểm Brexit / GBE
                      </span>
                      <span className="font-bold tabular-nums text-accent">
                        {wpIntel.points !== null && wpIntel.points >= 0
                          ? `${wpIntel.points} / ${parsedWp.gbeThreshold} điểm`
                          : "Không áp dụng"}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full surface-elevated overflow-hidden">
                      <div
                        style={{ width: `${parsedWp.pointsProgressPct}%` }}
                        className={`h-full rounded-full transition-all duration-300 ${
                          (wpIntel.points ?? 0) >= 15
                            ? "bg-emerald-500"
                            : (wpIntel.points ?? 0) >= 10
                            ? "bg-amber-400"
                            : "bg-rose-500"
                        }`}
                      />
                    </div>
                    <div className="text-[11px] ink-muted">
                      Cần tối thiểu 15 điểm để tự động cấp; 10–14 điểm vào diện kháng cáo.
                    </div>
                  </div>

                  {/* ESC Slots Meter */}
                  <div className="surface-well rounded-xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold ink-primary">
                        Suất Đặc cách ESC của CLB
                      </span>
                      <span className="font-bold tabular-nums ink-primary">
                        {wpIntel.escSlotsEmpty !== null &&
                        wpIntel.escSlotsAllowed !== null
                          ? `Trống ${wpIntel.escSlotsEmpty} / ${wpIntel.escSlotsAllowed}`
                          : "Không áp dụng"}
                      </span>
                    </div>
                    {wpIntel.escSlotsAllowed !== null &&
                    wpIntel.escSlotsAllowed > 0 ? (
                      <div className="flex items-center gap-1.5">
                        {Array.from({
                          length: Math.min(wpIntel.escSlotsAllowed, 8),
                        }).map((_, slotIdx) => {
                          const filled = slotIdx < (wpIntel.escSlotsFull ?? 0);
                          return (
                            <div
                              key={slotIdx}
                              className={`h-2.5 flex-1 rounded-full ${
                                filled
                                  ? "bg-amber-500"
                                  : dark
                                  ? "bg-emerald-500/35"
                                  : "bg-emerald-500/30"
                              }`}
                              title={filled ? "Suất ESC đã dùng" : "Suất ESC còn trống"}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-[11px] ink-muted">
                        CLB hiện không có hạn ngạch ESC khả dụng.
                      </div>
                    )}
                    <div className="text-[11px] ink-muted flex items-center justify-between">
                      <span>Phí nộp: {formatWpCost(wpIntel.applicationCost)}</span>
                      <span>Kháng cáo: {formatWpCost(wpIntel.appealCost)}</span>
                    </div>
                  </div>
                </div>

                {/* Criteria & Feedback Details */}
                {(wpIntel.feedback ||
                  wpIntel.criteriaIntro ||
                  wpIntel.criteria.length > 0 ||
                  wpIntel.escExplanation ||
                  wpIntel.pointsDebug) && (
                  <div className="surface-well rounded-xl p-3.5 space-y-2.5 text-xs">
                    {wpIntel.feedback && (
                      <div>
                        <div className="font-semibold ink-primary mb-0.5">
                          Đánh giá từ FM27
                        </div>
                        <p className="ink-secondary leading-relaxed">
                          {wpIntel.feedback}
                        </p>
                      </div>
                    )}
                    {wpIntel.criteriaIntro && (
                      <div className="ink-secondary">{wpIntel.criteriaIntro}</div>
                    )}
                    {wpIntel.criteria.length > 0 && (
                      <ul className="space-y-1">
                        {wpIntel.criteria.map((c, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 ink-secondary"
                          >
                            <Award className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                            <span>{c}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {wpIntel.escExplanation && (
                      <div>
                        <div className="font-semibold ink-primary mb-0.5">
                          Giải thích diện ESC
                        </div>
                        <p className="ink-secondary leading-relaxed">
                          {wpIntel.escExplanation}
                        </p>
                      </div>
                    )}
                    {wpIntel.pointsDebug && (
                      <div className="surface-elevated rounded-lg p-2.5 font-mono-code text-[11px] ink-muted whitespace-pre-wrap">
                        {wpIntel.pointsDebug}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBTAB 4: Squad Attribute Gaps & Pre-Match Conditions              */}
      {/* ================================================================= */}
      {subTab === "gaps" && (
        <div className="space-y-4">
          {/* Embedded Full Pre-Match Conditions Briefing */}
          <FixtureConditionsCard
            dark={dark}
            connected={connected}
            conditions={conditionsData}
            loading={conditionsLoading}
            onRefresh={() => void loadConditions()}
          />

          {/* Live RAM Squad Attribute Gaps vs Elite Benchmark (14.5) */}
          <div className="surface-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
                    <Activity className="w-4 h-4 text-accent" />
                    Phân tích Lỗ hổng Chỉ số Đội hình vs Chuẩn Elite ({gapVerdict.benchmark})
                  </h3>
                  {radarData?.squadAttributeGaps?.sampleSize ? (
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-lg ${tonePillClass(
                        "neutral",
                        dark
                      )}`}
                    >
                      {radarData.squadAttributeGaps.teamName} ·{" "}
                      {radarData.squadAttributeGaps.sampleSize} cầu thủ (RAM Live)
                    </span>
                  ) : null}
                </div>
                <p className="text-xs ink-secondary mt-1">
                  {gapVerdict.overallLabel} — {gapVerdict.recruitmentAdvice}
                </p>
              </div>

              {/* Category averages */}
              <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                {gapVerdict.categoryAverages.physical !== null && (
                  <div className="surface-elevated rounded-xl px-3 py-1.5">
                    <span className="ink-muted">Thể chất: </span>
                    <strong className="ink-primary">
                      {gapVerdict.categoryAverages.physical.toFixed(1)}
                    </strong>
                  </div>
                )}
                {gapVerdict.categoryAverages.technical !== null && (
                  <div className="surface-elevated rounded-xl px-3 py-1.5">
                    <span className="ink-muted">Kỹ thuật: </span>
                    <strong className="ink-primary">
                      {gapVerdict.categoryAverages.technical.toFixed(1)}
                    </strong>
                  </div>
                )}
                {gapVerdict.categoryAverages.mental !== null && (
                  <div className="surface-elevated rounded-xl px-3 py-1.5">
                    <span className="ink-muted">Tinh thần: </span>
                    <strong className="ink-primary">
                      {gapVerdict.categoryAverages.mental.toFixed(1)}
                    </strong>
                  </div>
                )}
              </div>
            </div>

            {gapVerdict.items.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <Flame className="w-8 h-8 ink-muted mx-auto opacity-60" />
                <div className="text-sm font-medium ink-primary">
                  Chưa có dữ liệu chỉ số RAM cho đội 1
                </div>
                <div className="text-xs ink-muted">
                  Đảm bảo RAM Turbo đã sẵn sàng và bạn đang dẫn dắt một CLB trong FM27.
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {gapVerdict.items.map((item) => {
                  const st = gapSeverityStyle(item.severity, dark);
                  const fillPct = Math.min(100, Math.round((item.squadAverage / 20) * 100));
                  const benchPct = Math.min(100, Math.round((item.benchmark / 20) * 100));
                  const signedGap =
                    item.gap > 0
                      ? `+${item.gap.toFixed(1)}`
                      : item.gap.toFixed(1);

                  return (
                    <div
                      key={item.key}
                      className="surface-elevated rounded-xl p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {item.gap < -0.5 ? (
                            <TrendingDown className="w-4 h-4 text-rose-400 shrink-0" />
                          ) : item.gap >= 0.75 ? (
                            <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <Zap className="w-4 h-4 text-sky-400 shrink-0" />
                          )}
                          <span className="text-xs font-bold ink-primary truncate">
                            {item.label}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className={`text-xs font-bold ${st.valueCls}`}>
                            {item.squadAverage.toFixed(1)} ({signedGap})
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${st.badgeCls}`}
                          >
                            {st.label}
                          </span>
                        </div>
                      </div>

                      {/* Bar with Elite Benchmark Marker */}
                      <div className="relative h-2.5 w-full rounded-full surface-well overflow-hidden">
                        <div
                          style={{ width: `${fillPct}%` }}
                          className={`h-full rounded-full transition-all duration-300 ${st.barCls}`}
                        />
                        <div
                          style={{ left: `${benchPct}%` }}
                          className={`absolute top-0 bottom-0 w-0.5 ${
                            dark ? "bg-white/85" : "bg-slate-900/55"
                          }`}
                          title={`Chuẩn Elite: ${item.benchmark}`}
                        />
                      </div>

                      <div className="text-[11px] ink-muted leading-snug">
                        {item.recommendation}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SecretIntelRadarView;
