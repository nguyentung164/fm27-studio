import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  Ban,
  Building2,
  Coins,
  Crown,
  Globe2,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Ticket,
  TrendingUp,
  Users,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../../api";
import type { RamClubFinancesResponse, WagePeriod } from "../../types";
import {
  buildClubFinanceComparison,
  formatWageForPeriod,
  getSugarDaddyLabel,
  getTransferEmbargoLabel,
  type ClubFinanceMetricRow,
} from "../../utils/personIntel";
import { formatMoney } from "../../utils/text";

export interface WorldClubFinancePanelProps {
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  wagePeriod?: WagePeriod;
  myClubUid?: number;
  myClubRefKey?: string;
  myClubName?: string;
  fixedClubUid?: number;
  fixedClubRefKey?: string;
  fixedClubName?: string;
  onOpenClub?: (refKey: string, name: string, uid?: number) => void;
}

interface ClubSearchHit {
  refKey: string;
  uid: number;
  dbIndex?: number;
  name: string;
}

function formatLatency(ms?: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 1) return "<1ms";
  return `${Math.round(ms)}ms`;
}

function formatCount(n: number | undefined | null): string {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 100_000) return `${Math.round(n / 1_000)}K`;
  return Math.round(n).toLocaleString("en-US");
}

function formatTicketPrice(
  price: number | undefined | null,
  currencySymbol: string
): string {
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    return "—";
  }
  if (price >= 1_000) {
    return `${currencySymbol}${Math.round(price).toLocaleString("en-US")}`;
  }
  return `${currencySymbol}${price % 1 === 0 ? price.toFixed(0) : price.toFixed(2)}`;
}

function getFacilityBarColor(score: number): string {
  if (score >= 16) return "bg-emerald-500";
  if (score >= 12) return "bg-sky-500";
  if (score >= 8) return "bg-amber-400";
  return "bg-rose-500";
}

function getFacilityTextTone(score: number, dark: boolean): string {
  if (score >= 16) return dark ? "text-emerald-300" : "text-emerald-700";
  if (score >= 12) return dark ? "text-sky-300" : "text-sky-700";
  if (score >= 8) return dark ? "text-amber-300" : "text-amber-700";
  return dark ? "text-rose-300" : "text-rose-700";
}

function formatMetricCell(
  row: ClubFinanceMetricRow,
  val: number | null,
  currencySymbol: string,
  wagePeriod: WagePeriod
): string {
  if (val === null) return "—";
  switch (row.format) {
    case "money":
      return formatMoney(val, currencySymbol);
    case "wage":
      return formatWageForPeriod(val, currencySymbol, wagePeriod);
    case "rating20":
      return `${val}/20`;
    case "reputation":
      return val.toLocaleString("en-US");
    case "count":
      return formatCount(val);
  }
}

function formatDeltaCell(
  row: ClubFinanceMetricRow,
  currencySymbol: string,
  wagePeriod: WagePeriod
): string {
  if (row.delta === null) return "—";
  if (row.delta === 0) return "Bằng";
  const sign = row.delta > 0 ? "+" : "-";
  const abs = Math.abs(row.delta);
  switch (row.format) {
    case "money":
      return `${sign}${formatMoney(abs, currencySymbol)}`;
    case "wage":
      return `${sign}${formatWageForPeriod(abs, currencySymbol, wagePeriod)}`;
    case "rating20":
      return `${sign}${abs}`;
    case "reputation":
      return `${sign}${abs.toLocaleString("en-US")}`;
    case "count":
      return `${sign}${formatCount(abs)}`;
  }
}

