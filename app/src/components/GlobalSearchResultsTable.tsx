import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Loader2, RotateCcw } from "lucide-react";
import { bridgeApi } from "../api";
import type { GlobalSearchResult, ScanItem } from "../types";
import { GameAvatar } from "./GameAvatar";
import { SortHeaderIndicator } from "./MultiSortBar";
import { usePersonContextMenu } from "./context/PersonContextMenu";
import { effectivePotential, formatPotentialBadge } from "../utils/fieldMeta";
import {
  getWomenBadgeClass,
  getWomenBadgeLabel,
  inferIsWomenEntity,
} from "../utils/gender";
import {
  applySortToggle,
  compareBySortRules,
  type SortDirection,
  type SortRule,
} from "../utils/tableSort";
import {
  compareGlobalSearchRows,
  parseRefKeyDbIndex,
  resolveRowKind,
  rowClubName,
  rowPosition,
  scanItemMatchesResult,
  scanTypeForSearchKind,
  type GlobalSearchRow,
  type GlobalSearchSortKey,
} from "../utils/globalSearchTable";

export interface GlobalSearchResultsTableProps {
  results: GlobalSearchResult[];
  dark: boolean;
  connected: boolean;
  onOpen: (item: GlobalSearchResult) => void;
  getKindBadge: (kind: string, dark: boolean) => { label: string; cls: string };
}

// Session cache of per-record scan details (read-only), keyed by refKey.
const DETAIL_TTL_MS = 5 * 60 * 1000;
const DETAIL_CACHE_MAX = 2000;
const ENRICH_CONCURRENCY = 4;
const detailCache = new Map<string, { at: number; item: ScanItem | null }>();

function readCachedDetail(refKey: string): ScanItem | null | undefined {
  const hit = detailCache.get(refKey);
  if (!hit) return undefined;
  if (Date.now() - hit.at > DETAIL_TTL_MS) {
    detailCache.delete(refKey);
    return undefined;
  }
  return hit.item;
}

function writeCachedDetail(refKey: string, item: ScanItem | null): void {
  if (detailCache.size >= DETAIL_CACHE_MAX) {
    const oldest = detailCache.keys().next().value;
    if (oldest !== undefined) detailCache.delete(oldest);
  }
  detailCache.set(refKey, { at: Date.now(), item });
}

async function fetchSearchDetail(
  result: GlobalSearchResult
): Promise<ScanItem | null> {
  const type = scanTypeForSearchKind(result.kind);
  const idx = parseRefKeyDbIndex(result.refKey);
  if (!type || idx === null) return null;
  try {
    const res = await bridgeApi.scanDatabase({ type, start: idx, count: 1 });
    const item = res.items.find((it) => scanItemMatchesResult(it, result));
    return item ?? null;
  } catch {
    return null;
  }
}

const ASC_KEYS: ReadonlySet<GlobalSearchSortKey> = new Set([
  "name",
  "kind",
  "position",
  "age",
  "nationality",
  "club",
  "uid",
]);

const PERSON_LIKE = new Set(["person", "player", "staff"]);

