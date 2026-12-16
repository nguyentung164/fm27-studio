import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Info,
  Link2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { PartnershipItem } from "../types";
import { normalizeSearch } from "../utils/text";
import { ConfirmDialog } from "./ConfirmDialog";

const FIELD_SCORE = 2;
const FIELD_GAMES = 3;
const FIELD_GOALS_FOR = 4;
const FIELD_GOALS_AGAINST = 5;
const SCORE_CAP = 32767;
const MAX_PRESET_GAMES = 40;
const MIN_GAMES_THRESHOLD = 10;
const MIN_AVG_THRESHOLD = 200;

function buildMaxPresetForItem(item: PartnershipItem): Partial<Record<number, number>> {
  const curGf = item.fields[FIELD_GOALS_FOR] ?? 0;
  const curGa = item.fields[FIELD_GOALS_AGAINST] ?? 0;
  const curGames = item.fields[FIELD_GAMES] ?? 0;
  const targetGames = Math.max(MAX_PRESET_GAMES, curGames);
  const targetScore = Math.min(SCORE_CAP, targetGames * 285);
  return {
    [FIELD_GAMES]: targetGames,
    [FIELD_SCORE]: targetScore,
    ...(curGf === 0 && curGa === 0
      ? { [FIELD_GOALS_FOR]: 80, [FIELD_GOALS_AGAINST]: 10 }
      : {}),
  };
}

function compactPlayerLabel(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length <= 16) return trimmed;
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}. ${parts.slice(1).join(" ")}`;
  }
  return trimmed;
}

export const partnershipKey = (a: number, b: number) =>
  a < b ? `${a}-${b}` : `${b}-${a}`;
const keyOf = (item: PartnershipItem) => partnershipKey(item.uid1, item.uid2);
export const partnershipRecordKey = (item: PartnershipItem) =>
  `${keyOf(item)}#${item.index}`;
export const partnershipRoleOriginKey = (item: PartnershipItem) =>
  `${keyOf(item)}#${item.fields[0] ?? 0}:${item.fields[1] ?? 0}`;

export interface PartnershipSquadPlayer {
  uid: number;
  name: string;
  position?: string;
  ca?: number;
}

export function getPartnershipStats(item: PartnershipItem) {
  const games = item.fields[FIELD_GAMES] ?? 0;
  const score = item.fields[FIELD_SCORE] ?? 0;
  // The Bridge reports uint16 even when the game interprets the stored score as signed.
  const avg = games > 0 && score <= SCORE_CAP ? score / games : 0;
  const strength =
    avg < MIN_AVG_THRESHOLD
      ? "low"
      : games >= MIN_GAMES_THRESHOLD
      ? "strong"
      : games >= 6
      ? "building"
      : "low";
  return { games, score, avg, strength } as const;
}

const strengthOrder = { strong: 0, building: 1, low: 2 } as const;
const strengthLabel = {
  strong: "Có đường ăn ý",
  building: "Gần đủ ngưỡng",
  low: "Chưa hiện đường",
} as const;

export interface PitchPartnershipPosition {
  uid: number;
  x: number;
  y: number;
}

function isOnPitch(item: PartnershipItem, uids: Set<number>) {
  return item.uid1 !== item.uid2 && uids.has(item.uid1) && uids.has(item.uid2);
}

function comparePartnershipStrength(a: PartnershipItem, b: PartnershipItem) {
  const sa = getPartnershipStats(a);
  const sb = getPartnershipStats(b);
  return (
    strengthOrder[sa.strength] - strengthOrder[sb.strength] ||
    sb.games - sa.games ||
    sb.avg - sa.avg ||
    a.index - b.index
  );
}

export function getPitchPartnershipLinks(
  items: readonly PartnershipItem[],
  positions: readonly PitchPartnershipPosition[],
  selectedPairKey: string | null,
  showWeakLinks = false
) {
  const byUid = new Map(
    positions
      .filter(({ uid, x, y }) => uid > 0 && x >= 0 && x <= 100 && y >= 0 && y <= 100)
      .map((position) => [position.uid, position])
  );
  // If FM27 stores multiple role-variant records for the same player pair,
  // pick the strongest record so a 3-game variant never hides a 42-game green link.
  const bestByPair = new Map<string, PartnershipItem>();
  for (const item of items) {
    if (item.uid1 === item.uid2) continue;
    if (!byUid.has(item.uid1) || !byUid.has(item.uid2)) continue;
    const key = keyOf(item);
    const prev = bestByPair.get(key);
    if (!prev || comparePartnershipStrength(item, prev) < 0) {
      bestByPair.set(key, item);
    }
  }
  return [...bestByPair.entries()].flatMap(([key, item]) => {
    const from = byUid.get(item.uid1);
    const to = byUid.get(item.uid2);
    if (!from || !to) return [];
    const stats = getPartnershipStats(item);
    if (stats.strength === "low" && !showWeakLinks && selectedPairKey !== key) {
      return [];
    }
    return [{ item, key, from, to, ...stats }];
  });
}

interface UsePitchPartnershipsProps {
  enabled: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  /** Stable save + club + team identity (never include gameDate so daily ticks don't flicker lines or wipe Undo). */
  scopeKey?: string | number;
  /** Optional trigger key (e.g. gameDate + revision) that refreshes in background without clearing visible data. */
  refreshKey?: string | number;
  nameByUid: Map<number, string>;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info"
  ) => void;
}

