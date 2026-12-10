import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  BadgeDollarSign,
  Building2,
  Calculator,
  CalendarClock,
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  Globe2,
  Handshake,
  Info,
  Layers,
  Loader2,
  Pencil,
  PieChart,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
  WifiOff,
  X,
} from "lucide-react";
import type { ClubSummary, SquadPlayer, WagePeriod } from "../types";
import {
  formatWageByPeriod,
  getWagePeriodLabel,
  getWagePeriodSuffix,
} from "../utils/displayUnits";
import {
  buildFallbackFinancesFromSquad,
  computeClauseCashoutAdvice,
  computeFinanceHealth,
  computeWageTiers,
  detectCurrencySymbol,
  formatCurrencyCompact,
  WAGE_TIER_META,
  type ClauseAdviceItem,
  type FinanceGrade,
  type FinanceRadarResponse,
  type WageAnomalyKind,
  type WageRosterItem,
  type WageTierKey,
} from "../utils/financeRadar";
import { WageValueScatterChart } from "./charts/WageValueScatterChart";
import { ContractCliffChart } from "./charts/ContractCliffChart";
import { FinanceEditPanel } from "./FinanceEditPanel";
import { ContractAdvisorPanel } from "./ContractAdvisorPanel";
import { WorldClubFinancePanel } from "./entity/WorldClubFinancePanel";
import {
  MultiSortChainBar,
  MultiSortToggleButton,
  SortHeaderIndicator,
} from "./MultiSortBar";
import {
  compareBySortRules,
  usePersistedMultiSort,
  type SortDirection,
  type SortRule,
} from "../utils/tableSort";

export interface FinanceRadarViewProps {
  dark: boolean;
  connected: boolean;
  club: ClubSummary | null;
  gameDate?: string;
  squad?: SquadPlayer[];
  bridgeVersion?: string;
  currencySymbol?: string;
  wagePeriod?: WagePeriod;
  myClubUid?: number;
  myClubRefKey?: string;
  myClubName?: string;
  onFetchFinances: (force?: boolean) => Promise<FinanceRadarResponse | null>;
  onOpenEntity: (refKey: string, name: string, kind?: "person" | "club") => void;
  onOpenClub?: (refKey: string, name: string, uid?: number) => void;
  onOpenClubEditor?: () => void;
  renderAvatar?: (
    uid: number,
    name: string,
    kind: "person" | "club"
  ) => React.ReactNode;
}

type FinanceTopTab = "radar" | "world" | "contract";
type FinanceSubTab = "pyramid" | "clauses" | "ffp";
type WageSortKey =
  | "name"
  | "age"
  | "ca"
  | "weeklyWage"
  | "annualWage"
  | "sharePct"
  | "costPerCa"
  | "monthsLeft";
type ClauseFilterMode = "all" | "incoming" | "outgoing" | "cashout";

const TIER_BAR_COLORS: Record<WageTierKey, { fill: string; pillLight: string; pillDark: string; dot: string }> = {
  superstar: {
    fill: "#f43f5e",
    pillLight: "bg-rose-500/14 text-rose-700",
    pillDark: "bg-rose-500/18 text-rose-300",
    dot: "bg-rose-500",
  },
  core: {
    fill: "#f59e0b",
    pillLight: "bg-amber-500/15 text-amber-700",
    pillDark: "bg-amber-500/18 text-amber-300",
    dot: "bg-amber-500",
  },
  rotation: {
    fill: "#0ea5e9",
    pillLight: "bg-sky-500/14 text-sky-700",
    pillDark: "bg-sky-500/18 text-sky-300",
    dot: "bg-sky-500",
  },
  youth: {
    fill: "#10b981",
    pillLight: "bg-emerald-500/14 text-emerald-700",
    pillDark: "bg-emerald-500/18 text-emerald-300",
    dot: "bg-emerald-500",
  },
};