export const GlobalSearchResultsTable: React.FC<GlobalSearchResultsTableProps> = ({
  results,
  dark,
  connected,
  onOpen,
  getKindBadge,
}) => {
  const personMenu = usePersonContextMenu();
  const [details, setDetails] = useState<Record<string, ScanItem | null>>({});
  const [pendingCount, setPendingCount] = useState(0);
  const [rules, setRules] = useState<SortRule<GlobalSearchSortKey>[]>([]);
  const runSeqRef = useRef(0);

  // Lazy enrichment: fetch per-record details for supported kinds, a few at a time.
  useEffect(() => {
    runSeqRef.current += 1;
    const seq = runSeqRef.current;

    const initial: Record<string, ScanItem | null> = {};
    const queue: GlobalSearchResult[] = [];
    for (const r of results) {
      if (!r.refKey) continue;
      const cached = readCachedDetail(r.refKey);
      if (cached !== undefined) {
        initial[r.refKey] = cached;
      } else if (
        scanTypeForSearchKind(r.kind) &&
        parseRefKeyDbIndex(r.refKey) !== null
      ) {
        queue.push(r);
      } else {
        initial[r.refKey] = null;
      }
    }
    setDetails(initial);
    setPendingCount(connected ? queue.length : 0);
    if (!connected || queue.length === 0) return;

    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        if (runSeqRef.current !== seq) return;
        const r = queue[cursor++];
        const item = await fetchSearchDetail(r);
        writeCachedDetail(r.refKey, item);
        if (runSeqRef.current !== seq) return;
        setDetails((prev) => ({ ...prev, [r.refKey]: item }));
        setPendingCount((n) => Math.max(0, n - 1));
      }
    };
    for (let i = 0; i < Math.min(ENRICH_CONCURRENCY, queue.length); i++) {
      void worker();
    }
    return () => {
      // Invalidate in-flight workers for this result set.
      if (runSeqRef.current === seq) runSeqRef.current += 1;
    };
  }, [results, connected]);

  const rows = useMemo<GlobalSearchRow[]>(
    () =>
      results.map((result, rank) => ({
        result,
        rank,
        detail: result.refKey in details ? details[result.refKey] : undefined,
      })),
    [results, details]
  );

  const sortedRows = useMemo(() => {
    if (rules.length === 0) return rows;
    return [...rows].sort((a, b) =>
      compareBySortRules(a, b, rules, compareGlobalSearchRows, (x, y) => x.rank - y.rank)
    );
  }, [rows, rules]);

  const onHeaderClick = useCallback(
    (key: GlobalSearchSortKey, e: React.MouseEvent) => {
      const defaultDir: SortDirection = ASC_KEYS.has(key) ? "asc" : "desc";
      setRules((prev) =>
        applySortToggle(prev, key, {
          multi: e.shiftKey || e.ctrlKey || e.metaKey,
          defaultDir,
        })
      );
    },
    []
  );

  const renderTh = (
    key: GlobalSearchSortKey,
    label: string,
    align: "left" | "right" = "left",
    className = ""
  ) => {
    const idx = rules.findIndex((r) => r.key === key);
    const rule = idx >= 0 ? rules[idx] : undefined;
    return (
      <th
        className={`sticky top-0 z-[1] surface-elevated py-2 px-2 select-none whitespace-nowrap ${
          align === "right" ? "text-right" : ""
        } ${className}`}
        aria-sort={
          !rule ? "none" : rule.dir === "asc" ? "ascending" : "descending"
        }
      >
        <button
          type="button"
          onClick={(e) => onHeaderClick(key, e)}
          title="Nhấn để sắp xếp · Shift+Click để sắp xếp nhiều cột"
          className={`group/sort inline-flex items-center gap-1 cursor-pointer uppercase tracking-wider hover:text-[var(--ink-primary)] transition ${
            align === "right" ? "justify-end ml-auto" : ""
          } ${rule ? "text-accent" : ""}`}
        >
          <span>{label}</span>
          <SortHeaderIndicator
            ruleIndex={idx}
            dir={rule?.dir}
            showOrderNumber={rules.length > 1}
          />
        </button>
      </th>
    );
  };

  const pendingCell = (
    <span className="inline-block w-6 h-2.5 rounded skeleton align-middle" />
  );

  return (
    <div className="min-w-0">
      {(pendingCount > 0 || rules.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2 text-[11px] ink-muted">
          <span className="inline-flex items-center gap-1.5">
            {pendingCount > 0 && (
              <>
                <Loader2 className="w-3 h-3 animate-spin text-accent" />
                Đang bổ sung chi tiết ({results.length - pendingCount}/
                {results.length})…
              </>
            )}
          </span>
          {rules.length > 0 && (
            <button
              type="button"
              onClick={() => setRules([])}
              className="btn-ghost inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Thứ tự liên quan
            </button>
          )}
        </div>
      )}

      <div className="surface-well rounded-xl overflow-hidden">
        <div className="overflow-auto max-h-[calc(100vh-280px)] min-h-[160px]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="text-[10.5px] font-bold ink-muted">
                {renderTh("name", "Tên", "left", "pl-3 min-w-[200px]")}
                {renderTh("kind", "Loại")}
                {renderTh("position", "Vị trí")}
                {renderTh("age", "Tuổi", "right")}
                {renderTh("nationality", "Quốc tịch")}
                {renderTh("club", "CLB")}
                {renderTh("ca", "CA", "right")}
                {renderTh("pa", "PA", "right")}
                {renderTh("reputation", "Danh tiếng", "right")}
                {renderTh("uid", "UID", "right")}
                <th className="sticky top-0 z-[1] surface-elevated py-2 pl-2 pr-3 text-right uppercase tracking-wider whitespace-nowrap">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row) => {
                const item = row.result;
                const d = row.detail;
                const pending = d === undefined && connected;
                const kind = resolveRowKind(row);
                const badge = getKindBadge(kind, dark);
                const isPersonLike = PERSON_LIKE.has(kind);
                const position = rowPosition(row);
                const club = rowClubName(row);
                const age = d?.age && d.age > 0 ? d.age : null;
                const ca = d?.ca && d.ca > 0 ? d.ca : null;
                const rawPa = d?.pa ?? 0;
                const paBadge = rawPa ? formatPotentialBadge(rawPa) : null;
                const rep = d?.reputation && d.reputation > 0 ? d.reputation : null;
                const avatarKind =
                  item.kind === "club"
                    ? "club"
                    : item.kind === "competition"
                    ? "competition"
                    : item.kind === "nation"
                    ? "nation"
                    : "person";

                return (
                  <tr
                    key={`${item.kind}-${item.uid}-${item.refKey}`}
                    onClick={() => {
                      if (connected) onOpen(item);
                    }}
                    onContextMenu={
                      isPersonLike && item.refKey
                        ? (e) =>
                            personMenu.open(e, {
                              refKey: item.refKey,
                              name: item.name,
                              uid: item.uid,
                              clubName: club || undefined,
                              kind: kind === "staff" ? "staff" : "player",
                            })
                        : undefined
                    }
                    title={!connected ? "Chưa kết nối FM27" : `Mở ${item.name} trong Trình sửa`}
                    className={`row-zebra row-interactive text-[12px] group ${
                      connected ? "cursor-pointer" : "opacity-60 cursor-not-allowed"
                    }`}
                  >
                    <td className="py-1.5 pl-3 pr-2 max-w-[280px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <GameAvatar
                          uid={item.uid}
                          refKey={item.refKey}
                          name={item.name}
                          kind={avatarKind}
                          size="xs"
                          dark={dark}
                          enabled={connected}
                        />
                        <span className="font-bold ink-primary truncate group-hover:text-accent transition-colors">
                          {item.name}
                        </span>
                        {inferIsWomenEntity(item) && (
                          <span
                            title="Bóng đá nữ (Women's Football)"
                            className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                              dark
                            )}`}
                          >
                            {getWomenBadgeLabel(item.kind)}
                          </span>
                        )}
                        {d?.isNewgen && (
                          <span className="px-1.5 py-0.5 rounded bg-accent-soft text-accent text-[9.5px] font-bold shrink-0">
                            NG
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 ink-secondary font-semibold max-w-[150px] truncate">
                      {pending && isPersonLike ? pendingCell : position || "—"}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums ink-secondary">
                      {pending && isPersonLike ? pendingCell : age ?? "—"}
                    </td>
                    <td className="py-1.5 px-2 ink-secondary max-w-[140px] truncate">
                      {pending && isPersonLike
                        ? pendingCell
                        : d?.nationality || "—"}
                    </td>
                    <td className="py-1.5 px-2 ink-muted max-w-[180px] truncate">
                      {pending && isPersonLike
                        ? pendingCell
                        : isPersonLike
                        ? club || (d ? (d.isUnemployed ? "Tự do" : "—") : "—")
                        : "—"}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums font-semibold ink-primary">
                      {pending && isPersonLike ? pendingCell : ca ?? "—"}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums font-bold ink-primary whitespace-nowrap">
                      {pending && isPersonLike ? (
                        pendingCell
                      ) : paBadge ? (
                        <span
                          title={
                            paBadge.isDynamic
                              ? `PA động ${paBadge.label} (ước tính ${effectivePotential(rawPa)})`
                              : `PA ${rawPa}`
                          }
                        >
                          {paBadge.isDynamic
                            ? `${effectivePotential(rawPa)}*`
                            : rawPa}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums ink-secondary">
                      {pending ? pendingCell : rep ?? "—"}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono-code text-[10.5px] ink-muted tabular-nums">
                      #{item.uid}
                    </td>
                    <td className="py-1.5 pl-2 pr-3 text-right">
                      <button
                        type="button"
                        disabled={!connected}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (connected) onOpen(item);
                        }}
                        className="btn-ghost inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-semibold text-accent whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        Mở Trình sửa
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default GlobalSearchResultsTable;
