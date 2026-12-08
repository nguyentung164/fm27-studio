import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArchiveRestore,
  Ban,
  Brain,
  Building2,
  Compass,
  CornerDownLeft,
  Database,
  Eye,
  GitCompareArrows,
  Globe,
  HeartPulse,
  LayoutDashboard,
  Loader2,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smile,
  Snowflake,
  Sparkles,
  User,
  Users,
  Zap,
} from "lucide-react";
import type {
  EntityKind,
  GlobalSearchResult,
  NavTab,
  SquadPlayer,
  VaultRecord,
} from "../types";
import { formatPotentialBadge } from "../utils/fieldMeta";
import type { GameImageKind } from "../utils/gameImages";
import {
  getWomenBadgeClass,
  getWomenBadgeLabel,
  inferIsWomenEntity,
} from "../utils/gender";
import { matchesQuery } from "../utils/text";
import { GameAvatar } from "./GameAvatar";

export interface SpotlightModalProps {
  open: boolean;
  onClose: () => void;
  connected: boolean;
  saveGuid?: number;
  squad: SquadPlayer[];
  vaultRecords: VaultRecord[];
  onOpenPlayer: (p: SquadPlayer) => boolean | void;
  onOpenVaultEntity: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => boolean | void;
  onNavigate: (tab: NavTab) => void;
  onLoadViewed: () => void;
  onRunQuickAction: (action: string, target: string, label: string) => Promise<void>;
  dark: boolean;
  onGlobalSearch?: (query: string) => Promise<GlobalSearchResult[]>;
}

type RowGroup = "player" | "global" | "vault" | "nav" | "action";

interface SpotlightRow {
  id: string;
  group: RowGroup;
  title: string;
  subtitle: string;
  searchText: string;
  badge?: string;
  badge2?: string;
  disabled?: boolean;
  spinning?: boolean;
  icon?: React.ElementType;
  avatar?: {
    uid?: number;
    refKey?: string;
    name: string;
    kind: GameImageKind;
  };
  run: () => void;
}

const GROUP_META: Record<
  RowGroup,
  { label: string; icon: React.ElementType }
> = {
  player: { label: "Đội hình", icon: Users },
  global: { label: "Tìm toàn cầu trong FM27", icon: Globe },
  vault: { label: "Hồ sơ đang lưu trong Kho gốc", icon: ArchiveRestore },
  nav: { label: "Điều hướng nhanh", icon: Compass },
  action: { label: "Lệnh nhanh 1-Click", icon: Zap },
};

const GROUP_ORDER: RowGroup[] = ["player", "global", "vault", "nav", "action"];