function renderClubStatusPills(
  fin: RamClubFinancesResponse,
  dark: boolean
): React.ReactNode {
  const sugar = getSugarDaddyLabel(fin.sugarDaddy);
  const embargo = getTransferEmbargoLabel(fin.transferEmbargoType);
  const inAdmin = Boolean(fin.inAdministration);

  const sugarClass =
    sugar.tone === "emerald"
      ? dark
        ? "bg-emerald-500/18 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700"
      : sugar.tone === "amber"
      ? dark
        ? "bg-amber-500/18 text-amber-300"
        : "bg-amber-500/15 text-amber-800"
      : "surface-well ink-secondary";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${sugarClass}`}
      >
        <Crown className="w-3 h-3 shrink-0" />
        {sugar.label}
      </span>

      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
          embargo.active
            ? dark
              ? "bg-rose-500/20 text-rose-300"
              : "bg-rose-500/15 text-rose-700"
            : dark
            ? "bg-emerald-500/14 text-emerald-300"
            : "bg-emerald-500/12 text-emerald-700"
        }`}
      >
        <Ban className="w-3 h-3 shrink-0" />
        {embargo.label}
      </span>

      {inAdmin && (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
            dark
              ? "bg-rose-500/26 text-rose-200"
              : "bg-rose-500/20 text-rose-800"
          }`}
        >
          <ShieldAlert className="w-3 h-3 shrink-0" />
          Phá sản / Quản trị đặc biệt
        </span>
      )}
    </div>
  );
}

export const WorldClubFinancePanel: React.FC<WorldClubFinancePanelProps> = ({
  dark,
  connected,
  currencySymbol,
  wagePeriod = "weekly",
  myClubUid,
  myClubRefKey,
  myClubName,
  fixedClubUid,
  fixedClubRefKey,
  fixedClubName,
  onOpenClub,
}) => {
  const isFixedMode = Boolean(
    (typeof fixedClubUid === "number" && fixedClubUid > 0) ||
      (fixedClubRefKey && fixedClubRefKey.trim().length > 0)
  );

  // ---- Fixed Mode State ----
  const [fixedData, setFixedData] = useState<RamClubFinancesResponse | null>(
    null
  );
  const [fixedLoading, setFixedLoading] = useState(false);
  const [fixedError, setFixedError] = useState<string | null>(null);
  const fixedSeqRef = useRef(0);

  // ---- Comparator Mode State ----
  const [myFinances, setMyFinances] = useState<RamClubFinancesResponse | null>(
    null
  );
  const [myLoading, setMyLoading] = useState(false);
  const mySeqRef = useRef(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ClubSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchSeqRef = useRef(0);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const [selectedClub, setSelectedClub] = useState<ClubSearchHit | null>(null);
  const [targetFinances, setTargetFinances] =
    useState<RamClubFinancesResponse | null>(null);
  const [targetLoading, setTargetLoading] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const targetSeqRef = useRef(0);

  // ---- Fixed Mode Loader ----
  const loadFixedClub = useCallback(async () => {
    if (!connected || !isFixedMode) return;
    const seq = ++fixedSeqRef.current;
    setFixedLoading(true);
    setFixedError(null);
    try {
      const res = await bridgeApi.getRamClubFinances({
        ...(fixedClubUid && fixedClubUid > 0 ? { uid: fixedClubUid } : {}),
        ...(fixedClubRefKey ? { clubRefKey: fixedClubRefKey } : {}),
      });
      if (fixedSeqRef.current !== seq) return;
      if (res && res.ok) {
        setFixedData(res);
      } else {
        setFixedData(null);
        setFixedError(res?.error || "Không thể đọc tài chính CLB qua RAM.");
      }
    } catch (err) {
      if (fixedSeqRef.current !== seq) return;
      setFixedError(
        err instanceof Error ? err.message : "Lỗi đọc tài chính CLB qua RAM."
      );
    } finally {
      if (fixedSeqRef.current === seq) {
        setFixedLoading(false);
      }
    }
  }, [connected, isFixedMode, fixedClubUid, fixedClubRefKey]);

  useEffect(() => {
    if (!isFixedMode) return;
    if (!connected) {
      setFixedData(null);
      setFixedError(null);
      return;
    }
    void loadFixedClub();
  }, [isFixedMode, connected, loadFixedClub]);

  // ---- Comparator Mode: My Club Loader ----
  const loadMyClub = useCallback(async () => {
    if (!connected || isFixedMode) return;
    const seq = ++mySeqRef.current;
    setMyLoading(true);
    try {
      const res = await bridgeApi.getRamClubFinances({
        ...(myClubUid && myClubUid > 0 ? { uid: myClubUid } : {}),
        ...(myClubRefKey ? { clubRefKey: myClubRefKey } : {}),
      });
      if (mySeqRef.current !== seq) return;
      if (res && res.ok) {
        setMyFinances(res);
      }
    } catch {
      // Silently ignore if user club RAM snapshot unavailable
    } finally {
      if (mySeqRef.current === seq) {
        setMyLoading(false);
      }
    }
  }, [connected, isFixedMode, myClubUid, myClubRefKey]);

  useEffect(() => {
    if (isFixedMode || !connected) return;
    void loadMyClub();
  }, [isFixedMode, connected, loadMyClub]);

  // ---- Comparator Mode: Target Club Loader ----
  const loadTargetClub = useCallback(
    async (club: ClubSearchHit) => {
      if (!connected) return;
      const seq = ++targetSeqRef.current;
      setTargetLoading(true);
      setTargetError(null);
      try {
        const res = await bridgeApi.getRamClubFinances({
          ...(club.uid > 0 ? { uid: club.uid } : {}),
          ...(club.dbIndex !== undefined && club.dbIndex >= 0
            ? { dbIndex: club.dbIndex }
            : {}),
          ...(club.refKey ? { clubRefKey: club.refKey } : {}),
        });
        if (targetSeqRef.current !== seq) return;
        if (res && res.ok) {
          setTargetFinances(res);
        } else {
          setTargetFinances(null);
          setTargetError(res?.error || "Không thể đọc tài chính CLB này.");
        }
      } catch (err) {
        if (targetSeqRef.current !== seq) return;
        setTargetFinances(null);
        setTargetError(
          err instanceof Error ? err.message : "Lỗi đọc tài chính CLB."
        );
      } finally {
        if (targetSeqRef.current === seq) {
          setTargetLoading(false);
        }
      }
    },
    [connected]
  );

  // ---- Comparator Mode: Debounced Club Search (dbSearch tableType=3 -> globalSearch fallback) ----
  useEffect(() => {
    if (isFixedMode) return;
    const q = searchQuery.trim();
    if (!connected || q.length < 2) {
      searchSeqRef.current += 1;
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const hits: ClubSearchHit[] = [];
        const seen = new Set<string>();

        try {
          const dbRes = await bridgeApi.searchDbRecords(
            3,
            q,
            20,
            () => searchSeqRef.current !== seq
          );
          if (searchSeqRef.current !== seq) return;
          if (dbRes.ok && Array.isArray(dbRes.results)) {
            for (const r of dbRes.results) {
              if (!r || !r.refKey || seen.has(r.refKey)) continue;
              seen.add(r.refKey);
              hits.push({
                refKey: r.refKey,
                uid: r.uid,
                dbIndex: r.dbIndex,
                name: r.name,
              });
            }
          }
        } catch {
          // Fall through to globalSearch
        }

        if (hits.length === 0) {
          try {
            const gRes = await bridgeApi.globalSearch(
              q,
              25,
              () => searchSeqRef.current !== seq
            );
            if (searchSeqRef.current !== seq) return;
            if (gRes.ok && Array.isArray(gRes.results)) {
              for (const r of gRes.results) {
                if (
                  !r ||
                  r.kind !== "club" ||
                  !r.refKey ||
                  seen.has(r.refKey)
                ) {
                  continue;
                }
                seen.add(r.refKey);
                hits.push({
                  refKey: r.refKey,
                  uid: r.uid,
                  name: r.name,
                });
              }
            }
          } catch {
            // Ignore fallback error
          }
        }

        if (searchSeqRef.current === seq) {
          setSearchResults(hits);
          setDropdownOpen(true);
        }
      } finally {
        if (searchSeqRef.current === seq) {
          setSearching(false);
        }
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [isFixedMode, connected, searchQuery]);

  // Close search dropdown on outside click
  useEffect(() => {
    if (!dropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [dropdownOpen]);

  const comparisonRows = useMemo(() => {
    if (!targetFinances) return [];
    return buildClubFinanceComparison(myFinances, targetFinances);
  }, [myFinances, targetFinances]);

  // =========================================================================
  // RENDER: FIXED CLUB MODE (Inside EntityEditor for a Club)
  // =========================================================================
  if (isFixedMode) {
    if (!connected) return null;

    if (!fixedData && fixedLoading) {
      return (
        <div className="surface-card rounded-2xl p-4 flex items-center gap-2.5">
          <Loader2 className="w-4 h-4 animate-spin text-accent" />
          <span className="text-xs ink-secondary">
            Đang tải Tài chính & Cơ sở vật chất CLB qua RAM...
          </span>
        </div>
      );
    }

    if (!fixedData && fixedError) {
      return (
        <div className="surface-card rounded-2xl p-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs ink-secondary">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span>{fixedError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadFixedClub()}
            className="btn-tonal px-2.5 py-1 rounded-lg text-xs cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      );
    }

    if (!fixedData) return null;

    const facilities = [
      { label: "Cơ sở tập luyện", value: fixedData.trainingFacilities },
      { label: "Đào tạo trẻ", value: fixedData.youthFacilities },
      { label: "Huấn luyện trẻ", value: fixedData.juniorCoaching },
      { label: "Tuyển trạch trẻ", value: fixedData.youthRecruitment },
      { label: "Cơ sở thương mại", value: fixedData.corporateFacilities },
    ];

    const repVal =
      typeof fixedData.worldReputation === "number" &&
      fixedData.worldReputation > 0
        ? fixedData.worldReputation
        : fixedData.reputation;

    return (
      <div className="surface-card rounded-2xl p-4 space-y-3.5 animate-enter">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-xl bg-accent-soft text-accent shrink-0">
              <Zap className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold ink-primary truncate">
                  {fixedClubName || "Tài chính & Cơ sở vật chất CLB"}
                </h3>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${
                    dark
                      ? "bg-emerald-500/16 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  RAM {formatLatency(fixedData.elapsedMs)}
                </span>
              </div>
              {typeof repVal === "number" && repVal >= 0 && (
                <p className="text-[11px] ink-muted tabular-nums">
                  Danh tiếng thế giới:{" "}
                  <strong className="ink-secondary">
                    {repVal.toLocaleString("en-US")}
                  </strong>
                  {typeof fixedData.clubMorale === "number" &&
                    fixedData.clubMorale >= 0 && (
                      <>
                        {" "}
                        · Tinh thần CLB:{" "}
                        <strong className="ink-secondary">
                          {fixedData.clubMorale}/20
                        </strong>
                      </>
                    )}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadFixedClub()}
            disabled={fixedLoading}
            title="Làm mới tài chính RAM"
            className="btn-ghost p-1.5 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${
                fixedLoading ? "animate-spin text-accent" : ""
              }`}
            />
          </button>
        </div>

        {/* Status pills */}
        {renderClubStatusPills(fixedData, dark)}

        {/* 3 Hero Finance KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="surface-elevated rounded-xl p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] ink-secondary">
              <Wallet className="w-3.5 h-3.5 text-accent" />
              Số dư ngân hàng
            </div>
            <div
              className={`text-base font-extrabold tabular-nums ${
                typeof fixedData.balance === "number" && fixedData.balance < 0
                  ? dark
                    ? "text-rose-400"
                    : "text-rose-600"
                  : "ink-primary"
              }`}
            >
              {formatMoney(fixedData.balance, currencySymbol)}
            </div>
          </div>

          <div className="surface-elevated rounded-xl p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] ink-secondary">
              <Coins className="w-3.5 h-3.5 text-amber-500" />
              Quỹ chuyển nhượng
            </div>
            <div className="text-base font-extrabold tabular-nums ink-primary">
              {formatMoney(fixedData.transferBudget, currencySymbol)}
            </div>
          </div>

          <div className="surface-elevated rounded-xl p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] ink-secondary">
              <TrendingUp className="w-3.5 h-3.5 text-sky-500" />
              Quỹ lương
            </div>
            <div className="text-base font-extrabold tabular-nums ink-primary">
              {formatWageForPeriod(
                fixedData.wageBudget,
                currencySymbol,
                wagePeriod
              )}
            </div>
          </div>
        </div>

        {/* 5 Facility Bars (/20) */}
        <div className="surface-well rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider ink-muted">
              Cơ sở vật chất (/20)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
            {facilities.map((fac) => {
              const valid =
                typeof fac.value === "number" &&
                Number.isFinite(fac.value) &&
                fac.value >= 0;
              const score = valid ? Math.min(20, Math.max(0, fac.value!)) : 0;
              const pct = (score / 20) * 100;
              return (
                <div key={fac.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="ink-secondary">{fac.label}</span>
                    <span
                      className={`font-bold tabular-nums ${
                        valid ? getFacilityTextTone(score, dark) : "ink-muted"
                      }`}
                    >
                      {valid ? `${score}/20` : "—"}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden surface-elevated">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        valid ? getFacilityBarColor(score) : "bg-transparent"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Attendance, Ticket Prices, Season Tickets & Social */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="surface-elevated rounded-xl p-2.5 space-y-0.5">
            <div className="flex items-center gap-1 text-[10px] ink-muted">
              <Users className="w-3 h-3" />
              Khán giả (Min / TB / Max)
            </div>
            <div className="text-xs font-bold tabular-nums ink-primary">
              {formatCount(fixedData.avgAttendance)}
            </div>
            <div className="text-[10px] tabular-nums ink-muted">
              {formatCount(fixedData.minAttendance)} –{" "}
              {formatCount(fixedData.maxAttendance)}
            </div>
          </div>

          <div className="surface-elevated rounded-xl p-2.5 space-y-0.5">
            <div className="flex items-center gap-1 text-[10px] ink-muted">
              <Ticket className="w-3 h-3" />
              Giá vé / Vé mùa
            </div>
            <div className="text-xs font-bold tabular-nums ink-primary">
              {formatTicketPrice(fixedData.avgTicketPrice, currencySymbol)}
            </div>
            <div className="text-[10px] tabular-nums ink-muted">
              Mùa:{" "}
              {formatTicketPrice(fixedData.avgSeasonTicketPrice, currencySymbol)}
            </div>
          </div>

          <div className="surface-elevated rounded-xl p-2.5 space-y-0.5">
            <div className="flex items-center gap-1 text-[10px] ink-muted">
              <Award className="w-3 h-3" />
              Vé cả mùa
            </div>
            <div className="text-xs font-bold tabular-nums ink-primary">
              {formatCount(fixedData.seasonTicketHolders)}
            </div>
            <div className="text-[10px] ink-muted">CĐV đăng ký</div>
          </div>

          <div className="surface-elevated rounded-xl p-2.5 space-y-0.5">
            <div className="flex items-center gap-1 text-[10px] ink-muted">
              <Globe2 className="w-3 h-3" />
              Theo dõi MXH
            </div>
            <div className="text-xs font-bold tabular-nums ink-primary">
              {formatCount(fixedData.socialMediaFollowers)}
            </div>
            <div className="text-[10px] ink-muted">Người hâm mộ</div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // RENDER: WORLD COMPARATOR MODE (Inside FinanceRadarView)
  // =========================================================================
  const myDisplayName = myClubName || "CLB của bạn";

  const sections: Array<{
    id: ClubFinanceMetricRow["section"];
    title: string;
  }> = [
    { id: "finance", title: "Tài chính cốt lõi" },
    { id: "facilities", title: "Cơ sở vật chất (/20)" },
    { id: "club", title: "Quy mô & Danh tiếng" },
  ];

  return (
    <div className="surface-card rounded-2xl p-4 space-y-4 animate-enter">
      {/* Header + Live World Club Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-accent-soft text-accent shrink-0">
            <Scale className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold ink-primary">
                So Sánh Tài Chính CLB Toàn Cầu (RAM)
              </h3>
              {targetFinances && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${
                    dark
                      ? "bg-emerald-500/16 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  {formatLatency(targetFinances.elapsedMs)}
                </span>
              )}
            </div>
            <p className="text-xs ink-muted truncate">
              Đọc tức thì số dư, ngân sách, cơ sở vật chất & trạng thái của mọi
              CLB để đối chiếu với {myDisplayName}
            </p>
          </div>
        </div>

        {/* Debounced Search Box */}
        <div
          ref={searchBoxRef}
          className="relative w-full md:w-80 shrink-0"
        >
          <div className="surface-well rounded-xl px-3 h-9 flex items-center gap-2">
            {searching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
            ) : (
              <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
            )}
            <input
              type="text"
              value={searchQuery}
              disabled={!connected}
              onFocus={() => {
                if (searchResults.length > 0) setDropdownOpen(true);
              }}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setDropdownOpen(false);
              }}
              placeholder={
                connected
                  ? "Tìm CLB thế giới (VD: Real Madrid, Man City)..."
                  : "Chưa kết nối FM27..."
              }
              className="w-full bg-transparent text-xs ink-primary placeholder:ink-muted outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSearchResults([]);
                  setDropdownOpen(false);
                }}
                className="ink-muted hover:ink-primary cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {dropdownOpen && searchQuery.trim().length >= 2 && (
            <div className="surface-modal absolute left-0 right-0 top-10 z-40 rounded-xl p-1.5 max-h-64 overflow-y-auto">
              {searching && searchResults.length === 0 ? (
                <div className="px-3 py-2.5 text-xs ink-muted flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                  Đang tìm câu lạc bộ...
                </div>
              ) : searchResults.length === 0 ? (
                <div className="px-3 py-2.5 text-xs ink-muted">
                  Không tìm thấy CLB phù hợp cho "{searchQuery.trim()}".
                </div>
              ) : (
                searchResults.map((hit) => (
                  <button
                    key={hit.refKey}
                    type="button"
                    onClick={() => {
                      setSelectedClub(hit);
                      setSearchQuery(hit.name);
                      setDropdownOpen(false);
                      void loadTargetClub(hit);
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg row-interactive flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Building2 className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span className="text-xs font-medium ink-primary truncate">
                        {hit.name}
                      </span>
                    </span>
                    <span className="text-[10px] font-mono-code ink-muted tabular-nums shrink-0">
                      #{hit.uid}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Empty / Idle State */}
      {!selectedClub && (
        <div className="surface-well rounded-xl p-4 space-y-3">
          {myFinances ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <div className="text-xs font-semibold ink-primary flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-accent" />
                  {myDisplayName} (RAM)
                </div>
                {renderClubStatusPills(myFinances, dark)}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                <div>
                  <span className="ink-muted">Số dư: </span>
                  <strong className="ink-primary">
                    {formatMoney(myFinances.balance, currencySymbol)}
                  </strong>
                </div>
                <div>
                  <span className="ink-muted">Chuyển nhượng: </span>
                  <strong className="ink-primary">
                    {formatMoney(myFinances.transferBudget, currencySymbol)}
                  </strong>
                </div>
                <div>
                  <span className="ink-muted">Quỹ lương: </span>
                  <strong className="ink-primary">
                    {formatWageForPeriod(
                      myFinances.wageBudget,
                      currencySymbol,
                      wagePeriod
                    )}
                  </strong>
                </div>
              </div>
            </div>
          ) : myLoading ? (
            <div className="flex items-center gap-2 text-xs ink-muted">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
              Đang nạp hồ sơ tài chính {myDisplayName}...
            </div>
          ) : null}

          <p className="text-xs ink-secondary">
            Nhập tên bất kỳ câu lạc bộ nào ở ô tìm kiếm phía trên để so sánh
            trực tiếp Số dư, Quỹ chuyển nhượng, Quỹ lương, 5 Cơ sở vật chất,
            Khán giả & Danh tiếng thế giới.
          </p>
        </div>
      )}

      {/* Target Loading / Error */}
      {selectedClub && targetLoading && !targetFinances && (
        <div className="surface-well rounded-xl p-4 flex items-center gap-2.5 text-xs ink-secondary">
          <Loader2 className="w-4 h-4 animate-spin text-accent" />
          Đang đọc dữ liệu tài chính RAM cho{" "}
          <strong className="ink-primary">{selectedClub.name}</strong>...
        </div>
      )}

      {selectedClub && targetError && (
        <div
          className={`rounded-xl p-3 flex items-center justify-between gap-2 text-xs ${
            dark
              ? "bg-rose-500/14 text-rose-300"
              : "bg-rose-500/12 text-rose-700"
          }`}
        >
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {targetError}
          </span>
          <button
            type="button"
            onClick={() => void loadTargetClub(selectedClub)}
            className="btn-tonal px-2.5 py-1 rounded-lg text-xs cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Active Side-by-Side Comparison */}
      {selectedClub && targetFinances && (
        <div className="space-y-3.5">
          {/* Dual Club Headers */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {/* My Club Header */}
            <div className="surface-elevated rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-xs font-bold ink-primary truncate">
                    {myDisplayName}
                  </span>
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold surface-well ink-secondary shrink-0">
                    CLB của bạn
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void loadMyClub();
                    void loadTargetClub(selectedClub);
                  }}
                  disabled={myLoading || targetLoading}
                  title="Làm mới so sánh"
                  className="btn-ghost p-1 rounded-lg cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      myLoading || targetLoading
                        ? "animate-spin text-accent"
                        : ""
                    }`}
                  />
                </button>
              </div>
              {myFinances ? (
                renderClubStatusPills(myFinances, dark)
              ) : (
                <span className="text-[11px] ink-muted">
                  Chưa có dữ liệu RAM CLB của bạn
                </span>
              )}
            </div>

            {/* Target World Club Header */}
            <div className="surface-elevated rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500 shrink-0" />
                  <span className="text-xs font-bold ink-primary truncate">
                    {selectedClub.name}
                  </span>
                  <span className="text-[10px] font-mono-code ink-muted tabular-nums shrink-0">
                    #{selectedClub.uid}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {onOpenClub && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenClub(
                          selectedClub.refKey,
                          selectedClub.name,
                          selectedClub.uid
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-accent-soft text-accent hover:brightness-110 transition-all cursor-pointer"
                    >
                      Mở hồ sơ CLB
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedClub(null);
                      setTargetFinances(null);
                      setTargetError(null);
                      setSearchQuery("");
                    }}
                    title="Đóng so sánh"
                    className="btn-ghost p-1 rounded-lg cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {renderClubStatusPills(targetFinances, dark)}
            </div>
          </div>

          {/* Comparison Table & Proportional Bars */}
          <div className="space-y-3">
            {sections.map((sec) => {
              const secRows = comparisonRows.filter(
                (r) => r.section === sec.id
              );
              if (secRows.length === 0) return null;

              return (
                <div
                  key={sec.id}
                  className="surface-well rounded-xl overflow-hidden"
                >
                  <div className="px-3 py-2 flex items-center justify-between surface-elevated">
                    <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary">
                      {sec.title}
                    </span>
                    <div className="hidden sm:grid grid-cols-3 gap-3 w-72 text-[10px] font-semibold uppercase tracking-wider ink-muted text-right">
                      <span className="text-emerald-500 truncate">
                        {myDisplayName}
                      </span>
                      <span className="text-sky-500 truncate">
                        {selectedClub.name}
                      </span>
                      <span>Chênh lệch</span>
                    </div>
                  </div>

                  <div>
                    {secRows.map((row) => {
                      const scaleDenom =
                        row.maxScale ??
                        Math.max(
                          Math.abs(row.myValue ?? 0),
                          Math.abs(row.targetValue ?? 0),
                          1
                        );
                      const myPct =
                        row.myValue !== null && row.myValue > 0
                          ? Math.min(100, (row.myValue / scaleDenom) * 100)
                          : 0;
                      const targetPct =
                        row.targetValue !== null && row.targetValue > 0
                          ? Math.min(100, (row.targetValue / scaleDenom) * 100)
                          : 0;

                      const deltaTone =
                        row.winner === "target"
                          ? dark
                            ? "bg-sky-500/18 text-sky-300"
                            : "bg-sky-500/14 text-sky-700"
                          : row.winner === "my"
                          ? dark
                            ? "bg-emerald-500/18 text-emerald-300"
                            : "bg-emerald-500/14 text-emerald-700"
                          : "surface-elevated ink-muted";

                      return (
                        <div
                          key={row.key}
                          className="row-zebra px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="text-xs font-medium ink-primary">
                              {row.label}
                            </div>
                            {/* Dual Proportional Bars */}
                            <div className="space-y-1 max-w-md">
                              {row.myValue !== null && (
                                <div className="h-1.5 rounded-full overflow-hidden surface-elevated">
                                  <div
                                    className="h-full rounded-full bg-emerald-500/85 transition-all duration-300"
                                    style={{ width: `${myPct}%` }}
                                  />
                                </div>
                              )}
                              <div className="h-1.5 rounded-full overflow-hidden surface-elevated">
                                <div
                                  className="h-full rounded-full bg-sky-500/85 transition-all duration-300"
                                  style={{ width: `${targetPct}%` }}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-3 sm:w-72 items-center text-right tabular-nums shrink-0">
                            <span
                              className={`text-xs font-semibold ${
                                row.winner === "my"
                                  ? dark
                                    ? "text-emerald-300"
                                    : "text-emerald-700"
                                  : "ink-secondary"
                              }`}
                            >
                              {formatMetricCell(
                                row,
                                row.myValue,
                                currencySymbol,
                                wagePeriod
                              )}
                            </span>

                            <span
                              className={`text-xs font-bold ${
                                row.winner === "target"
                                  ? dark
                                    ? "text-sky-300"
                                    : "text-sky-700"
                                  : "ink-primary"
                              }`}
                            >
                              {formatMetricCell(
                                row,
                                row.targetValue,
                                currencySymbol,
                                wagePeriod
                              )}
                            </span>

                            <div className="flex justify-end">
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${deltaTone}`}
                              >
                                {formatDeltaCell(
                                  row,
                                  currencySymbol,
                                  wagePeriod
                                )}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Target Club Extra Ticket & Attendance Strip */}
          <div className="surface-elevated rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ink-secondary tabular-nums">
            <span>
              <strong className="ink-primary">{selectedClub.name}</strong> · Vé
              lẻ:{" "}
              <strong className="ink-primary">
                {formatTicketPrice(targetFinances.avgTicketPrice, currencySymbol)}
              </strong>{" "}
              · Vé mùa:{" "}
              <strong className="ink-primary">
                {formatTicketPrice(
                  targetFinances.avgSeasonTicketPrice,
                  currencySymbol
                )}
              </strong>
            </span>
            <span>
              Khán giả Min/Max:{" "}
              <strong className="ink-primary">
                {formatCount(targetFinances.minAttendance)} –{" "}
                {formatCount(targetFinances.maxAttendance)}
              </strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
