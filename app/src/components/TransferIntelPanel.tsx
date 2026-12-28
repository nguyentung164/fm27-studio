import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  Coins,
  ExternalLink,
  Flame,
  Handshake,
  Loader2,
  Lock,
  Megaphone,
  MessageSquareHeart,
  Percent,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import {
  AGENT_QUICK_ACTIONS,
  classifyClauseDirection,
  classifyInterestSentiment,
  filterAndSortTransferClauses,
  isClauseActionable,
  parseBuyoutAmount,
  sortOfferedPlayers,
  summarizeSellableBuyableClauses,
  type AgentQuickActionMeta,
  type TransferBargainTier,
  type TransferClauseFilterTab,
  type TransferClauseItem,
  type TransferClauseSortBy,
  type TransferIntelResponse,
  type TransferOfferedPlayer,
  type TransferOfferedSortBy,
} from "../utils/transferIntel";
import { formatMoney, matchesQuery } from "../utils/text";
import { ClubCrest, GameAvatar } from "./GameAvatar";
import { AppSelect, type AppSelectOption } from "./ui/AppSelect";
import { usePersonContextMenu } from "./context/PersonContextMenu";

export interface TransferIntelSearchOption {
  refKey: string;
  uid?: number;
  name: string;
  subtitle?: string;
}

export interface TransferIntelPanelProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  currencySymbol: string;
  onLoadIntel: (personRefKey?: string) => Promise<TransferIntelResponse>;
  onRunAction: (
    op: string,
    refKey: string,
    label: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onSearchPlayers?: (q: string) => Promise<Array<TransferIntelSearchOption>>;
  onOpenEntity?: (refKey: string, name: string, uid?: number) => void;
  onToast: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
}

type MainTab = "clauses" | "transfer_room" | "agent_intel";
type MarketSourceFilter = "all" | "offered" | "dof";

const CLAUSE_SORT_OPTIONS: ReadonlyArray<AppSelectOption> = [
  { value: "buyout_desc", label: "Giá trị bán/mua cao nhất" },
  { value: "actionable_first", label: "Có thể bán-mua ngay trước" },
  { value: "expiry_asc", label: "Sắp hết hạn trước" },
  { value: "player_asc", label: "Tên cầu thủ (A-Z)" },
];

const MARKET_SORT_OPTIONS: ReadonlyArray<AppSelectOption> = [
  { value: "score_desc", label: "Điểm hời cao nhất" },
  { value: "pa_desc", label: "PA cao nhất" },
  { value: "ca_desc", label: "CA cao nhất" },
  { value: "age_asc", label: "Trẻ nhất trước" },
  { value: "value_asc", label: "Định giá thấp nhất" },
];

function getTierBadgeClass(tier: TransferBargainTier, dark: boolean): string {
  switch (tier) {
    case "steal":
      return dark
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "bargain":
      return dark
        ? "bg-sky-500/18 text-sky-300"
        : "bg-sky-500/14 text-sky-700";
    case "solid":
      return dark
        ? "bg-amber-500/16 text-amber-300"
        : "bg-amber-500/14 text-amber-800";
    case "overpriced":
      return dark
        ? "bg-rose-500/18 text-rose-300"
        : "bg-rose-500/14 text-rose-700";
    case "unknown":
    default:
      return "surface-well ink-muted";
  }
}

function getAbilityPillClass(value: number, dark: boolean): string {
  if (value >= 165) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (value >= 145) {
    return dark
      ? "bg-sky-500/18 text-sky-300"
      : "bg-sky-500/14 text-sky-700";
  }
  if (value >= 125) {
    return dark
      ? "bg-amber-500/16 text-amber-300"
      : "bg-amber-500/14 text-amber-800";
  }
  return "surface-well ink-secondary";
}

function getActionToneClass(
  tone: AgentQuickActionMeta["tone"],
  dark: boolean
): string {
  switch (tone) {
    case "primary":
      return "btn-primary";
    case "emerald":
      return dark
        ? "bg-emerald-500/18 text-emerald-300 hover:bg-emerald-500/28"
        : "bg-emerald-500/14 text-emerald-800 hover:bg-emerald-500/22";
    case "amber":
      return dark
        ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
        : "bg-amber-500/14 text-amber-800 hover:bg-amber-500/22";
    case "rose":
      return dark
        ? "bg-rose-500/16 text-rose-300 hover:bg-rose-500/26"
        : "bg-rose-500/12 text-rose-700 hover:bg-rose-500/20";
    case "sky":
    default:
      return dark
        ? "bg-sky-500/18 text-sky-300 hover:bg-sky-500/28"
        : "bg-sky-500/14 text-sky-800 hover:bg-sky-500/22";
  }
}

function getActionIcon(op: AgentQuickActionMeta["op"]): React.ReactNode {
  switch (op) {
    case "persuade_agent_reengage":
      return <MessageSquareHeart className="w-4 h-4 shrink-0" />;
    case "ask_agent_availability":
      return <Handshake className="w-4 h-4 shrink-0" />;
    case "trigger_auto_extend":
      return <CalendarClock className="w-4 h-4 shrink-0" />;
    case "ask_intermediaries_offer":
      return <Briefcase className="w-4 h-4 shrink-0" />;
    case "generate_market_interest":
      return <Megaphone className="w-4 h-4 shrink-0" />;
    case "ask_agent_renewal":
      return <CheckCircle2 className="w-4 h-4 shrink-0" />;
    case "ask_agent_offer_clubs":
      return <Send className="w-4 h-4 shrink-0" />;
    case "add_transfer_target":
      return <UserPlus className="w-4 h-4 shrink-0" />;
    case "remove_transfer_target":
      return <UserMinus className="w-4 h-4 shrink-0" />;
    case "withdraw_transfer_offer":
    case "withdraw_contract_offer":
    default:
      return <RotateCcw className="w-4 h-4 shrink-0" />;
  }
}

function cleanDisplayDate(d?: string): string {
  const s = (d ?? "").trim();
  if (!s || /^1900-|^0001-/.test(s) || /\b(?:1900|0001)\b/.test(s)) {
    return "—";
  }
  return s;
}

function cleanResponseTime(s?: string): string {
  const trimmed = (s ?? "").trim();
  if (!trimmed || /1900-|0001-/.test(trimmed)) return "—";
  const nums = trimmed.match(/\d+/g);
  if (nums && nums.some((n) => Number(n) >= 3650)) return "—";
  return trimmed;
}

function formatAgentScope(s?: string): string {
  const trimmed = (s ?? "").trim();
  if (!trimmed) return "";
  switch (trimmed) {
    case "0":
      return "Nội địa";
    case "1":
      return "Khu vực";
    case "2":
      return "Quốc tế";
    case "3":
      return "Toàn cầu";
    default:
      return /^\d+$/.test(trimmed) ? "" : trimmed;
  }
}

