import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Ban,
  Check,
  Flame,
  Handshake,
  HeartPulse,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Smile,
  Swords,
  Users,
  X,
} from "lucide-react";
import type { SquadPlayer } from "../types";
import { parseCurrencyValue } from "../utils/advancedSearch";
import { inferIsWomenEntity } from "../utils/gender";
import {
  compareBySortRules,
  compareNullableNumber,
  compareNullableString,
  usePersistedMultiSort,
  type SortDirection,
  type SortRule,
} from "../utils/tableSort";
import { formatMoney, matchesQuery } from "../utils/text";
import {
  MultiSortChainBar,
  MultiSortToggleButton,
  SortHeaderIndicator,
} from "./MultiSortBar";
import {
  pickMenuTargets,
  usePersonContextMenu,
  type PersonMenuTarget,
} from "./context/PersonContextMenu";

export type ClubTeamQuickAction =
  | "inspire_all"
  | "heal_all"
  | "unban_all"
  | "destroy_all"
  | "max_tactics"
  | "max_cohesion";

export interface ClubTeamPlayer extends SquadPlayer {
  isFemale?: boolean;
  isCaptain?: boolean;
  isViceCaptain?: boolean;
  isOnLoan?: boolean;
  valueNumeric?: number;
}

export interface ClubInspectorTeam {
  id: string;
  index?: number;
  uid?: number;
  name: string;
  category?: "senior" | "u21" | "u19" | "women" | "reserves" | "other";
  isFemale?: boolean;
  familiarity?: number; // 0..100
  cohesion?: number; // 0..100
  players: ClubTeamPlayer[];
}

export interface ClubTeamsInspectorPanelProps {
  dark: boolean;
  clubName: string;
  clubUid?: number;
  teams: ClubInspectorTeam[];
  activeTeamId?: string;
  onSelectTeam?: (teamId: string) => void;
  loading?: boolean;
  error?: string | null;
  busyAction?: ClubTeamQuickAction | null;
  readOnly?: boolean;
  currencySymbol?: string;
  selectedRefKeys?: ReadonlySet<string> | readonly string[];
  onToggleSelectPlayer?: (player: ClubTeamPlayer) => void;
  onSelectAllPlayers?: (players: ClubTeamPlayer[], selected: boolean) => void;
  onOpenPlayer: (player: ClubTeamPlayer) => void;
  onRefresh?: () => void | Promise<void>;
  onRunTeamAction?: (
    action: ClubTeamQuickAction,
    team: ClubInspectorTeam
  ) => void | Promise<void>;
  storageKeyPrefix?: string;
}

type ClubTeamSortKey =
  | "name"
  | "ca"
  | "pa"
  | "age"
  | "position"
  | "morale"
  | "sharpness"
  | "value";

const VALID_SORT_KEYS: readonly ClubTeamSortKey[] = [
  "name",
  "ca",
  "pa",
  "age",
  "position",
  "morale",
  "sharpness",
  "value",
];

const DEFAULT_SORT_RULES: readonly SortRule<ClubTeamSortKey>[] = [
  { key: "ca", dir: "desc" },
  { key: "pa", dir: "desc" },
];

const DEFAULT_ASC_KEYS: readonly ClubTeamSortKey[] = ["name", "age", "position"];