function normalizeSearchText(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[đð]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function getGradeVisual(grade: FinanceGrade, dark: boolean): {
  stroke: string;
  pillClass: string;
} {
  if (grade === "A+" || grade === "A") {
    return {
      stroke: "#10b981",
      pillClass: dark
        ? "bg-emerald-500/18 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700",
    };
  }
  if (grade === "B+" || grade === "B") {
    return {
      stroke: "#0ea5e9",
      pillClass: dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700",
    };
  }
  if (grade === "C") {
    return {
      stroke: "#f59e0b",
      pillClass: dark
        ? "bg-amber-500/18 text-amber-300"
        : "bg-amber-500/15 text-amber-700",
    };
  }
  return {
    stroke: "#f43f5e",
    pillClass: dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700",
  };
}

function getPositionBadgeClass(position: string, dark: boolean): string {
  const norm = normalizeSearchText(position);
  const primary = norm.split(/[,/]/)[0]?.trim() || norm;
  if (/^(gk|tm|goalkeeper)\b/.test(primary)) {
    return dark ? "bg-amber-400/16 text-amber-300" : "bg-amber-500/15 text-amber-700";
  }
  if (/^(d|dc|dl|dr|wb|wbl|wbr|sw|def)\b/.test(primary)) {
    return dark ? "bg-sky-400/16 text-sky-300" : "bg-sky-500/14 text-sky-700";
  }
  if (/^(dm|m|mc|ml|mr|am|amc|aml|amr|mid)\b/.test(primary)) {
    return dark
      ? "bg-emerald-400/16 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (/^(st|sc|cf|fc|fw|s|f|striker)\b/.test(primary)) {
    return dark ? "bg-rose-400/16 text-rose-300" : "bg-rose-500/14 text-rose-700";
  }
  return "surface-elevated ink-secondary";
}

function formatExpiryLabel(expiry: string): string {
  if (!expiry) return "—";
  const iso = expiry.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return expiry;
}

function formatPaDisplay(pa: number): string {
  if (pa < 0 && pa >= -10) return `${pa}`;
  if (pa > 0) return `${pa}`;
  return "—";
}

function HealthScoreRing({
  score,
  grade,
  dark,
}: {
  score: number;
  grade: FinanceGrade;
  dark: boolean;
}) {
  const size = 54;
  const strokeWidth = 5;
  const center = size / 2;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const dash = (clamped / 100) * circumference;
  const visual = getGradeVisual(grade, dark);

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      title={`Điểm sức khỏe tài chính ${clamped}/100 (${grade})`}
    >
      <svg width={size} height={size} aria-label={`Điểm tài chính ${clamped}/100`}>
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)"}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={visual.stroke}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
          transform={`rotate(-90 ${center} ${center})`}
          style={{
            transition: "stroke-dasharray 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[14px] leading-none font-extrabold tabular-nums ink-primary">
          {clamped}
        </span>
        <span className="text-[8.5px] leading-none font-semibold mt-0.5 ink-muted">
          {grade}
        </span>
      </div>
    </div>
  );
}

export function FinanceRadarView({
  dark,
  connected,
  club,
  gameDate,
  squad = [],
  bridgeVersion,
  currencySymbol,
  wagePeriod,
  myClubUid,
  myClubRefKey,
  myClubName,
  onFetchFinances,
  onOpenEntity,
  onOpenClub,
  onOpenClubEditor,
  renderAvatar,
}: FinanceRadarViewProps) {
  const [topTab, setTopTab] = useState<FinanceTopTab>("radar");
  const [activeTab, setActiveTab] = useState<FinanceSubTab>("pyramid");
  const activeWagePeriod: WagePeriod = wagePeriod ?? "weekly";
  const wagePeriodLabelLower = getWagePeriodLabel(activeWagePeriod).toLowerCase();
  const [liveData, setLiveData] = useState<FinanceRadarResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Tab 1 state
  const [wageSearch, setWageSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<WageTierKey | "all">("all");
  const [anomalyFilter, setAnomalyFilter] = useState<WageAnomalyKind | "all">("all");

  const wageSortKeys = useMemo<readonly WageSortKey[]>(
    () => [
      "name",
      "age",
      "ca",
      "weeklyWage",
      "annualWage",
      "sharePct",
      "costPerCa",
      "monthsLeft",
    ],
    []
  );
  const wageDefaultRules = useMemo<readonly SortRule<WageSortKey>[]>(
    () => [{ key: "weeklyWage", dir: "desc" }],
    []
  );
  const wageAscKeys = useMemo<readonly WageSortKey[]>(
    () => ["name", "monthsLeft"],
    []
  );
  const wageSortLabels = useMemo<Record<WageSortKey, string>>(
    () => ({
      name: "Cầu thủ",
      age: "Tuổi",
      ca: "CA / PA",
      weeklyWage: `Lương ${wagePeriodLabelLower}`,
      annualWage: "Lương năm",
      sharePct: "% Quỹ lương",
      costPerCa: "Chi phí / CA",
      monthsLeft: "Hạn HĐ",
    }),
    [wagePeriodLabelLower]
  );
  const wageSort = usePersistedMultiSort<WageSortKey>({
    storageKey: "fm27.sort.finance.wages.v1",
    validKeys: wageSortKeys,
    defaultRules: wageDefaultRules,
    defaultAscKeys: wageAscKeys,
  });

  // Tab 2 state
  const [clauseSearch, setClauseSearch] = useState("");
  const [clauseFilter, setClauseFilter] = useState<ClauseFilterMode>("all");

  // Tab 3 state
  const [selectedReliefHorizon, setSelectedReliefHorizon] = useState<6 | 12 | 24>(12);

  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshFinances = useCallback(async (force = false) => {
    if (!connected) {
      setLiveData(null);
      setFetchError(null);
      return;
    }
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setFetchError(null);
    try {
      const res = await onFetchFinances(force);
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      if (res && res.ok) {
        setLiveData(res);
      } else {
        setLiveData(null);
        if (res?.error) setFetchError(res.error);
      }
    } catch (err) {
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      setLiveData(null);
      setFetchError(
        err instanceof Error ? err.message : "Không thể tải dữ liệu tài chính từ Bridge"
      );
    } finally {
      if (mountedRef.current && reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [connected, onFetchFinances]);

  useEffect(() => {
    void refreshFinances();
  }, [refreshFinances, club?.uid]);

  const fallbackData = useMemo(
    () => buildFallbackFinancesFromSquad(squad, club, gameDate || ""),
    [squad, club, gameDate]
  );

  const financeData = useMemo<FinanceRadarResponse>(() => {
    if (!liveData || !liveData.ok) return fallbackData;
    const mergedRoster =
      liveData.wageRoster && liveData.wageRoster.length > 0
        ? liveData.wageRoster
        : fallbackData.wageRoster;
    const mergedWeekly =
      liveData.summary.weeklyWageBill > 0
        ? liveData.summary.weeklyWageBill
        : fallbackData.summary.weeklyWageBill;
    const mergedAnnual =
      liveData.summary.annualWageBill > 0
        ? liveData.summary.annualWageBill
        : mergedWeekly * 52;
    const mergedCurrency =
      liveData.summary.currencySymbol ||
      detectCurrencySymbol(
        club?.remainingWageText,
        mergedRoster.find((p) => p.valueRange)?.valueRange
      );

    return {
      ...liveData,
      clubName: liveData.clubName || club?.name || fallbackData.clubName,
      gameDate: liveData.gameDate || gameDate || "",
      summary: {
        ...liveData.summary,
        balance:
          liveData.summary.balance !== 0
            ? liveData.summary.balance
            : fallbackData.summary.balance,
        transferBudget:
          liveData.summary.transferBudget !== 0
            ? liveData.summary.transferBudget
            : fallbackData.summary.transferBudget,
        wageBudget:
          liveData.summary.wageBudget > 0
            ? liveData.summary.wageBudget
            : fallbackData.summary.wageBudget,
        weeklyWageBill: mergedWeekly,
        annualWageBill: mergedAnnual,
        currencySymbol: mergedCurrency,
      },
      wageRoster: mergedRoster,
      isFallback: false,
    };
  }, [liveData, fallbackData, club, gameDate]);

  const currency = currencySymbol || financeData.summary.currencySymbol || "£";
  const formatPeriodicWage = useCallback(
    (weeklyAmount: number): string => {
      if (!Number.isFinite(weeklyAmount) || weeklyAmount <= 0) {
        return formatCurrencyCompact(0, currency, getWagePeriodSuffix(activeWagePeriod));
      }
      return (
        formatWageByPeriod(weeklyAmount, currency, activeWagePeriod) ??
        formatCurrencyCompact(weeklyAmount, currency, getWagePeriodSuffix(activeWagePeriod))
      );
    },
    [currency, activeWagePeriod]
  );

  const effectiveMyClubUid =
    myClubUid ?? (club && club.uid > 0 ? club.uid : undefined);
  const effectiveMyClubRefKey =
    myClubRefKey ?? (club && club.uid > 0 ? `c_${club.uid}` : undefined);
  const effectiveMyClubName =
    myClubName ?? club?.name ?? financeData.clubName;

  const handleOpenWorldClub = useCallback(
    (refKey: string, name: string, uid?: number) => {
      if (onOpenClub) {
        onOpenClub(refKey, name, uid);
      } else {
        onOpenEntity(refKey, name, "club");
      }
    },
    [onOpenClub, onOpenEntity]
  );
  const wageAnalysis = useMemo(
    () => computeWageTiers(financeData.wageRoster),
    [financeData.wageRoster]
  );
  const effectiveSquad = useMemo<SquadPlayer[]>(() => {
    const wageByRef = new Map<string, number>();
    for (const row of financeData.wageRoster) {
      if (row.refKey && row.weeklyWage > 0) {
        wageByRef.set(row.refKey, row.weeklyWage);
      }
    }
    if (Array.isArray(squad) && squad.length > 0) {
      return squad.map((player) => {
        const rosterWage = wageByRef.get(player.refKey);
        const missingWage =
          player.wage === undefined ||
          player.wage === "" ||
          player.wage === 0;
        if (missingWage && rosterWage && rosterWage > 0) {
          return { ...player, wage: rosterWage };
        }
        return player;
      });
    }
    return financeData.wageRoster.map((item) => ({
      refKey: item.refKey,
      uid: item.uid,
      name: item.name,
      sortName: item.name,
      ca: item.ca,
      pa: item.pa,
      height: 0,
      squadNumber: 0,
      position: item.position,
      age: item.age,
      wage: item.weeklyWage,
      value: item.valueRange,
      contractExpiry: item.contractExpiry,
      isLoanIn: item.isLoanIn,
    }));
  }, [squad, financeData.wageRoster]);
  const clausePortfolio = useMemo(
    () => computeClauseCashoutAdvice(financeData.clauses),
    [financeData.clauses]
  );
  const health = useMemo(
    () => computeFinanceHealth(financeData.summary, financeData.wageRoster),
    [financeData.summary, financeData.wageRoster]
  );

  const totalSponsorshipAnnual = useMemo(
    () => financeData.sponsors.reduce((s, item) => s + item.annualAmount, 0),
    [financeData.sponsors]
  );

  const debtsList = useMemo(
    () => (Array.isArray(financeData.debts) ? financeData.debts : []),
    [financeData.debts]
  );
  const totalDebtRemaining = useMemo(
    () => debtsList.reduce((s, item) => s + Math.max(0, item.remainingAmount || 0), 0),
    [debtsList]
  );
  const totalDebtMonthly = useMemo(
    () => debtsList.reduce((s, item) => s + Math.max(0, item.monthlyPayment || 0), 0),
    [debtsList]
  );

  // Filtered & sorted wage roster
  const filteredRoster = useMemo(() => {
    const q = normalizeSearchText(wageSearch);
    const totalWeekly = wageAnalysis.totalWeekly;

    const list = financeData.wageRoster.filter((p) => {
      if (tierFilter !== "all" && p.tier !== tierFilter) return false;
      if (anomalyFilter !== "all") {
        const an = wageAnalysis.anomalyByRefKey[p.refKey];
        if (!an || an.kind !== anomalyFilter) return false;
      }
      if (q) {
        const hay = normalizeSearchText(`${p.name} ${p.position} ${p.playingTime || ""}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const compareWageField = (
      a: WageRosterItem,
      b: WageRosterItem,
      key: WageSortKey,
      dir: SortDirection
    ): number => {
      const sign = dir === "asc" ? 1 : -1;
      switch (key) {
        case "name":
          return a.name.localeCompare(b.name, "vi") * sign;
        case "age":
          return (a.age - b.age) * sign;
        case "ca":
          return (a.ca - b.ca) * sign;
        case "weeklyWage":
          return (a.weeklyWage - b.weeklyWage) * sign;
        case "annualWage":
          return (a.annualWage - b.annualWage) * sign;
        case "sharePct": {
          const sa = totalWeekly > 0 ? a.weeklyWage / totalWeekly : 0;
          const sb = totalWeekly > 0 ? b.weeklyWage / totalWeekly : 0;
          return (sa - sb) * sign;
        }
        case "costPerCa": {
          const caA = a.ca > 0 ? a.weeklyWage / a.ca : -1;
          const caB = b.ca > 0 ? b.weeklyWage / b.ca : -1;
          return (caA - caB) * sign;
        }
        case "monthsLeft": {
          const ma = a.monthsLeft >= 0 ? a.monthsLeft : 9999;
          const mb = b.monthsLeft >= 0 ? b.monthsLeft : 9999;
          return (ma - mb) * sign;
        }
      }
    };

    return [...list].sort((a, b) =>
      compareBySortRules(
        a,
        b,
        wageSort.rules,
        compareWageField,
        (x, y) => y.weeklyWage - x.weeklyWage || x.name.localeCompare(y.name, "vi")
      )
    );
  }, [
    financeData.wageRoster,
    wageSearch,
    tierFilter,
    anomalyFilter,
    wageSort.rules,
    wageAnalysis.totalWeekly,
    wageAnalysis.anomalyByRefKey,
  ]);

  const handleSortClick = (key: WageSortKey, e?: React.MouseEvent) => {
    wageSort.onHeaderClick(key, e);
  };

  // Filtered clauses
  const filteredIncomingClauses = useMemo(() => {
    if (clauseFilter === "outgoing") return [];
    const q = normalizeSearchText(clauseSearch);
    return clausePortfolio.incoming.filter((item) => {
      if (clauseFilter === "cashout" && item.action !== "cashout") return false;
      if (!q) return true;
      const hay = normalizeSearchText(
        `${item.clause.playerName} ${item.clause.otherClub} ${item.clause.clauseType} ${item.clause.notes}`
      );
      return hay.includes(q);
    });
  }, [clausePortfolio.incoming, clauseFilter, clauseSearch]);

  const filteredOutgoingClauses = useMemo(() => {
    if (clauseFilter === "incoming" || clauseFilter === "cashout") return [];
    const q = normalizeSearchText(clauseSearch);
    return clausePortfolio.outgoing.filter((item) => {
      if (!q) return true;
      const hay = normalizeSearchText(
        `${item.clause.playerName} ${item.clause.otherClub} ${item.clause.clauseType} ${item.clause.notes}`
      );
      return hay.includes(q);
    });
  }, [clausePortfolio.outgoing, clauseFilter, clauseSearch]);

  const anomalyCounts = useMemo(() => {
    let burden = 0;
    let bargain = 0;
    let expiring = 0;
    for (const a of wageAnalysis.anomalies) {
      if (a.kind === "burden") burden += 1;
      else if (a.kind === "bargain") bargain += 1;
      else if (a.kind === "expiring_high") expiring += 1;
    }
    return { burden, bargain, expiring };
  }, [wageAnalysis.anomalies]);

  const activeReliefHorizon = useMemo(
    () =>
      wageAnalysis.expiringRelief.horizons.find(
        (h) => h.months === selectedReliefHorizon
      ) ?? wageAnalysis.expiringRelief.horizons[1],
    [wageAnalysis.expiringRelief.horizons, selectedReliefHorizon]
  );

  const wageUsagePct = Math.max(0, health.wageUtilizationPct);
  const wageUsageBarWidth = Math.min(100, wageUsagePct);
  const wageUsageColor =
    wageUsagePct > 100
      ? "bg-rose-500"
      : wageUsagePct > 90
      ? "bg-amber-500"
      : "bg-emerald-500";

  const gradeVisual = getGradeVisual(health.grade, dark);

  const handleOpenClubFinanceEditor = () => {
    if (onOpenClubEditor) {
      onOpenClubEditor();
      return;
    }
    if (club && club.uid > 0) {
      onOpenEntity(`c_${club.uid}`, club.name, "club");
    }
  };

  const handleOpenPlayer = useCallback(
    (refKey: string, name: string) => {
      onOpenEntity(refKey, name, "person");
    },
    [onOpenEntity]
  );

  if (!connected && squad.length === 0 && !club) {
    return (
      <div className="p-6 max-w-4xl mx-auto animate-enter">
        <div className="surface-card rounded-2xl p-10 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl surface-elevated flex items-center justify-center ink-muted">
            <WifiOff className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold ink-primary">
            Chưa kết nối tới FM27 Studio Bridge
          </h2>
          <p className="text-sm ink-secondary max-w-md">
            Hãy mở save Football Manager 27 để Radar Tài chính phân tích trực tiếp số dư CLB,
            kim tự tháp quỹ lương, điều khoản chuyển nhượng và tuân thủ FFP/PSR.
          </p>
        </div>
      </div>
    );
  }

  const renderSortIcon = (key: WageSortKey) => {
    const idx = wageSort.getRuleIndex(key);
    const rule = wageSort.getRule(key);
    return <SortHeaderIndicator ruleIndex={idx} dir={rule?.dir} />;
  };
  const wageSortTip =
    "Click để sắp xếp · Giữ Shift+Click (hoặc bật Đa cột) để sắp xếp nhiều cột theo thứ tự 1, 2, 3...";

  const renderClauseCard = (item: ClauseAdviceItem) => {
    const { clause } = item;
    const isIncoming = clause.direction === "incoming";

    const badgeClass =
      item.action === "cashout"
        ? dark
          ? "bg-emerald-500/20 text-emerald-300"
          : "bg-emerald-500/15 text-emerald-700"
        : item.action === "hold"
        ? dark
          ? "bg-sky-500/20 text-sky-300"
          : "bg-sky-500/14 text-sky-700"
        : item.action === "liability"
        ? dark
          ? "bg-rose-500/20 text-rose-300"
          : "bg-rose-500/14 text-rose-700"
        : dark
        ? "bg-amber-500/18 text-amber-300"
        : "bg-amber-500/15 text-amber-700";

    return (
      <div
        key={clause.id}
        className="surface-card-interactive rounded-2xl p-4 flex flex-col gap-2.5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {clause.playerRefKey ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenEntity(
                      clause.playerRefKey,
                      clause.playerName || "Cầu thủ",
                      "person"
                    )
                  }
                  className="text-sm font-bold ink-primary hover:text-accent transition-colors inline-flex items-center gap-1 cursor-pointer"
                >
                  <span className="truncate">
                    {clause.playerName || "Điều khoản CLB"}
                  </span>
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
                </button>
              ) : (
                <span className="text-sm font-bold ink-primary truncate">
                  {clause.playerName || "Điều khoản CLB"}
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold ${badgeClass}`}
              >
                {item.actionLabel}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs ink-secondary mt-1 flex-wrap">
              <span className="font-medium ink-primary">{clause.clauseType}</span>
              {clause.otherClub && (
                <>
                  <span className="ink-muted">·</span>
                  <span>
                    {isIncoming ? "Từ" : "Trả cho"}{" "}
                    <strong className="ink-primary font-semibold">
                      {clause.otherClub}
                    </strong>
                  </span>
                </>
              )}
              {clause.expiryDate && (
                <>
                  <span className="ink-muted">·</span>
                  <span className="ink-muted tabular-nums">
                    Hạn: {formatExpiryLabel(clause.expiryDate)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            {clause.percentage > 0 && (
              <div className="text-base font-extrabold tabular-nums text-accent">
                {clause.percentage}%
              </div>
            )}
            {clause.amount > 0 && (
              <div className="text-sm font-bold tabular-nums ink-primary">
                {formatCurrencyCompact(clause.amount, currency)}
              </div>
            )}
            {clause.buyoutValue > 0 && (
              <div className="text-[11px] font-semibold tabular-nums ink-secondary mt-0.5">
                Buyout: {formatCurrencyCompact(clause.buyoutValue, currency)}
              </div>
            )}
          </div>
        </div>

        <p className="text-xs ink-secondary leading-relaxed surface-well rounded-xl px-3 py-2">
          {item.rationale}
        </p>

        {clause.notes && clause.notes !== clause.clauseType && (
          <div className="text-[11px] ink-muted truncate" title={clause.notes}>
            Ghi chú: {clause.notes}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="p-5 sm:p-6 max-w-[1440px] mx-auto space-y-5 animate-enter">
      {/* ==================== TOP-LEVEL 3-TAB PILL SWITCHER ==================== */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Chế độ xem Tài chính"
          className="surface-well p-1 rounded-2xl inline-flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            role="tab"
            aria-selected={topTab === "radar"}
            onClick={() => setTopTab("radar")}
            className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              topTab === "radar"
                ? "surface-card ink-primary"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <BadgeDollarSign className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>Radar Tài chính CLB</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={topTab === "world"}
            onClick={() => setTopTab("world")}
            className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              topTab === "world"
                ? "surface-card ink-primary"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Globe2 className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>Soi &amp; So sánh CLB Thế giới</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={topTab === "contract"}
            onClick={() => setTopTab("contract")}
            className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              topTab === "contract"
                ? "surface-card ink-primary"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Calculator className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>Cố vấn Hợp đồng &amp; FFP</span>
          </button>
        </div>
      </div>

      {topTab === "world" ? (
        <WorldClubFinancePanel
          dark={dark}
          connected={connected}
          currencySymbol={currency}
          wagePeriod={activeWagePeriod}
          myClubUid={effectiveMyClubUid}
          myClubRefKey={effectiveMyClubRefKey}
          myClubName={effectiveMyClubName}
          onOpenClub={handleOpenWorldClub}
        />
      ) : topTab === "contract" ? (
        <ContractAdvisorPanel
          squad={effectiveSquad}
          clubWeeklyWageBudget={
            financeData.summary.wageBudget > 0
              ? financeData.summary.wageBudget
              : undefined
          }
          clubCurrentWeeklyWageBill={
            financeData.summary.weeklyWageBill > 0
              ? financeData.summary.weeklyWageBill
              : wageAnalysis.totalWeekly
          }
          clubBalance={financeData.summary.balance}
          currencySymbol={currency}
          wagePeriod={activeWagePeriod}
          dark={dark}
        />
      ) : (
        <>
      {/* ==================== HERO HEADER + TOP EXECUTIVE KPI STRIP ==================== */}
      <section className="surface-hero rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {club && renderAvatar ? (
              <div className="w-12 h-12 rounded-2xl surface-elevated flex items-center justify-center overflow-hidden shrink-0">
                {renderAvatar(club.uid, club.name, "club")}
              </div>
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-accent-soft flex items-center justify-center text-accent shrink-0">
                <BadgeDollarSign className="w-6 h-6" />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight ink-primary truncate">
                  Radar Tài chính & Quỹ lương
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    financeData.isFallback
                      ? dark
                        ? "bg-amber-500/18 text-amber-300"
                        : "bg-amber-500/15 text-amber-700"
                      : dark
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      financeData.isFallback ? "bg-amber-400" : "bg-emerald-400"
                    }`}
                  />
                  {financeData.isFallback
                    ? `Phân tích trực tiếp từ Đội hình${
                        bridgeVersion ? ` · Bridge v${bridgeVersion}` : ""
                      }`
                    : "Đồng bộ Bridge trực tiếp"}
                </span>
              </div>

              <div className="flex items-center gap-2 text-xs ink-secondary mt-1 flex-wrap">
                <span className="font-semibold ink-primary">
                  {financeData.clubName}
                </span>
                {financeData.gameDate && (
                  <>
                    <span className="ink-muted">·</span>
                    <span className="tabular-nums">
                      Ngày game: {formatExpiryLabel(financeData.gameDate)}
                    </span>
                  </>
                )}
                <span className="ink-muted">·</span>
                <span className="tabular-nums">
                  {financeData.wageRoster.length} cầu thủ trong quỹ lương
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => void refreshFinances(true)}
              disabled={loading || !connected}
              className="btn-tonal h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Làm mới</span>
            </button>

            {(onOpenClubEditor || (club && club.uid > 0)) && (
              <button
                type="button"
                onClick={handleOpenClubFinanceEditor}
                className="btn-primary h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Mở sửa tài chính CLB</span>
              </button>
            )}
          </div>
        </div>

        {/* 4 Executive KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {/* KPI 1: Club Balance */}
          <div className="surface-card h-full rounded-2xl p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Số dư CLB
              </span>
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                  financeData.summary.balance < 0
                    ? dark
                      ? "bg-rose-500/18 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                    : dark
                    ? "bg-emerald-500/16 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                <Wallet className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div
                className={`text-2xl font-extrabold tracking-tight tabular-nums ${
                  financeData.summary.balance < 0
                    ? dark
                      ? "text-rose-300"
                      : "text-rose-600"
                    : "ink-primary"
                }`}
              >
                {formatCurrencyCompact(financeData.summary.balance, currency)}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] ink-secondary mt-1.5 tabular-nums">
                <span>
                  Dự phóng:{" "}
                  <strong className="ink-primary font-semibold">
                    {formatCurrencyCompact(
                      financeData.summary.projectedBalance,
                      currency
                    )}
                  </strong>
                </span>
                {financeData.summary.netDebt > 0 && (
                  <span className={dark ? "text-rose-300" : "text-rose-600"}>
                    Nợ: {formatCurrencyCompact(financeData.summary.netDebt, currency)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* KPI 2: Transfer Budget */}
          <div className="surface-card h-full rounded-2xl p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Ngân sách CN
              </span>
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                  dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/14 text-sky-700"
                }`}
              >
                <Coins className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="text-2xl font-extrabold tracking-tight tabular-nums ink-primary">
                {formatCurrencyCompact(financeData.summary.transferBudget, currency)}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] ink-secondary mt-1.5 tabular-nums">
                <span>
                  Giữ lại doanh thu bán:{" "}
                  <strong className="ink-primary font-semibold">
                    {financeData.summary.transferRevenuePct}%
                  </strong>
                </span>
                {clausePortfolio.totalBuyoutAvailable > 0 && (
                  <span className="text-accent font-semibold">
                    +{formatCurrencyCompact(clausePortfolio.totalBuyoutAvailable, currency)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* KPI 3: Weekly / Annual Wage Bill + Utilization Bar */}
          <div className="surface-card h-full rounded-2xl p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                {activeWagePeriod === "yearly"
                  ? "Quỹ lương năm"
                  : `Quỹ lương ${wagePeriodLabelLower} / năm`}
              </span>
              <span
                className={`px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums ${
                  wageUsagePct > 100
                    ? dark
                      ? "bg-rose-500/18 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                    : wageUsagePct > 90
                    ? dark
                      ? "bg-amber-500/18 text-amber-300"
                      : "bg-amber-500/15 text-amber-700"
                    : dark
                    ? "bg-emerald-500/16 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                {financeData.summary.wageBudget > 0
                  ? `${wageUsagePct.toFixed(0)}% trần`
                  : "Thực chi"}
              </span>
            </div>

            <div>
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-2xl font-extrabold tracking-tight tabular-nums ink-primary">
                  {formatPeriodicWage(financeData.summary.weeklyWageBill)}
                </span>
                {activeWagePeriod !== "yearly" && (
                  <span className="text-xs font-semibold tabular-nums ink-muted">
                    ({formatCurrencyCompact(financeData.summary.annualWageBill, currency)}
                    /năm)
                  </span>
                )}
              </div>

              <div className="mt-2 space-y-1">
                <div className="h-2 w-full rounded-full surface-well overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${wageUsageColor}`}
                    style={{ width: `${Math.max(4, wageUsageBarWidth)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] ink-secondary tabular-nums">
                  <span>
                    Trần:{" "}
                    {financeData.summary.wageBudget > 0
                      ? formatPeriodicWage(financeData.summary.wageBudget)
                      : "—"}
                  </span>
                  <span
                    className={
                      financeData.summary.wageBudgetRemaining < 0
                        ? dark
                          ? "text-rose-300 font-semibold"
                          : "text-rose-600 font-semibold"
                        : "ink-secondary"
                    }
                  >
                    {financeData.summary.wageBudgetRemaining >= 0 ? "Dư " : "Âm "}
                    {formatPeriodicWage(
                      Math.abs(financeData.summary.wageBudgetRemaining)
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* KPI 4: Financial Health & FFP */}
          <div className="surface-card h-full rounded-2xl p-4 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted block">
                Sức khỏe Tài chính & FFP
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${gradeVisual.pillClass}`}
                >
                  Hạng {health.grade}
                </span>
                <span className="text-xs font-semibold ink-primary truncate">
                  {health.label}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] ink-secondary">
                {health.ffpRisk === "danger" ? (
                  <ShieldAlert
                    className={`w-3.5 h-3.5 shrink-0 ${
                      dark ? "text-rose-400" : "text-rose-600"
                    }`}
                  />
                ) : health.ffpRisk === "watch" ? (
                  <AlertTriangle
                    className={`w-3.5 h-3.5 shrink-0 ${
                      dark ? "text-amber-400" : "text-amber-600"
                    }`}
                  />
                ) : (
                  <ShieldCheck
                    className={`w-3.5 h-3.5 shrink-0 ${
                      dark ? "text-emerald-400" : "text-emerald-600"
                    }`}
                  />
                )}
                <span className="truncate">{health.ffpStatusLabel}</span>
              </div>
            </div>

            <HealthScoreRing score={health.score} grade={health.grade} dark={dark} />
          </div>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="surface-well p-1 rounded-2xl inline-flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab("pyramid")}
              className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                activeTab === "pyramid"
                  ? "surface-card ink-primary"
                  : "ink-secondary hover:ink-primary"
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-accent" />
              <span>Kim tự tháp Quỹ lương & Hiệu suất</span>
              {anomalyCounts.burden > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                    dark
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-rose-500/15 text-rose-700"
                  }`}
                >
                  {anomalyCounts.burden}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("clauses")}
              className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                activeTab === "clauses"
                  ? "surface-card ink-primary"
                  : "ink-secondary hover:ink-primary"
              }`}
            >
              <Scale className="w-3.5 h-3.5 text-accent" />
              <span>Radar Điều khoản</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums surface-elevated ink-secondary">
                {financeData.clauses.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("ffp")}
              className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                activeTab === "ffp"
                  ? "surface-card ink-primary"
                  : "ink-secondary hover:ink-primary"
              }`}
            >
              <PieChart className="w-3.5 h-3.5 text-accent" />
              <span>Tài trợ, Dòng tiền & FFP/PSR</span>
            </button>
          </div>

          {fetchError && financeData.isFallback && (
            <div className="inline-flex items-center gap-1.5 text-[11px] ink-muted">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>Đang dùng chế độ dự phòng từ dữ liệu Đội hình</span>
            </div>
          )}
        </div>
      </section>

      {/* ==================== DIRECT FINANCE, BUDGET SLIDER, VISION & AFFILIATES EDITOR ==================== */}
      <FinanceEditPanel
        dark={dark}
        connected={connected}
        currencySymbol={currency}
        initialBalance={financeData.summary.balance}
        initialTransferBudget={financeData.summary.transferBudget}
        initialWageBudget={financeData.summary.wageBudget}
        onRefreshFinances={() => void refreshFinances(true)}
      />

      {/* ==================== TAB 1: WAGE PYRAMID & WAGE EFFICIENCY ==================== */}
      {activeTab === "pyramid" && (
        <div className="space-y-5 animate-enter">
          {/* Wage Pyramid Stacked Bar Card */}
          <div className="surface-card rounded-3xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-base font-bold ink-primary flex items-center gap-2">
                  <Crown className="w-4 h-4 text-accent" />
                  <span>Cấu trúc Kim tự tháp Quỹ lương</span>
                </h2>
                <p className="text-xs ink-secondary mt-0.5">
                  Phân bổ {formatPeriodicWage(wageAnalysis.totalWeekly)}{" "}
                  ({formatCurrencyCompact(wageAnalysis.totalAnnual, currency)}/năm) theo 4
                  tầng lương · Chi phí trung bình{" "}
                  <strong className="ink-primary font-semibold tabular-nums">
                    {wageAnalysis.avgCostPerCa > 0
                      ? `${formatCurrencyCompact(
                          Math.round(wageAnalysis.avgCostPerCa),
                          currency
                        )}/điểm CA`
                      : "—"}
                  </strong>
                </p>
              </div>

              {tierFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setTierFilter("all")}
                  className="btn-tonal px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Bỏ lọc tầng {WAGE_TIER_META[tierFilter].label}</span>
                </button>
              )}
            </div>

            {/* Horizontal Stacked Bar */}
            <div className="space-y-2">
              <div className="h-5 w-full rounded-2xl surface-well overflow-hidden flex gap-0.5 p-0.5">
                {wageAnalysis.tiers.map((t) => {
                  if (t.sharePct <= 0) return null;
                  const active = tierFilter === "all" || tierFilter === t.tier;
                  return (
                    <button
                      key={t.tier}
                      type="button"
                      onClick={() =>
                        setTierFilter((cur) => (cur === t.tier ? "all" : t.tier))
                      }
                      title={`${t.label}: ${t.count} cầu thủ · ${formatPeriodicWage(
                        t.weeklyTotal
                      )} (${t.sharePct.toFixed(1)}%)`}
                      className="h-full first:rounded-l-xl last:rounded-r-xl transition-all duration-300 cursor-pointer flex items-center justify-center overflow-hidden"
                      style={{
                        width: `${Math.max(t.sharePct, 2.5)}%`,
                        backgroundColor: TIER_BAR_COLORS[t.tier].fill,
                        opacity: active ? 1 : 0.25,
                      }}
                    >
                      {t.sharePct >= 11 && (
                        <span className="text-[10px] font-extrabold text-white tabular-nums drop-shadow-xs px-1 truncate">
                          {t.sharePct.toFixed(0)}%
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4 Interactive Tier Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {wageAnalysis.tiers.map((t) => {
                const isSelected = tierFilter === t.tier;
                const colors = TIER_BAR_COLORS[t.tier];
                return (
                  <button
                    key={t.tier}
                    type="button"
                    onClick={() =>
                      setTierFilter((cur) => (cur === t.tier ? "all" : t.tier))
                    }
                    className={`text-left rounded-2xl p-3.5 transition-all cursor-pointer ${
                      isSelected
                        ? "bg-accent-soft"
                        : "btn-tonal"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${colors.dot}`}
                        />
                        <span className="text-xs font-bold ink-primary truncate">
                          {t.label}
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold tabular-nums ${
                          dark ? colors.pillDark : colors.pillLight
                        }`}
                      >
                        {t.sharePct.toFixed(1)}%
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-baseline justify-between gap-2">
                      <span className="text-lg font-extrabold tabular-nums ink-primary">
                        {formatPeriodicWage(t.weeklyTotal)}
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums ink-muted">
                        {t.count} cầu thủ
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between text-[11px] ink-secondary tabular-nums">
                      <span>
                        TB: {formatPeriodicWage(Math.round(t.avgWage))}
                      </span>
                      <span>
                        {t.avgCa > 0 ? `CA TB ${t.avgCa.toFixed(0)}` : "CA —"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Visual Analytics Grid: Wage vs Ability Matrix & Contract Expiry Cliff */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <WageValueScatterChart
              roster={financeData.wageRoster}
              currency={currency}
              dark={dark}
              loading={loading && financeData.wageRoster.length === 0}
              anomalyByRefKey={wageAnalysis.anomalyByRefKey}
              onOpenPlayer={handleOpenPlayer}
            />
            <ContractCliffChart
              roster={financeData.wageRoster}
              gameDate={financeData.gameDate}
              currency={currency}
              totalWeeklyWageBill={wageAnalysis.totalWeekly}
              dark={dark}
              loading={loading && financeData.wageRoster.length === 0}
              onOpenPlayer={handleOpenPlayer}
            />
          </div>

          {/* Sortable Wage Efficiency Table Card */}
          <div className="surface-card rounded-3xl overflow-hidden">
            {/* Table Toolbar */}
            <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setAnomalyFilter("all")}
                  className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center transition-all cursor-pointer whitespace-nowrap ${
                    anomalyFilter === "all"
                      ? "btn-primary"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  Tất cả ({financeData.wageRoster.length})
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setAnomalyFilter((cur) => (cur === "burden" ? "all" : "burden"))
                  }
                  className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    anomalyFilter === "burden"
                      ? dark
                        ? "bg-rose-500/25 text-rose-200"
                        : "bg-rose-500/20 text-rose-800"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <Flame className="w-3.5 h-3.5 text-rose-500" />
                  <span>Gánh nặng lương ({anomalyCounts.burden})</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setAnomalyFilter((cur) => (cur === "bargain" ? "all" : "bargain"))
                  }
                  className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    anomalyFilter === "bargain"
                      ? dark
                        ? "bg-emerald-500/25 text-emerald-200"
                        : "bg-emerald-500/20 text-emerald-800"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Siêu hời · Gia hạn ({anomalyCounts.bargain})</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setAnomalyFilter((cur) =>
                      cur === "expiring_high" ? "all" : "expiring_high"
                    )
                  }
                  className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    anomalyFilter === "expiring_high"
                      ? dark
                        ? "bg-amber-500/25 text-amber-200"
                        : "bg-amber-500/20 text-amber-800"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5 text-amber-500" />
                  <span>Sắp hết HĐ ({anomalyCounts.expiring})</span>
                </button>
              </div>

              <div className="flex items-center gap-2 w-full lg:w-auto">
                <MultiSortToggleButton sort={wageSort} />
                <div className="surface-well rounded-xl h-9 px-3 flex items-center gap-2 flex-1 lg:w-72">
                  <Search className="w-4 h-4 ink-muted shrink-0" />
                  <input
                    type="text"
                    value={wageSearch}
                    onChange={(e) => setWageSearch(e.target.value)}
                    placeholder="Tìm cầu thủ, vị trí..."
                    className="bg-transparent text-xs ink-primary placeholder:ink-muted w-full outline-none"
                  />
                  {wageSearch && (
                    <button
                      type="button"
                      onClick={() => setWageSearch("")}
                      className="ink-muted hover:ink-primary cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <MultiSortChainBar sort={wageSort} labels={wageSortLabels} />

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[920px]">
                <thead>
                  <tr className="surface-well text-[11px] font-semibold uppercase tracking-wider ink-muted">
                    <th className="py-3 pl-5 pr-3">
                      <button
                        type="button"
                        title={wageSortTip}
                        onClick={(e) => handleSortClick("name", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          wageSort.getRuleIndex("name") >= 0
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>Cầu thủ</span>
                        {renderSortIcon("name")}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-center">
                      <button
                        type="button"
                        title={wageSortTip}
                        onClick={(e) => handleSortClick("age", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          wageSort.getRuleIndex("age") >= 0
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>Tuổi</span>
                        {renderSortIcon("age")}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-center">
                      <button
                        type="button"
                        title={wageSortTip}
                        onClick={(e) => handleSortClick("ca", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          wageSort.getRuleIndex("ca") >= 0
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>CA / PA</span>
                        {renderSortIcon("ca")}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right">
                      <button
                        type="button"
                        title={wageSortTip}
                        onClick={(e) => handleSortClick("weeklyWage", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          wageSort.getRuleIndex("weeklyWage") >= 0
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>{wageSortLabels.weeklyWage}</span>
                        {renderSortIcon("weeklyWage")}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right">
                      <button
                        type="button"
                        title={wageSortTip}
                        onClick={(e) => handleSortClick("annualWage", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          wageSort.getRuleIndex("annualWage") >= 0
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>Lương năm</span>
                        {renderSortIcon("annualWage")}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right">
                      <button
                        type="button"
                        title={wageSortTip}
                        onClick={(e) => handleSortClick("sharePct", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          wageSort.getRuleIndex("sharePct") >= 0
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>% Quỹ lương</span>
                        {renderSortIcon("sharePct")}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right">
                      <button
                        type="button"
                        title={wageSortTip}
                        onClick={(e) => handleSortClick("costPerCa", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          wageSort.getRuleIndex("costPerCa") >= 0
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>Chi phí / 1 CA</span>
                        {renderSortIcon("costPerCa")}
                      </button>
                    </th>
                    <th className="py-3 px-3 text-right">
                      <button
                        type="button"
                        title={wageSortTip}
                        onClick={(e) => handleSortClick("monthsLeft", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          wageSort.getRuleIndex("monthsLeft") >= 0
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>Hạn HĐ</span>
                        {renderSortIcon("monthsLeft")}
                      </button>
                    </th>
                    <th className="py-3 pl-3 pr-5 text-right">Cảnh báo</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="py-10 text-center text-sm ink-muted"
                      >
                        Không tìm thấy cầu thủ phù hợp với bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    filteredRoster.map((p) => {
                      const sharePct =
                        wageAnalysis.totalWeekly > 0
                          ? (p.weeklyWage / wageAnalysis.totalWeekly) * 100
                          : 0;
                      const costPerCa = p.ca > 0 ? p.weeklyWage / p.ca : 0;
                      const anomaly = wageAnalysis.anomalyByRefKey[p.refKey];
                      const tierColor = TIER_BAR_COLORS[p.tier || "rotation"];

                      return (
                        <tr
                          key={p.refKey || `${p.uid}-${p.name}`}
                          onClick={() => onOpenEntity(p.refKey, p.name, "person")}
                          className="row-zebra row-interactive cursor-pointer group"
                        >
                          <td className="py-3 pl-5 pr-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {renderAvatar ? (
                                <div className="w-8 h-8 rounded-xl surface-elevated overflow-hidden flex items-center justify-center shrink-0">
                                  {renderAvatar(p.uid, p.name, "person")}
                                </div>
                              ) : (
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${tierColor.dot}`}
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-bold ink-primary group-hover:text-accent transition-colors truncate">
                                    {p.name}
                                  </span>
                                  {p.isLoanIn && (
                                    <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold surface-elevated ink-muted">
                                      Mượn
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  {p.position && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${getPositionBadgeClass(
                                        p.position,
                                        dark
                                      )}`}
                                    >
                                      {p.position}
                                    </span>
                                  )}
                                  <span className="text-[10.5px] ink-muted">
                                    {WAGE_TIER_META[p.tier || "rotation"].label}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 text-center text-xs font-semibold tabular-nums ink-primary">
                            {p.age > 0 ? p.age : "—"}
                          </td>

                          <td className="py-3 px-3 text-center tabular-nums">
                            <span className="text-xs font-extrabold ink-primary">
                              {p.ca > 0 ? p.ca : "—"}
                            </span>
                            <span className="text-[11px] ink-muted">
                              {" "}
                              / {formatPaDisplay(p.pa)}
                            </span>
                          </td>

                          <td className="py-3 px-3 text-right text-xs font-bold tabular-nums ink-primary">
                            {p.weeklyWage > 0
                              ? formatWageByPeriod(
                                  p.weeklyWage,
                                  currency,
                                  activeWagePeriod
                                ) ??
                                formatCurrencyCompact(p.weeklyWage, currency, "/w")
                              : "—"}
                          </td>

                          <td className="py-3 px-3 text-right text-xs font-medium tabular-nums ink-secondary">
                            {p.annualWage > 0
                              ? formatCurrencyCompact(p.annualWage, currency)
                              : "—"}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums">
                            <div className="inline-flex flex-col items-end gap-1">
                              <span className="text-xs font-semibold ink-primary">
                                {sharePct.toFixed(1)}%
                              </span>
                              <div className="w-14 h-1.5 rounded-full surface-well overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${tierColor.dot}`}
                                  style={{
                                    width: `${Math.min(100, sharePct * 4.5)}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right text-xs font-semibold tabular-nums">
                            {costPerCa > 0 ? (
                              <span
                                className={
                                  wageAnalysis.avgCostPerCa > 0 &&
                                  costPerCa >= wageAnalysis.avgCostPerCa * 1.6
                                    ? dark
                                      ? "text-rose-300"
                                      : "text-rose-600"
                                    : wageAnalysis.avgCostPerCa > 0 &&
                                      costPerCa <= wageAnalysis.avgCostPerCa * 0.55
                                    ? dark
                                      ? "text-emerald-300"
                                      : "text-emerald-600"
                                    : "ink-secondary"
                                }
                              >
                                {formatCurrencyCompact(
                                  Math.round(costPerCa),
                                  currency
                                )}
                              </span>
                            ) : (
                              <span className="ink-muted">—</span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums">
                            <div className="text-xs font-medium ink-primary">
                              {formatExpiryLabel(p.contractExpiry)}
                            </div>
                            {p.monthsLeft >= 0 && (
                              <div
                                className={`text-[10.5px] font-semibold ${
                                  p.monthsLeft <= 6
                                    ? dark
                                      ? "text-rose-300"
                                      : "text-rose-600"
                                    : p.monthsLeft <= 12
                                    ? dark
                                      ? "text-amber-300"
                                      : "text-amber-600"
                                    : "ink-muted"
                                }`}
                              >
                                Còn {p.monthsLeft} tháng
                              </div>
                            )}
                          </td>

                          <td className="py-3 pl-3 pr-5 text-right">
                            {anomaly ? (
                              <span
                                title={anomaly.reason}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-bold whitespace-nowrap ${
                                  anomaly.kind === "burden"
                                    ? dark
                                      ? "bg-rose-500/20 text-rose-300"
                                      : "bg-rose-500/14 text-rose-700"
                                    : anomaly.kind === "bargain"
                                    ? dark
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : "bg-emerald-500/14 text-emerald-700"
                                    : dark
                                    ? "bg-amber-500/20 text-amber-300"
                                    : "bg-amber-500/15 text-amber-700"
                                }`}
                              >
                                {anomaly.kind === "burden" ? (
                                  <Flame className="w-3 h-3" />
                                ) : anomaly.kind === "bargain" ? (
                                  <Sparkles className="w-3 h-3" />
                                ) : (
                                  <CalendarClock className="w-3 h-3" />
                                )}
                                <span>{anomaly.badge}</span>
                              </span>
                            ) : (
                              <span className="text-[11px] ink-muted">Cân bằng</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: TRANSFER CLAUSES RADAR ==================== */}
      {activeTab === "clauses" && (
        <div className="space-y-5 animate-enter">
          {/* Clauses KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs ink-muted font-semibold">
                <span>Tiền tiềm năng thu về</span>
                <ArrowDownLeft className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-xl font-extrabold tabular-nums ink-primary mt-2">
                {formatCurrencyCompact(
                  clausePortfolio.totalIncomingPotential,
                  currency
                )}
              </div>
              <div className="text-[11px] ink-secondary mt-1 tabular-nums">
                {clausePortfolio.incoming.length} điều khoản chiều thu
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs ink-muted font-semibold">
                <span>Có thể chốt Buyout ngay</span>
                <Coins className="w-4 h-4 text-accent" />
              </div>
              <div className="text-xl font-extrabold tabular-nums text-accent mt-2">
                {formatCurrencyCompact(
                  clausePortfolio.totalBuyoutAvailable,
                  currency
                )}
              </div>
              <div className="text-[11px] ink-secondary mt-1 tabular-nums">
                {clausePortfolio.cashoutCount} kèo gợi ý bán lại ngay
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs ink-muted font-semibold">
                <span>Nghĩa vụ sắp phải trả</span>
                <ArrowUpRight className="w-4 h-4 text-rose-500" />
              </div>
              <div
                className={`text-xl font-extrabold tabular-nums mt-2 ${
                  clausePortfolio.totalOutgoingLiability > 0
                    ? dark
                      ? "text-rose-300"
                      : "text-rose-600"
                    : "ink-primary"
                }`}
              >
                {formatCurrencyCompact(
                  clausePortfolio.totalOutgoingLiability,
                  currency
                )}
              </div>
              <div className="text-[11px] ink-secondary mt-1 tabular-nums">
                {clausePortfolio.outgoing.length} nghĩa vụ ({clausePortfolio.highLiabilityCount}{" "}
                mức cao)
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs ink-muted font-semibold">
                <span>Sell-on đang nắm giữ</span>
                <TrendingUp className="w-4 h-4 text-sky-500" />
              </div>
              <div className="text-xl font-extrabold tabular-nums ink-primary mt-2">
                {clausePortfolio.holdCount} điều khoản
              </div>
              <div className="text-[11px] ink-secondary mt-1">
                Chờ tăng giá trị chuyển nhượng
              </div>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="surface-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {(
                [
                  { id: "all", label: `Tất cả (${financeData.clauses.length})` },
                  {
                    id: "incoming",
                    label: `Tiền thu về (${clausePortfolio.incoming.length})`,
                  },
                  {
                    id: "cashout",
                    label: `Nên bán lại (${clausePortfolio.cashoutCount})`,
                  },
                  {
                    id: "outgoing",
                    label: `Phải trả (${clausePortfolio.outgoing.length})`,
                  },
                ] as Array<{ id: ClauseFilterMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setClauseFilter(opt.id)}
                  className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center transition-all cursor-pointer whitespace-nowrap ${
                    clauseFilter === opt.id
                      ? "btn-primary"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="surface-well rounded-xl h-9 px-3 flex items-center gap-2 w-full sm:w-72">
              <Search className="w-4 h-4 ink-muted shrink-0" />
              <input
                type="text"
                value={clauseSearch}
                onChange={(e) => setClauseSearch(e.target.value)}
                placeholder="Tìm cầu thủ, CLB, loại điều khoản..."
                className="bg-transparent text-xs ink-primary placeholder:ink-muted w-full outline-none"
              />
              {clauseSearch && (
                <button
                  type="button"
                  onClick={() => setClauseSearch("")}
                  className="ink-muted hover:ink-primary cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Empty State or Split View */}
          {financeData.clauses.length === 0 ? (
            <div className="surface-card rounded-3xl p-10 text-center flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-2xl surface-elevated flex items-center justify-center text-accent">
                <Scale className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold ink-primary">
                Chưa ghi nhận điều khoản chuyển nhượng hoạt động
              </h3>
              <p className="text-xs ink-secondary max-w-lg leading-relaxed">
                {financeData.isFallback
                  ? "Bạn đang dùng Bridge phiên bản cũ chưa mở endpoint /api/club/finances nên danh sách Sell-on, Buy-back và Phí trả sau chưa được đồng bộ trực tiếp. Khi cập nhật Bridge v6.0, toàn bộ điều khoản sẽ tự động hiển thị tại đây cùng gợi ý Nên bán lại hay Giữ."
                  : "CLB hiện không có điều khoản Sell-on, Buy-back hay phí chuyển nhượng trả sau nào đang hoạt động trong kỳ này."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left Column: Incoming */}
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    <span>Tiền sắp thu về ({filteredIncomingClauses.length})</span>
                  </h3>
                  <span className="text-xs font-semibold tabular-nums ink-secondary">
                    Sell-on · Buy-back · Phí cho mượn
                  </span>
                </div>

                {filteredIncomingClauses.length === 0 ? (
                  <div className="surface-card rounded-2xl p-6 text-center text-xs ink-muted">
                    Không có điều khoản chiều thu nào khớp bộ lọc.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredIncomingClauses.map(renderClauseCard)}
                  </div>
                )}
              </div>

              {/* Right Column: Outgoing */}
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                    <span>Nghĩa vụ sắp phải trả ({filteredOutgoingClauses.length})</span>
                  </h3>
                  <span className="text-xs font-semibold tabular-nums ink-secondary">
                    Phí trả góp · Chia % bán lại · Phụ phí
                  </span>
                </div>

                {filteredOutgoingClauses.length === 0 ? (
                  <div className="surface-card rounded-2xl p-6 text-center text-xs ink-muted">
                    Không có nghĩa vụ chiều trả nào khớp bộ lọc.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredOutgoingClauses.map(renderClauseCard)}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: SPONSORS, CASHFLOW & FFP/PSR ==================== */}
      {activeTab === "ffp" && (
        <div className="space-y-5 animate-enter">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* FFP/PSR Compliance Meter & Actionable Recommendations */}
            <div className="xl:col-span-7 surface-card rounded-3xl p-5 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold ink-primary flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-accent" />
                    <span>Thước đo tuân thủ FFP / PSR & Dòng tiền</span>
                  </h2>
                  <p className="text-xs ink-secondary mt-0.5">
                    Đánh giá an toàn tài chính, biên độ FFP và khuyến nghị điều hành
                  </p>
                </div>

                <span
                  className={`px-3 py-1 rounded-xl text-xs font-bold shrink-0 ${
                    health.ffpRisk === "danger"
                      ? dark
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-rose-500/14 text-rose-700"
                      : health.ffpRisk === "watch"
                      ? dark
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-amber-500/15 text-amber-700"
                      : dark
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  {health.ffpStatusLabel}
                </span>
              </div>

              {/* Multi-zone Compliance Bar */}
              <div className="surface-well rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold ink-secondary">
                    Chỉ số an toàn tài chính tổng hợp
                  </span>
                  <span className="font-extrabold tabular-nums ink-primary">
                    {health.score} / 100 · Hạng {health.grade}
                  </span>
                </div>

                <div className="h-3 w-full rounded-full surface-elevated overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      health.score >= 80
                        ? "bg-emerald-500"
                        : health.score >= 60
                        ? "bg-sky-500"
                        : health.score >= 42
                        ? "bg-amber-500"
                        : "bg-rose-500"
                    }`}
                    style={{ width: `${Math.max(5, health.score)}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  <div>
                    <div className="text-[10.5px] ink-muted font-semibold">
                      Biên độ FFP
                    </div>
                    <div
                      className={`text-sm font-bold tabular-nums mt-0.5 ${
                        financeData.summary.ffpMargin < 0
                          ? dark
                            ? "text-rose-300"
                            : "text-rose-600"
                          : "ink-primary"
                      }`}
                    >
                      {financeData.summary.ffpMargin !== 0
                        ? formatCurrencyCompact(financeData.summary.ffpMargin, currency)
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] ink-muted font-semibold">
                      Dự phóng cuối mùa
                    </div>
                    <div className="text-sm font-bold tabular-nums ink-primary mt-0.5">
                      {formatCurrencyCompact(
                        financeData.summary.projectedBalance,
                        currency
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] ink-muted font-semibold">
                      Nợ ròng CLB
                    </div>
                    <div className="text-sm font-bold tabular-nums ink-primary mt-0.5">
                      {financeData.summary.netDebt > 0
                        ? formatCurrencyCompact(financeData.summary.netDebt, currency)
                        : "0"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] ink-muted font-semibold">
                      Đệm quỹ lương
                    </div>
                    <div className="text-sm font-bold tabular-nums ink-primary mt-0.5">
                      {health.runwayMonths !== null
                        ? `${health.runwayMonths} tháng`
                        : "—"}
                    </div>
                  </div>
                </div>

                {financeData.summary.sugarDaddy && (
                  <div className="pt-2 flex items-center gap-2 text-xs ink-secondary">
                    <Award className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>
                      Chủ sở hữu / Đầu tư:{" "}
                      <strong className="ink-primary font-semibold">
                        {financeData.summary.sugarDaddy}
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              {/* Actionable Recommendations */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider ink-muted">
                  Khuyến nghị hành động
                </h3>
                {health.recommendations.map((rec) => {
                  const icon =
                    rec.severity === "critical" ? (
                      <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    ) : rec.severity === "warning" ? (
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    ) : rec.severity === "positive" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                    );
                  return (
                    <div
                      key={rec.id}
                      className="surface-well rounded-2xl p-3.5 flex items-start gap-3"
                    >
                      {icon}
                      <div className="min-w-0">
                        <div className="text-xs font-bold ink-primary">
                          {rec.title}
                        </div>
                        <p className="text-xs ink-secondary mt-0.5 leading-relaxed">
                          {rec.detail}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Expiring Wage Relief Forecast (6m / 12m / 24m) */}
            <div className="xl:col-span-5 surface-card rounded-3xl p-5 flex flex-col gap-4">
              <div>
                <h2 className="text-base font-bold ink-primary flex items-center gap-2">
                  <TrendingDown className="w-4 h-4 text-accent" />
                  <span>Dự báo Giải phóng Quỹ lương</span>
                </h2>
                <p className="text-xs ink-secondary mt-0.5">
                  Lượng quỹ lương tự động giải phóng khi hợp đồng đáo hạn trong 6 / 12 /
                  24 tháng
                </p>
              </div>

              {/* 3 Horizon Cards */}
              <div className="grid grid-cols-3 gap-2.5">
                {wageAnalysis.expiringRelief.horizons.map((h) => {
                  const selected = selectedReliefHorizon === h.months;
                  return (
                    <button
                      key={h.months}
                      type="button"
                      onClick={() => setSelectedReliefHorizon(h.months)}
                      className={`rounded-2xl p-3 text-left transition-all cursor-pointer ${
                        selected
                          ? "bg-accent-soft"
                          : "btn-tonal"
                      }`}
                    >
                      <div className="text-[11px] font-bold ink-secondary">
                        {h.months} tháng
                      </div>
                      <div className="text-base font-extrabold tabular-nums ink-primary mt-1">
                        {formatPeriodicWage(h.weeklySavings)}
                      </div>
                      <div className="text-[10.5px] font-semibold tabular-nums ink-muted mt-0.5">
                        {formatCurrencyCompact(h.annualSavings, currency)}/năm
                      </div>
                      <div className="mt-2 h-1.5 w-full rounded-full surface-elevated overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                          style={{
                            width: `${Math.min(100, Math.max(h.shareOfWageBillPct, h.playerCount > 0 ? 6 : 0))}%`,
                          }}
                        />
                      </div>
                      <div className="text-[10px] font-semibold tabular-nums ink-secondary mt-1">
                        {h.playerCount} HĐ · {h.shareOfWageBillPct.toFixed(1)}%
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Expiring Players in Selected Horizon */}
              <div className="flex-1 flex flex-col gap-2 min-h-[200px]">
                <div className="flex items-center justify-between text-xs px-1">
                  <span className="font-bold ink-primary">
                    Hợp đồng đáo hạn ({activeReliefHorizon.label})
                  </span>
                  <span className="ink-muted tabular-nums">
                    {activeReliefHorizon.playerCount} cầu thủ
                  </span>
                </div>

                {activeReliefHorizon.players.length === 0 ? (
                  <div className="surface-well rounded-2xl p-6 text-center text-xs ink-muted flex-1 flex items-center justify-center">
                    {wageAnalysis.expiringRelief.knownContractCount === 0
                      ? "Chưa có dữ liệu ngày hết hạn hợp đồng cho đội hình này."
                      : `Không có cầu thủ nào hết hạn hợp đồng trong ${selectedReliefHorizon} tháng tới.`}
                  </div>
                ) : (
                  <div className="surface-well rounded-2xl overflow-hidden max-h-[300px] overflow-y-auto">
                    {activeReliefHorizon.players.map((p: WageRosterItem) => (
                      <button
                        key={p.refKey}
                        type="button"
                        onClick={() => onOpenEntity(p.refKey, p.name, "person")}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 row-zebra row-interactive text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold ink-primary truncate">
                            {p.name}
                          </div>
                          <div className="text-[10.5px] ink-muted tabular-nums">
                            {p.position || "—"} · Tuổi {p.age || "—"} · Hết hạn{" "}
                            {formatExpiryLabel(p.contractExpiry)} ({p.monthsLeft}t)
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="text-xs font-bold ink-primary">
                            {p.weeklyWage > 0
                              ? formatWageByPeriod(
                                  p.weeklyWage,
                                  currency,
                                  activeWagePeriod
                                ) ??
                                formatCurrencyCompact(p.weeklyWage, currency, "/w")
                              : "—"}
                          </div>
                          <div className="text-[10.5px] ink-muted">
                            {formatCurrencyCompact(p.annualWage, currency)}/năm
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Sponsorship Contracts Table */}
          <div className="surface-card rounded-3xl overflow-hidden">
            <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-base font-bold ink-primary flex items-center gap-2">
                  <Handshake className="w-4 h-4 text-accent" />
                  <span>Hợp đồng Tài trợ CLB</span>
                </h2>
                <p className="text-xs ink-secondary mt-0.5">
                  Nguồn thu thương mại định kỳ hỗ trợ cân đối FFP/PSR
                </p>
              </div>
              <div className="surface-well px-3.5 py-2 rounded-xl text-xs font-bold tabular-nums ink-primary inline-flex items-center gap-2 self-start sm:self-auto">
                <Building2 className="w-3.5 h-3.5 text-accent" />
                <span>
                  Tổng thu tài trợ:{" "}
                  {totalSponsorshipAnnual > 0
                    ? `${formatCurrencyCompact(totalSponsorshipAnnual, currency)}/năm`
                    : "—"}
                </span>
              </div>
            </div>

            {financeData.sponsors.length === 0 ? (
              <div className="px-6 pb-8 pt-2 text-center">
                <div className="surface-well rounded-2xl p-6 max-w-xl mx-auto space-y-1.5">
                  <div className="text-xs font-bold ink-primary">
                    Chưa có danh sách hợp đồng tài trợ chi tiết
                  </div>
                  <p className="text-xs ink-secondary leading-relaxed">
                    {financeData.isFallback
                      ? "Cập nhật lên FM27 Studio Bridge v6.0 để đọc trực tiếp danh sách nhà tài trợ áo đấu, sân vận động và doanh thu thương mại hàng năm."
                      : "Bridge chưa ghi nhận hợp đồng tài trợ đang hoạt động từ CLB này."}
                  </p>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left min-w-[600px]">
                  <thead>
                    <tr className="surface-well text-[11px] font-semibold uppercase tracking-wider ink-muted">
                      <th className="py-3 pl-5 pr-3">Nhà tài trợ</th>
                      <th className="py-3 px-3">Hạng mục</th>
                      <th className="py-3 px-3 text-right">Giá trị / năm</th>
                      <th className="py-3 px-3 text-right">Tỷ trọng</th>
                      <th className="py-3 pl-3 pr-5 text-right">Ngày hết hạn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {financeData.sponsors.map((sp, idx) => {
                      const pct =
                        totalSponsorshipAnnual > 0
                          ? (sp.annualAmount / totalSponsorshipAnnual) * 100
                          : 0;
                      return (
                        <tr
                          key={`${sp.name}-${idx}`}
                          className="row-zebra row-interactive"
                        >
                          <td className="py-3 pl-5 pr-3 text-xs font-bold ink-primary">
                            {sp.name}
                          </td>
                          <td className="py-3 px-3">
                            <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold surface-elevated ink-secondary">
                              {sp.category || "Tài trợ"}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right text-xs font-extrabold tabular-nums text-accent">
                            {formatCurrencyCompact(sp.annualAmount, currency)}
                          </td>
                          <td className="py-3 px-3 text-right text-xs font-semibold tabular-nums ink-secondary">
                            {pct.toFixed(1)}%
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right text-xs font-medium tabular-nums ink-secondary">
                            {formatExpiryLabel(sp.endDate)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Club Debts & Loans Table (Bridge v6.0.3 ClubEditSession) */}
          {debtsList.length > 0 && (
            <div className="surface-card rounded-3xl overflow-hidden">
              <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold ink-primary flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-rose-500" />
                    <span>Nợ &amp; Khoản vay CLB ({debtsList.length})</span>
                  </h2>
                  <p className="text-xs ink-secondary mt-0.5">
                    Danh sách khoản vay ngân hàng, nợ chuyển nhượng và lịch trả góp định kỳ đọc trực tiếp từ FM27
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                  <div className="surface-well px-3.5 py-2 rounded-xl text-xs font-bold tabular-nums text-rose-500 inline-flex items-center gap-1.5">
                    <span>Dư nợ: {formatCurrencyCompact(totalDebtRemaining, currency)}</span>
                  </div>
                  {totalDebtMonthly > 0 && (
                    <div className="surface-well px-3.5 py-2 rounded-xl text-xs font-bold tabular-nums ink-primary inline-flex items-center gap-1.5">
                      <span>Trả góp: {formatCurrencyCompact(totalDebtMonthly, currency)}/tháng</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left min-w-[640px]">
                  <thead>
                    <tr className="surface-well text-[11px] font-semibold uppercase tracking-wider ink-muted">
                      <th className="py-3 pl-5 pr-3">Loại khoản nợ</th>
                      <th className="py-3 px-3">Nguồn vay</th>
                      <th className="py-3 px-3 text-right">Dư nợ còn lại</th>
                      <th className="py-3 px-3 text-right">Trả hàng tháng</th>
                      <th className="py-3 px-3 text-right">Lãi suất</th>
                      <th className="py-3 pl-3 pr-5 text-right">Đáo hạn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {debtsList.map((debt, idx) => (
                      <tr
                        key={`${debt.type}-${debt.source}-${idx}`}
                        className="row-zebra row-interactive"
                      >
                        <td className="py-3 pl-5 pr-3">
                          <div className="text-xs font-bold ink-primary">
                            {debt.type || "Khoản vay CLB"}
                          </div>
                          {debt.notes && (
                            <div className="text-[10.5px] ink-muted truncate max-w-[240px]">
                              {debt.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold surface-elevated ink-secondary">
                            {debt.source || "—"}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right text-xs font-extrabold tabular-nums text-rose-500">
                          {debt.remainingAmount > 0
                            ? formatCurrencyCompact(debt.remainingAmount, currency)
                            : "—"}
                        </td>
                        <td className="py-3 px-3 text-right text-xs font-semibold tabular-nums ink-primary">
                          {debt.monthlyPayment > 0
                            ? `${formatCurrencyCompact(debt.monthlyPayment, currency)}/th`
                            : "—"}
                        </td>
                        <td className="py-3 px-3 text-right text-xs font-semibold tabular-nums ink-secondary">
                          {debt.interestRate > 0 ? `${debt.interestRate.toFixed(1)}%` : "—"}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right text-xs font-medium tabular-nums ink-secondary">
                          {formatExpiryLabel(debt.endDate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
}

export default FinanceRadarView;