export const TransferIntelPanel: React.FC<TransferIntelPanelProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  currencySymbol,
  onLoadIntel,
  onRunAction,
  onSearchPlayers,
  onOpenEntity,
  onToast,
}) => {
  const personMenu = usePersonContextMenu();
  const [activeTab, setActiveTab] = useState<MainTab>("clauses");
  const [data, setData] = useState<TransferIntelResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);

  // Tab 1: Clauses Manager filters
  const [clauseTab, setClauseTab] = useState<TransferClauseFilterTab>("all");
  const [clauseQuery, setClauseQuery] = useState("");
  const [clauseSort, setClauseSort] =
    useState<TransferClauseSortBy>("buyout_desc");

  // Tab 2: TransferRoom & Offered Players filters
  const [marketSource, setMarketSource] = useState<MarketSourceFilter>("all");
  const [marketQuery, setMarketQuery] = useState("");
  const [marketSort, setMarketSort] =
    useState<TransferOfferedSortBy>("score_desc");

  // Tab 3: Agent Intel & Quick Player Picker
  const [inspectedRefKey, setInspectedRefKey] = useState<string>("");
  const [inspectLoading, setInspectLoading] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerResults, setPickerResults] = useState<
    TransferIntelSearchOption[]
  >([]);
  const [pickerSearching, setPickerSearching] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const reqSeqRef = useRef(0);
  const searchSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const pickerContainerRef = useRef<HTMLDivElement | null>(null);

  const onLoadIntelRef = useRef(onLoadIntel);
  onLoadIntelRef.current = onLoadIntel;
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

  // Dismiss player search dropdown on click outside or Escape key
  useEffect(() => {
    if (!pickerOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(e.target as Node)
      ) {
        setPickerOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [pickerOpen]);

  const loadIntel = useCallback(
    async (targetPersonRefKey?: string, isInspectOnly = false) => {
      if (!connected) return;
      const seq = ++reqSeqRef.current;
      if (isInspectOnly) {
        setInspectLoading(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await onLoadIntelRef.current(targetPersonRefKey || undefined);
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        if (!res || !res.ok) {
          const msg =
            res?.error || "Không thể đọc dữ liệu TransferRoom & Agent Intel.";
          setError(msg);
          onToastRef.current("Không tải được Transfer Intel", msg, "error");
          return;
        }
        setData(res);
        if (targetPersonRefKey && res.agentIntel?.personRefKey) {
          setInspectedRefKey(res.agentIntel.personRefKey);
        }
      } catch (err) {
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        const msg =
          err instanceof Error ? err.message : "Lỗi kết nối tới FM27 Bridge";
        setError(msg);
        onToastRef.current("Lỗi tải Transfer Intel", msg, "error");
      } finally {
        if (mountedRef.current && seq === reqSeqRef.current) {
          setLoading(false);
          setInspectLoading(false);
        }
      }
    },
    [connected]
  );

  useEffect(() => {
    if (connected) {
      void loadIntel(inspectedRefKey || undefined, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  // Debounced player search for Tab 3 picker (only active while dropdown is open)
  useEffect(() => {
    const q = pickerQuery.trim();
    if (!pickerOpen || !q || !connected || !onSearchPlayersRef.current) {
      if (!q) setPickerResults([]);
      setPickerSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setPickerSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const searchFn = onSearchPlayersRef.current;
        if (!searchFn) return;
        const found = await searchFn(q);
        if (!mountedRef.current || seq !== searchSeqRef.current) return;
        setPickerResults(Array.isArray(found) ? found.slice(0, 12) : []);
      } catch {
        if (mountedRef.current && seq === searchSeqRef.current) {
          setPickerResults([]);
        }
      } finally {
        if (mountedRef.current && seq === searchSeqRef.current) {
          setPickerSearching(false);
        }
      }
    }, 240);

    return () => window.clearTimeout(timer);
  }, [pickerQuery, pickerOpen, connected]);

  const handleInspectPlayer = useCallback(
    (refKey: string, label?: string) => {
      if (!refKey) return;
      setInspectedRefKey(refKey);
      setActiveTab("agent_intel");
      setPickerOpen(false);
      if (label) setPickerQuery(label);
      void loadIntel(refKey, true);
    },
    [loadIntel]
  );

  const executeAction = useCallback(
    async (op: string, refKey: string, label: string, refreshAfter = false) => {
      if (!connected) {
        onToastRef.current(
          "Chưa kết nối FM27",
          "Vui lòng mở game và kết nối Bridge.",
          "warning"
        );
        return;
      }
      if (readOnlyMode) {
        onToastRef.current(
          "Đang bật chế độ Chỉ đọc",
          "Tắt Read-Only Mode ở thanh tiêu đề để thực thi lệnh trong FM27.",
          "warning"
        );
        return;
      }
      if (!refKey) {
        onToastRef.current(
          "Thiếu đối tượng",
          "Không xác định được refKey của cầu thủ/điều khoản.",
          "warning"
        );
        return;
      }

      const key = `${op}:${refKey}`;
      setBusyActionKey(key);
      try {
        const res = await onRunActionRef.current(op, refKey, label);
        if (!mountedRef.current) return;
        if (res?.ok) {
          onToastRef.current("Đã gửi lệnh thành công", label, "success");
          if (refreshAfter) {
            void loadIntel(inspectedRefKey || undefined, activeTab === "agent_intel");
          }
        } else {
          onToastRef.current(
            "Lệnh không khả dụng lúc này",
            res?.error || `FM27 không cho phép thực hiện "${label}" ở trạng thái hiện tại.`,
            "warning"
          );
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : "Lỗi gọi hành động";
        onToastRef.current("Thực thi thất bại", msg, "error");
      } finally {
        if (mountedRef.current) setBusyActionKey(null);
      }
    },
    [connected, readOnlyMode, loadIntel, inspectedRefKey, activeTab]
  );

  // Derived data: Clauses
  const allClauses = useMemo<TransferClauseItem[]>(() => {
    if (!data) return [];
    const inItems = Array.isArray(data.clausesIn) ? data.clausesIn : [];
    const outItems = Array.isArray(data.clausesOut) ? data.clausesOut : [];
    return [...inItems, ...outItems];
  }, [data]);

  const clausesSummary = useMemo(
    () =>
      summarizeSellableBuyableClauses(
        data?.clausesIn ?? [],
        data?.clausesOut ?? [],
        data?.clausesSummary
      ),
    [data]
  );

  const visibleClauses = useMemo(
    () =>
      filterAndSortTransferClauses(allClauses, {
        tab: clauseTab,
        query: clauseQuery,
        sortBy: clauseSort,
      }),
    [allClauses, clauseTab, clauseQuery, clauseSort]
  );

  // Derived data: TransferRoom & DoF targets
  const combinedMarketPlayers = useMemo(() => {
    const offered = Array.isArray(data?.transferRoom?.offeredPlayers)
      ? data.transferRoom.offeredPlayers
      : [];
    const dof = Array.isArray(data?.transferRoom?.dofTargets)
      ? data.transferRoom.dofTargets
      : [];

    let list: TransferOfferedPlayer[];
    if (marketSource === "offered") list = offered;
    else if (marketSource === "dof") list = dof;
    else {
      const seen = new Set<string>();
      list = [];
      for (const p of [...offered, ...dof]) {
        const key = p.uid && p.uid > 0 ? `u_${p.uid}` : p.refKey;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push(p);
      }
    }

    const q = marketQuery.trim();
    const filtered = q
      ? list.filter((p) =>
          matchesQuery(
            `${p.name} ${p.club} ${p.position} ${p.nationality ?? ""} ${p.sourceLabel ?? ""}`,
            q
          )
        )
      : list;

    return sortOfferedPlayers(filtered, marketSort);
  }, [data, marketSource, marketQuery, marketSort]);

  // Quick suggested players for Tab 3 (drawn from TransferRoom & Clauses)
  const quickSuggestions = useMemo<TransferIntelSearchOption[]>(() => {
    const out: TransferIntelSearchOption[] = [];
    const seen = new Set<string>();
    const add = (opt: TransferIntelSearchOption) => {
      if (!opt.refKey || seen.has(opt.refKey)) return;
      seen.add(opt.refKey);
      out.push(opt);
    };

    for (const p of data?.transferRoom?.offeredPlayers ?? []) {
      add({
        refKey: p.refKey,
        uid: p.uid,
        name: p.name,
        subtitle: `${p.position || "Cầu thủ"} · ${p.club || "Tự do"}${p.pa > 0 ? ` · PA ${p.pa}` : ""}`,
      });
      if (out.length >= 6) break;
    }
    for (const p of data?.transferRoom?.dofTargets ?? []) {
      add({
        refKey: p.refKey,
        uid: p.uid,
        name: p.name,
        subtitle: `Mục tiêu DoF · ${p.club || "—"}`,
      });
      if (out.length >= 10) break;
    }
    for (const c of allClauses) {
      if (!c.playerRefKey || !c.playerName) continue;
      add({
        refKey: c.playerRefKey,
        uid: c.playerUid,
        name: c.playerName,
        subtitle: `Điều khoản · ${c.buyingClub || c.sellingClub || "—"}`,
      });
      if (out.length >= 12) break;
    }
    return out;
  }, [data, allClauses]);

  const totalMarketCount =
    (data?.transferRoom?.offeredPlayers?.length ?? 0) +
    (data?.transferRoom?.dofTargets?.length ?? 0);

  const agentIntel = data?.agentIntel ?? null;
  const interestSentiment = classifyInterestSentiment(
    agentIntel?.demands?.interestLevel
  );

  const featuredActions = useMemo(
    () => AGENT_QUICK_ACTIONS.filter((a) => a.featured),
    []
  );
  const secondaryActions = useMemo(
    () => AGENT_QUICK_ACTIONS.filter((a) => !a.featured),
    []
  );

  if (!connected) {
    return (
      <div className="surface-card rounded-2xl p-10 text-center animate-enter">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl surface-well ink-muted">
          <WifiOff className="w-6 h-6" />
        </div>
        <h3 className="text-base font-semibold ink-primary">
          Chưa kết nối FM27 Bridge
        </h3>
        <p className="mt-1.5 text-sm ink-secondary max-w-md mx-auto">
          Hãy mở Football Manager 27 và nạp file save để xem Điều khoản Bán lại
          (Sell-on Clauses), TransferRoom và Soi Đòi hỏi Agent trực tiếp.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-enter">
      {/* Hero Header */}
      <div className="surface-hero rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Handshake className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-bold tracking-tight ink-primary">
                TransferRoom, Agent Intel &amp; Điều khoản Bán lại
              </h2>
              {data?.clubName && (
                <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium surface-well ink-secondary">
                  <Building2 className="w-3.5 h-3.5 text-accent" />
                  {data.clubName}
                </span>
              )}
              {data?.ramTurbo && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    dark
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  <Zap className="w-3 h-3" />
                  RAM Turbo CA/PA
                </span>
              )}
              {readOnlyMode && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    dark
                      ? "bg-amber-500/18 text-amber-300"
                      : "bg-amber-500/15 text-amber-800"
                  }`}
                >
                  <Lock className="w-3 h-3" />
                  Chỉ đọc
                </span>
              )}
            </div>
            <p className="text-xs ink-secondary">
              Quản lý Sell-on / Buyout Clause, chấm điểm hời cầu thủ TransferRoom
              &amp; Agent chào bán bằng CA/PA trực tiếp, soi đòi hỏi Agent và
              kích hoạt các lệnh đàm phán ẩn.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {data?.transferRoom?.deadlineDayCountdown && (
              <div
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  dark
                    ? "bg-rose-500/18 text-rose-300"
                    : "bg-rose-500/14 text-rose-700"
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>
                  Deadline Day: {data.transferRoom.deadlineDayCountdown}
                </span>
              </div>
            )}
            {typeof data?.elapsedMs === "number" && (
              <span className="rounded-xl surface-well px-2.5 py-1.5 text-[11px] font-mono-code ink-muted tabular-nums">
                {data.elapsedMs}ms
              </span>
            )}
            <button
              type="button"
              onClick={() =>
                void loadIntel(inspectedRefKey || undefined, false)
              }
              disabled={loading}
              className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Làm mới
            </button>
          </div>
        </div>

        {/* 3-Tab Segmented Switcher */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 surface-well rounded-xl p-1">
          <button
            type="button"
            onClick={() => setActiveTab("clauses")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === "clauses"
                ? "surface-elevated ink-primary shadow-sm"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Coins className="w-3.5 h-3.5 text-accent" />
            <span>Điều khoản Bán lại &amp; Mua lại</span>
            <span className="rounded-full surface-well px-2 py-0.5 text-[11px] tabular-nums ink-secondary">
              {clausesSummary.totalClausesCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("transfer_room")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === "transfer_room"
                ? "surface-elevated ink-primary shadow-sm"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-accent" />
            <span>TransferRoom &amp; Agent Chào bán</span>
            <span className="rounded-full surface-well px-2 py-0.5 text-[11px] tabular-nums ink-secondary">
              {totalMarketCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("agent_intel")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === "agent_intel"
                ? "surface-elevated ink-primary shadow-sm"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <UserCheck className="w-3.5 h-3.5 text-accent" />
            <span>Soi Đòi hỏi Agent &amp; Đàm phán</span>
            {agentIntel?.personName && (
              <span className="rounded-full bg-accent-soft text-accent px-2 py-0.5 text-[11px] max-w-[140px] truncate">
                {agentIntel.personName}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            dark
              ? "bg-rose-500/16 text-rose-200"
              : "bg-rose-500/12 text-rose-800"
          }`}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="btn-ghost rounded-lg p-1"
            aria-label="Đóng thông báo lỗi"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================== TAB 1: CLAUSES MANAGER ==================== */}
      {activeTab === "clauses" && (
        <div className="space-y-4">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium ink-muted">
                  Tổng điều khoản CLB
                </span>
                <Scale className="w-4 h-4 text-accent" />
              </div>
              <div className="mt-2 text-2xl font-bold ink-primary tabular-nums">
                {clausesSummary.totalClausesCount}
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px] ink-secondary tabular-nums">
                <span>Nhận về: {clausesSummary.inCount}</span>
                <span>·</span>
                <span>Trả ra: {clausesSummary.outCount}</span>
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium ink-muted">
                  Có thể bán lấy tiền ngay
                </span>
                <ArrowDownLeft
                  className={`w-4 h-4 ${
                    dark ? "text-emerald-400" : "text-emerald-600"
                  }`}
                />
              </div>
              <div
                className={`mt-2 text-2xl font-bold tabular-nums ${
                  dark ? "text-emerald-300" : "text-emerald-700"
                }`}
              >
                {clausesSummary.sellableCashTotal > 0
                  ? formatMoney(clausesSummary.sellableCashTotal, currencySymbol)
                  : "—"}
              </div>
              <div className="mt-1 text-[11px] ink-secondary tabular-nums">
                {clausesSummary.sellableCount} Sell-on Clause sẵn sàng thanh lý
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium ink-muted">
                  Có thể mua đứt (Buyout Out)
                </span>
                <ArrowUpRight
                  className={`w-4 h-4 ${
                    dark ? "text-amber-400" : "text-amber-600"
                  }`}
                />
              </div>
              <div
                className={`mt-2 text-2xl font-bold tabular-nums ${
                  dark ? "text-amber-300" : "text-amber-700"
                }`}
              >
                {clausesSummary.buyableCashTotal > 0
                  ? formatMoney(clausesSummary.buyableCashTotal, currencySymbol)
                  : "—"}
              </div>
              <div className="mt-1 text-[11px] ink-secondary tabular-nums">
                {clausesSummary.buyableCount} điều khoản trả ra có thể tất toán
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium ink-muted">
                  Cân đối thu - chi điều khoản
                </span>
                <TrendingUp className="w-4 h-4 text-accent" />
              </div>
              <div
                className={`mt-2 text-2xl font-bold tabular-nums ${
                  clausesSummary.netCashPosition > 0
                    ? dark
                      ? "text-emerald-300"
                      : "text-emerald-700"
                    : clausesSummary.netCashPosition < 0
                    ? dark
                      ? "text-rose-300"
                      : "text-rose-700"
                    : "ink-primary"
                }`}
              >
                {clausesSummary.netCashPosition !== 0
                  ? formatMoney(clausesSummary.netCashPosition, currencySymbol)
                  : formatMoney(0, currencySymbol)}
              </div>
              <div className="mt-1 text-[11px] ink-secondary tabular-nums">
                Đang hiển thị {allClauses.length} mục chi tiết
                {clausesSummary.buybackCount > 0
                  ? ` · ${clausesSummary.buybackCount} Buy-back`
                  : ""}
              </div>
            </div>
          </div>

          {/* Filter & Sort Controls */}
          <div className="surface-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "Tất cả", count: allClauses.length },
                  {
                    id: "in",
                    label: "Nhận về (In)",
                    count: data?.clausesIn?.length ?? 0,
                  },
                  {
                    id: "out",
                    label: "Trả ra (Out)",
                    count: data?.clausesOut?.length ?? 0,
                  },
                  {
                    id: "actionable",
                    label: "Có thể bán-mua ngay",
                    count: clausesSummary.actionableLoadedCount,
                  },
                ] as const
              ).map((tabItem) => (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setClauseTab(tabItem.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                    clauseTab === tabItem.id
                      ? "bg-accent"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <span>{tabItem.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                      clauseTab === tabItem.id
                        ? "bg-black/15 text-[var(--accent-fg)]"
                        : "surface-card ink-muted"
                    }`}
                  >
                    {tabItem.count}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ink-muted" />
                <input
                  type="text"
                  value={clauseQuery}
                  onChange={(e) => setClauseQuery(e.target.value)}
                  placeholder="Tìm cầu thủ, CLB, điều khoản..."
                  className="surface-well rounded-xl pl-8 pr-7 py-1.5 text-xs ink-primary placeholder:ink-muted focus:outline-none w-56"
                />
                {clauseQuery && (
                  <button
                    type="button"
                    onClick={() => setClauseQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 ink-muted hover:ink-primary"
                    aria-label="Xóa từ khóa"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <AppSelect
                value={clauseSort}
                onChange={(v) => setClauseSort(v as TransferClauseSortBy)}
                options={CLAUSE_SORT_OPTIONS}
                size="sm"
                className="surface-well rounded-xl px-3 py-1.5 text-xs font-medium ink-primary min-w-[200px]"
              />
            </div>
          </div>

          {/* Clauses Zebra Table */}
          <div className="surface-card rounded-2xl overflow-hidden">
            {loading && !data ? (
              <div className="p-10 flex items-center justify-center gap-2 text-xs ink-secondary">
                <Loader2 className="w-4 h-4 animate-spin text-accent" />
                <span>Đang tải danh sách điều khoản chuyển nhượng...</span>
              </div>
            ) : visibleClauses.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-semibold ink-primary">
                  Không có điều khoản nào khớp bộ lọc
                </p>
                <p className="mt-1 text-xs ink-secondary">
                  {allClauses.length === 0
                    ? "CLB hiện không có điều khoản Sell-on / Buyout nào đang hoạt động."
                    : "Thử đổi tab lọc hoặc xóa từ khóa tìm kiếm."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="surface-well ink-muted text-[11px] uppercase tracking-wider">
                      <th className="py-2.5 pl-4 pr-3 font-semibold">
                        Cầu thủ
                      </th>
                      <th className="py-2.5 px-3 font-semibold">Chiều</th>
                      <th className="py-2.5 px-3 font-semibold">
                        CLB Mua ↔ Bán
                      </th>
                      <th className="py-2.5 px-3 font-semibold">
                        Điều khoản &amp; Tiến độ
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-right">
                        Giá bán / Mua đứt
                      </th>
                      <th className="py-2.5 px-3 font-semibold">Hết hạn</th>
                      <th className="py-2.5 pl-3 pr-4 font-semibold text-right">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleClauses.map((clause, idx) => {
                      const dir = classifyClauseDirection(clause);
                      const cashVal =
                        clause.buyoutCashValue > 0
                          ? clause.buyoutCashValue
                          : parseBuyoutAmount(clause.buyoutString);
                      const actionable = isClauseActionable(clause);
                      const clauseKey = clause.clauseRefKey || clause.playerRefKey || "";

                      const dirBadge =
                        dir === "buyback"
                          ? dark
                            ? "bg-sky-500/18 text-sky-300"
                            : "bg-sky-500/14 text-sky-700"
                          : dir === "in"
                          ? dark
                            ? "bg-emerald-500/18 text-emerald-300"
                            : "bg-emerald-500/14 text-emerald-700"
                          : dark
                          ? "bg-amber-500/18 text-amber-300"
                          : "bg-amber-500/14 text-amber-800";

                      const dirLabel =
                        dir === "buyback"
                          ? "Buy-back"
                          : dir === "in"
                          ? "Nhận về (In)"
                          : "Trả ra (Out)";

                      return (
                        <tr
                          key={clause.clauseRefKey || `${clause.bucket}_${clause.id}_${idx}`}
                          className="row-zebra row-interactive"
                          onContextMenu={
                            clause.playerRefKey
                              ? (e) =>
                                  personMenu.open(e, {
                                    refKey: clause.playerRefKey!,
                                    name: clause.playerName,
                                    uid: clause.playerUid,
                                  })
                              : undefined
                          }
                        >
                          <td className="py-3 pl-4 pr-3">
                            <div className="flex items-center gap-2.5 min-w-[160px]">
                              <GameAvatar
                                uid={clause.playerUid}
                                refKey={clause.playerRefKey}
                                name={clause.playerName || "?"}
                                kind="person"
                                size="sm"
                                dark={dark}
                              />
                              <div className="min-w-0">
                                {onOpenEntity && clause.playerRefKey ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenEntity(
                                        clause.playerRefKey!,
                                        clause.playerName,
                                        clause.playerUid
                                      )
                                    }
                                    className="font-semibold ink-primary hover:text-accent truncate block text-left"
                                  >
                                    {clause.playerName || "Không rõ cầu thủ"}
                                  </button>
                                ) : (
                                  <div className="font-semibold ink-primary truncate">
                                    {clause.playerName || "Không rõ cầu thủ"}
                                  </div>
                                )}
                                {clause.valueString && (
                                  <div className="text-[11px] ink-muted truncate">
                                    {clause.valueString}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${dirBadge}`}
                            >
                              {dir === "in" ? (
                                <ArrowDownLeft className="w-3 h-3" />
                              ) : (
                                <ArrowUpRight className="w-3 h-3" />
                              )}
                              {dirLabel}
                            </span>
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5 text-[11px] ink-secondary whitespace-nowrap">
                              {clause.sellingClub && (
                                <span className="inline-flex items-center gap-1">
                                  <ClubCrest
                                    uid={clause.sellingClubUid}
                                    name={clause.sellingClub}
                                    size="xs"
                                    dark={dark}
                                  />
                                  <span className="max-w-[110px] truncate">
                                    {clause.sellingClub}
                                  </span>
                                </span>
                              )}
                              {clause.sellingClub && clause.buyingClub && (
                                <ArrowRight className="w-3 h-3 ink-muted shrink-0" />
                              )}
                              {clause.buyingClub && (
                                <span className="inline-flex items-center gap-1">
                                  <ClubCrest
                                    uid={clause.buyingClubUid}
                                    name={clause.buyingClub}
                                    size="xs"
                                    dark={dark}
                                  />
                                  <span className="max-w-[110px] truncate">
                                    {clause.buyingClub}
                                  </span>
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3 max-w-[300px]">
                            <div className="font-medium ink-primary truncate">
                              {clause.title || clause.clauseType || "Điều khoản chuyển nhượng"}
                            </div>
                            {(clause.description || clause.progress) && (
                              <div className="mt-0.5 text-[11px] ink-secondary line-clamp-2">
                                {clause.description || clause.progress}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums">
                            {cashVal > 0 ? (
                              <span
                                className={`font-semibold ${
                                  clause.canSellClause
                                    ? dark
                                      ? "text-emerald-300"
                                      : "text-emerald-700"
                                    : clause.canBuyClause
                                    ? dark
                                      ? "text-amber-300"
                                      : "text-amber-700"
                                    : "ink-primary"
                                }`}
                              >
                                {formatMoney(cashVal, currencySymbol)}
                              </span>
                            ) : clause.buyoutString ? (
                              <span className="ink-secondary">
                                {clause.buyoutString}
                              </span>
                            ) : (
                              <span className="ink-muted">—</span>
                            )}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap tabular-nums ink-secondary">
                            <div>{cleanDisplayDate(clause.expiryDate)}</div>
                            {cleanDisplayDate(clause.startDate) !== "—" && (
                              <div className="text-[10px] ink-muted">
                                Từ {cleanDisplayDate(clause.startDate)}
                              </div>
                            )}
                          </td>

                          <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {clause.canSellClause && (
                                <button
                                  type="button"
                                  disabled={
                                    readOnlyMode ||
                                    busyActionKey === `sell_clause:${clauseKey}`
                                  }
                                  onClick={() =>
                                    void executeAction(
                                      "sell_clause",
                                      clauseKey,
                                      `Bán điều khoản của ${clause.playerName}`,
                                      true
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                    dark
                                      ? "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                                      : "bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/25"
                                  }`}
                                >
                                  {busyActionKey ===
                                  `sell_clause:${clauseKey}` ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Coins className="w-3 h-3" />
                                  )}
                                  Bán lấy tiền
                                </button>
                              )}
                              {clause.canBuyClause && (
                                <button
                                  type="button"
                                  disabled={
                                    readOnlyMode ||
                                    busyActionKey === `buy_clause:${clauseKey}`
                                  }
                                  onClick={() =>
                                    void executeAction(
                                      "buy_clause",
                                      clauseKey,
                                      `Mua đứt điều khoản của ${clause.playerName}`,
                                      true
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                    dark
                                      ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                                      : "bg-amber-500/15 text-amber-800 hover:bg-amber-500/25"
                                  }`}
                                >
                                  {busyActionKey ===
                                  `buy_clause:${clauseKey}` ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="w-3 h-3" />
                                  )}
                                  Mua đứt
                                </button>
                              )}
                              {clause.canBuyBackClause && (
                                <button
                                  type="button"
                                  disabled={
                                    readOnlyMode ||
                                    busyActionKey ===
                                      `buyback_clause:${clauseKey}`
                                  }
                                  onClick={() =>
                                    void executeAction(
                                      "buyback_clause",
                                      clauseKey,
                                      `Kích hoạt Buy-back ${clause.playerName}`,
                                      true
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                    dark
                                      ? "bg-sky-500/20 text-sky-300 hover:bg-sky-500/30"
                                      : "bg-sky-500/15 text-sky-800 hover:bg-sky-500/25"
                                  }`}
                                >
                                  Buy-back
                                </button>
                              )}
                              {!actionable && clause.playerRefKey && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleInspectPlayer(
                                      clause.playerRefKey!,
                                      clause.playerName
                                    )
                                  }
                                  className="btn-tonal inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                                >
                                  <UserCheck className="w-3 h-3" />
                                  Soi Agent
                                </button>
                              )}
                            </div>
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

      {/* ==================== TAB 2: TRANSFERROOM & AGENT OFFERED ==================== */}
      {activeTab === "transfer_room" && (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium ink-muted">
                  Cơ hội TransferRoom
                </span>
                <Sparkles className="w-4 h-4 text-accent" />
              </div>
              <div className="mt-2 text-2xl font-bold ink-primary tabular-nums">
                {data?.transferRoom?.opportunitiesCount ?? 0}
              </div>
              <div className="mt-1 text-[11px] ink-secondary">
                Pitch Opportunities đang mở
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium ink-muted">
                  Quảng cáo CLB (Adverts)
                </span>
                <Megaphone className="w-4 h-4 text-accent" />
              </div>
              <div className="mt-2 text-2xl font-bold ink-primary tabular-nums">
                {data?.transferRoom?.advertsCount ?? 0}
              </div>
              <div className="mt-1 text-[11px] ink-secondary">
                Hoạt động Pitch: {data?.transferRoom?.activitiesCount ?? 0}
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium ink-muted">
                  Agent &amp; Room chào bán
                </span>
                <Users className="w-4 h-4 text-accent" />
              </div>
              <div className="mt-2 text-2xl font-bold ink-primary tabular-nums">
                {data?.transferRoom?.offeredPlayers?.length ?? 0}
              </div>
              <div className="mt-1 text-[11px] ink-secondary">
                Đã chấm điểm CA/PA &amp; Giá hời
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium ink-muted">
                  Mục tiêu DoF
                </span>
                <Target className="w-4 h-4 text-accent" />
              </div>
              <div className="mt-2 text-2xl font-bold ink-primary tabular-nums">
                {data?.transferRoom?.dofTargets?.length ?? 0}
              </div>
              <div className="mt-1 text-[11px] ink-secondary">
                Danh sách Transfer Targets hiện tại
              </div>
            </div>
          </div>

          {/* Controls */}
          <div className="surface-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: "all",
                    label: "Tất cả",
                    count: totalMarketCount,
                  },
                  {
                    id: "offered",
                    label: "Agent & TransferRoom",
                    count: data?.transferRoom?.offeredPlayers?.length ?? 0,
                  },
                  {
                    id: "dof",
                    label: "Mục tiêu DoF",
                    count: data?.transferRoom?.dofTargets?.length ?? 0,
                  },
                ] as const
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setMarketSource(src.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                    marketSource === src.id
                      ? "bg-accent"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <span>{src.label}</span>
                  <span
                    className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                      marketSource === src.id
                        ? "bg-black/15 text-[var(--accent-fg)]"
                        : "surface-card ink-muted"
                    }`}
                  >
                    {src.count}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ink-muted" />
                <input
                  type="text"
                  value={marketQuery}
                  onChange={(e) => setMarketQuery(e.target.value)}
                  placeholder="Tìm tên, vị trí, CLB..."
                  className="surface-well rounded-xl pl-8 pr-7 py-1.5 text-xs ink-primary placeholder:ink-muted focus:outline-none w-52"
                />
                {marketQuery && (
                  <button
                    type="button"
                    onClick={() => setMarketQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 ink-muted hover:ink-primary"
                    aria-label="Xóa tìm kiếm"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <AppSelect
                value={marketSort}
                onChange={(v) => setMarketSort(v as TransferOfferedSortBy)}
                options={MARKET_SORT_OPTIONS}
                size="sm"
                className="surface-well rounded-xl px-3 py-1.5 text-xs font-medium ink-primary min-w-[180px]"
              />
            </div>
          </div>

          {/* Enriched Offered Players Table */}
          <div className="surface-card rounded-2xl overflow-hidden">
            {loading && !data ? (
              <div className="p-10 flex items-center justify-center gap-2 text-xs ink-secondary">
                <Loader2 className="w-4 h-4 animate-spin text-accent" />
                <span>Đang quét TransferRoom và chấm điểm CA/PA...</span>
              </div>
            ) : combinedMarketPlayers.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-semibold ink-primary">
                  Chưa có cầu thủ chào bán hoặc mục tiêu DoF nào lúc này
                </p>
                <p className="text-xs ink-secondary max-w-lg mx-auto">
                  Danh sách này tự động tổng hợp cầu thủ từ TransferRoom
                  (Pitch Opportunities / Adverts), Agent chào bán ngày Deadline
                  Day và Transfer Targets của DoF. Bạn vẫn có thể sang tab{" "}
                  <button
                    type="button"
                    onClick={() => setActiveTab("agent_intel")}
                    className="text-accent font-semibold hover:underline"
                  >
                    Soi Đòi hỏi Agent
                  </button>{" "}
                  để tra cứu bất kỳ cầu thủ nào trong save!
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="surface-well ink-muted text-[11px] uppercase tracking-wider">
                      <th className="py-2.5 pl-4 pr-3 font-semibold">
                        Cầu thủ &amp; Nguồn
                      </th>
                      <th className="py-2.5 px-3 font-semibold">CLB</th>
                      <th className="py-2.5 px-3 font-semibold text-center">
                        Tuổi
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-center">
                        CA / PA
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-right">
                        Định giá
                      </th>
                      <th className="py-2.5 px-3 font-semibold">
                        Đánh giá Giá hời
                      </th>
                      <th className="py-2.5 pl-3 pr-4 font-semibold text-right">
                        Thao tác 1-Click
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {combinedMarketPlayers.map((player) => {
                      const val = player.valuation;
                      const isTarget = Boolean(player.isTransferTarget);
                      const askKey = `ask_agent_availability:${player.refKey}`;
                      const targetOp = isTarget
                        ? "remove_transfer_target"
                        : "add_transfer_target";
                      const targetKey = `${targetOp}:${player.refKey}`;

                      return (
                        <tr
                          key={`${player.source}_${player.refKey}`}
                          className="row-zebra row-interactive"
                          onContextMenu={(e) =>
                            personMenu.open(e, {
                              refKey: player.refKey,
                              name: player.name,
                              uid: player.uid,
                              clubName: player.club,
                            })
                          }
                        >
                          <td className="py-3 pl-4 pr-3">
                            <div className="flex items-center gap-2.5 min-w-[200px]">
                              <GameAvatar
                                uid={player.uid}
                                refKey={player.refKey}
                                name={player.name}
                                kind="person"
                                size="sm"
                                dark={dark}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold ink-primary truncate">
                                    {player.name}
                                  </span>
                                  <span className="rounded-md surface-well px-1.5 py-0.5 text-[10px] font-medium ink-secondary shrink-0">
                                    {player.sourceLabel || player.source}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px] ink-muted truncate">
                                  {player.position || "—"}
                                  {player.nationality
                                    ? ` · ${player.nationality}`
                                    : ""}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            {player.club ? (
                              <span className="inline-flex items-center gap-1.5 ink-secondary">
                                <ClubCrest
                                  uid={player.clubUid}
                                  name={player.club}
                                  size="xs"
                                  dark={dark}
                                />
                                <span className="max-w-[130px] truncate">
                                  {player.club}
                                </span>
                              </span>
                            ) : (
                              <span className="ink-muted">Cầu thủ tự do</span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-center tabular-nums font-medium ink-primary">
                            {player.age > 0 ? player.age : "—"}
                          </td>

                          <td className="py-3 px-3 text-center whitespace-nowrap tabular-nums">
                            {player.ca > 0 || player.pa > 0 ? (
                              <div className="inline-flex items-center gap-1">
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${getAbilityPillClass(
                                    player.ca,
                                    dark
                                  )}`}
                                >
                                  {player.ca}
                                </span>
                                <span className="ink-muted">/</span>
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${getAbilityPillClass(
                                    player.pa,
                                    dark
                                  )}`}
                                >
                                  {player.pa}
                                </span>
                                {val.headroom >= 12 && (
                                  <span
                                    className={`text-[10px] font-semibold ${
                                      dark
                                        ? "text-emerald-400"
                                        : "text-emerald-700"
                                    }`}
                                  >
                                    +{val.headroom}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="ink-muted">—</span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums">
                            {player.valueRange ? (
                              <span className="font-medium ink-primary">
                                {player.valueRange}
                              </span>
                            ) : player.estimatedValueMax > 0 ? (
                              <span className="font-medium ink-primary">
                                {formatMoney(
                                  player.estimatedValueMax,
                                  currencySymbol
                                )}
                              </span>
                            ) : (
                              <span className="ink-muted">Miễn phí / —</span>
                            )}
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${getTierBadgeClass(
                                  val.tier,
                                  dark
                                )}`}
                              >
                                {val.score > 0 ? `${val.score}đ · ` : ""}
                                {val.tierLabel}
                              </span>
                              {val.tags.slice(0, 2).map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-md surface-well px-1.5 py-0.5 text-[10px] ink-secondary"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </td>

                          <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {onOpenEntity && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenEntity(
                                      player.refKey,
                                      player.name,
                                      player.uid
                                    )
                                  }
                                  className="btn-ghost inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium"
                                  title="Mở hồ sơ cầu thủ"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  Hồ sơ
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  handleInspectPlayer(
                                    player.refKey,
                                    player.name
                                  )
                                }
                                className="btn-tonal inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium"
                              >
                                <UserCheck className="w-3 h-3" />
                                Soi Agent
                              </button>

                              <button
                                type="button"
                                disabled={
                                  readOnlyMode || busyActionKey === askKey
                                }
                                onClick={() =>
                                  void executeAction(
                                    "ask_agent_availability",
                                    player.refKey,
                                    `Hỏi Agent về ${player.name}`
                                  )
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                  dark
                                    ? "bg-sky-500/18 text-sky-300 hover:bg-sky-500/28"
                                    : "bg-sky-500/14 text-sky-800 hover:bg-sky-500/22"
                                }`}
                              >
                                {busyActionKey === askKey ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Handshake className="w-3 h-3" />
                                )}
                                Hỏi Agent
                              </button>

                              <button
                                type="button"
                                disabled={
                                  readOnlyMode || busyActionKey === targetKey
                                }
                                onClick={() =>
                                  void executeAction(
                                    targetOp,
                                    player.refKey,
                                    isTarget
                                      ? `Gỡ ${player.name} khỏi Mục tiêu`
                                      : `Đưa ${player.name} vào Mục tiêu DoF`,
                                    true
                                  )
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                  isTarget
                                    ? dark
                                      ? "bg-rose-500/16 text-rose-300 hover:bg-rose-500/26"
                                      : "bg-rose-500/12 text-rose-700 hover:bg-rose-500/20"
                                    : dark
                                    ? "bg-emerald-500/18 text-emerald-300 hover:bg-emerald-500/28"
                                    : "bg-emerald-500/14 text-emerald-800 hover:bg-emerald-500/22"
                                }`}
                              >
                                {busyActionKey === targetKey ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : isTarget ? (
                                  <UserMinus className="w-3 h-3" />
                                ) : (
                                  <Target className="w-3 h-3" />
                                )}
                                {isTarget ? "Gỡ Mục tiêu" : "Mục tiêu"}
                              </button>
                            </div>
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

      {/* ==================== TAB 3: AGENT INTEL & NEGOTIATION ==================== */}
      {activeTab === "agent_intel" && (
        <div className="space-y-4">
          {/* Quick Player Picker */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold ink-primary">
                  Chọn cầu thủ cần soi Agent &amp; đàm phán
                </h3>
                <p className="text-[11px] ink-secondary">
                  Tìm bất kỳ cầu thủ nào trong save hoặc chọn nhanh từ danh sách
                  TransferRoom / Điều khoản bên dưới.
                </p>
              </div>
              {inspectLoading && (
                <span className="inline-flex items-center gap-1.5 text-xs text-accent font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Đang đọc hồ sơ Agent...
                </span>
              )}
            </div>

            <div ref={pickerContainerRef} className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 ink-muted" />
              <input
                type="text"
                value={pickerQuery}
                onFocus={() => setPickerOpen(true)}
                onChange={(e) => {
                  setPickerQuery(e.target.value);
                  setPickerOpen(true);
                }}
                placeholder={
                  onSearchPlayers
                    ? "Nhập tên cầu thủ (vd: Bellingham, Saka, Yamal...) để soi Agent & Đòi hỏi..."
                    : "Chọn cầu thủ từ gợi ý bên dưới..."
                }
                className="surface-well w-full rounded-xl pl-10 pr-9 py-2.5 text-xs ink-primary placeholder:ink-muted focus:outline-none"
              />
              {pickerSearching ? (
                <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-accent" />
              ) : (
                pickerQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickerQuery("");
                      setPickerResults([]);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 ink-muted hover:ink-primary"
                    aria-label="Xóa ô tìm cầu thủ"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )
              )}

              {/* Search Dropdown Results */}
              {pickerOpen && pickerQuery.trim().length > 0 && (
                <div className="mt-2 surface-elevated rounded-xl p-1.5 shadow-xl max-h-64 overflow-y-auto space-y-0.5">
                  {pickerSearching ? (
                    <div className="px-3 py-3 text-xs ink-muted flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Đang tìm kiếm trong save...
                    </div>
                  ) : pickerResults.length > 0 ? (
                    pickerResults.map((opt) => (
                      <button
                        key={opt.refKey}
                        type="button"
                        onClick={() =>
                          handleInspectPlayer(opt.refKey, opt.name)
                        }
                        onContextMenu={(e) =>
                          personMenu.open(e, {
                            refKey: opt.refKey,
                            name: opt.name,
                            uid: opt.uid,
                          })
                        }
                        className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs row-interactive"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <GameAvatar
                            uid={opt.uid}
                            refKey={opt.refKey}
                            name={opt.name}
                            kind="person"
                            size="xs"
                            dark={dark}
                          />
                          <div className="min-w-0">
                            <div className="font-semibold ink-primary truncate">
                              {opt.name}
                            </div>
                            {opt.subtitle && (
                              <div className="text-[11px] ink-muted truncate">
                                {opt.subtitle}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-accent shrink-0">
                          Soi Agent →
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-3 text-xs ink-muted">
                      Không tìm thấy cầu thủ phù hợp với &ldquo;{pickerQuery}&rdquo;.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Quick Suggestion Chips */}
            {quickSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] ink-muted mr-1">Gợi ý nhanh:</span>
                {quickSuggestions.slice(0, 8).map((item) => {
                  const isActive = agentIntel?.personRefKey === item.refKey;
                  return (
                    <button
                      key={item.refKey}
                      type="button"
                      onClick={() =>
                        handleInspectPlayer(item.refKey, item.name)
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        isActive
                          ? "bg-accent"
                          : "surface-well ink-secondary hover:ink-primary"
                      }`}
                    >
                      <span>{item.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Agent Intel Dossier */}
          {!agentIntel ? (
            <div className="surface-card rounded-2xl p-10 text-center space-y-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl surface-well text-accent">
                <Handshake className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-semibold ink-primary">
                Chưa chọn cầu thủ để soi Agent Intel
              </h3>
              <p className="text-xs ink-secondary max-w-md mx-auto">
                Hãy gõ tên bất kỳ cầu thủ nào vào ô tìm kiếm phía trên hoặc bấm{" "}
                <strong>Soi Agent</strong> ở tab Điều khoản / TransferRoom để đọc
                hồ sơ Người đại diện, đòi hỏi lương thưởng và mở bảng lệnh đàm
                phán 1-Click.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Selected Player Header */}
              <div className="surface-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <GameAvatar
                    uid={agentIntel.personUid}
                    refKey={agentIntel.personRefKey}
                    name={agentIntel.personName}
                    kind="person"
                    size="lg"
                    dark={dark}
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold ink-primary truncate">
                        {agentIntel.personName}
                      </h3>
                      {(agentIntel.ca ?? 0) > 0 && (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums ${getAbilityPillClass(
                            agentIntel.ca ?? 0,
                            dark
                          )}`}
                        >
                          CA {agentIntel.ca}
                        </span>
                      )}
                      {(agentIntel.pa ?? 0) > 0 && (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums ${getAbilityPillClass(
                            agentIntel.pa ?? 0,
                            dark
                          )}`}
                        >
                          PA {agentIntel.pa}
                        </span>
                      )}
                      {agentIntel.isTransferTarget && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            dark
                              ? "bg-sky-500/18 text-sky-300"
                              : "bg-sky-500/14 text-sky-700"
                          }`}
                        >
                          Mục tiêu DoF
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs ink-secondary">
                      <span>{agentIntel.position || "—"}</span>
                      {agentIntel.age ? <span>· {agentIntel.age} tuổi</span> : null}
                      {agentIntel.club && (
                        <span className="inline-flex items-center gap-1">
                          ·
                          <ClubCrest
                            uid={agentIntel.clubUid}
                            name={agentIntel.club}
                            size="xs"
                            dark={dark}
                          />
                          {agentIntel.club}
                        </span>
                      )}
                      {agentIntel.valueRange && (
                        <span className="font-semibold ink-primary">
                          · {agentIntel.valueRange}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                      {agentIntel.transferStatusDetails && (
                        <span className="rounded-lg surface-well px-2.5 py-0.5 ink-secondary">
                          Trạng thái: {agentIntel.transferStatusDetails}
                        </span>
                      )}
                      {agentIntel.transferConfidence && (
                        <span className="rounded-lg surface-well px-2.5 py-0.5 ink-secondary">
                          Độ tự tin CN: {agentIntel.transferConfidence}
                        </span>
                      )}
                      {(agentIntel.activeTransferOffersCount ?? 0) > 0 && (
                        <span
                          className={`rounded-lg px-2.5 py-0.5 font-semibold tabular-nums ${
                            dark
                              ? "bg-amber-500/18 text-amber-300"
                              : "bg-amber-500/15 text-amber-800"
                          }`}
                        >
                          {agentIntel.activeTransferOffersCount} lời đề nghị đang mở
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadIntel(agentIntel.personRefKey, true)}
                    disabled={inspectLoading}
                    className="btn-tonal inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        inspectLoading ? "animate-spin" : ""
                      }`}
                    />
                    Đọc lại Agent
                  </button>
                  {onOpenEntity && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenEntity(
                          agentIntel.personRefKey,
                          agentIntel.personName,
                          agentIntel.personUid
                        )
                      }
                      className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Mở hồ sơ
                    </button>
                  )}
                </div>
              </div>

              {/* 2-Column Agent Profile & Demands */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Left: Agent Profile & Intermediary */}
                <div className="surface-card rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Briefcase className="w-4 h-4 text-accent" />
                      <h4 className="text-sm font-semibold ink-primary">
                        Hồ sơ Người đại diện (Agent)
                      </h4>
                    </div>
                    {agentIntel.agent?.refKey && onOpenEntity && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenEntity(
                            agentIntel.agent!.refKey!,
                            agentIntel.agent!.name,
                            agentIntel.agent!.uid
                          )
                        }
                        className="btn-ghost rounded-lg px-2 py-1 text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Xem Agent
                      </button>
                    )}
                  </div>

                  {!agentIntel.agent ? (
                    <div className="surface-well rounded-xl p-4 text-xs ink-secondary">
                      Cầu thủ này hiện không có Người đại diện riêng (tự đàm
                      phán trực tiếp).
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center gap-3">
                        <GameAvatar
                          uid={agentIntel.agent.uid}
                          refKey={agentIntel.agent.refKey}
                          name={agentIntel.agent.name || "Agent"}
                          kind="person"
                          size="md"
                          dark={dark}
                        />
                        <div>
                          <div className="text-sm font-bold ink-primary">
                            {agentIntel.agent.name || "Người đại diện"}
                          </div>
                          <div className="text-[11px] ink-secondary">
                            {[
                              agentIntel.agent.basedCountry,
                              formatAgentScope(agentIntel.agent.scope),
                            ]
                              .filter(Boolean)
                              .join(" · ") || "Thông tin phạm vi chưa công bố"}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="surface-well rounded-xl p-2.5">
                          <div className="text-[10px] ink-muted flex items-center gap-1">
                            <Percent className="w-3 h-3" />
                            Phí Hoa hồng
                          </div>
                          <div className="mt-1 text-sm font-bold ink-primary tabular-nums">
                            {agentIntel.agent.feePercentage
                              ? `${agentIntel.agent.feePercentage}%`
                              : "—"}
                          </div>
                        </div>
                        <div className="surface-well rounded-xl p-2.5">
                          <div className="text-[10px] ink-muted">
                            Năng lực Agent
                          </div>
                          <div className="mt-1 text-sm font-bold ink-primary tabular-nums">
                            {agentIntel.agent.ability
                              ? `${agentIntel.agent.ability}/20`
                              : "—"}
                          </div>
                        </div>
                        <div className="surface-well rounded-xl p-2.5">
                          <div className="text-[10px] ink-muted">
                            Khách hàng
                          </div>
                          <div className="mt-1 text-sm font-bold ink-primary tabular-nums">
                            {agentIntel.agent.clientCount || "—"}
                          </div>
                        </div>
                      </div>

                      {(() => {
                        const cleanResp = cleanResponseTime(
                          agentIntel.agent.averageResponseTime
                        );
                        if (
                          !agentIntel.agent.areaCovered &&
                          cleanResp === "—" &&
                          !agentIntel.agent.description
                        ) {
                          return null;
                        }
                        return (
                          <div className="surface-well rounded-xl p-3 space-y-1 text-xs ink-secondary">
                            {agentIntel.agent.areaCovered && (
                              <div>
                                <span className="ink-muted">Khu vực: </span>
                                <span className="ink-primary">
                                  {agentIntel.agent.areaCovered}
                                </span>
                              </div>
                            )}
                            {cleanResp !== "—" && (
                              <div>
                                <span className="ink-muted">
                                  Thời gian phản hồi TB:{" "}
                                </span>
                                <span className="ink-primary">{cleanResp}</span>
                              </div>
                            )}
                            {agentIntel.agent.description && (
                              <p className="pt-1 leading-relaxed">
                                {agentIntel.agent.description}
                              </p>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {agentIntel.intermediary && (
                    <div className="surface-well rounded-xl p-3.5 space-y-1">
                      <div className="text-xs font-semibold ink-primary flex items-center gap-1.5">
                        <Megaphone className="w-3.5 h-3.5 text-accent" />
                        Ước tính từ Trung gian (Intermediary)
                      </div>
                      <div className="text-xs ink-secondary">
                        Khoảng giá đề xuất:{" "}
                        <span className="font-semibold ink-primary tabular-nums">
                          {agentIntel.intermediary.minMaxString ||
                            `${formatMoney(
                              agentIntel.intermediary.minValue,
                              currencySymbol
                            )} - ${formatMoney(
                              agentIntel.intermediary.maxValue,
                              currencySymbol
                            )}`}
                        </span>
                      </div>
                      {cleanDisplayDate(agentIntel.intermediary.expectedDate) !== "—" && (
                        <div className="text-[11px] ink-muted">
                          Dự kiến nhận đề nghị:{" "}
                          {cleanDisplayDate(agentIntel.intermediary.expectedDate)}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Right: Agent Player Demands */}
                <div className="surface-card rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Handshake className="w-4 h-4 text-accent" />
                      <h4 className="text-sm font-semibold ink-primary">
                        Đòi hỏi &amp; Mức độ Quan tâm
                      </h4>
                    </div>
                    {cleanDisplayDate(agentIntel.demands?.date) !== "—" && (
                      <span className="text-[11px] ink-muted tabular-nums">
                        Cập nhật: {cleanDisplayDate(agentIntel.demands?.date)}
                      </span>
                    )}
                  </div>

                  {agentIntel.demands?.interestLevel && (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                        interestSentiment === "positive"
                          ? dark
                            ? "bg-emerald-500/16 text-emerald-300"
                            : "bg-emerald-500/13 text-emerald-800"
                          : interestSentiment === "negative"
                          ? dark
                            ? "bg-rose-500/16 text-rose-300"
                            : "bg-rose-500/13 text-rose-800"
                          : "surface-well ink-primary"
                      }`}
                    >
                      <span className="text-xs font-semibold">
                        {agentIntel.demands.interestLevel}
                      </span>
                      {agentIntel.demands.isContractRenewal && (
                        <span className="rounded-full surface-card px-2 py-0.5 text-[10px] font-semibold ink-secondary">
                          Gia hạn HĐ
                        </span>
                      )}
                    </div>
                  )}

                  {agentIntel.demands &&
                  agentIntel.demands.items.length > 0 ? (
                    <ul className="space-y-2">
                      {agentIntel.demands.items.map((line, idx) => (
                        <li
                          key={`${idx}_${line}`}
                          className="surface-well rounded-xl px-3.5 py-2.5 text-xs ink-primary leading-relaxed flex items-start gap-2"
                        >
                          <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-accent shrink-0" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="surface-well rounded-xl p-4 text-xs ink-secondary space-y-2">
                      <p>
                        Chưa có bản ghi đòi hỏi mới nhất từ Agent cho cầu thủ
                        này trong bộ nhớ FM27.
                      </p>
                      <p className="ink-muted">
                        Mẹo: Bấm nút <strong>Hỏi tính khả dụng</strong> hoặc{" "}
                        <strong>Hỏi Agent gia hạn HĐ</strong> bên dưới rồi bấm{" "}
                        <em>Đọc lại Agent</em> để mở khóa đầy đủ yêu cầu lương
                        thưởng!
                      </p>
                    </div>
                  )}

                  {(agentIntel.agentSaleBio ||
                    agentIntel.agentOfferToClubsInfo) && (
                    <div className="surface-well rounded-xl p-3 space-y-1 text-xs ink-secondary">
                      {agentIntel.agentSaleBio && (
                        <p>{agentIntel.agentSaleBio}</p>
                      )}
                      {agentIntel.agentOfferToClubsInfo && (
                        <p>{agentIntel.agentOfferToClubsInfo}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 1-Click Rare Native Negotiation Actions */}
              <div className="surface-card rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold ink-primary flex items-center gap-2">
                      <Zap className="w-4 h-4 text-accent" />
                      Thao tác Đàm phán &amp; Agent 1-Click (Native FM27)
                    </h4>
                    <p className="mt-0.5 text-[11px] ink-secondary">
                      Gửi trực tiếp ActionID chính chủ của FM27 tới{" "}
                      <strong className="ink-primary">
                        {agentIntel.personName}
                      </strong>
                      .
                    </p>
                  </div>
                  {readOnlyMode && (
                    <span className="text-[11px] ink-muted inline-flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5" />
                      Đang khóa ghi (Read-Only Mode)
                    </span>
                  )}
                </div>

                {/* 5 Featured Rare Native Actions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5">
                  {featuredActions.map((act) => {
                    const key = `${act.op}:${agentIntel.personRefKey}`;
                    const isBusy = busyActionKey === key;
                    return (
                      <button
                        key={act.op}
                        type="button"
                        disabled={readOnlyMode || isBusy}
                        onClick={() =>
                          void executeAction(
                            act.op,
                            agentIntel.personRefKey,
                            `${act.label} — ${agentIntel.personName}`,
                            true
                          )
                        }
                        title={act.description}
                        className={`rounded-xl p-3 text-left transition-all disabled:opacity-50 flex flex-col justify-between gap-2 ${getActionToneClass(
                          act.tone,
                          dark
                        )}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          ) : (
                            getActionIcon(act.op)
                          )}
                          <span className="text-[10px] font-semibold opacity-80 uppercase tracking-wide">
                            1-Click
                          </span>
                        </div>
                        <div>
                          <div className="text-xs font-bold leading-snug">
                            {act.label}
                          </div>
                          <div className="mt-1 text-[10px] opacity-80 line-clamp-2 leading-relaxed">
                            {act.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Secondary Negotiation & Target Controls */}
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  {secondaryActions.map((act) => {
                    const key = `${act.op}:${agentIntel.personRefKey}`;
                    const isBusy = busyActionKey === key;
                    return (
                      <button
                        key={act.op}
                        type="button"
                        disabled={readOnlyMode || isBusy}
                        onClick={() =>
                          void executeAction(
                            act.op,
                            agentIntel.personRefKey,
                            `${act.label} — ${agentIntel.personName}`,
                            true
                          )
                        }
                        title={act.description}
                        className="btn-tonal inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          getActionIcon(act.op)
                        )}
                        <span>{act.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
