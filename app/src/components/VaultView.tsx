import React, { useEffect, useMemo, useState } from "react";
import {
  ArchiveRestore,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Flag,
  History,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  User,
  UserCog,
  X,
  Zap,
} from "lucide-react";
import { desktopApi } from "../api";
import type {
  ActionLogEntry,
  EntityKind,
  ToastMsg,
  VaultEntityCategory,
  VaultRecord,
} from "../types";
import { cleanPathLabel, formatRelativeTime, matchesQuery } from "../utils/text";

export interface VaultViewProps {
  records: VaultRecord[];
  actionLog: ActionLogEntry[];
  connected?: boolean;
  saveGuid?: number;
  restoringIds: Set<string>;
  restoreProgress: {
    active: boolean;
    current: number;
    total: number;
    label: string;
  } | null;
  onRestoreRecords: (records: VaultRecord[]) => Promise<void>;
  onOpenEntity: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
  onClearRestored: () => void;
  onClearActionLog: () => void;
  onToast: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
  dark: boolean;
}

type VaultSubTab = "vault" | "actions";
type CategoryFilter =
  | "all"
  | "player"
  | "club"
  | "competition"
  | "staff"
  | "nation"
  | "other";

interface EntityGroup {
  key: string;
  saveGuid: number;
  entityCategory: VaultEntityCategory;
  entityKind: EntityKind;
  entityUid: number;
  entityRefKey: string;
  entityName: string;
  lastEditedAt: string;
  records: VaultRecord[];
  activeRecords: VaultRecord[];
  restoredCount: number;
}

interface CategoryVisual {
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
  pillDark: string;
  pillLight: string;
}

const CATEGORY_VISUALS: Record<VaultEntityCategory, CategoryVisual> = {
  player: {
    label: "Cầu thủ",
    shortLabel: "Cầu thủ",
    icon: User,
    pillDark: "bg-sky-500/14 text-sky-400",
    pillLight: "bg-sky-600/12 text-sky-700",
  },
  club: {
    label: "Câu lạc bộ",
    shortLabel: "CLB",
    icon: Building2,
    pillDark: "bg-amber-500/14 text-amber-400",
    pillLight: "bg-amber-600/12 text-amber-700",
  },
  competition: {
    label: "Giải đấu",
    shortLabel: "Giải đấu",
    icon: Trophy,
    pillDark: "bg-violet-500/14 text-violet-400",
    pillLight: "bg-violet-600/12 text-violet-700",
  },
  staff: {
    label: "HLV / Nhân sự",
    shortLabel: "HLV",
    icon: UserCog,
    pillDark: "bg-emerald-500/14 text-emerald-400",
    pillLight: "bg-emerald-600/12 text-emerald-700",
  },
  nation: {
    label: "Quốc gia",
    shortLabel: "Quốc gia",
    icon: Flag,
    pillDark: "bg-rose-500/14 text-rose-400",
    pillLight: "bg-rose-600/12 text-rose-700",
  },
  other: {
    label: "Khác",
    shortLabel: "Khác",
    icon: ShieldCheck,
    pillDark: "bg-slate-500/16 text-slate-300",
    pillLight: "bg-slate-600/12 text-slate-700",
  },
};

const CATEGORY_FILTERS: Array<{ id: CategoryFilter; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "player", label: "Cầu thủ" },
  { id: "club", label: "Câu lạc bộ" },
  { id: "competition", label: "Giải đấu" },
  { id: "staff", label: "HLV / Nhân sự" },
  { id: "nation", label: "Quốc gia" },
  { id: "other", label: "Khác" },
];

function extractColorHexSwatch(
  fieldKind: string,
  display: string,
  raw?: string
): string | null {
  if (fieldKind !== "color") return null;
  const match =
    /#[0-9a-fA-F]{6}\b/.exec(display) ?? /#[0-9a-fA-F]{6}\b/.exec(raw ?? "");
  return match ? match[0].toUpperCase() : null;
}