export function usePitchPartnerships({
  enabled,
  connected,
  readOnlyMode,
  scopeKey,
  refreshKey,
  nameByUid,
  onToast,
}: UsePitchPartnershipsProps) {
  const [items, setItems] = useState<PartnershipItem[]>([]);
  const [loadedScope, setLoadedScope] = useState(scopeKey);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const originals = useRef(new Map<string, number[]>());
  const originalScope = useRef(scopeKey);
  const readId = useRef(0);
  const writeLock = useRef(false);
  const pendingReloadAfterWrite = useRef(false);
  const reloadRef = useRef<() => Promise<void>>(async () => {});
  const context = useRef({ connected, scopeKey, readOnlyMode });
  context.current = { connected, scopeKey, readOnlyMode };

  const hydratedNames = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of items) {
      if (item.uid1 > 0 && item.name1) map.set(item.uid1, item.name1);
      if (item.uid2 > 0 && item.name2) map.set(item.uid2, item.name2);
    }
    return map;
  }, [items]);

  const nameOf = useCallback(
    (uid: number) =>
      nameByUid.get(uid) ?? hydratedNames.get(uid) ?? `UID #${uid}`,
    [nameByUid, hydratedNames]
  );

  const reload = useCallback(async () => {
    if (!connected) return;
    if (writeLock.current) {
      pendingReloadAfterWrite.current = true;
      return;
    }
    pendingReloadAfterWrite.current = false;
    const request = ++readId.current;
    const isCurrent = () =>
      request === readId.current &&
      context.current.connected &&
      context.current.scopeKey === scopeKey;
    setLoading(true);
    setError(null);
    try {
      const res = await bridgeApi.getPartnerships();
      if (!isCurrent()) return;
      if (!res.ok) {
        const errorText =
          res.error === "ram_not_ready"
            ? "Mở save FM27 rồi thử tải lại."
            : res.error || "Không đọc được dữ liệu ăn ý.";
        throw new Error(errorText);
      }
      if (originalScope.current !== scopeKey) {
        originals.current.clear();
        originalScope.current = scopeKey;
      }
      // Preserve every valid FM27 RAM record including multi-role variants for the same pair.
      const valid: PartnershipItem[] = [];
      const seenRec = new Set<string>();
      for (const item of res.items) {
        if (item.uid1 === item.uid2) continue;
        const rKey = partnershipRecordKey(item);
        if (seenRec.has(rKey)) continue;
        seenRec.add(rKey);
        valid.push(item);
        const oKey = partnershipRoleOriginKey(item);
        if (!originals.current.has(oKey)) {
          originals.current.set(oKey, [...item.fields]);
        }
      }
      setItems(valid);
      setLoadedScope(scopeKey);
    } catch (e) {
      if (isCurrent()) {
        setItems([]);
        setError(
          e instanceof Error ? e.message : "Không đọc được dữ liệu ăn ý."
        );
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [connected, scopeKey]);

  reloadRef.current = reload;

  useEffect(() => {
    if (enabled && connected) void reload();
    else setLoading(false);
    if (!connected) {
      setItems([]);
      setError(null);
      if (scopeKey === undefined) originals.current.clear();
    }
    return () => {
      readId.current += 1;
    };
  }, [connected, enabled, reload, scopeKey, refreshKey]);

  const write = async (
    batch: readonly {
      item: PartnershipItem;
      values: Partial<Record<number, number>>;
    }[],
    label: string
  ) => {
    if (
      !connected ||
      readOnlyMode ||
      loadedScope !== scopeKey ||
      writeLock.current ||
      batch.length === 0
    ) {
      return;
    }
    const sameScope = () =>
      context.current.connected && context.current.scopeKey === scopeKey;
    if (!sameScope() || context.current.readOnlyMode) return;
    writeLock.current = true;
    readId.current += 1;
    setLoading(false);
    setBusyKey(batch.length === 1 ? keyOf(batch[0].item) : "all");
    let done = 0;
    let errorText: string | undefined;
    let shouldReloadAfter = false;
    try {
      for (const { item, values } of batch) {
        if (!sameScope() || context.current.readOnlyMode) break;
        try {
          const res = await bridgeApi.setPartnership(
            item.uid1,
            item.uid2,
            values,
            item.index
          );
          if (!sameScope()) break;
          if (!res.ok || !res.item) {
            if (res.error === "partnership_index_stale") {
              shouldReloadAfter = true;
              errorText = "Danh sách ăn ý trong FM27 vừa thay đổi — đang tự tải lại.";
            } else {
              errorText = res.error || "FM27 từ chối thay đổi.";
            }
            break;
          }
          const updated: PartnershipItem = {
            ...res.item,
            name1: res.item.name1 || item.name1,
            name2: res.item.name2 || item.name2,
            pos1: res.item.pos1 || item.pos1,
            pos2: res.item.pos2 || item.pos2,
          };
          done += 1;
          const targetRecKey = partnershipRecordKey(item);
          const updatedRecKey = partnershipRecordKey(updated);
          setItems((existing) => {
            const seen = new Set<string>();
            const next: PartnershipItem[] = [];
            for (const pair of existing) {
              const curKey = partnershipRecordKey(pair);
              const val = curKey === targetRecKey ? updated : pair;
              const outKey = curKey === targetRecKey ? updatedRecKey : curKey;
              if (seen.has(outKey)) continue;
              seen.add(outKey);
              next.push(val);
            }
            return next;
          });
        } catch (e) {
          errorText =
            e instanceof Error ? e.message : "Không ghi được độ ăn ý.";
          break;
        }
      }
      if (sameScope()) {
        if (done < batch.length) {
          onToast?.(
            `Đã cập nhật ${done}/${batch.length} cặp`,
            errorText,
            "error"
          );
        } else if (done > 0) {
          const first = batch[0].item;
          const detail =
            batch.length === 1
              ? `${nameOf(first.uid1)} ↔ ${nameOf(first.uid2)}`
              : `${done} cặp`;
          onToast?.(label, detail, "success");
        }
      }
    } finally {
      writeLock.current = false;
      setBusyKey(null);
      const scopeChanged = !sameScope();
      if (scopeChanged && context.current.connected) setItems([]);
      if (
        context.current.connected &&
        (pendingReloadAfterWrite.current || scopeChanged || shouldReloadAfter)
      ) {
        pendingReloadAfterWrite.current = false;
        void reloadRef.current();
      }
    }
    return done === batch.length;
  };

  return {
    items: connected && loadedScope === scopeKey ? items : [],
    loading,
    error,
    busyKey,
    disabled: !connected || Boolean(readOnlyMode) || loading || busyKey !== null,
    readOnlyMode,
    nameOf,
    originalFor: (item: PartnershipItem) =>
      originalScope.current === scopeKey
        ? originals.current.get(partnershipRoleOriginKey(item))
        : undefined,
    reload,
    write,
  };
}

export type PitchPartnerships = ReturnType<typeof usePitchPartnerships>;

interface PitchPartnershipSelectionProps {
  partnerships: PitchPartnerships;
  positions: readonly PitchPartnershipPosition[];
  selectedPairKey: string | null;
  onSelectPair: (pairKey: string | null) => void;
  showWeakLinks?: boolean;
  /** Disable pointer hit targets when Zone Analysis overlay needs uninterrupted clicks on all 30 zones. */
  interactive?: boolean;
  /** Softly dim lines & hide midpoint pills when Zone Heatmap is the primary active visual lens. */
  muted?: boolean;
}

/** Interactive FM27 partnership links rendered directly across the tactical pitch. */
export function PitchPartnershipLines({
  partnerships,
  positions,
  selectedPairKey,
  onSelectPair,
  showWeakLinks = false,
  interactive = true,
  muted = false,
}: PitchPartnershipSelectionProps) {
  const links = useMemo(
    () =>
      getPitchPartnershipLinks(
        partnerships.items,
        positions,
        selectedPairKey,
        showWeakLinks
      ),
    [partnerships.items, positions, selectedPairKey, showWeakLinks]
  );

  if (links.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-visible"
      style={{ zIndex: 12 }}
      aria-label="Liên kết ăn ý trên sân"
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="h-full w-full overflow-visible"
      >
        {links.map(({ item, key, from, to, strength, games, avg }) => {
          const active = key === selectedPairKey;
          const dimmed = selectedPairKey !== null && !active;
          const label = `${partnerships.nameOf(item.uid1)} ↔ ${partnerships.nameOf(item.uid2)}`;
          const coordinates = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
          const select = () => onSelectPair(active ? null : key);

          const strokeHex = active
            ? "#ffffff"
            : strength === "strong"
            ? "#34d399"
            : strength === "building"
            ? "#fbbf24"
            : "rgba(203, 213, 225, 0.65)";

          return (
            <g
              key={key}
              role={interactive ? "button" : undefined}
              aria-label={
                interactive
                  ? `Độ ăn ý giữa ${label}: ${games} trận, ${Math.round(avg)} điểm/trận`
                  : undefined
              }
              aria-pressed={interactive ? active : undefined}
              tabIndex={interactive ? 0 : -1}
              className={`group outline-none transition-opacity duration-150 ${
                interactive ? "cursor-pointer" : "pointer-events-none"
              } ${
                muted
                  ? "opacity-22"
                  : dimmed
                  ? "opacity-35 hover:opacity-80"
                  : "opacity-100"
              }`}
              onClick={(event) => {
                if (!interactive) return;
                event.stopPropagation();
                select();
              }}
              onKeyDown={(event) => {
                if (!interactive) return;
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                select();
              }}
            >
              <title>{`${label} · ${strengthLabel[strength]} (${games} trận, ${Math.round(avg)}đ/trận)`}</title>
              {/* Soft outer contrast glow */}
              <line
                {...coordinates}
                vectorEffect="non-scaling-stroke"
                stroke={
                  active
                    ? "rgba(34, 211, 107, 0.6)"
                    : strength === "strong"
                    ? "rgba(16, 185, 129, 0.38)"
                    : "rgba(0, 0, 0, 0.45)"
                }
                strokeWidth={active ? 9 : strength === "strong" ? 7.5 : 5}
                strokeLinecap="round"
              />
              {/* Main partnership line */}
              <line
                {...coordinates}
                vectorEffect="non-scaling-stroke"
                stroke={strokeHex}
                strokeWidth={active ? 4 : strength === "strong" ? 3.2 : 2.2}
                strokeLinecap="round"
                strokeDasharray={
                  strength === "strong"
                    ? undefined
                    : strength === "building"
                    ? "7 5"
                    : "2 5"
                }
                className="transition group-hover:stroke-white group-focus-visible:stroke-white"
              />
              {/* Generous invisible hit area for effortless clicking */}
              {interactive && (
                <line
                  {...coordinates}
                  vectorEffect="non-scaling-stroke"
                  stroke="transparent"
                  strokeWidth="16"
                  className="pointer-events-auto"
                  style={{ pointerEvents: "stroke" }}
                />
              )}
            </g>
          );
        })}
      </svg>

      {/* Crisp midpoint pills for selected or strong links (hidden when Zone Heatmap is the primary lens) */}
      {!muted &&
        links.map(({ key, from, to, strength, games }) => {
        const active = key === selectedPairKey;
        if (!active && strength === "low") return null;
        const midX = (from.x + to.x) / 2;
        const midY = (from.y + to.y) / 2;
        const dimmed = selectedPairKey !== null && !active;

        return (
          <button
            key={`badge-${key}`}
            type="button"
            tabIndex={interactive ? 0 : -1}
            onClick={(event) => {
              if (!interactive) return;
              event.stopPropagation();
              onSelectPair(active ? null : key);
            }}
            style={{ left: `${midX}%`, top: `${midY}%`, zIndex: active ? 16 : 14 }}
            className={`${
              interactive ? "pointer-events-auto cursor-pointer" : "pointer-events-none"
            } absolute -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold tabular-nums leading-none shadow-md transition ${
              active
                ? "bg-white text-slate-900 scale-110"
                : strength === "strong"
                ? "bg-emerald-400 text-[#031a0d] hover:scale-110"
                : "bg-amber-400 text-[#1f1402] hover:scale-110"
            } ${dimmed ? "opacity-35" : "opacity-100"}`}
            title={interactive ? "Bấm để chỉnh độ ăn ý cặp này" : undefined}
          >
            {games}t
          </button>
        );
      })}
    </div>
  );
}

type PartnershipScope = "xi" | "boostable" | "all" | "players";

export function PartnershipsPanel({
  dark,
  partnerships,
  positions,
  squadPlayers = [],
  selectedPairKey,
  onSelectPair,
  showWeakLinks,
  onToggleShowWeakLinks,
  usingLiveLineup = true,
  onSwitchToLive,
}: PitchPartnershipSelectionProps & {
  dark: boolean;
  squadPlayers?: readonly PartnershipSquadPlayer[];
  onToggleShowWeakLinks?: () => void;
  usingLiveLineup?: boolean;
  onSwitchToLive?: () => void;
}) {
  const [scope, setScope] = useState<PartnershipScope>("xi");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRecordKey, setSelectedRecordKey] = useState<string | null>(null);
  const [expandedPlayerUid, setExpandedPlayerUid] = useState<number | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const {
    items,
    busyKey,
    loading,
    error,
    disabled,
    nameOf,
    readOnlyMode,
    write,
    reload,
  } = partnerships;

  const uids = useMemo(
    () => new Set(positions.map(({ uid }) => uid)),
    [positions]
  );

  // Deduplicate by pair on pitch for headline counts AND track exact on-pitch record counts for tab consistency
  const pitchStats = useMemo(() => {
    const bestByPair = new Map<string, PartnershipItem>();
    let xiRecords = 0;
    let boostableRecords = 0;
    for (const item of items) {
      if (!isOnPitch(item, uids)) continue;
      xiRecords += 1;
      if (getPartnershipStats(item).strength !== "strong") {
        boostableRecords += 1;
      }
      const pk = keyOf(item);
      const prev = bestByPair.get(pk);
      if (!prev || comparePartnershipStrength(item, prev) < 0) {
        bestByPair.set(pk, item);
      }
    }
    let strong = 0;
    let building = 0;
    let low = 0;
    for (const item of bestByPair.values()) {
      const { strength } = getPartnershipStats(item);
      if (strength === "strong") strong += 1;
      else if (strength === "building") building += 1;
      else low += 1;
    }
    return {
      strong,
      building,
      low,
      total: strong + building + low,
      xiRecords,
      boostableRecords,
    };
  }, [items, uids]);

  // Clear stale record selection whenever pitch pair selection changes to a different pair
  useEffect(() => {
    if (!selectedPairKey) {
      setSelectedRecordKey(null);
      return;
    }
    if (selectedRecordKey && !selectedRecordKey.startsWith(`${selectedPairKey}#`)) {
      setSelectedRecordKey(null);
    }
  }, [selectedPairKey, selectedRecordKey]);

  const variantCountByPair = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const pk = keyOf(item);
      counts.set(pk, (counts.get(pk) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const normQuery = useMemo(() => normalizeSearch(searchQuery), [searchQuery]);

  const visible = useMemo(() => {
    if (scope === "players") return [];
    return items
      .filter((item) => {
        if (scope !== "all") {
          if (!isOnPitch(item, uids)) return false;
          if (scope === "boostable") {
            if (getPartnershipStats(item).strength === "strong") return false;
          }
        }
        if (normQuery) {
          const hay = normalizeSearch(
            `${nameOf(item.uid1)} ${nameOf(item.uid2)} ${item.pos1 ?? ""} ${item.pos2 ?? ""}`
          );
          if (!hay.includes(normQuery)) return false;
        }
        return true;
      })
      .sort(comparePartnershipStrength);
  }, [items, scope, uids, normQuery, nameOf]);

  // Per-player roster directory: every squad player + any external partner UID present in FM27 RAM
  const playerDirectory = useMemo(() => {
    const linksByUid = new Map<
      number,
      Array<{ item: PartnershipItem; partnerUid: number; stats: ReturnType<typeof getPartnershipStats> }>
    >();
    const externalMeta = new Map<number, { name: string; position?: string }>();

    for (const item of items) {
      const stats = getPartnershipStats(item);
      const pushLink = (ownerUid: number, partnerUid: number, partnerName?: string, partnerPos?: string) => {
        let list = linksByUid.get(ownerUid);
        if (!list) {
          list = [];
          linksByUid.set(ownerUid, list);
        }
        list.push({ item, partnerUid, stats });
        if (partnerUid > 0 && !externalMeta.has(partnerUid)) {
          externalMeta.set(partnerUid, {
            name: partnerName || nameOf(partnerUid),
            position: partnerPos,
          });
        }
      };
      pushLink(item.uid1, item.uid2, item.name2, item.pos2);
      pushLink(item.uid2, item.uid1, item.name1, item.pos1);
    }

    for (const list of linksByUid.values()) {
      list.sort((a, b) => comparePartnershipStrength(a.item, b.item));
    }

    const byUid = new Map<
      number,
      {
        uid: number;
        name: string;
        position?: string;
        ca?: number;
        onPitch: boolean;
        inSquad: boolean;
        links: Array<{
          item: PartnershipItem;
          partnerUid: number;
          stats: ReturnType<typeof getPartnershipStats>;
        }>;
        strongCount: number;
      }
    >();

    for (const p of squadPlayers) {
      if (!p.uid) continue;
      const links = linksByUid.get(p.uid) ?? [];
      byUid.set(p.uid, {
        uid: p.uid,
        name: p.name,
        position: p.position,
        ca: p.ca,
        onPitch: uids.has(p.uid),
        inSquad: true,
        links,
        strongCount: links.filter((l) => l.stats.strength === "strong").length,
      });
    }

    // Include players referenced in FM27's partnership RAM vector who aren't in current squad (loaned/U21/sold)
    for (const [uid, links] of linksByUid.entries()) {
      if (byUid.has(uid)) continue;
      const meta = externalMeta.get(uid);
      byUid.set(uid, {
        uid,
        name: meta?.name || nameOf(uid),
        position: meta?.position,
        onPitch: uids.has(uid),
        inSquad: false,
        links,
        strongCount: links.filter((l) => l.stats.strength === "strong").length,
      });
    }

    return [...byUid.values()]
      .filter((entry) => {
        if (!normQuery) return true;
        const hay = normalizeSearch(
          `${entry.name} ${entry.position ?? ""} ${entry.links
            .map((l) => nameOf(l.partnerUid))
            .join(" ")}`
        );
        return hay.includes(normQuery);
      })
      .sort((a, b) => {
        if (a.links.length > 0 !== b.links.length > 0) {
          return a.links.length > 0 ? -1 : 1;
        }
        if (a.onPitch !== b.onPitch) return a.onPitch ? -1 : 1;
        if (b.links.length !== a.links.length) return b.links.length - a.links.length;
        return (b.ca ?? 0) - (a.ca ?? 0) || a.name.localeCompare(b.name, "vi");
      });
  }, [items, squadPlayers, uids, normQuery, nameOf]);

  const playersWithLinksCount = useMemo(
    () => playerDirectory.filter((p) => p.links.length > 0).length,
    [playerDirectory]
  );

  // Resolve all variants of the currently selected pair (sorted strongest first)
  const selectedVariants = useMemo(() => {
    if (!selectedPairKey) return [];
    return items
      .filter((item) => keyOf(item) === selectedPairKey)
      .sort(comparePartnershipStrength);
  }, [items, selectedPairKey]);

  const selected = useMemo(() => {
    if (selectedVariants.length === 0) return undefined;
    if (selectedRecordKey) {
      const exact = selectedVariants.find(
        (v) => partnershipRecordKey(v) === selectedRecordKey
      );
      if (exact) return exact;
    }
    return selectedVariants[0];
  }, [selectedVariants, selectedRecordKey]);

  const bulkItems = visible.filter((item) => {
    const { strength, games } = getPartnershipStats(item);
    return strength !== "strong" || games < MAX_PRESET_GAMES;
  });

  const strongTone = dark ? "text-emerald-300" : "text-emerald-700";
  const buildingTone = dark ? "text-amber-300" : "text-amber-700";

  return (
    <section className="space-y-3 min-w-0">
      {/* Header & Quick Summary */}
      <div className="surface-well rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[12.5px] font-bold ink-primary flex items-center gap-1.5">
              <Link2 className="size-3.5 text-accent" />
              Liên kết ăn ý trên sơ đồ
            </h3>
            <div className="mt-0.5 text-[11px] font-semibold tabular-nums flex items-center gap-1.5 flex-wrap">
              <span className={strongTone}>{pitchStats.strong} có đường</span>
              <span className="ink-muted">·</span>
              <span className={buildingTone}>{pitchStats.building} gần đủ</span>
              <span className="ink-muted">·</span>
              <span className="ink-muted">{pitchStats.low} yếu</span>
              {items.length > pitchStats.total && (
                <>
                  <span className="ink-muted">·</span>
                  <span className="ink-secondary">{items.length} bản ghi RAM</span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {onToggleShowWeakLinks && (
              <button
                type="button"
                onClick={onToggleShowWeakLinks}
                title="Hiện cả đường nét chấm cho các cặp trên sân chưa đủ ngưỡng"
                className={`h-7 px-2 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  showWeakLinks
                    ? "bg-accent-soft text-accent"
                    : "btn-tonal ink-secondary"
                }`}
              >
                <Eye className="size-3" />
                <span>Cặp yếu</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Tải lại độ ăn ý"
              title="Tải lại độ ăn ý từ FM27"
              onClick={() => void reload()}
              disabled={loading || busyKey !== null}
              className="btn-tonal grid size-7 place-items-center rounded-lg cursor-pointer disabled:opacity-45"
            >
              {loading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="size-3.5" />
              )}
            </button>
          </div>
        </div>

        <p className="text-[10.5px] leading-relaxed ink-muted">
          Đọc trực tiếp toàn bộ bản ghi ăn ý trong RAM FM27. Game chỉ tạo bản ghi khi 2 cầu thủ đá cặp cạnh nhau trên sân và vẽ đường xanh khi{" "}
          <strong className="ink-secondary">≥10 trận</strong> &amp;{" "}
          <strong className="ink-secondary">≥200 điểm/trận</strong>.
        </p>
      </div>

      {/* Scope Filter Pills (Fixed 4-col grid so tabs never wrap or overflow at 1060-1380px) */}
      <div className="space-y-2">
        {!usingLiveLineup && (
          <div
            className={`rounded-xl px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] ${
              dark
                ? "bg-amber-500/12 text-amber-200"
                : "bg-amber-500/12 text-amber-800"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>
                Đang xem mô phỏng Best XI — đường ăn ý vẫn dùng bản ghi thực tế từ FM27.
              </span>
            </span>
            {onSwitchToLive && (
              <button
                type="button"
                onClick={onSwitchToLive}
                className="font-bold underline underline-offset-2 cursor-pointer whitespace-nowrap"
              >
                Về đội hình FM27
              </button>
            )}
          </div>
        )}

        <div
          className="surface-well p-0.5 rounded-xl grid grid-cols-4 gap-0.5"
          aria-label="Phạm vi cặp ăn ý"
        >
          {(
            [
              ["xi", `Sân (${pitchStats.xiRecords})`, "Các bản ghi ăn ý giữa 11 cầu thủ đang đứng trên sân"],
              ["boostable", `Nâng (${pitchStats.boostableRecords})`, "Bản ghi trên sân chưa đạt ngưỡng xanh (gồm cả biến thể vai trò phụ)"],
              ["all", `Tất cả (${items.length})`, "Toàn bộ bản ghi ăn ý trong RAM FM27"],
              ["players", `Cầu thủ (${playerDirectory.length})`, "Danh bạ toàn bộ cầu thủ & đối tác ngoài đội 1"],
            ] as const
          ).map(([key, label, tip]) => (
            <button
              key={key}
              type="button"
              aria-pressed={scope === key}
              title={tip}
              onClick={() => setScope(key)}
              className={`h-7 px-1 rounded-[10px] text-[10.5px] font-bold transition cursor-pointer truncate tabular-nums ${
                scope === key
                  ? "surface-card text-accent shadow-sm"
                  : "ink-secondary hover:ink-primary"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {scope !== "players" && bulkItems.length > 0 && !readOnlyMode && (
          <button
            type="button"
            onClick={() => setBulkConfirm(true)}
            disabled={disabled}
            className="btn-tonal w-full inline-flex items-center justify-center gap-1.5 h-7.5 px-2.5 rounded-xl text-[11px] font-bold cursor-pointer disabled:opacity-45"
          >
            <Sparkles className="size-3 text-accent shrink-0" />
            <span>Nâng tối đa {bulkItems.length} bản ghi đang lọc (40t · 285đ)</span>
          </button>
        )}
      </div>

      {/* Quick Search for All / Players tabs */}
      {(scope === "players" || items.length > 6) && (
        <div className="surface-well rounded-xl px-2.5 h-8 flex items-center gap-2">
          <Search className="size-3.5 ink-muted shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              scope === "players"
                ? "Tìm cầu thủ trong đội để xem mọi liên kết ăn ý..."
                : "Lọc nhanh theo tên cầu thủ..."
            }
            className="w-full bg-transparent text-[11.5px] ink-primary placeholder:ink-muted outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="text-[10px] font-semibold ink-muted hover:ink-primary cursor-pointer"
            >
              Xóa
            </button>
          )}
        </div>
      )}

      {error && (
        <p className="text-[11.5px] text-rose-500" role="status">
          {error}
        </p>
      )}

      {/* Selected Pair Editor */}
      {selected && (
        <PartnershipEditor
          key={`${partnershipRecordKey(selected)}-${selected.fields.join("-")}`}
          item={selected}
          variants={selectedVariants}
          onSelectVariant={(next) => setSelectedRecordKey(partnershipRecordKey(next))}
          dark={dark}
          partnerships={partnerships}
          onPitch={isOnPitch(selected, uids)}
        />
      )}

      {/* VIEW A: Per-Player Partnership Directory */}
      {scope === "players" ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[10.5px] ink-muted px-0.5">
            <span className="inline-flex items-center gap-1">
              <Users className="size-3 text-accent" />
              <span>
                <strong className="ink-secondary">{playersWithLinksCount}</strong>/
                {playerDirectory.length} cầu thủ đã có bản ghi ăn ý trong FM27
              </span>
            </span>
          </div>

          {playerDirectory.length === 0 ? (
            <div className="surface-well rounded-xl p-3 text-[11.5px] ink-muted">
              Không tìm thấy cầu thủ khớp từ khóa.
            </div>
          ) : (
            <ul className="space-y-1 max-h-72 overflow-auto pr-0.5">
              {playerDirectory.map((entry) => {
                const isExpanded = expandedPlayerUid === entry.uid;
                const hasLinks = entry.links.length > 0;
                return (
                  <li key={entry.uid} className="surface-well rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPlayerUid(isExpanded ? null : entry.uid)
                      }
                      className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-[11.5px] row-interactive cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="size-3.5 ink-muted shrink-0" />
                        ) : (
                          <ChevronRight className="size-3.5 ink-muted shrink-0" />
                        )}
                        <span
                          className={`truncate font-semibold ${
                            hasLinks ? "ink-primary" : "ink-secondary"
                          }`}
                        >
                          {entry.name}
                        </span>
                        {entry.onPitch && (
                          <span className="px-1.5 py-0.5 rounded bg-accent-soft text-accent text-[9px] font-bold shrink-0 leading-none">
                            XI
                          </span>
                        )}
                        {!entry.inSquad && (
                          <span className="px-1.5 py-0.5 rounded surface-card ink-muted text-[9px] font-semibold shrink-0 leading-none">
                            Ngoài đội 1
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 flex items-center gap-1.5 text-[10.5px] tabular-nums">
                        {entry.position && (
                          <span className="ink-muted text-[10px] hidden sm:inline max-w-[74px] truncate">
                            {entry.position}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                            entry.strongCount > 0
                              ? dark
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-emerald-500/15 text-emerald-700"
                              : hasLinks
                              ? dark
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-amber-500/15 text-amber-700"
                              : "surface-card ink-muted"
                          }`}
                        >
                          {entry.links.length} cặp
                        </span>
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="px-2.5 pb-2 pt-1.5 space-y-1">
                        {entry.links.length === 0 ? (
                          <p className="text-[10.5px] ink-muted leading-relaxed flex items-start gap-1.5 py-0.5">
                            <Info className="size-3 shrink-0 mt-0.5 text-accent/80" />
                            <span>
                              Chưa có bản ghi ăn ý trong RAM FM27. Game chỉ tạo bản ghi sau khi cầu thủ đá cặp cạnh nhau ở 2 vị trí có nối dây (VD: DCL↔DCR, DL↔AML, DM↔DM, AMC↔ST).
                            </span>
                          </p>
                        ) : (
                          entry.links.map(({ item, partnerUid, stats }) => {
                            const rKey = partnershipRecordKey(item);
                            const pKey = keyOf(item);
                            const active =
                              selectedPairKey === pKey &&
                              (!selected || partnershipRecordKey(selected) === rKey);
                            const dotClass =
                              stats.strength === "strong"
                                ? "bg-emerald-400"
                                : stats.strength === "building"
                                ? "bg-amber-400"
                                : "bg-slate-400/60";
                            return (
                              <button
                                key={rKey}
                                type="button"
                                onClick={() => {
                                  setSelectedRecordKey(rKey);
                                  onSelectPair(pKey);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[11px] transition cursor-pointer ${
                                  active
                                    ? "bg-accent-soft text-accent font-bold"
                                    : "surface-card hover:brightness-110 ink-primary"
                                }`}
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  <span className={`size-1.5 rounded-full shrink-0 ${dotClass}`} />
                                  <span className="truncate font-semibold">
                                    ↔ {nameOf(partnerUid)}
                                  </span>
                                </span>
                                <span className="shrink-0 text-[10px] tabular-nums ink-secondary">
                                  {stats.games}t · {Math.round(stats.avg)}đ
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <>
          {!error && !loading && visible.length === 0 && (
            <div className="surface-well rounded-xl p-3 text-[11.5px] ink-muted">
              {normQuery
                ? "Không có cặp ăn ý nào khớp từ khóa."
                : scope === "boostable"
                ? "Mọi cặp đã ghi nhận trên sân đều đã đủ ngưỡng hiện đường ăn ý!"
                : items.length > 0
                ? "Chưa có cặp đã ghi nhận giữa 11 cầu thủ đang đứng trên sơ đồ này. Chuyển sang 'Tất cả' hoặc 'Cầu thủ' để xem chi tiết."
                : "FM27 chưa ghi nhận cặp ăn ý nào trong save này."}
            </div>
          )}

          {/* Pairs List */}
          {visible.length > 0 && (
            <ul className="space-y-1 max-h-60 overflow-auto pr-0.5">
              {visible.map((item) => {
                const pairKey = keyOf(item);
                const rKey = partnershipRecordKey(item);
                const { strength, games, avg } = getPartnershipStats(item);
                const variantCount = variantCountByPair.get(pairKey) ?? 1;
                const active =
                  selectedPairKey === pairKey &&
                  (!selected || partnershipRecordKey(selected) === rKey);
                const dotClass =
                  strength === "strong"
                    ? "bg-emerald-400"
                    : strength === "building"
                    ? "bg-amber-400"
                    : "bg-slate-400/60";
                return (
                  <li key={rKey}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        if (active) {
                          setSelectedRecordKey(null);
                          onSelectPair(null);
                        } else {
                          setSelectedRecordKey(rKey);
                          onSelectPair(pairKey);
                        }
                      }}
                      className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[11.5px] transition cursor-pointer ${
                        active
                          ? "bg-accent-soft text-accent font-bold"
                          : "surface-well row-interactive ink-primary"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className={`size-2 rounded-full shrink-0 ${dotClass}`} />
                        <span className="truncate font-semibold" title={`${nameOf(item.uid1)} ↔ ${nameOf(item.uid2)}`}>
                          {compactPlayerLabel(nameOf(item.uid1))} ↔ {compactPlayerLabel(nameOf(item.uid2))}
                        </span>
                        {variantCount > 1 && (
                          <span
                            title={`Biến thể vai trò (mã FM27 ${item.fields[0]}/${item.fields[1]})`}
                            className="px-1 py-0.5 rounded surface-card text-[9px] font-bold ink-muted shrink-0 leading-none tabular-nums"
                          >
                            {item.fields[0]}/{item.fields[1]}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[10.5px] tabular-nums ink-secondary flex items-center gap-1.5">
                        <span>{games}t</span>
                        <span className="opacity-50">·</span>
                        <span>{Math.round(avg)}đ</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {readOnlyMode && (
        <p className="text-[11px] ink-muted">
          Đang ở chế độ chỉ đọc — tắt Chỉ đọc để chỉnh độ ăn ý.
        </p>
      )}

      <ConfirmDialog
        open={bulkConfirm}
        title="Nâng độ ăn ý hàng loạt"
        message={`Áp dụng tối thiểu 40 trận và 285 điểm/trận (giữ nguyên bàn thắng/bàn thua sẵn có) cho ${bulkItems.length} bản ghi ${
          scope === "all" ? "đã ghi nhận" : "trên sân"
        }. Sau đó thoát ra vào lại tab Khi có bóng trong FM27 để thấy đường nối.`}
        confirmLabel="Áp dụng"
        busy={busyKey !== null}
        onCancel={() => setBulkConfirm(false)}
        onConfirm={() => {
          void write(
            bulkItems.map((item) => ({ item, values: buildMaxPresetForItem(item) })),
            "Đã nâng độ ăn ý hàng loạt"
          ).finally(() => setBulkConfirm(false));
        }}
      />
    </section>
  );
}

function PartnershipEditor({
  item,
  variants,
  onSelectVariant,
  dark,
  partnerships,
  onPitch,
}: {
  item: PartnershipItem;
  variants: readonly PartnershipItem[];
  onSelectVariant: (next: PartnershipItem) => void;
  dark: boolean;
  partnerships: PitchPartnerships;
  onPitch: boolean;
}) {
  const { games, avg, strength } = getPartnershipStats(item);
  const roundedAverage = Math.round(avg);
  const [gamesText, setGamesText] = useState(String(games));
  const [avgText, setAvgText] = useState(String(roundedAverage));
  const nextGames = Number(gamesText);
  const nextAverage = Number(avgText);
  const newScore = Math.round(nextGames * nextAverage);
  const dirty =
    gamesText !== String(games) || avgText !== String(roundedAverage);
  const valid =
    gamesText !== "" &&
    avgText !== "" &&
    Number.isInteger(nextGames) &&
    nextGames >= 0 &&
    nextGames <= 500 &&
    Number.isFinite(nextAverage) &&
    nextAverage >= 0 &&
    nextAverage <= 320 &&
    newScore <= SCORE_CAP;
  const { disabled, nameOf, originalFor, write } = partnerships;
  const original = originalFor(item);
  const changed =
    original &&
    original.some(
      (value, index) => index >= FIELD_SCORE && value !== item.fields[index]
    );
  const statusTone =
    strength === "strong"
      ? dark
        ? "text-emerald-300"
        : "text-emerald-700"
      : strength === "building"
      ? dark
        ? "text-amber-300"
        : "text-amber-700"
      : "ink-muted";

  const gamesPct = Math.min(100, Math.round((games / MIN_GAMES_THRESHOLD) * 100));
  const avgPct = Math.min(100, Math.round((roundedAverage / MIN_AVG_THRESHOLD) * 100));

  return (
    <div className="surface-well rounded-xl p-3 space-y-2.5 min-w-0">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[12.5px] font-bold ink-primary truncate">
            {nameOf(item.uid1)} ↔ {nameOf(item.uid2)}
          </h4>
          <p className={`text-[11px] font-semibold flex items-center gap-1 ${statusTone}`}>
            {strength === "strong" && <CheckCircle2 className="w-3 h-3 shrink-0" />}
            <span>
              {strengthLabel[strength]}
              {!onPitch && " · Ngoài Best XI"}
              {" · "}
              {item.fields[FIELD_GOALS_FOR] ?? 0} BT / {item.fields[FIELD_GOALS_AGAINST] ?? 0} BB
            </span>
          </p>
        </div>
      </div>

      {variants.length > 1 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] font-semibold ink-muted mr-0.5">
              Biến thể vai trò ({variants.length}):
            </span>
            {variants.map((v, idx) => {
              const vStats = getPartnershipStats(v);
              const active = v.index === item.index;
              return (
                <button
                  key={partnershipRecordKey(v)}
                  type="button"
                  title={`Mã vị trí/vai trò FM27: ${v.fields[0]}/${v.fields[1]} (vector #${v.index})`}
                  onClick={() => onSelectVariant(v)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold tabular-nums transition cursor-pointer ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "surface-card ink-secondary hover:ink-primary"
                  }`}
                >
                  VT {idx + 1} ({v.fields[0]}/{v.fields[1]}): {vStats.games}t · {Math.round(vStats.avg)}đ
                </button>
              );
            })}
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() =>
                void write(
                  variants.map((v) => ({ item: v, values: buildMaxPresetForItem(v) })),
                  `Đã nâng tối đa cả ${variants.length} biến thể vai trò`
                )
              }
              className="btn-tonal inline-flex items-center gap-1 h-6.5 px-2 rounded-lg text-[10px] font-bold cursor-pointer"
            >
              <Sparkles className="size-3 text-accent" />
              <span>Nâng cả {variants.length} biến thể (chắc chắn xanh mọi sơ đồ)</span>
            </button>
          )}
        </div>
      )}

      {/* Visual FM27 Green-Line Threshold Progress */}
      <div className="grid grid-cols-2 gap-2 surface-card rounded-lg p-2">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="ink-muted font-semibold">Ngưỡng trận</span>
            <span
              className={`font-extrabold tabular-nums ${
                games >= MIN_GAMES_THRESHOLD
                  ? dark
                    ? "text-emerald-300"
                    : "text-emerald-700"
                  : "ink-primary"
              }`}
            >
              {games}/{MIN_GAMES_THRESHOLD}
            </span>
          </div>
          <div className="h-1.5 rounded-full surface-elevated overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                games >= MIN_GAMES_THRESHOLD ? "bg-emerald-400" : "bg-amber-400"
              }`}
              style={{ width: `${gamesPct}%` }}
            />
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="ink-muted font-semibold">Ngưỡng điểm/trận</span>
            <span
              className={`font-extrabold tabular-nums ${
                roundedAverage >= MIN_AVG_THRESHOLD
                  ? dark
                    ? "text-emerald-300"
                    : "text-emerald-700"
                  : "ink-primary"
              }`}
            >
              {roundedAverage}/{MIN_AVG_THRESHOLD}
            </span>
          </div>
          <div className="h-1.5 rounded-full surface-elevated overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                roundedAverage >= MIN_AVG_THRESHOLD
                  ? "bg-emerald-400"
                  : "bg-amber-400"
              }`}
              style={{ width: `${avgPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Inline Inputs */}
      <div className="grid grid-cols-2 gap-2 text-[11px] ink-secondary">
        <label className="min-w-0 space-y-0.5">
          <span className="font-semibold">Trận đá cặp</span>
          <input
            type="number"
            min={0}
            max={500}
            value={gamesText}
            disabled={disabled}
            onChange={(event) => setGamesText(event.target.value)}
            className="surface-elevated w-full h-7.5 rounded-lg px-2 ink-primary tabular-nums disabled:opacity-60"
          />
        </label>
        <label className="min-w-0 space-y-0.5">
          <span className="font-semibold">Điểm/trận</span>
          <input
            type="number"
            min={0}
            max={320}
            value={avgText}
            disabled={disabled}
            onChange={(event) => setAvgText(event.target.value)}
            className="surface-elevated w-full h-7.5 rounded-lg px-2 ink-primary tabular-nums disabled:opacity-60"
          />
        </label>
      </div>

      {newScore > SCORE_CAP && (
        <p className="text-[11px] text-rose-500">
          Tổng điểm (trận × điểm/trận) tối đa {SCORE_CAP.toLocaleString("vi-VN")}.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || !dirty || !valid}
          onClick={() =>
            void write(
              [
                {
                  item,
                  values: {
                    [FIELD_GAMES]: nextGames,
                    [FIELD_SCORE]: newScore,
                  },
                },
              ],
              "Đã cập nhật độ ăn ý"
            )
          }
          className="btn-primary h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-45"
        >
          Áp dụng
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void write(
              [{ item, values: buildMaxPresetForItem(item) }],
              "Đã nâng độ ăn ý tối đa"
            )
          }
          className="btn-tonal inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-45"
        >
          <Sparkles className="size-3 text-accent" />
          Tối đa (40t · 285đ)
        </button>
        {changed && (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void write(
                [
                  {
                    item,
                    values: {
                      [FIELD_GAMES]: original[FIELD_GAMES],
                      [FIELD_SCORE]: original[FIELD_SCORE],
                      [FIELD_GOALS_FOR]: original[FIELD_GOALS_FOR],
                      [FIELD_GOALS_AGAINST]: original[FIELD_GOALS_AGAINST],
                    },
                  },
                ],
                "Đã khôi phục độ ăn ý gốc"
              )
            }
            className="btn-ghost inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] cursor-pointer disabled:opacity-45"
          >
            <RotateCcw className="size-3" /> Về gốc
          </button>
        )}
      </div>
    </div>
  );
}