function extractUidFromRefKey(
  refKey?: string,
  explicitUid?: number
): number | undefined {
  if (
    typeof explicitUid === "number" &&
    Number.isFinite(explicitUid) &&
    explicitUid > 0
  ) {
    return Math.trunc(explicitUid);
  }
  const m = refKey?.match(/_(\d+)$/);
  if (!m) return undefined;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function mapEntityKindToImageKind(
  kind?: EntityKind | string,
  category?: string
): GameImageKind {
  switch (kind) {
    case "club":
    case "team":
      return "club";
    case "competition":
      return "competition";
    case "nation":
    case "national_team":
      return "nation";
    case "person":
      return "person";
    default: {
      const cat = (category || "").toLowerCase();
      if (cat === "club" || cat === "team") return "club";
      if (cat === "competition") return "competition";
      if (cat === "nation" || cat === "national_team") return "nation";
      return "person";
    }
  }
}

function getGlobalKindLabel(kind: EntityKind): string {
  switch (kind) {
    case "club":
      return "CLB";
    case "competition":
      return "Giải đấu";
    case "nation":
      return "Quốc gia";
    case "national_team":
      return "Đội tuyển QG";
    default:
      return "Cầu thủ/HLV";
  }
}

function findFirstEnabledIndex(list: SpotlightRow[]): number {
  const idx = list.findIndex((r) => !r.disabled);
  return idx >= 0 ? idx : 0;
}

function findNextEnabledIndex(
  list: SpotlightRow[],
  current: number,
  step: 1 | -1
): number {
  const len = list.length;
  if (len === 0) return 0;
  const clamped = Math.max(0, Math.min(current, len - 1));
  for (let offset = 1; offset <= len; offset++) {
    const idx = (clamped + step * offset + len) % len;
    if (!list[idx]?.disabled) return idx;
  }
  return clamped;
}

export const SpotlightModal: React.FC<SpotlightModalProps> = ({
  open,
  onClose,
  connected,
  saveGuid,
  squad,
  vaultRecords,
  onOpenPlayer,
  onOpenVaultEntity,
  onNavigate,
  onLoadViewed,
  onRunQuickAction,
  dark,
  onGlobalSearch,
}) => {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalSearchedQuery, setGlobalSearchedQuery] = useState("");
  const [globalResults, setGlobalResults] = useState<GlobalSearchResult[]>([]);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const globalSeqRef = useRef(0);
  const pendingFocusGlobalRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      globalSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
      globalSeqRef.current += 1;
      pendingFocusGlobalRef.current = false;
      setGlobalLoading(false);
      setGlobalSearchedQuery("");
      setGlobalResults([]);
      setGlobalError(null);
      const t = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(t);
    } else {
      globalSeqRef.current += 1;
      pendingFocusGlobalRef.current = false;
      setGlobalLoading(false);
    }
  }, [open]);

  // Reset global search state whenever query or connection changes
  useEffect(() => {
    globalSeqRef.current += 1;
    pendingFocusGlobalRef.current = false;
    setGlobalLoading(false);
    setGlobalSearchedQuery("");
    setGlobalResults([]);
    setGlobalError(null);
  }, [query, connected, saveGuid]);

  const triggerGlobalSearch = useCallback(
    async (rawTerm: string) => {
      if (!connected || !onGlobalSearch) return;
      const trimmed = rawTerm.trim();
      if (trimmed.length < 2) return;

      const seq = ++globalSeqRef.current;
      pendingFocusGlobalRef.current = false;
      setGlobalLoading(true);
      setGlobalError(null);
      try {
        const results = await onGlobalSearch(trimmed);
        if (!mountedRef.current || globalSeqRef.current !== seq) return;
        pendingFocusGlobalRef.current = true;
        setGlobalResults(Array.isArray(results) ? results : []);
        setGlobalSearchedQuery(trimmed);
      } catch (err) {
        if (!mountedRef.current || globalSeqRef.current !== seq) return;
        pendingFocusGlobalRef.current = true;
        setGlobalResults([]);
        setGlobalSearchedQuery(trimmed);
        setGlobalError(
          err instanceof Error ? err.message : "Không thể tìm toàn cầu"
        );
      } finally {
        if (mountedRef.current && globalSeqRef.current === seq) {
          setGlobalLoading(false);
        }
      }
    },
    [connected, onGlobalSearch]
  );

  const rows = useMemo<SpotlightRow[]>(() => {
    const q = query.trim();

    // 1. Squad Players (Fix [L2]: disabled with "Ngoại tuyến" hint when !connected)
    const playerRows: SpotlightRow[] = squad
      .filter((p) => {
        if (!q) return true;
        const numPart =
          p.squadNumber > 0 ? `#${p.squadNumber} ${p.squadNumber}` : "";
        return matchesQuery(
          `${p.name} ${p.sortName} ${p.position} ${p.uid} ${numPart}`,
          q
        );
      })
      .slice(0, 6)
      .map((p) => {
        const paBadge = formatPotentialBadge(p.pa);
        return {
          id: `pl_${p.refKey || p.uid}`,
          group: "player",
          title: p.name,
          subtitle: connected
            ? `${p.position ? `${p.position} · ` : ""}UID #${p.uid}${
                p.squadNumber > 0 ? ` · Áo #${p.squadNumber}` : ""
              }`
            : `${p.position ? `${p.position} · ` : ""}Cần kết nối FM27 để mở`,
          searchText: `${p.name} ${p.sortName} ${p.uid}`,
          badge: connected ? `CA ${p.ca}` : "Ngoại tuyến",
          badge2: connected ? `PA ${paBadge.label}` : undefined,
          disabled: !connected,
          avatar: {
            uid: extractUidFromRefKey(p.refKey, p.uid),
            refKey: p.refKey,
            name: p.name,
            kind: "person",
          },
          run: () => {
            if (!connected) return;
            if (onOpenPlayer(p) !== false) onClose();
          },
        };
      });

    // 2. Instant Global Search Action Row / Inline Results (when connected & onGlobalSearch & query >= 2)
    const globalRows: SpotlightRow[] = [];
    if (connected && onGlobalSearch && q.length >= 2) {
      if (globalLoading) {
        globalRows.push({
          id: "global_loading",
          group: "global",
          icon: Loader2,
          spinning: true,
          title: `Đang tìm toàn cầu trong FM27: '${q}'...`,
          subtitle: "Truy vấn trực tiếp nhân C++ (Cầu thủ, HLV, CLB, Giải đấu, Quốc gia)",
          searchText: q,
          disabled: true,
          run: () => {},
        });
      } else if (globalSearchedQuery === q) {
        if (globalError) {
          globalRows.push({
            id: "global_error_retry",
            group: "global",
            icon: Globe,
            title: `Tìm lại toàn cầu trong FM27: '${q}'`,
            subtitle: `Lỗi: ${globalError}`,
            searchText: q,
            badge: "Thử lại",
            run: () => {
              void triggerGlobalSearch(q);
            },
          });
        } else if (globalResults.length === 0) {
          globalRows.push({
            id: "global_empty",
            group: "global",
            icon: Globe,
            title: `Không tìm thấy '${q}' trong toàn bộ FM27`,
            subtitle: "Thử nhập từ khóa ngắn hơn hoặc bỏ dấu tiếng Việt",
            searchText: q,
            badge: "0 kết quả",
            disabled: true,
            run: () => {},
          });
        } else {
          for (const item of globalResults.slice(0, 10)) {
            const kindLabel = getGlobalKindLabel(item.kind);
            const isWomen = inferIsWomenEntity(item);
            globalRows.push({
              id: `g_${item.kind}_${item.uid}_${item.refKey}`,
              group: "global",
              avatar: {
                uid: extractUidFromRefKey(item.refKey, item.uid),
                refKey: item.refKey,
                name: item.name,
                kind: mapEntityKindToImageKind(item.kind, item.category),
              },
              title: item.name,
              subtitle: `${item.category ? `${item.category} · ` : ""}UID #${item.uid}`,
              searchText: `${item.name} ${item.uid}`,
              badge: kindLabel,
              badge2: isWomen ? getWomenBadgeLabel(item.kind) : undefined,
              run: () => {
                if (!connected) return;
                if (
                  onOpenVaultEntity(item.refKey, item.kind, item.name, item.uid) !==
                  false
                ) {
                  onClose();
                }
              },
            });
          }
        }
      } else {
        globalRows.push({
          id: "global_trigger",
          group: "global",
          icon: Globe,
          title: `Tìm toàn cầu trong FM27: '${q}'`,
          subtitle:
            "Nhấn Enter để tìm tức thì mọi Cầu thủ, HLV, CLB, Giải đấu & Quốc gia",
          searchText: q,
          badge: "FM27 Live",
          run: () => {
            void triggerGlobalSearch(q);
          },
        });
      }
    }

    // 3. Unique Active Vault Entities (Fix [L2]: disabled with "Ngoại tuyến" hint when !connected)
    const vaultEntityMap = new Map<
      string,
      {
        refKey: string;
        kind: EntityKind;
        uid: number;
        name: string;
        category: string;
        count: number;
        lastEditedAt: string;
      }
    >();
    for (const r of vaultRecords) {
      if (r.restored) continue;
      if (saveGuid && r.saveGuid !== saveGuid) continue;
      const key = `${r.entityKind}::${r.entityUid}`;
      const existing = vaultEntityMap.get(key);
      if (!existing) {
        vaultEntityMap.set(key, {
          refKey: r.entityRefKey,
          kind: r.entityKind,
          uid: r.entityUid,
          name: r.entityName,
          category: r.entityCategory,
          count: 1,
          lastEditedAt: r.lastEditedAt,
        });
      } else {
        existing.count += 1;
        if (r.lastEditedAt > existing.lastEditedAt) {
          existing.lastEditedAt = r.lastEditedAt;
          if (r.entityName) existing.name = r.entityName;
          if (r.entityRefKey) existing.refKey = r.entityRefKey;
        } else if (!existing.refKey && r.entityRefKey) {
          existing.refKey = r.entityRefKey;
        }
      }
    }

    const vaultRows: SpotlightRow[] = Array.from(vaultEntityMap.values())
      .sort((a, b) => b.lastEditedAt.localeCompare(a.lastEditedAt))
      .filter(
        (v) =>
          !q ||
          matchesQuery(`${v.name} ${v.uid} ${v.category} kho goc vault`, q)
      )
      .slice(0, 5)
      .map((v) => ({
        id: `vault_${v.kind}_${v.uid}`,
        group: "vault",
        avatar: {
          uid: extractUidFromRefKey(v.refKey, v.uid),
          refKey: v.refKey,
          name: v.name,
          kind: mapEntityKindToImageKind(v.kind, v.category),
        },
        title: v.name,
        subtitle: connected
          ? `UID #${v.uid} · ${v.count} chỉ số đã sửa`
          : `UID #${v.uid} · Cần kết nối FM27 để mở`,
        searchText: `${v.name} ${v.uid}`,
        badge: connected ? `${v.count} thay đổi` : "Ngoại tuyến",
        disabled: !connected,
        run: () => {
          if (!connected) return;
          if (onOpenVaultEntity(v.refKey, v.kind, v.name, v.uid) !== false) {
            onClose();
          }
        },
      }));

    // 4. Navigation Tabs + Viewed Screen
    const navDefinitions: Array<Omit<SpotlightRow, "group">> = [
      {
        id: "nav_viewed",
        icon: Eye,
        title: "Đọc đối tượng đang xem trong FM27",
        subtitle: connected
          ? "Bắt màn hình FM27 (Ctrl+Shift+V)"
          : "Cần kết nối FM27 để đọc màn hình hiện tại",
        searchText: "doc man hinh dang xem viewed current screen bat",
        badge: connected ? undefined : "Ngoại tuyến",
        disabled: !connected,
        run: () => {
          if (!connected) return;
          onLoadViewed();
          onClose();
        },
      },
      {
        id: "nav_dashboard",
        icon: LayoutDashboard,
        title: "Tổng quan",
        subtitle: "Dashboard",
        searchText: "tong quan dashboard trang chu",
        run: () => {
          onNavigate("dashboard");
          onClose();
        },
      },
      {
        id: "nav_squad",
        icon: Users,
        title: "Đội hình",
        subtitle: "Quản lý & sửa hàng loạt đội một",
        searchText: "doi hinh squad cau thu mass edit",
        run: () => {
          onNavigate("squad");
          onClose();
        },
      },
      {
        id: "nav_editor",
        icon: SlidersHorizontal,
        title: "Trình sửa chi tiết",
        subtitle: "Entity Editor",
        searchText: "trinh sua editor chi so thuoc tinh",
        run: () => {
          onNavigate("editor");
          onClose();
        },
      },
      {
        id: "nav_club",
        icon: Building2,
        title: "Mở Trình sửa Câu lạc bộ",
        subtitle: "Tài chính, Cơ sở vật chất & Danh tiếng",
        searchText: "cau lac bo clb club tai chinh ngan sach",
        run: () => {
          onNavigate("club");
          onClose();
        },
      },
      {
        id: "nav_manager",
        icon: User,
        title: "Mở Trình sửa HLV của bạn",
        subtitle: "Hồ sơ Huấn luyện viên",
        searchText: "hlv huan luyen vien manager ho so",
        run: () => {
          onNavigate("manager");
          onClose();
        },
      },
      {
        id: "nav_database",
        icon: Database,
        title: "Khám phá Database",
        subtitle: "Quét CLB, Cầu thủ, Giải đấu, Quốc gia & Đội tuyển QG",
        searchText:
          "database co so du lieu quet tim kiem giai dau quoc gia doi tuyen scout wonderkid",
        run: () => {
          onNavigate("database");
          onClose();
        },
      },
      {
        id: "nav_compare",
        icon: GitCompareArrows,
        title: "So sánh & Nhân bản chỉ số",
        subtitle: "Compare & Clone Attributes",
        searchText: "so sanh compare nhan ban clone radar",
        run: () => {
          onNavigate("compare");
          onClose();
        },
      },
      {
        id: "nav_vault",
        icon: ArchiveRestore,
        title: "Kho giá trị gốc & Hoàn tác",
        subtitle: "Original Values Vault",
        searchText: "kho goc vault hoan tac restore lich su",
        run: () => {
          onNavigate("vault");
          onClose();
        },
      },
      {
        id: "nav_freeze",
        icon: Snowflake,
        title: "Đóng băng chỉ số",
        subtitle: "Auto-Freeze Engine",
        searchText: "dong bang freeze khoa chi so",
        run: () => {
          onNavigate("freeze");
          onClose();
        },
      },
      {
        id: "nav_actions",
        icon: Zap,
        title: "Bộ lệnh nhanh 1-Click & Preset",
        subtitle: "Quick Actions & Presets",
        searchText: "lenh nhanh quick actions preset cheats",
        run: () => {
          onNavigate("actions");
          onClose();
        },
      },
    ];

    const navRows: SpotlightRow[] = navDefinitions
      .filter(
        (n) => !q || matchesQuery(`${n.title} ${n.subtitle} ${n.searchText}`, q)
      )
      .slice(0, q ? 8 : 5)
      .map((n) => ({ ...n, group: "nav" }));

    // 5. Quick Actions (live bridge actions gated on connected; permanent flags route to 2-step screen)
    const actionDefinitions: Array<Omit<SpotlightRow, "group">> = [
      {
        id: "act_heal",
        icon: HeartPulse,
        title: "Chữa chấn thương cả đội",
        subtitle: connected ? "1-Click · Team" : "Cần kết nối FM27",
        searchText: "chua chan thuong heal injuries doi hinh",
        badge: connected ? undefined : "Ngoại tuyến",
        disabled: !connected,
        run: () => {
          if (!connected) return;
          void onRunQuickAction(
            "TeamRemoveAllInjuries",
            "team",
            "Chữa chấn thương cả đội"
          );
          onClose();
        },
      },
      {
        id: "act_bans",
        icon: Ban,
        title: "Gỡ án treo giò cả đội",
        subtitle: connected ? "1-Click · Team" : "Cần kết nối FM27",
        searchText: "go an treo gio bans the do cam thi dau",
        badge: connected ? undefined : "Ngoại tuyến",
        disabled: !connected,
        run: () => {
          if (!connected) return;
          void onRunQuickAction(
            "TeamRemoveAllBans",
            "team",
            "Gỡ án treo giò cả đội"
          );
          onClose();
        },
      },
      {
        id: "act_unhappiness",
        icon: Smile,
        title: "Xóa bất mãn phòng thay đồ",
        subtitle: connected ? "1-Click · Team" : "Cần kết nối FM27",
        searchText: "xoa bat man unhappiness phong thay do hai long",
        badge: connected ? undefined : "Ngoại tuyến",
        disabled: !connected,
        run: () => {
          if (!connected) return;
          void onRunQuickAction(
            "TeamRemoveAllUnhappiness",
            "team",
            "Xóa bất mãn phòng thay đồ"
          );
          onClose();
        },
      },
      {
        id: "act_morale",
        icon: Sparkles,
        title: "Kéo tinh thần cả đội lên Max",
        subtitle: connected ? "1-Click · Team" : "Cần kết nối FM27",
        searchText: "max tinh than morale hung phan",
        badge: connected ? undefined : "Ngoại tuyến",
        disabled: !connected,
        run: () => {
          if (!connected) return;
          void onRunQuickAction(
            "TeamChangeAllMorale",
            "team",
            "Kéo tinh thần cả đội lên Max"
          );
          onClose();
        },
      },
      {
        id: "act_tactical",
        icon: Brain,
        title: "Max thông thạo chiến thuật",
        subtitle: connected ? "1-Click · Team" : "Cần kết nối FM27",
        searchText: "chien thuat tactical familiarity thong thao",
        badge: connected ? undefined : "Ngoại tuyến",
        disabled: !connected,
        run: () => {
          if (!connected) return;
          void onRunQuickAction(
            "TeamMaximiseTacticalUnderstanding",
            "team",
            "Max thông thạo chiến thuật"
          );
          onClose();
        },
      },
      {
        id: "act_unsackable",
        icon: ShieldCheck,
        title: "Mở Bộ lệnh 1-Click & Unsackable",
        subtitle: "Xác nhận 2 bước an toàn · Bộ lệnh 1-Click",
        searchText:
          "bat tu ghe hlv unsackable sa thai bo lenh 1-click quick actions",
        run: () => {
          onNavigate("actions");
          onClose();
        },
      },
    ];

    const actionRows: SpotlightRow[] = actionDefinitions
      .filter(
        (a) => !q || matchesQuery(`${a.title} ${a.subtitle} ${a.searchText}`, q)
      )
      .slice(0, q ? 6 : 4)
      .map((a) => ({ ...a, group: "action" }));

    return [...playerRows, ...globalRows, ...vaultRows, ...navRows, ...actionRows];
  }, [
    query,
    connected,
    saveGuid,
    squad,
    vaultRecords,
    onOpenPlayer,
    onOpenVaultEntity,
    onNavigate,
    onLoadViewed,
    onRunQuickAction,
    onClose,
    onGlobalSearch,
    globalLoading,
    globalSearchedQuery,
    globalResults,
    globalError,
    triggerGlobalSearch,
  ]);

  useEffect(() => {
    setCursor(findFirstEnabledIndex(rows));
  }, [query]);

  useEffect(() => {
    if (rows.length === 0) {
      setCursor(0);
      return;
    }
    if (pendingFocusGlobalRef.current && !globalLoading) {
      pendingFocusGlobalRef.current = false;
      const firstGlobalEnabled = rows.findIndex(
        (r) => r.group === "global" && !r.disabled
      );
      if (firstGlobalEnabled >= 0) {
        setCursor(firstGlobalEnabled);
        return;
      }
      setCursor(findFirstEnabledIndex(rows));
      return;
    }
    setCursor((c) => {
      const clamped = Math.max(0, Math.min(c, rows.length - 1));
      if (!rows[clamped]?.disabled) return clamped;
      return findFirstEnabledIndex(rows);
    });
  }, [rows, globalLoading]);

  const safeCursor = rows.length ? Math.min(cursor, rows.length - 1) : 0;

  useEffect(() => {
    if (!open || rows.length === 0) return;
    const el = itemRefs.current[safeCursor];
    if (el) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [safeCursor, open, rows.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setCursor((c) => findNextEnabledIndex(rows, c, 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setCursor((c) => findNextEnabledIndex(rows, c, -1));
      } else if (e.key === "Enter") {
        const target = rows[safeCursor];
        if (target && !target.disabled) {
          e.preventDefault();
          target.run();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, rows, safeCursor]);

  if (!open) return null;

  const rowIndexMap = new Map<string, number>();
  rows.forEach((r, idx) => rowIndexMap.set(r.id, idx));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[9vh] pb-4 px-4 bg-black/55 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tìm kiếm nhanh FM27 Studio Spotlight"
        onClick={(e) => e.stopPropagation()}
        className="animate-enter surface-modal w-full max-w-[540px] max-h-[82vh] flex flex-col rounded-2xl overflow-hidden"
      >
        {/* Search Input Header */}
        <div className="p-2.5 pb-1.5 shrink-0">
          <div className="surface-well flex items-center gap-2.5 px-3 h-10 rounded-xl">
            <Search className="w-4 h-4 text-accent shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                connected && onGlobalSearch
                  ? "Tìm cầu thủ, CLB toàn cầu FM27, hồ sơ hoặc lệnh..."
                  : "Tìm cầu thủ, hồ sơ đã sửa, mục hoặc lệnh FM27..."
              }
              className="flex-1 min-w-0 bg-transparent outline-none text-[13.5px] font-medium ink-primary placeholder:text-[var(--ink-muted)]"
            />
            <kbd className="surface-elevated px-1.5 py-0.5 rounded-md text-[10px] font-mono-code ink-muted shrink-0">
              ESC
            </kbd>
          </div>
        </div>

        {/* Results List */}
        <div className="flex-1 min-h-0 max-h-[385px] overflow-y-auto px-2.5 pb-2.5 space-y-2">
          {rows.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-1.5">
              <div className="w-9 h-9 rounded-xl surface-elevated mx-auto flex items-center justify-center ink-muted">
                <Search className="w-4 h-4" />
              </div>
              <div className="text-[13px] font-semibold ink-primary">
                Không tìm thấy kết quả cho &ldquo;{query.trim()}&rdquo;
              </div>
              <div className="text-[11.5px] ink-secondary">
                Thử gõ không dấu tên cầu thủ, UID, mục điều hướng hoặc tên lệnh nhanh.
              </div>
            </div>
          ) : (
            GROUP_ORDER.map((groupKey) => {
              const groupRows = rows.filter((r) => r.group === groupKey);
              if (groupRows.length === 0) return null;
              const meta = GROUP_META[groupKey];
              const GroupIcon = meta.icon;

              return (
                <div key={groupKey} className="space-y-0.5">
                  <div className="px-2.5 py-0.5 text-[10px] font-bold ink-muted uppercase tracking-wider flex items-center gap-1.5">
                    <GroupIcon className="w-3 h-3 opacity-80" />
                    <span>{meta.label}</span>
                  </div>

                  {groupRows.map((r) => {
                    const idx = rowIndexMap.get(r.id) ?? 0;
                    const active = idx === safeCursor;
                    const RowIcon = r.icon;
                    const isDisabled = Boolean(r.disabled);

                    return (
                      <button
                        key={r.id}
                        ref={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                        type="button"
                        disabled={isDisabled}
                        onMouseEnter={() => {
                          if (!isDisabled) setCursor(idx);
                        }}
                        onFocus={() => {
                          if (!isDisabled) setCursor(idx);
                        }}
                        onClick={() => {
                          if (!isDisabled) r.run();
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-left transition-colors ${
                          isDisabled
                            ? "opacity-50 cursor-not-allowed ink-secondary"
                            : active
                            ? "surface-elevated ink-primary cursor-pointer"
                            : "ink-primary hover:bg-[var(--bg-row-hover)] cursor-pointer"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {r.avatar ? (
                            <GameAvatar
                              uid={r.avatar.uid}
                              refKey={r.avatar.refKey}
                              name={r.avatar.name}
                              kind={r.avatar.kind}
                              size="sm"
                              dark={dark}
                            />
                          ) : RowIcon ? (
                            <div
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                active && !isDisabled
                                  ? "bg-accent-soft text-accent"
                                  : "surface-well ink-secondary"
                              }`}
                            >
                              <RowIcon
                                className={`w-3.5 h-3.5 ${
                                  r.spinning ? "animate-spin text-accent" : ""
                                }`}
                              />
                            </div>
                          ) : null}
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold truncate leading-tight">
                              {r.title}
                            </div>
                            <div className="text-[10.5px] ink-secondary truncate tabular-nums leading-tight mt-0.5">
                              {r.subtitle}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0 text-[10.5px] font-semibold tabular-nums">
                          {r.badge && (
                            <span
                              className={`px-2 py-0.5 rounded-full leading-none ${
                                isDisabled
                                  ? "surface-well ink-muted"
                                  : "bg-accent-soft text-accent"
                              }`}
                            >
                              {r.badge}
                            </span>
                          )}
                          {r.badge2 && (
                            <span
                              className={`px-2 py-0.5 rounded-full leading-none ${
                                r.badge2 === "Nữ" ||
                                r.badge2 === "Đội nữ" ||
                                r.badge2 === "Giải nữ"
                                  ? getWomenBadgeClass(dark)
                                  : dark
                                  ? "bg-sky-500/15 text-sky-300"
                                  : "bg-sky-500/12 text-sky-700"
                              }`}
                            >
                              {r.badge2}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        {/* Sleek Keyboard Hint Footer */}
        <div className="surface-well px-3.5 py-2 flex items-center justify-between text-[10.5px] ink-muted shrink-0 rounded-b-2xl">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="surface-elevated px-1 py-0.5 rounded text-[9.5px] font-mono-code leading-none">
                ↑↓
              </kbd>
              <span>Chọn</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="surface-elevated px-1 py-0.5 rounded text-[9.5px] font-mono-code leading-none inline-flex items-center">
                <CornerDownLeft className="w-2.5 h-2.5" />
              </kbd>
              <span>Mở</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="surface-elevated px-1 py-0.5 rounded text-[9.5px] font-mono-code leading-none">
                ESC
              </kbd>
              <span>Đóng</span>
            </span>
          </div>
          <span className="font-semibold ink-secondary">
            FM27 Studio Spotlight
          </span>
        </div>
      </div>
    </div>
  );
};