export const VaultView: React.FC<VaultViewProps> = ({
  records,
  actionLog,
  connected = true,
  saveGuid,
  restoringIds,
  restoreProgress,
  onRestoreRecords,
  onOpenEntity,
  onClearRestored,
  onClearActionLog,
  onToast,
  dark,
}) => {
  const [subTab, setSubTab] = useState<VaultSubTab>("vault");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [search, setSearch] = useState("");
  const [actionSearch, setActionSearch] = useState("");
  const [showRestored, setShowRestored] = useState(false);
  const [showAllSaves, setShowAllSaves] = useState(false);
  const [confirmRestoreAll, setConfirmRestoreAll] = useState(false);
  const [confirmClearRestored, setConfirmClearRestored] = useState(false);
  const [confirmClearActionLog, setConfirmClearActionLog] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const hasActiveSave = Boolean(saveGuid);

  const otherSaveRecordsCount = useMemo(
    () => (hasActiveSave ? records.filter((r) => r.saveGuid !== saveGuid).length : 0),
    [records, hasActiveSave, saveGuid]
  );

  const otherSaveActionsCount = useMemo(
    () => (hasActiveSave ? actionLog.filter((a) => a.saveGuid !== saveGuid).length : 0),
    [actionLog, hasActiveSave, saveGuid]
  );

  const hasOtherSaves = otherSaveRecordsCount > 0 || otherSaveActionsCount > 0;

  const scopedRecords = useMemo(
    () =>
      !hasActiveSave || showAllSaves
        ? records
        : records.filter((r) => r.saveGuid === saveGuid),
    [records, hasActiveSave, showAllSaves, saveGuid]
  );

  const scopedActionLog = useMemo(
    () =>
      !hasActiveSave || showAllSaves
        ? actionLog
        : actionLog.filter((a) => a.saveGuid === saveGuid),
    [actionLog, hasActiveSave, showAllSaves, saveGuid]
  );

  const activeRecords = useMemo(
    () => scopedRecords.filter((r) => !r.restored),
    [scopedRecords]
  );

  const restorableActiveRecords = useMemo(
    () =>
      hasActiveSave
        ? activeRecords.filter((r) => r.saveGuid === saveGuid)
        : activeRecords,
    [activeRecords, hasActiveSave, saveGuid]
  );

  const hasForeignActive = useMemo(
    () => hasActiveSave && activeRecords.some((r) => r.saveGuid !== saveGuid),
    [activeRecords, hasActiveSave, saveGuid]
  );

  const restoredRecords = useMemo(
    () => scopedRecords.filter((r) => r.restored),
    [scopedRecords]
  );

  // Fix [M10]: Compute exact active-save counts (matching active saveGuid or saveGuid === 0)
  // so All-Saves mode NEVER renders a no-op Clear Restored / Clear Action Log button
  const activeSaveRestoredCount = useMemo(
    () =>
      !hasActiveSave
        ? records.filter((r) => r.restored).length
        : records.filter(
            (r) => r.restored && (r.saveGuid === saveGuid || r.saveGuid === 0)
          ).length,
    [records, hasActiveSave, saveGuid]
  );

  const activeSaveActionLogCount = useMemo(
    () =>
      !hasActiveSave
        ? actionLog.length
        : actionLog.filter((a) => a.saveGuid === saveGuid || a.saveGuid === 0)
            .length,
    [actionLog, hasActiveSave, saveGuid]
  );

  useEffect(() => {
    setShowAllSaves(false);
  }, [saveGuid]);

  useEffect(() => {
    setConfirmRestoreAll(false);
    setConfirmClearRestored(false);
    setConfirmClearActionLog(false);
  }, [subTab, saveGuid, showAllSaves]);

  useEffect(() => {
    if (
      !connected ||
      activeRecords.length === 0 ||
      restorableActiveRecords.length === 0 ||
      hasForeignActive ||
      restoreProgress?.active
    ) {
      setConfirmRestoreAll(false);
    }
  }, [
    connected,
    activeRecords.length,
    restorableActiveRecords.length,
    hasForeignActive,
    restoreProgress?.active,
  ]);

  useEffect(() => {
    if (activeSaveRestoredCount === 0) {
      setConfirmClearRestored(false);
    }
  }, [activeSaveRestoredCount]);

  useEffect(() => {
    if (activeSaveActionLogCount === 0) {
      setConfirmClearActionLog(false);
    }
  }, [activeSaveActionLogCount]);

  const kpiCounts = useMemo(() => {
    let player = 0;
    let club = 0;
    let otherGroup = 0;
    let competition = 0;
    let staff = 0;
    let nation = 0;
    let other = 0;
    const playerEntities = new Set<string>();
    const clubEntities = new Set<string>();
    const otherEntities = new Set<string>();

    for (const r of activeRecords) {
      const entityKey = `${r.saveGuid}::${r.entityCategory}::${r.entityUid}`;
      if (r.entityCategory === "player") {
        player += 1;
        playerEntities.add(entityKey);
      } else if (r.entityCategory === "club") {
        club += 1;
        clubEntities.add(entityKey);
      } else {
        otherGroup += 1;
        otherEntities.add(entityKey);
        if (r.entityCategory === "competition") competition += 1;
        else if (r.entityCategory === "staff") staff += 1;
        else if (r.entityCategory === "nation") nation += 1;
        else other += 1;
      }
    }

    return {
      active: activeRecords.length,
      player,
      playerEntities: playerEntities.size,
      club,
      clubEntities: clubEntities.size,
      otherGroup,
      otherEntities: otherEntities.size,
      competition,
      staff,
      nation,
      other,
      restored: restoredRecords.length,
    };
  }, [activeRecords, restoredRecords.length]);

  const categoryCounts = useMemo(() => {
    const base = showRestored ? scopedRecords : activeRecords;
    const map: Record<CategoryFilter, number> = {
      all: base.length,
      player: 0,
      club: 0,
      competition: 0,
      staff: 0,
      nation: 0,
      other: 0,
    };
    for (const r of base) {
      if (
        r.entityCategory === "player" ||
        r.entityCategory === "club" ||
        r.entityCategory === "competition" ||
        r.entityCategory === "staff" ||
        r.entityCategory === "nation" ||
        r.entityCategory === "other"
      ) {
        map[r.entityCategory] += 1;
      } else {
        map.other += 1;
      }
    }
    return map;
  }, [scopedRecords, activeRecords, showRestored]);

  const groupedEntities = useMemo<EntityGroup[]>(() => {
    const filtered = scopedRecords.filter((r) => {
      if (!showRestored && r.restored) return false;
      if (category !== "all" && r.entityCategory !== category) return false;
      if (search.trim()) {
        const hay = `${r.entityName} ${r.entityUid} ${r.fieldName} ${r.fieldPath} ${cleanPathLabel(r.fieldPath)} ${r.originalDisplay} ${r.currentDisplay}`;
        if (!matchesQuery(hay, search)) return false;
      }
      return true;
    });

    const groupsMap = new Map<string, EntityGroup>();

    for (const r of filtered) {
      const key = `${r.saveGuid}::${r.entityCategory}::${r.entityUid}`;
      let grp = groupsMap.get(key);
      if (!grp) {
        grp = {
          key,
          saveGuid: r.saveGuid,
          entityCategory: r.entityCategory,
          entityKind: r.entityKind,
          entityUid: r.entityUid,
          entityRefKey: r.entityRefKey,
          entityName: r.entityName,
          lastEditedAt: r.lastEditedAt,
          records: [],
          activeRecords: [],
          restoredCount: 0,
        };
        groupsMap.set(key, grp);
      }

      grp.records.push(r);
      if (r.restored) {
        grp.restoredCount += 1;
      } else {
        grp.activeRecords.push(r);
      }
      if (r.lastEditedAt > grp.lastEditedAt) {
        grp.lastEditedAt = r.lastEditedAt;
        if (r.entityName) grp.entityName = r.entityName;
        if (r.entityRefKey) grp.entityRefKey = r.entityRefKey;
      } else if (!grp.entityRefKey && r.entityRefKey) {
        grp.entityRefKey = r.entityRefKey;
      }
    }

    const list = Array.from(groupsMap.values());
    for (const grp of list) {
      grp.records.sort((a, b) => {
        if (a.restored !== b.restored) return a.restored ? 1 : -1;
        return b.lastEditedAt.localeCompare(a.lastEditedAt);
      });
    }

    list.sort((a, b) => b.lastEditedAt.localeCompare(a.lastEditedAt));
    return list;
  }, [scopedRecords, showRestored, category, search]);

  const filteredActionLog = useMemo(() => {
    const sorted = [...scopedActionLog].sort((a, b) =>
      b.timestamp.localeCompare(a.timestamp)
    );
    if (!actionSearch.trim()) return sorted;
    return sorted.filter((entry) =>
      matchesQuery(
        `${entry.label} ${entry.action} ${entry.entityName} ${entry.entityUid ?? ""} ${entry.target}`,
        actionSearch
      )
    );
  }, [scopedActionLog, actionSearch]);

  const handleExportJson = async () => {
    try {
      const guidTag =
        showAllSaves || !hasActiveSave ? "all" : String(saveGuid);
      const filename = `fm27-vault-${guidTag}.json`;
      const payload = {
        app: "FM27 Studio",
        exportedAt: new Date().toISOString(),
        saveGuid: showAllSaves || !hasActiveSave ? null : saveGuid ?? null,
        summary: {
          totalRecords: scopedRecords.length,
          activeModified: activeRecords.length,
          restored: restoredRecords.length,
          actionLogCount: scopedActionLog.length,
        },
        records: scopedRecords,
        actionLog: scopedActionLog,
      };
      const jsonText = JSON.stringify(payload, null, 2);
      const res = await desktopApi.exportJsonFile(filename, jsonText);
      onToast(
        "Đã xuất file sao lưu Vault",
        res.method === "native" && res.path
          ? `Đã lưu tại: ${res.path}`
          : `${filename} · ${scopedRecords.length} bản ghi gốc`,
        "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Không thể tạo file JSON";
      onToast("Xuất Backup thất bại", msg, "error");
    }
  };

  const handleConfirmRestoreAll = async () => {
    setConfirmRestoreAll(false);
    if (!connected || restorableActiveRecords.length === 0 || hasForeignActive) {
      return;
    }
    await onRestoreRecords(restorableActiveRecords);
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isRestoringGlobal = Boolean(restoreProgress?.active);
  const restoreAllDisabled =
    !connected ||
    isRestoringGlobal ||
    hasForeignActive ||
    restorableActiveRecords.length === 0;
  const progressPct =
    restoreProgress && restoreProgress.total > 0
      ? Math.min(
          100,
          Math.round((restoreProgress.current / restoreProgress.total) * 100)
        )
      : 0;

  const emeraldPill = dark
    ? "bg-emerald-500/14 text-emerald-400"
    : "bg-emerald-600/12 text-emerald-700";

  const foreignPill = dark
    ? "bg-amber-500/14 text-amber-300"
    : "bg-amber-600/12 text-amber-700";

  const hasSearchFilter = search.trim().length > 0;

  return (
    <div className="space-y-5 animate-enter">
      {/* Hero Header */}
      <div className="surface-hero rounded-[18px] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-12 h-12 rounded-[14px] bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <ArchiveRestore className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[22px] font-bold tracking-tight ink-primary leading-tight">
                  Kho Lưu Giá Trị Gốc
                </h1>
                {saveGuid !== undefined && (
                  <span className="surface-well px-2.5 py-0.5 rounded-full font-mono-code text-[11px] font-medium ink-secondary tabular-nums">
                    Save #{saveGuid}
                  </span>
                )}
              </div>
              <p className="text-[13.5px] ink-secondary mt-1.5 max-w-2xl leading-relaxed">
                Tự động lưu nguyên bản mọi chỉ số của Cầu thủ, CLB, Giải đấu, HLV
                trước khi chỉnh sửa — khôi phục 1-click bất cứ lúc nào.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportJson}
              className="btn-tonal h-9 px-3.5 rounded-[10px] text-[12.5px] flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4 ink-secondary" />
              <span>Xuất Backup JSON</span>
            </button>

            {activeRecords.length > 0 && !confirmRestoreAll && (
              <button
                type="button"
                disabled={restoreAllDisabled}
                title={
                  !connected
                    ? "Chưa kết nối FM27"
                    : hasForeignActive
                    ? "Tắt chế độ Tất cả Save để khôi phục hàng loạt Save hiện tại"
                    : undefined
                }
                onClick={() => setConfirmRestoreAll(true)}
                className="btn-primary h-9 px-4 rounded-[10px] text-[12.5px] flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isRestoringGlobal ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RotateCcw className="w-4 h-4" />
                )}
                <span className="tabular-nums">
                  Khôi phục tất cả ({activeRecords.length})
                </span>
              </button>
            )}

            {activeRecords.length > 0 && confirmRestoreAll && (
              <div className="surface-elevated rounded-[11px] px-3 py-1.5 flex items-center gap-2">
                <span className="text-[12px] font-semibold ink-primary tabular-nums">
                  Xác nhận khôi phục {restorableActiveRecords.length} trường?
                </span>
                <button
                  type="button"
                  disabled={restoreAllDisabled}
                  onClick={handleConfirmRestoreAll}
                  className="btn-primary h-7 px-3 rounded-[8px] text-[12px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Xác nhận</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRestoreAll(false)}
                  className="btn-ghost h-7 px-2.5 rounded-[8px] text-[12px] cursor-pointer"
                >
                  Hủy
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5 Tonal Summary KPI Pills */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => {
            setSubTab("vault");
            setCategory("all");
            setShowRestored(false);
          }}
          className="surface-card-interactive rounded-[14px] px-4 py-3.5 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium ink-secondary">
              Đang thay đổi
            </span>
            <span className="w-2 h-2 rounded-full bg-accent" />
          </div>
          <div className="text-[24px] font-bold tracking-tight tabular-nums text-accent mt-1 leading-none">
            {kpiCounts.active}
          </div>
          <div className="text-[11px] ink-muted mt-1.5">
            Trường chờ khôi phục
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab("vault");
            setShowRestored(false);
            setCategory("player");
          }}
          className="surface-card-interactive rounded-[14px] px-4 py-3.5 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium ink-secondary">
              Cầu thủ
            </span>
            <User
              className={`w-3.5 h-3.5 ${
                dark ? "text-sky-400" : "text-sky-600"
              }`}
            />
          </div>
          <div
            className={`text-[24px] font-bold tracking-tight tabular-nums mt-1 leading-none ${
              dark ? "text-sky-400" : "text-sky-600"
            }`}
          >
            {kpiCounts.player}
          </div>
          <div className="text-[11px] ink-muted mt-1.5 tabular-nums">
            {kpiCounts.playerEntities} cầu thủ
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab("vault");
            setShowRestored(false);
            setCategory("club");
          }}
          className="surface-card-interactive rounded-[14px] px-4 py-3.5 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium ink-secondary">
              Câu lạc bộ
            </span>
            <Building2
              className={`w-3.5 h-3.5 ${
                dark ? "text-amber-400" : "text-amber-600"
              }`}
            />
          </div>
          <div
            className={`text-[24px] font-bold tracking-tight tabular-nums mt-1 leading-none ${
              dark ? "text-amber-400" : "text-amber-600"
            }`}
          >
            {kpiCounts.club}
          </div>
          <div className="text-[11px] ink-muted mt-1.5 tabular-nums">
            {kpiCounts.clubEntities} CLB
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab("vault");
            setShowRestored(false);
            if (kpiCounts.competition > 0) setCategory("competition");
            else if (kpiCounts.staff > 0) setCategory("staff");
            else if (kpiCounts.nation > 0) setCategory("nation");
            else if (kpiCounts.other > 0) setCategory("other");
            else setCategory("all");
          }}
          className="surface-card-interactive rounded-[14px] px-4 py-3.5 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium ink-secondary">
              Giải đấu & Khác
            </span>
            <Trophy
              className={`w-3.5 h-3.5 ${
                dark ? "text-violet-400" : "text-violet-600"
              }`}
            />
          </div>
          <div
            className={`text-[24px] font-bold tracking-tight tabular-nums mt-1 leading-none ${
              dark ? "text-violet-400" : "text-violet-600"
            }`}
          >
            {kpiCounts.otherGroup}
          </div>
          <div className="text-[11px] ink-muted mt-1.5 tabular-nums">
            {kpiCounts.otherEntities} đối tượng
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab("vault");
            setShowRestored(true);
            setCategory("all");
          }}
          className="surface-card-interactive rounded-[14px] px-4 py-3.5 text-left cursor-pointer col-span-2 sm:col-span-1"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium ink-secondary">
              Đã khôi phục
            </span>
            <CheckCircle2 className="w-3.5 h-3.5 ink-muted" />
          </div>
          <div className="text-[24px] font-bold tracking-tight tabular-nums ink-muted mt-1 leading-none">
            {kpiCounts.restored}
          </div>
          <div className="text-[11px] ink-muted mt-1.5">
            Đã trả về nguyên bản
          </div>
        </button>
      </div>

      {/* Restore Progress Bar */}
      {restoreProgress?.active && (
        <div className="surface-card rounded-[14px] p-4 space-y-2.5 animate-enter">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
              <span className="text-[13px] font-semibold ink-primary truncate">
                {restoreProgress.label || "Đang khôi phục giá trị gốc..."}
              </span>
            </div>
            <span className="text-[12px] font-mono-code font-semibold text-accent tabular-nums shrink-0">
              {restoreProgress.current}/{restoreProgress.total} ({progressPct}%)
            </span>
          </div>
          <div className="surface-well h-2 rounded-full overflow-hidden">
            <div
              className="h-full bg-accent rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Sub-tabs + Filter Bar */}
      <div className="surface-card rounded-[16px] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="surface-well p-1 rounded-[11px] inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSubTab("vault")}
                className={`h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                  subTab === "vault"
                    ? "bg-accent"
                    : "ink-secondary hover:text-[var(--ink-primary)]"
                }`}
              >
                <ArchiveRestore className="w-3.5 h-3.5" />
                <span className="tabular-nums">
                  Giá trị gốc đã lưu ({scopedRecords.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSubTab("actions")}
                className={`h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                  subTab === "actions"
                    ? "bg-accent"
                    : "ink-secondary hover:text-[var(--ink-primary)]"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span className="tabular-nums">
                  Nhật ký lệnh 1-Click ({scopedActionLog.length})
                </span>
              </button>
            </div>

            {hasActiveSave && hasOtherSaves && (
              <button
                type="button"
                onClick={() => setShowAllSaves((v) => !v)}
                className={`h-8 px-3 rounded-[9px] text-[12px] font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                  showAllSaves ? `${foreignPill} font-semibold` : "btn-tonal"
                }`}
                title="Hiển thị thêm lịch sử từ các Save khác ở chế độ chỉ xem"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Tất cả Save (chỉ xem)</span>
                <span className="font-mono-code text-[11px] tabular-nums opacity-80">
                  +{otherSaveRecordsCount + otherSaveActionsCount}
                </span>
              </button>
            )}
          </div>

          {/* Right Controls depending on Sub-tab */}
          {subTab === "vault" ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRestored((v) => !v)}
                className={`h-8 px-3 rounded-[9px] text-[12px] font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                  showRestored
                    ? "bg-accent-soft text-accent font-semibold"
                    : "btn-tonal"
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Hiện mục đã khôi phục</span>
                {restoredRecords.length > 0 && (
                  <span className="font-mono-code text-[11px] tabular-nums opacity-80">
                    ({restoredRecords.length})
                  </span>
                )}
              </button>

              {activeSaveRestoredCount > 0 && !confirmClearRestored && (
                <button
                  type="button"
                  onClick={() => setConfirmClearRestored(true)}
                  className="btn-ghost h-8 px-3 rounded-[9px] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                  title={
                    hasActiveSave && showAllSaves
                      ? `Chỉ dọn ${activeSaveRestoredCount} mục đã khôi phục của Save hiện tại`
                      : undefined
                  }
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Dọn mục đã khôi phục</span>
                  <span className="font-mono-code text-[11px] tabular-nums opacity-80">
                    ({activeSaveRestoredCount})
                  </span>
                </button>
              )}

              {activeSaveRestoredCount > 0 && confirmClearRestored && (
                <div className="surface-elevated rounded-[9px] px-2.5 py-1 flex items-center gap-1.5">
                  <span className="text-[11.5px] font-semibold ink-primary tabular-nums">
                    Dọn {activeSaveRestoredCount} mục đã khôi phục
                    {hasActiveSave && showAllSaves ? " (Save hiện tại)" : ""}?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearRestored(false);
                      onClearRestored();
                    }}
                    className={`h-6 px-2.5 rounded-[7px] text-[11.5px] font-semibold cursor-pointer ${
                      dark
                        ? "bg-rose-500/25 text-rose-200 hover:bg-rose-500/35"
                        : "bg-rose-500/18 text-rose-700 hover:bg-rose-500/28"
                    }`}
                  >
                    Xác nhận
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearRestored(false)}
                    className="btn-ghost h-6 px-2 rounded-[7px] text-[11.5px] cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {activeSaveActionLogCount > 0 && !confirmClearActionLog && (
                <button
                  type="button"
                  onClick={() => setConfirmClearActionLog(true)}
                  className="btn-tonal h-8 px-3 rounded-[9px] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                  title={
                    hasActiveSave && showAllSaves
                      ? `Chỉ xóa ${activeSaveActionLogCount} mục nhật ký của Save hiện tại`
                      : undefined
                  }
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa nhật ký</span>
                  <span className="font-mono-code text-[11px] tabular-nums opacity-80">
                    ({activeSaveActionLogCount})
                  </span>
                </button>
              )}

              {activeSaveActionLogCount > 0 && confirmClearActionLog && (
                <div className="surface-elevated rounded-[9px] px-2.5 py-1 flex items-center gap-1.5">
                  <span className="text-[11.5px] font-semibold ink-primary tabular-nums">
                    Xóa {activeSaveActionLogCount} mục nhật ký
                    {hasActiveSave && showAllSaves ? " (Save hiện tại)" : ""}?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearActionLog(false);
                      onClearActionLog();
                    }}
                    className={`h-6 px-2.5 rounded-[7px] text-[11.5px] font-semibold cursor-pointer ${
                      dark
                        ? "bg-rose-500/25 text-rose-200 hover:bg-rose-500/35"
                        : "bg-rose-500/18 text-rose-700 hover:bg-rose-500/28"
                    }`}
                  >
                    Xác nhận
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearActionLog(false)}
                    className="btn-ghost h-6 px-2 rounded-[7px] text-[11.5px] cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Category Filter Pills + Search */}
        {subTab === "vault" ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORY_FILTERS.map((f) => {
                const active = category === f.id;
                const count = categoryCounts[f.id];
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setCategory(f.id)}
                    className={`h-8 px-3 rounded-[9px] text-[12px] font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                      active
                        ? "bg-accent-soft text-accent font-semibold"
                        : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <span>{f.label}</span>
                    {count > 0 && (
                      <span className="font-mono-code text-[11px] tabular-nums opacity-75">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="surface-well flex items-center gap-2 h-9 px-3 rounded-[10px] w-full sm:w-72">
              <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên, UID, chỉ số, nhóm..."
                className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:opacity-60 min-w-0"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
                  aria-label="Xóa tìm kiếm"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12px] ink-secondary">
              Lịch sử các lệnh thực thi nhanh 1-Click trên Save hiện tại.
            </p>
            <div className="surface-well flex items-center gap-2 h-9 px-3 rounded-[10px] w-full sm:w-72">
              <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
              <input
                type="text"
                value={actionSearch}
                onChange={(e) => setActionSearch(e.target.value)}
                placeholder="Lọc nhật ký lệnh..."
                className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:opacity-60 min-w-0"
              />
              {actionSearch && (
                <button
                  type="button"
                  onClick={() => setActionSearch("")}
                  className="ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
                  aria-label="Xóa tìm kiếm"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {subTab === "vault" ? (
        scopedRecords.length === 0 ? (
          <div className="surface-card rounded-[18px] py-14 px-6 text-center">
            <div className="w-14 h-14 rounded-[16px] surface-elevated mx-auto flex items-center justify-center mb-4">
              <ShieldCheck className="w-7 h-7 text-accent" />
            </div>
            <h2 className="text-[16px] font-bold ink-primary">
              Kho Lưu Giá Trị Gốc đang trống
            </h2>
            <p className="text-[13px] ink-secondary mt-1.5 max-w-md mx-auto leading-relaxed">
              Mọi thay đổi bạn thực hiện trên Cầu thủ, CLB, Giải đấu hay HLV sẽ
              tự động lưu nguyên bản tại đây trước khi ghi vào RAM — giúp bạn
              khôi phục an toàn chỉ với 1 click.
            </p>
            {hasActiveSave && otherSaveRecordsCount > 0 && !showAllSaves && (
              <button
                type="button"
                onClick={() => setShowAllSaves(true)}
                className="btn-tonal h-8 px-3.5 rounded-[9px] text-[12px] mt-4 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Xem {otherSaveRecordsCount} bản ghi từ Save khác (chỉ xem)</span>
              </button>
            )}
          </div>
        ) : groupedEntities.length === 0 ? (
          <div className="surface-card rounded-[18px] py-12 px-6 text-center">
            <div className="w-12 h-12 rounded-[14px] surface-elevated mx-auto flex items-center justify-center mb-3.5">
              {!showRestored && activeRecords.length === 0 && restoredRecords.length > 0 ? (
                <CheckCircle2 className="w-6 h-6 text-accent" />
              ) : (
                <Search className="w-5 h-5 ink-muted" />
              )}
            </div>
            <h2 className="text-[15px] font-bold ink-primary">
              {!showRestored && activeRecords.length === 0 && restoredRecords.length > 0
                ? "Tất cả chỉ số đã được khôi phục nguyên bản"
                : "Không tìm thấy bản ghi phù hợp"}
            </h2>
            <p className="text-[12.5px] ink-secondary mt-1 max-w-md mx-auto">
              {!showRestored && activeRecords.length === 0 && restoredRecords.length > 0
                ? `Hiện có ${restoredRecords.length} bản ghi đã khôi phục trong lịch sử.`
                : "Thử đổi bộ lọc danh mục hoặc từ khóa tìm kiếm."}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              {!showRestored && restoredRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowRestored(true)}
                  className="btn-primary h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer"
                >
                  Hiện {restoredRecords.length} mục đã khôi phục
                </button>
              )}
              {(category !== "all" || search.trim() !== "") && (
                <button
                  type="button"
                  onClick={() => {
                    setCategory("all");
                    setSearch("");
                  }}
                  className="btn-tonal h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {groupedEntities.map((grp) => {
              const vis =
                CATEGORY_VISUALS[grp.entityCategory] ?? CATEGORY_VISUALS.other;
              const CatIcon = vis.icon;
              const isCollapsed = Boolean(collapsedGroups[grp.key]);
              const isForeignGroup = Boolean(
                hasActiveSave && grp.saveGuid !== saveGuid
              );
              const isGroupRestoring = grp.activeRecords.some((r) =>
                restoringIds.has(r.id)
              );

              return (
                <div
                  key={grp.key}
                  className="surface-card rounded-[16px] overflow-hidden"
                >
                  {/* Group Header */}
                  <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => toggleGroup(grp.key)}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
                    >
                      <span className="w-7 h-7 rounded-[8px] surface-well flex items-center justify-center ink-secondary shrink-0">
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[11.5px] font-semibold shrink-0 ${
                          dark ? vis.pillDark : vis.pillLight
                        }`}
                      >
                        <CatIcon className="w-3.5 h-3.5" />
                        <span>{vis.shortLabel}</span>
                      </span>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-bold ink-primary truncate">
                            {grp.entityName}
                          </span>
                          <span className="font-mono-code text-[11.5px] ink-muted tabular-nums">
                            UID #{grp.entityUid}
                          </span>
                          {isForeignGroup && (
                            <span
                              className={`px-2 py-0.5 rounded-full font-mono-code text-[10.5px] font-semibold tabular-nums shrink-0 ${foreignPill}`}
                            >
                              Save #{grp.saveGuid} · Chỉ xem
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 mt-0.5 text-[11.5px] ink-muted">
                          {grp.activeRecords.length > 0 ? (
                            <span className="text-accent font-semibold tabular-nums">
                              {grp.activeRecords.length} trường đang thay đổi
                            </span>
                          ) : (
                            <span
                              className={`font-semibold ${
                                dark ? "text-emerald-400" : "text-emerald-700"
                              }`}
                            >
                              Đã khôi phục toàn bộ
                            </span>
                          )}
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatRelativeTime(grp.lastEditedAt)}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={!connected || isForeignGroup}
                        title={
                          !connected
                            ? "Chưa kết nối FM27"
                            : isForeignGroup
                            ? "Đối tượng thuộc Save khác (chỉ xem)"
                            : undefined
                        }
                        onClick={() =>
                          onOpenEntity(
                            grp.entityRefKey,
                            grp.entityKind,
                            grp.entityName,
                            grp.entityUid
                          )
                        }
                        className="btn-tonal h-8 px-3 rounded-[9px] text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <ExternalLink className="w-3.5 h-3.5 ink-secondary" />
                        <span>Mở Trình sửa</span>
                      </button>

                      {grp.activeRecords.length > 0 && (
                        <button
                          type="button"
                          disabled={
                            !connected ||
                            isForeignGroup ||
                            isGroupRestoring ||
                            isRestoringGlobal
                          }
                          title={
                            !connected
                              ? "Chưa kết nối FM27"
                              : isForeignGroup
                              ? "Không thể khôi phục dữ liệu từ Save khác"
                              : undefined
                          }
                          onClick={() => {
                            if (!connected || isForeignGroup) return;
                            onRestoreRecords(grp.activeRecords);
                          }}
                          className="btn-primary h-8 px-3.5 rounded-[9px] text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {isGroupRestoring ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                          <span className="tabular-nums">
                            {hasSearchFilter
                              ? `Khôi phục ${grp.activeRecords.length} mục đang lọc`
                              : "Khôi phục cả đối tượng"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Field Rows */}
                  {!isCollapsed && (
                    <div className="pb-1">
                      {grp.records.map((r) => {
                        const isRestoring = restoringIds.has(r.id);
                        const isForeignRecord = Boolean(
                          hasActiveSave && r.saveGuid !== saveGuid
                        );
                        const breadcrumb =
                          cleanPathLabel(r.fieldPath) || r.fieldGroup || "";
                        const origLabel =
                          r.originalDisplay || r.originalValue || "—";
                        const currLabel =
                          r.currentDisplay || r.currentValue || "—";
                        const origSwatch = extractColorHexSwatch(
                          r.fieldKind,
                          origLabel,
                          r.originalValue
                        );
                        const currSwatch = extractColorHexSwatch(
                          r.fieldKind,
                          currLabel,
                          r.currentValue
                        );
                        const swatchShadow = dark
                          ? "inset 0 0 0 1px rgba(255,255,255,0.28)"
                          : "inset 0 0 0 1px rgba(15,23,42,0.24)";

                        return (
                          <div
                            key={r.id}
                            className="row-zebra row-interactive px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
                          >
                            {/* Field name & breadcrumb */}
                            <div className="min-w-0 md:w-[30%]">
                              <div className="text-[13px] font-semibold ink-primary truncate">
                                {r.fieldName}
                              </div>
                              {breadcrumb && (
                                <div className="text-[11.5px] ink-muted truncate mt-0.5">
                                  {breadcrumb}
                                </div>
                              )}
                            </div>

                            {/* Value Diff */}
                            <div className="flex flex-wrap items-center gap-2 min-w-0 md:flex-1">
                              <span
                                className="surface-well inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] font-mono-code text-[12px] ink-secondary tabular-nums max-w-[180px]"
                                title={`Giá trị gốc: ${origLabel}`}
                              >
                                {origSwatch && (
                                  <span
                                    aria-hidden="true"
                                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                                    style={{
                                      backgroundColor: origSwatch,
                                      boxShadow: swatchShadow,
                                    }}
                                  />
                                )}
                                <span className="truncate">{origLabel}</span>
                              </span>
                              <ArrowRight className="w-3.5 h-3.5 ink-muted shrink-0" />
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] font-mono-code text-[12px] font-bold tabular-nums max-w-[180px] ${
                                  r.restored
                                    ? emeraldPill
                                    : "bg-accent-soft text-accent"
                                }`}
                                title={`Giá trị hiện tại: ${currLabel}`}
                              >
                                {currSwatch && (
                                  <span
                                    aria-hidden="true"
                                    className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                                    style={{
                                      backgroundColor: currSwatch,
                                      boxShadow: swatchShadow,
                                    }}
                                  />
                                )}
                                <span className="truncate">{currLabel}</span>
                              </span>
                            </div>

                            {/* Meta + Restore button */}
                            <div className="flex items-center justify-between md:justify-end gap-3 shrink-0">
                              <div className="flex items-center gap-2 text-[11.5px] ink-muted tabular-nums">
                                <span className="surface-well px-2 py-0.5 rounded-[6px] font-medium">
                                  Sửa {r.editCount}x
                                </span>
                                <span>{formatRelativeTime(r.lastEditedAt)}</span>
                              </div>

                              {r.restored ? (
                                <span
                                  className={`h-8 px-3 rounded-[9px] text-[12px] font-semibold inline-flex items-center gap-1.5 ${emeraldPill}`}
                                >
                                  Đã khôi phục ✓
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={
                                    !connected ||
                                    isForeignRecord ||
                                    isRestoring ||
                                    isRestoringGlobal
                                  }
                                  title={
                                    !connected
                                      ? "Chưa kết nối FM27"
                                      : isForeignRecord
                                      ? "Không thể khôi phục dữ liệu từ Save khác"
                                      : undefined
                                  }
                                  onClick={() => {
                                    if (!connected || isForeignRecord) return;
                                    onRestoreRecords([r]);
                                  }}
                                  className="btn-tonal h-8 px-3 rounded-[9px] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  {isRestoring ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                                  ) : (
                                    <RotateCcw className="w-3.5 h-3.5 text-accent" />
                                  )}
                                  <span>Khôi phục</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : /* Action Log Sub-Tab */
      filteredActionLog.length === 0 ? (
        <div className="surface-card rounded-[18px] py-14 px-6 text-center">
          <div className="w-14 h-14 rounded-[16px] surface-elevated mx-auto flex items-center justify-center mb-4">
            <Zap className="w-7 h-7 text-accent" />
          </div>
          <h2 className="text-[16px] font-bold ink-primary">
            {scopedActionLog.length === 0
              ? "Chưa có lệnh 1-Click nào được thực thi"
              : "Không có nhật ký nào khớp từ khóa"}
          </h2>
          <p className="text-[13px] ink-secondary mt-1.5 max-w-md mx-auto">
            {scopedActionLog.length === 0
              ? "Mọi lệnh nhanh như Hồi phục thể lực, Chữa chấn thương, Đẩy tinh thần sẽ được ghi nhận đầy đủ tại đây."
              : "Thử xóa bộ lọc tìm kiếm để xem toàn bộ lịch sử lệnh."}
          </p>
        </div>
      ) : (
        <div className="surface-card rounded-[16px] overflow-hidden py-1">
          {filteredActionLog.map((entry) => {
            const isForeignAction = Boolean(
              hasActiveSave && entry.saveGuid !== saveGuid
            );
            return (
              <div
                key={entry.id}
                className="row-zebra row-interactive px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-8 h-8 rounded-[10px] bg-accent-soft text-accent flex items-center justify-center shrink-0">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-semibold ink-primary">
                        {entry.label}
                      </span>
                      <span className="surface-well px-2 py-0.5 rounded-[6px] font-mono-code text-[11px] ink-muted">
                        {entry.action}
                      </span>
                      {isForeignAction && (
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono-code text-[10.5px] font-semibold tabular-nums ${foreignPill}`}
                        >
                          Save #{entry.saveGuid}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[12px] ink-secondary mt-0.5">
                      <span className="font-medium ink-primary">
                        {entry.entityName}
                      </span>
                      {entry.entityUid !== undefined && (
                        <span className="font-mono-code text-[11px] ink-muted tabular-nums">
                          UID #{entry.entityUid}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[12px] ink-muted tabular-nums shrink-0 pl-11 sm:pl-0">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{formatRelativeTime(entry.timestamp)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