const SORT_LABELS: Record<ClubTeamSortKey, string> = {
  name: "Tên",
  ca: "CA",
  pa: "PA",
  age: "Tuổi",
  position: "Vị trí",
  morale: "Tinh thần",
  sharpness: "Độ bén",
  value: "Giá trị",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function normalizePct(raw?: number | null): number | null {
  if (raw === undefined || raw === null || !Number.isFinite(raw)) return null;
  if (raw > 100) {
    return Math.max(0, Math.min(100, Math.round(raw / 100)));
  }
  return Math.max(0, Math.min(100, Math.round(raw)));
}

function getPlayerValueNum(p: ClubTeamPlayer): number | null {
  if (typeof p.valueNumeric === "number" && Number.isFinite(p.valueNumeric)) {
    return p.valueNumeric;
  }
  return parseCurrencyValue(p.value);
}

function formatMoraleDisplay(
  morale?: number,
  moraleText?: string
): { label: string; pct: number | null } {
  const cleanText = (moraleText ?? "").trim();
  if (morale === undefined || morale === null || !Number.isFinite(morale)) {
    return { label: cleanText || "—", pct: null };
  }
  const pct =
    morale <= 20
      ? Math.max(0, Math.min(100, Math.round((morale / 20) * 100)))
      : Math.max(0, Math.min(100, Math.round(morale)));
  if (cleanText) return { label: cleanText, pct };
  if (pct >= 85) return { label: "Tuyệt vời", pct };
  if (pct >= 68) return { label: "Tốt", pct };
  if (pct >= 45) return { label: "Ổn định", pct };
  if (pct >= 25) return { label: "Thấp", pct };
  return { label: "Rất kém", pct };
}

function abilityToneClass(val: number, dark: boolean): string {
  if (val >= 165) return dark ? "text-emerald-300" : "text-emerald-700";
  if (val >= 145) return dark ? "text-lime-300" : "text-lime-700";
  if (val >= 125) return dark ? "text-sky-300" : "text-sky-700";
  if (val >= 100) return dark ? "text-amber-300" : "text-amber-700";
  return "ink-secondary";
}

function progressToneClass(pct: number): string {
  if (pct >= 80) return "bg-emerald-500";
  if (pct >= 55) return "bg-sky-500";
  if (pct >= 35) return "bg-amber-400";
  return "bg-rose-500";
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export const ClubTeamsInspectorPanel: React.FC<ClubTeamsInspectorPanelProps> = ({
  dark,
  clubName,
  clubUid,
  teams,
  activeTeamId,
  onSelectTeam,
  loading = false,
  error = null,
  busyAction = null,
  readOnly = false,
  currencySymbol = "£",
  selectedRefKeys,
  onToggleSelectPlayer,
  onSelectAllPlayers,
  onOpenPlayer,
  onRefresh,
  onRunTeamAction,
  storageKeyPrefix = "fm27.clubTeamsInspector",
}) => {
  const personMenu = usePersonContextMenu();
  const [internalTeamId, setInternalTeamId] = useState<string>(
    () => activeTeamId ?? teams[0]?.id ?? ""
  );
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (activeTeamId !== undefined) {
      setInternalTeamId(activeTeamId);
    } else if (teams.length > 0 && !teams.some((t) => t.id === internalTeamId)) {
      setInternalTeamId(teams[0].id);
    }
  }, [activeTeamId, teams, internalTeamId]);

  const selectedTeamId = activeTeamId ?? internalTeamId;
  const activeTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) ?? teams[0] ?? null,
    [teams, selectedTeamId]
  );

  const handlePickTeam = (id: string) => {
    setInternalTeamId(id);
    onSelectTeam?.(id);
  };

  const selectedSet = useMemo(() => {
    if (!selectedRefKeys) return new Set<string>();
    return selectedRefKeys instanceof Set
      ? selectedRefKeys
      : new Set<string>(selectedRefKeys);
  }, [selectedRefKeys]);

  const toMenuTarget = (p: ClubTeamPlayer): PersonMenuTarget => ({
    refKey: p.refKey,
    name: p.name,
    uid: p.uid,
    clubName,
  });

  const handlePlayerContextMenu = (
    e: React.MouseEvent,
    player: ClubTeamPlayer
  ) => {
    const seen = new Set<string>();
    const selectedTargets: PersonMenuTarget[] = [];
    for (const team of teams) {
      for (const p of team.players) {
        if (!selectedSet.has(p.refKey) || seen.has(p.refKey)) continue;
        seen.add(p.refKey);
        selectedTargets.push(toMenuTarget(p));
      }
    }
    personMenu.open(e, pickMenuTargets(toMenuTarget(player), selectedTargets));
  };

  const sort = usePersistedMultiSort<ClubTeamSortKey>({
    storageKey: `${storageKeyPrefix}.sort`,
    validKeys: VALID_SORT_KEYS,
    defaultRules: DEFAULT_SORT_RULES,
    defaultAscKeys: DEFAULT_ASC_KEYS,
  });

  // Filter & multi-sort players in active team
  const filteredAndSortedPlayers = useMemo(() => {
    const list = activeTeam?.players ?? [];
    const filtered = search.trim()
      ? list.filter((p) =>
          matchesQuery(
            `${p.name} ${p.position} ${p.nationality ?? ""} ${p.uid}`,
            search
          )
        )
      : list;

    return [...filtered].sort((a, b) =>
      compareBySortRules<ClubTeamPlayer, ClubTeamSortKey>(
        a,
        b,
        sort.rules,
        (pa, pb, key, dir: SortDirection) => {
          switch (key) {
            case "name":
              return compareNullableString(
                pa.sortName || pa.name,
                pb.sortName || pb.name,
                dir
              );
            case "ca":
              return compareNullableNumber(pa.ca, pb.ca, dir);
            case "pa":
              return compareNullableNumber(pa.pa, pb.pa, dir);
            case "age":
              return compareNullableNumber(pa.age, pb.age, dir);
            case "position":
              return compareNullableString(pa.position, pb.position, dir);
            case "morale":
              return compareNullableNumber(pa.morale, pb.morale, dir);
            case "sharpness":
              return compareNullableNumber(
                normalizePct(pa.sharpness),
                normalizePct(pb.sharpness),
                dir
              );
            case "value":
              return compareNullableNumber(
                getPlayerValueNum(pa),
                getPlayerValueNum(pb),
                dir
              );
          }
        },
        (pa, pb) => compareNullableString(pa.name, pb.name, "asc")
      )
    );
  }, [activeTeam, search, sort.rules]);

  // Team aggregate summary metrics
  const summary = useMemo(() => {
    const players = activeTeam?.players ?? [];
    const count = players.length;
    let ageSum = 0;
    let ageCount = 0;
    let totalValue = 0;
    let hasValue = false;

    for (const p of players) {
      if (typeof p.age === "number" && Number.isFinite(p.age) && p.age > 0) {
        ageSum += p.age;
        ageCount += 1;
      }
      const val = getPlayerValueNum(p);
      if (val !== null && val > 0) {
        totalValue += val;
        hasValue = true;
      }
    }

    return {
      count,
      avgAge: ageCount > 0 ? (ageSum / ageCount).toFixed(1) : "—",
      totalValueText: hasValue ? formatMoney(totalValue, currencySymbol) : "—",
      familiarity: normalizePct(activeTeam?.familiarity),
      cohesion: normalizePct(activeTeam?.cohesion),
    };
  }, [activeTeam, currencySymbol]);

  const allVisibleSelected =
    filteredAndSortedPlayers.length > 0 &&
    filteredAndSortedPlayers.every((p) => selectedSet.has(p.refKey));

  const someVisibleSelected =
    !allVisibleSelected &&
    filteredAndSortedPlayers.some((p) => selectedSet.has(p.refKey));

  const actionDisabled = readOnly || busyAction !== null || !activeTeam || !onRunTeamAction;

  const teamActionButtons: ReadonlyArray<{
    id: ClubTeamQuickAction;
    label: string;
    enHint: string;
    tooltip: string;
    icon: React.ComponentType<{ className?: string }>;
    toneClass: string;
  }> = [
    {
      id: "inspire_all",
      label: "Max tinh thần",
      enHint: "Cả đội",
      tooltip: "Đẩy tinh thần (Morale) toàn bộ cầu thủ đội này lên tối đa",
      icon: Smile,
      toneClass: dark
        ? "bg-emerald-500/16 text-emerald-300 hover:bg-emerald-500/24"
        : "bg-emerald-500/14 text-emerald-700 hover:bg-emerald-500/22",
    },
    {
      id: "heal_all",
      label: "Chữa chấn thương",
      enHint: "Hồi phục cả đội",
      tooltip: "Hồi phục toàn bộ chấn thương & thể lực cho đội này",
      icon: HeartPulse,
      toneClass: dark
        ? "bg-sky-500/16 text-sky-300 hover:bg-sky-500/24"
        : "bg-sky-500/14 text-sky-700 hover:bg-sky-500/22",
    },
    {
      id: "unban_all",
      label: "Gỡ thẻ phạt",
      enHint: "Xóa mọi án treo giò",
      tooltip: "Xóa toàn bộ án treo giò / thẻ phạt của cầu thủ trong đội",
      icon: Ban,
      toneClass: dark
        ? "bg-amber-500/16 text-amber-300 hover:bg-amber-500/24"
        : "bg-amber-500/14 text-amber-700 hover:bg-amber-500/22",
    },
    {
      id: "destroy_all",
      label: "Phá thể lực đối thủ",
      enHint: "Best XI đối thủ",
      tooltip:
        "Cảnh báo: Làm kiệt quệ thể lực, độ bén và tinh thần của toàn đội đang xem (dùng để phá đội hình đối thủ trước trận)",
      icon: ShieldAlert,
      toneClass: dark
        ? "bg-rose-500/18 text-rose-300 hover:bg-rose-500/28"
        : "bg-rose-500/15 text-rose-700 hover:bg-rose-500/24",
    },
    {
      id: "max_tactics",
      label: "Max Chiến thuật",
      enHint: "Quen chiến thuật 100%",
      tooltip: "Đẩy độ thông thạo chiến thuật (Tactical Familiarity) của đội lên 100%",
      icon: Swords,
      toneClass: dark
        ? "bg-violet-500/16 text-violet-300 hover:bg-violet-500/24"
        : "bg-violet-500/14 text-violet-700 hover:bg-violet-500/22",
    },
    {
      id: "max_cohesion",
      label: "Max Gắn kết",
      enHint: "Gắn kết tối đa",
      tooltip: "Đẩy độ gắn kết đội hình (Team Cohesion) lên mức tối đa",
      icon: Handshake,
      toneClass: "bg-accent-soft text-accent hover:brightness-110",
    },
  ];

  const renderSortTh = (
    key: ClubTeamSortKey,
    label: string,
    align: "left" | "right" | "center" = "left",
    widthClass = ""
  ) => {
    const idx = sort.getRuleIndex(key);
    const rule = sort.getRule(key);
    return (
      <th
        className={`py-2.5 px-2.5 text-[10.5px] font-bold uppercase tracking-wider ink-muted select-none ${widthClass}`}
      >
        <button
          type="button"
          onClick={(e) => sort.onHeaderClick(key, e)}
          className={`group/sort inline-flex items-center gap-1 cursor-pointer hover:text-[var(--ink-primary)] transition ${
            align === "right"
              ? "justify-end ml-auto"
              : align === "center"
              ? "justify-center mx-auto"
              : "justify-start"
          } ${idx >= 0 ? "text-accent" : ""}`}
        >
          <span>{label}</span>
          <SortHeaderIndicator ruleIndex={idx} dir={rule?.dir} />
        </button>
      </th>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* Top Team Selector + Summary + Action Deck Card */}
      <div className="surface-card rounded-2xl p-4 space-y-3.5">
        {/* Row 1: Club Title + Team Selector Pills + Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <div className="inline-flex items-center gap-2 pr-1">
              <Users className="w-4 h-4 text-accent shrink-0" />
              <span className="text-[13.5px] font-bold ink-primary truncate">
                {clubName || "Đội hình CLB"}
              </span>
              {clubUid !== undefined && clubUid > 0 && (
                <span className="text-[10.5px] font-mono-code ink-muted tabular-nums">
                  #{clubUid}
                </span>
              )}
            </div>

            {/* Team Selector Pills */}
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl surface-well">
              {teams.map((team) => {
                const active = activeTeam?.id === team.id;
                const isWomenTeam = Boolean(
                  team.isFemale || team.category === "women"
                );
                return (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => handlePickTeam(team.id)}
                    className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                      active
                        ? "bg-accent text-[var(--accent-fg)]"
                        : "ink-secondary hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {isWomenTeam && <span className="text-[11px]">♀</span>}
                    <span>{team.name}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums leading-tight ${
                        active
                          ? "bg-black/15 text-[var(--accent-fg)]"
                          : "surface-elevated ink-muted"
                      }`}
                    >
                      {team.players.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <MultiSortToggleButton sort={sort} compact />
            {onRefresh && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void onRefresh()}
                title="Làm mới danh sách cầu thủ"
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg btn-tonal text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
                />
                <span>Làm mới</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Summary Metrics + Familiarity & Cohesion Progress Bars */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center p-3 rounded-xl surface-well">
          <div className="lg:col-span-6 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px]">
            <div className="inline-flex items-center gap-1.5">
              <span className="ink-muted">Cầu thủ:</span>
              <span className="font-bold ink-primary tabular-nums">
                {summary.count}
              </span>
            </div>
            <span className="ink-muted opacity-40">·</span>
            <div className="inline-flex items-center gap-1.5">
              <span className="ink-muted">Tuổi TB:</span>
              <span className="font-bold ink-primary tabular-nums">
                {summary.avgAge}
              </span>
            </div>
            <span className="ink-muted opacity-40">·</span>
            <div className="inline-flex items-center gap-1.5">
              <span className="ink-muted">Tổng giá trị:</span>
              <span className="font-bold text-accent tabular-nums">
                {summary.totalValueText}
              </span>
            </div>
          </div>

          {/* Familiarity & Cohesion Progress Bars */}
          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold ink-secondary">Độ quen chiến thuật</span>
                <span className="font-bold ink-primary tabular-nums">
                  {summary.familiarity !== null ? `${summary.familiarity}%` : "—"}
                </span>
              </div>
              <div className="h-2 rounded-full surface-elevated overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    summary.familiarity !== null
                      ? progressToneClass(summary.familiarity)
                      : "bg-accent/30"
                  }`}
                  style={{ width: `${summary.familiarity ?? 0}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold ink-secondary">Độ gắn kết</span>
                <span className="font-bold ink-primary tabular-nums">
                  {summary.cohesion !== null ? `${summary.cohesion}%` : "—"}
                </span>
              </div>
              <div className="h-2 rounded-full surface-elevated overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    summary.cohesion !== null
                      ? progressToneClass(summary.cohesion)
                      : "bg-accent/30"
                  }`}
                  style={{ width: `${summary.cohesion ?? 0}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Row 3: 6-Button Team Action Deck */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
          {teamActionButtons.map((btn) => {
            const Icon = btn.icon;
            const isRunning = busyAction === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                disabled={actionDisabled}
                title={readOnly ? "Chế độ Chỉ Đọc đang bật" : btn.tooltip}
                onClick={() => activeTeam && void onRunTeamAction?.(btn.id, activeTeam)}
                className={`flex flex-col items-start justify-center gap-0.5 px-3 py-2 rounded-xl text-left transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${btn.toneClass}`}
              >
                <div className="flex items-center gap-1.5 w-full">
                  {isRunning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="text-[11.5px] font-bold truncate">
                    {btn.label}
                  </span>
                </div>
                <span className="text-[9.5px] opacity-75 truncate pl-5">
                  {btn.enHint}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Player Squad Table Card */}
      <div className="surface-card rounded-2xl overflow-hidden">
        {/* Inline Search & Selection Bar */}
        <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 surface-elevated">
          <div className="flex items-center gap-2 h-8 px-2.5 rounded-xl surface-well flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Lọc nhanh tên, vị trí, quốc tịch, UID..."
              className="w-full bg-transparent text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11.5px] ink-muted tabular-nums">
            <span>
              Hiển thị{" "}
              <strong className="ink-primary">
                {filteredAndSortedPlayers.length}
              </strong>{" "}
              / {summary.count}
            </span>
            {selectedSet.size > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent font-bold">
                Đã chọn {selectedSet.size}
              </span>
            )}
          </div>
        </div>

        {/* Multi-Sort Active Order Chain Bar */}
        <MultiSortChainBar sort={sort} labels={SORT_LABELS} />

        {/* Squad Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="surface-well">
                <th className="py-2.5 pl-3.5 pr-1.5 w-9">
                  <button
                    type="button"
                    disabled={
                      !onSelectAllPlayers || filteredAndSortedPlayers.length === 0
                    }
                    onClick={() =>
                      onSelectAllPlayers?.(
                        filteredAndSortedPlayers,
                        !allVisibleSelected
                      )
                    }
                    title={
                      allVisibleSelected
                        ? "Bỏ chọn tất cả cầu thủ đang hiển thị"
                        : "Chọn tất cả cầu thủ đang hiển thị vào giỏ Selected"
                    }
                    aria-label="Chọn tất cả cầu thủ"
                    className={`w-4.5 h-4.5 rounded-md flex items-center justify-center transition ${
                      onSelectAllPlayers ? "cursor-pointer" : "cursor-default opacity-40"
                    } ${
                      allVisibleSelected || someVisibleSelected
                        ? "bg-accent text-[var(--accent-fg)]"
                        : "surface-elevated"
                    }`}
                  >
                    {allVisibleSelected ? (
                      <Check className="w-3 h-3 stroke-[3]" />
                    ) : someVisibleSelected ? (
                      <span className="w-2 h-0.5 rounded-full bg-current" />
                    ) : null}
                  </button>
                </th>
                <th className="py-2.5 px-1.5 w-11 text-center text-[10.5px] font-bold ink-muted whitespace-nowrap">
                  ♂/♀
                </th>
                {renderSortTh("name", "Cầu thủ", "left")}
                {renderSortTh("ca", "CA", "right", "w-14")}
                {renderSortTh("pa", "PA", "right", "w-14")}
                {renderSortTh("age", "Tuổi", "right", "w-14")}
                {renderSortTh("position", "Vị trí", "left", "w-28")}
                {renderSortTh("morale", "Tinh thần", "left", "w-28")}
                {renderSortTh("sharpness", "Độ bén", "right", "w-20")}
                {renderSortTh("value", "Giá trị", "right", "w-28 pr-3.5")}
              </tr>
            </thead>

            <tbody>
              {loading && filteredAndSortedPlayers.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center">
                    <div className="inline-flex items-center gap-2 text-[12.5px] ink-muted">
                      <Loader2 className="w-4 h-4 animate-spin text-accent" />
                      <span>Đang tải danh sách đội hình...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredAndSortedPlayers.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-[12.5px] ink-muted px-4">
                    {error ? (
                      <div className="inline-flex flex-col items-center gap-2 max-w-lg mx-auto">
                        <span className="text-amber-400 font-medium">{error}</span>
                        {onRefresh && (
                          <button
                            type="button"
                            onClick={() => void onRefresh()}
                            className="btn-tonal h-7 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer"
                          >
                            Thử tải lại
                          </button>
                        )}
                      </div>
                    ) : teams.length === 0 ? (
                      "Câu lạc bộ chưa có dữ liệu đội bóng."
                    ) : (
                      "Không tìm thấy cầu thủ nào khớp bộ lọc."
                    )}
                  </td>
                </tr>
              ) : (
                filteredAndSortedPlayers.map((player) => {
                  const isSelected = selectedSet.has(player.refKey);
                  const isFemale = inferIsWomenEntity({
                    isFemale:
                      typeof player.isFemale === "boolean"
                        ? player.isFemale
                        : activeTeam?.isFemale,
                    name: player.name,
                    kind: "person",
                  });
                  const isLoaned = Boolean(player.isLoanIn || player.isOnLoan);
                  const sharpnessPct = normalizePct(player.sharpness);
                  const moraleInfo = formatMoraleDisplay(
                    player.morale,
                    player.moraleText
                  );
                  const valNum = getPlayerValueNum(player);
                  const valueDisplay =
                    player.value && player.value.trim()
                      ? player.value
                      : valNum !== null
                      ? formatMoney(valNum, currencySymbol)
                      : "—";

                  return (
                    <tr
                      key={player.refKey || String(player.uid)}
                      onClick={() => onOpenPlayer(player)}
                      onContextMenu={(e) => handlePlayerContextMenu(e, player)}
                      className={`row-zebra row-interactive cursor-pointer text-[12px] ${
                        isSelected ? "bg-accent-soft" : ""
                      }`}
                    >
                      {/* Checkbox for Selected Basket */}
                      <td
                        className="py-2 pl-3.5 pr-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={!onToggleSelectPlayer}
                          onClick={() => onToggleSelectPlayer?.(player)}
                          aria-label={`Chọn ${player.name}`}
                          className={`w-4.5 h-4.5 rounded-md flex items-center justify-center transition ${
                            onToggleSelectPlayer
                              ? "cursor-pointer"
                              : "cursor-default opacity-40"
                          } ${
                            isSelected
                              ? "bg-accent text-[var(--accent-fg)]"
                              : "surface-elevated"
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>
                      </td>

                      {/* Gender Indicator ♂/♀ */}
                      <td className="py-2 px-1.5 text-center">
                        <span
                          title={isFemale ? "Cầu thủ Nữ" : "Cầu thủ Nam"}
                          className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-bold ${
                            isFemale
                              ? dark
                                ? "bg-pink-500/18 text-pink-300"
                                : "bg-pink-500/15 text-pink-700"
                              : dark
                              ? "bg-sky-500/15 text-sky-300"
                              : "bg-sky-500/12 text-sky-700"
                          }`}
                        >
                          {isFemale ? "♀" : "♂"}
                        </span>
                      </td>

                      {/* Player Name + C / VC / Loa Badges */}
                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {player.squadNumber > 0 && (
                            <span className="text-[10.5px] font-mono-code ink-muted w-5 text-right shrink-0 tabular-nums">
                              {player.squadNumber}
                            </span>
                          )}
                          <span className="font-semibold ink-primary truncate">
                            {player.name}
                          </span>
                          {player.isNewgen && (
                            <span
                              title="Cầu thủ tái sinh (Newgen / Regenerated)"
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold leading-none shrink-0 ${
                                dark
                                  ? "bg-indigo-500/20 text-indigo-300"
                                  : "bg-indigo-500/14 text-indigo-700"
                              }`}
                            >
                              NG
                            </span>
                          )}
                          {player.isCaptain && (
                            <span
                              title="Đội trưởng (Captain)"
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold leading-none shrink-0 ${
                                dark
                                  ? "bg-amber-500/22 text-amber-300"
                                  : "bg-amber-500/18 text-amber-800"
                              }`}
                            >
                              C
                            </span>
                          )}
                          {player.isViceCaptain && !player.isCaptain && (
                            <span
                              title="Đội phó (Vice-Captain)"
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold leading-none shrink-0 ${
                                dark
                                  ? "bg-sky-500/20 text-sky-300"
                                  : "bg-sky-500/16 text-sky-700"
                              }`}
                            >
                              VC
                            </span>
                          )}
                          {isLoaned && (
                            <span
                              title="Cầu thủ mượn (On Loan)"
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold leading-none shrink-0 ${
                                dark
                                  ? "bg-violet-500/22 text-violet-300"
                                  : "bg-violet-500/16 text-violet-700"
                              }`}
                            >
                              Loa
                            </span>
                          )}
                          {player.isInjured && (
                            <span
                              title={player.injuryText || "Đang chấn thương"}
                              className={`inline-flex items-center px-1 py-0.5 rounded text-[9.5px] font-bold leading-none shrink-0 ${
                                dark
                                  ? "bg-rose-500/22 text-rose-300"
                                  : "bg-rose-500/16 text-rose-700"
                              }`}
                            >
                              <Activity className="w-2.5 h-2.5" />
                            </span>
                          )}
                          {typeof player.suspensions === "number" &&
                            player.suspensions > 0 && (
                              <span
                                title={`Đang bị treo giò (${player.suspensions})`}
                                className={`px-1 py-0.5 rounded text-[9.5px] font-bold leading-none shrink-0 ${
                                  dark
                                    ? "bg-amber-500/22 text-amber-300"
                                    : "bg-amber-500/18 text-amber-800"
                                }`}
                              >
                                Ban
                              </span>
                            )}
                        </div>
                      </td>

                      {/* CA */}
                      <td className="py-2 px-2.5 text-right tabular-nums">
                        <span
                          className={`font-extrabold ${abilityToneClass(
                            player.ca,
                            dark
                          )}`}
                        >
                          {player.ca}
                        </span>
                      </td>

                      {/* PA */}
                      <td className="py-2 px-2.5 text-right tabular-nums">
                        <span
                          className={`font-bold ${
                            player.pa < 0
                              ? "text-accent"
                              : abilityToneClass(player.pa, dark)
                          }`}
                        >
                          {player.pa}
                        </span>
                      </td>

                      {/* Age */}
                      <td className="py-2 px-2.5 text-right tabular-nums ink-secondary font-medium">
                        {player.age ?? "—"}
                      </td>

                      {/* Position */}
                      <td className="py-2 px-2.5">
                        <span className="inline-block px-2 py-0.5 rounded-md surface-elevated text-[11px] font-semibold ink-primary truncate max-w-[108px]">
                          {player.position || "—"}
                        </span>
                      </td>

                      {/* Morale */}
                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-1.5">
                          {moraleInfo.pct !== null && (
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${progressToneClass(
                                moraleInfo.pct
                              )}`}
                            />
                          )}
                          <span className="text-[11.5px] ink-secondary truncate max-w-[84px]">
                            {moraleInfo.label}
                          </span>
                        </div>
                      </td>

                      {/* Sharpness */}
                      <td className="py-2 px-2.5 text-right tabular-nums">
                        {sharpnessPct !== null ? (
                          <span className="inline-flex items-center gap-1 font-semibold ink-primary">
                            <Flame
                              className={`w-3 h-3 ${
                                sharpnessPct >= 80
                                  ? "text-emerald-400"
                                  : sharpnessPct >= 55
                                  ? "text-amber-400"
                                  : "text-rose-400"
                              }`}
                            />
                            {sharpnessPct}%
                          </span>
                        ) : (
                          <span className="ink-muted">—</span>
                        )}
                      </td>

                      {/* Value */}
                      <td className="py-2 pl-2.5 pr-3.5 text-right tabular-nums font-semibold ink-primary whitespace-nowrap">
                        {valueDisplay}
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
  );
};
