import React, { useEffect, useMemo, useState } from "react";
import {
  ArchiveRestore,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Flag,
  HeartPulse,
  History,
  Layers,
  Loader2,
  PauseCircle,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Timer,
  Trash2,
  Trophy,
  User,
  UserCog,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { desktopApi } from "../api";
import type {
  ActionLogEntry,
  EntityKind,
  FreezeRule,
  ToastMsg,
  VaultEntityCategory,
  VaultRecord,
} from "../types";
import type { GameImageKind } from "../utils/gameImages";
import {
  canAllowIncreaseOnlyRule,
  getAllowIncreaseDisallowReason,
  isNumericFreezeRule,
  type SmartFreezePresetId,
} from "../utils/freezeRules";
import { cleanPathLabel, formatRelativeTime, matchesQuery } from "../utils/text";
import { ConfirmDialog } from "./ConfirmDialog";
import { GameAvatar } from "./GameAvatar";

/**
 * Kho gốc & Đóng băng — one screen per entity.
 *
 * Each stat row merges two independent stores that share the same field
 * identity (`saveGuid + category + uid + fieldPath + fieldName`):
 *  - the Vault record (original value, restorable once), and
 *  - the Freeze rule (value kept by Auto-Keep on every cycle).
 */
export interface PreservationViewProps {
  records: VaultRecord[];
  actionLog: ActionLogEntry[];
  rules: FreezeRule[];
  connected: boolean;
  saveGuid?: number;
  saveLabel?: string;
  restoringIds: Set<string>;
  restoreProgress: {
    active: boolean;
    current: number;
    total: number;
    label: string;
  } | null;
  onRestoreRecords: (records: VaultRecord[]) => Promise<void>;
  onClearRestored: () => void;
  onClearActionLog: () => void;
  onToast: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
  autoEnabled: boolean;
  autoPauseReason?: string | null;
  intervalSec: number;
  enforcing: boolean;
  enforceProgress: { current: number; total: number; label: string } | null;
  onToggleAuto: (enabled: boolean) => void;
  onChangeInterval: (sec: number) => void;
  onToggleRule: (id: string) => void | Promise<void>;
  onToggleAllowIncrease?: (ruleId: string) => void;
  onDeleteRule: (id: string) => void;
  onEnforceNow: () => Promise<void>;
  onApplySmartPreset?: (presetId: SmartFreezePresetId) => Promise<void>;
  squadCount?: number;
  veteranCount?: number;
  clubName?: string;
  onOpenEntity: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
  dark: boolean;
}

type PreservationTab = "player" | "staff" | "club" | "world" | "all" | "actions";
type ViewFilter = "all" | "changed" | "frozen" | "paused";

interface MergedRow {
  key: string;
  fieldName: string;
  fieldPath: string;
  fieldGroup: string;
  record?: VaultRecord;
  rule?: FreezeRule;
  stamp: string;
}

interface MergedGroup {
  key: string;
  saveGuid: number;
  entityCategory: VaultEntityCategory;
  entityKind: EntityKind;
  entityUid: number;
  entityRefKey: string;
  entityName: string;
  latest: string;
  rows: MergedRow[];
  activeRecords: VaultRecord[];
  rules: FreezeRule[];
  enabledRuleCount: number;
}

interface BatchRestoreGroup {
  key: string;
  batchLabel: string;
  saveGuid: number;
  records: VaultRecord[];
  entityCount: number;
  lastEditedAt: string;
}

const INTERVAL_OPTIONS = [30, 60, 120, 300] as const;

const CATEGORY_META: Record<
  VaultEntityCategory,
  {
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
    pillDark: string;
    pillLight: string;
    barClass: string;
  }
> = {
  player: {
    label: "Cầu thủ",
    shortLabel: "Cầu thủ",
    icon: User,
    pillDark: "bg-sky-500/14 text-sky-400",
    pillLight: "bg-sky-600/12 text-sky-700",
    barClass: "bg-sky-400",
  },
  club: {
    label: "Câu lạc bộ",
    shortLabel: "CLB",
    icon: Building2,
    pillDark: "bg-amber-500/14 text-amber-400",
    pillLight: "bg-amber-600/12 text-amber-700",
    barClass: "bg-amber-400",
  },
  competition: {
    label: "Giải đấu",
    shortLabel: "Giải đấu",
    icon: Trophy,
    pillDark: "bg-violet-500/14 text-violet-400",
    pillLight: "bg-violet-600/12 text-violet-700",
    barClass: "bg-violet-400",
  },
  staff: {
    label: "HLV / Nhân sự",
    shortLabel: "HLV",
    icon: UserCog,
    pillDark: "bg-emerald-500/14 text-emerald-400",
    pillLight: "bg-emerald-600/12 text-emerald-700",
    barClass: "bg-emerald-400",
  },
  nation: {
    label: "Quốc gia",
    shortLabel: "Quốc gia",
    icon: Flag,
    pillDark: "bg-rose-500/14 text-rose-400",
    pillLight: "bg-rose-600/12 text-rose-700",
    barClass: "bg-rose-400",
  },
  other: {
    label: "Khác",
    shortLabel: "Khác",
    icon: ShieldCheck,
    pillDark: "bg-slate-500/16 text-slate-300",
    pillLight: "bg-slate-600/12 text-slate-700",
    barClass: "bg-slate-400",
  },
};

function matchesPreservationTab(
  category: VaultEntityCategory,
  tab: PreservationTab
): boolean {
  if (tab === "all" || tab === "actions") return true;
  if (tab === "world") {
    return (
      category === "competition" ||
      category === "nation" ||
      category === "other"
    );
  }
  return category === tab;
}

const TAB_EMPTY_HINT: Record<Exclude<PreservationTab, "actions">, string> = {
  player:
    "Chưa có Cầu thủ nào trong kho. Khi bạn sửa chỉ số hoặc đóng băng cầu thủ, bản gốc sẽ tự lưu ở tab này.",
  staff:
    "Chưa có HLV / Nhân sự nào trong kho. Khi bạn sửa huấn luyện viên, tuyển trạch viên hay hồ sơ HLV của bạn, bản gốc sẽ lưu tại đây.",
  club:
    "Chưa có Câu lạc bộ nào trong kho. Khi bạn chỉnh ngân sách, danh tiếng hay cơ sở vật chất CLB, bản gốc sẽ tự lưu vào tab này.",
  world:
    "Chưa có Giải đấu hoặc Quốc gia nào trong kho.",
  all:
    "Chưa có bản gốc hay quy tắc đóng băng nào trong Save hiện tại.",
};

function entityKeyOf(x: {
  saveGuid: number;
  entityCategory: VaultEntityCategory;
  entityUid: number;
}): string {
  return `${x.saveGuid}::${x.entityCategory}::${x.entityUid}`;
}

function fieldKeyOf(x: { fieldPath: string; fieldName: string }): string {
  return `${x.fieldPath}::${x.fieldName}`;
}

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
  category?: VaultEntityCategory | string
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
    default:
      if (category === "club") return "club";
      if (category === "competition") return "competition";
      if (category === "nation") return "nation";
      return "person";
  }
}

function resolveActionLogImageKind(entry: ActionLogEntry): GameImageKind | null {
  const name = (entry.entityName || "").trim();
  if (!name) return null;
  const target = (entry.target || "").toLowerCase();
  if (target === "game" || target === "global") return null;
  if (target === "club" || target === "team") return "club";
  if (target === "competition") return "competition";
  if (target === "nation" || target === "national_team") return "nation";
  if (
    target === "manager" ||
    target === "person" ||
    (typeof entry.entityUid === "number" && entry.entityUid > 0)
  ) {
    return "person";
  }
  return null;
}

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

const Swatch: React.FC<{ color: string | null; dark: boolean }> = ({
  color,
  dark,
}) =>
  color ? (
    <span
      aria-hidden="true"
      className="w-2.5 h-2.5 rounded-[3px] shrink-0"
      style={{
        backgroundColor: color,
        boxShadow: dark
          ? "inset 0 0 0 1px rgba(255,255,255,0.28)"
          : "inset 0 0 0 1px rgba(15,23,42,0.24)",
      }}
    />
  ) : null;

const Switch: React.FC<{
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: () => void;
}> = ({ checked, disabled, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    title={label}
    disabled={disabled}
    onClick={onChange}
    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
      checked ? "bg-accent" : "surface-well"
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
        checked ? "translate-x-[18px]" : "translate-x-[3px]"
      }`}
    />
  </button>
);

export const PreservationView: React.FC<PreservationViewProps> = ({
  records,
  actionLog,
  rules,
  connected,
  saveGuid,
  saveLabel,
  restoringIds,
  restoreProgress,
  onRestoreRecords,
  onClearRestored,
  onClearActionLog,
  onToast,
  autoEnabled,
  autoPauseReason,
  intervalSec,
  enforcing,
  enforceProgress,
  onToggleAuto,
  onChangeInterval,
  onToggleRule,
  onToggleAllowIncrease,
  onDeleteRule,
  onEnforceNow,
  onApplySmartPreset,
  squadCount = 0,
  veteranCount = 0,
  clubName,
  onOpenEntity,
  dark,
}) => {
  const [activeTab, setActiveTab] = useState<PreservationTab>("player");
  const [userPickedTab, setUserPickedTab] = useState(false);
  const [view, setView] = useState<ViewFilter>("all");
  const [search, setSearch] = useState("");
  const [actionSearch, setActionSearch] = useState("");
  const [showRestored, setShowRestored] = useState(false);
  const [showAllSaves, setShowAllSaves] = useState(false);
  // Entity groups and side sections start collapsed.
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [batchSectionOpen, setBatchSectionOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [applyingPreset, setApplyingPreset] = useState<SmartFreezePresetId | null>(
    null
  );
  const [confirm, setConfirm] = useState<
    "restoreAll" | "restoreTab" | "clearRestored" | "clearLog" | null
  >(null);

  const hasActiveSave = Boolean(saveGuid);
  const inScope = useMemo(
    () =>
      <T extends { saveGuid: number }>(x: T) =>
        !hasActiveSave || showAllSaves || x.saveGuid === saveGuid,
    [hasActiveSave, showAllSaves, saveGuid]
  );
  const isForeign = (guid: number) => Boolean(hasActiveSave && guid !== saveGuid);

  useEffect(() => {
    setShowAllSaves(false);
    setUserPickedTab(false);
  }, [saveGuid]);

  const otherSaveCount = useMemo(() => {
    if (!hasActiveSave) return 0;
    return (
      records.filter((r) => r.saveGuid !== saveGuid).length +
      rules.filter((r) => r.saveGuid !== saveGuid).length +
      actionLog.filter((a) => a.saveGuid !== saveGuid).length
    );
  }, [records, rules, actionLog, hasActiveSave, saveGuid]);

  const scopedRecords = useMemo(() => records.filter(inScope), [records, inScope]);
  const scopedRules = useMemo(() => rules.filter(inScope), [rules, inScope]);
  const scopedActionLog = useMemo(() => actionLog.filter(inScope), [actionLog, inScope]);

  const activeRecords = useMemo(
    () => scopedRecords.filter((r) => !r.restored),
    [scopedRecords]
  );
  const restoredRecords = useMemo(
    () => scopedRecords.filter((r) => r.restored),
    [scopedRecords]
  );
  // Restoring is only allowed for the save currently loaded in FM27.
  const restorableActiveRecords = useMemo(
    () =>
      activeRecords.filter((r) => !hasActiveSave || r.saveGuid === saveGuid),
    [activeRecords, hasActiveSave, saveGuid]
  );
  const activeSaveRestoredCount = useMemo(
    () =>
      records.filter(
        (r) =>
          r.restored &&
          (!hasActiveSave || r.saveGuid === saveGuid || r.saveGuid === 0)
      ).length,
    [records, hasActiveSave, saveGuid]
  );
  const activeSaveActionLogCount = useMemo(
    () =>
      actionLog.filter(
        (a) => !hasActiveSave || a.saveGuid === saveGuid || a.saveGuid === 0
      ).length,
    [actionLog, hasActiveSave, saveGuid]
  );

  // Freeze counters only ever count the loaded save: Auto-Keep never touches others.
  const currentRules = useMemo(
    () => (hasActiveSave ? rules.filter((r) => r.saveGuid === saveGuid) : rules),
    [rules, hasActiveSave, saveGuid]
  );
  const enabledRulesCount = currentRules.filter((r) => r.enabled).length;
  const pausedRulesCount = currentRules.length - enabledRulesCount;
  const floorRulesCount = currentRules.filter(
    (r) => Boolean(r.allowIncreaseOnly) && canAllowIncreaseOnlyRule(r)
  ).length;

  // Enabled freeze rules indexed by entity + field, used to pause a freeze
  // before restoring the same field (otherwise Auto-Keep re-applies it).
  const enabledRuleByField = useMemo(() => {
    const map = new Map<string, FreezeRule>();
    for (const r of rules) {
      if (r.enabled) map.set(`${entityKeyOf(r)}::${fieldKeyOf(r)}`, r);
    }
    return map;
  }, [rules]);

  const restoreRecords = async (recs: VaultRecord[]) => {
    const target = recs.filter((r) => !r.restored && !isForeign(r.saveGuid));
    if (!connected || target.length === 0) return;
    const toPause: FreezeRule[] = [];
    for (const r of target) {
      const rule = enabledRuleByField.get(`${entityKeyOf(r)}::${fieldKeyOf(r)}`);
      if (rule) toPause.push(rule);
    }
    for (const rule of toPause) {
      await onToggleRule(rule.id);
    }
    if (toPause.length > 0) {
      onToast(
        `Đã tạm dừng ${toPause.length} quy tắc đóng băng`,
        "Các chỉ số này vừa được khôi phục gốc, nên Auto-Keep sẽ không ghi đè lại nữa.",
        "info"
      );
    }
    await onRestoreRecords(target);
  };

  const batchRestoreGroups = useMemo<BatchRestoreGroup[]>(() => {
    const map = new Map<
      string,
      BatchRestoreGroup & { entityKeys: Set<string> }
    >();
    for (const r of activeRecords) {
      const batchId = typeof r.batchId === "string" ? r.batchId.trim() : "";
      if (!batchId) continue;
      const label = typeof r.batchLabel === "string" ? r.batchLabel.trim() : "";
      const key = `${r.saveGuid}::${batchId}`;
      let grp = map.get(key);
      if (!grp) {
        grp = {
          key,
          batchLabel: label || "Đợt chỉnh sửa",
          saveGuid: r.saveGuid,
          records: [],
          entityCount: 0,
          entityKeys: new Set<string>(),
          lastEditedAt: r.lastEditedAt,
        };
        map.set(key, grp);
      } else {
        if (grp.batchLabel === "Đợt chỉnh sửa" && label) grp.batchLabel = label;
        if (r.lastEditedAt > grp.lastEditedAt) grp.lastEditedAt = r.lastEditedAt;
      }
      grp.records.push(r);
      grp.entityKeys.add(entityKeyOf(r));
    }
    return Array.from(map.values())
      .sort((a, b) => b.lastEditedAt.localeCompare(a.lastEditedAt))
      .slice(0, 5)
      .map(({ entityKeys, ...grp }) => ({ ...grp, entityCount: entityKeys.size }));
  }, [activeRecords]);

  // Build one merged list: entity → field rows carrying record and/or rule.
  const allGroups = useMemo<MergedGroup[]>(() => {
    const groups = new Map<string, MergedGroup>();
    const rowsByGroup = new Map<string, Map<string, MergedRow>>();

    const ensure = (src: VaultRecord | FreezeRule, stamp: string) => {
      const key = entityKeyOf(src);
      let grp = groups.get(key);
      if (!grp) {
        grp = {
          key,
          saveGuid: src.saveGuid,
          entityCategory: src.entityCategory,
          entityKind: src.entityKind,
          entityUid: src.entityUid,
          entityRefKey: src.entityRefKey,
          entityName: src.entityName,
          latest: stamp,
          rows: [],
          activeRecords: [],
          rules: [],
          enabledRuleCount: 0,
        };
        groups.set(key, grp);
        rowsByGroup.set(key, new Map());
      }
      if (stamp > grp.latest) {
        grp.latest = stamp;
        if (src.entityName) grp.entityName = src.entityName;
        if (src.entityRefKey) grp.entityRefKey = src.entityRefKey;
      } else if (!grp.entityRefKey && src.entityRefKey) {
        grp.entityRefKey = src.entityRefKey;
      }
      return { grp, rows: rowsByGroup.get(key)! };
    };

    const rowFor = (
      rows: Map<string, MergedRow>,
      src: VaultRecord | FreezeRule,
      stamp: string
    ) => {
      const fk = fieldKeyOf(src);
      let row = rows.get(fk);
      if (!row) {
        row = {
          key: fk,
          fieldName: src.fieldName,
          fieldPath: src.fieldPath,
          fieldGroup: "fieldGroup" in src ? src.fieldGroup : "",
          stamp,
        };
        rows.set(fk, row);
      }
      if (stamp > row.stamp) row.stamp = stamp;
      return row;
    };

    for (const r of scopedRecords) {
      const { rows } = ensure(r, r.lastEditedAt);
      const row = rowFor(rows, r, r.lastEditedAt);
      row.record = r;
      if (!row.fieldGroup) row.fieldGroup = r.fieldGroup;
    }
    for (const rule of scopedRules) {
      const stamp = rule.lastEnforcedAt ?? rule.createdAt;
      const { rows } = ensure(rule, stamp);
      rowFor(rows, rule, stamp).rule = rule;
    }

    for (const [key, grp] of groups) {
      grp.rows = Array.from(rowsByGroup.get(key)!.values());
      for (const row of grp.rows) {
        if (row.record && !row.record.restored) grp.activeRecords.push(row.record);
        if (row.rule) {
          grp.rules.push(row.rule);
          if (row.rule.enabled) grp.enabledRuleCount += 1;
        }
      }
    }
    return Array.from(groups.values());
  }, [scopedRecords, scopedRules]);

  const tabCounts = useMemo(() => {
    const counts = {
      player: 0,
      staff: 0,
      club: 0,
      world: 0,
      all: allGroups.length,
    };
    for (const g of allGroups) {
      if (g.entityCategory === "player") counts.player += 1;
      else if (g.entityCategory === "staff") counts.staff += 1;
      else if (g.entityCategory === "club") counts.club += 1;
      else counts.world += 1;
    }
    return counts;
  }, [allGroups]);

  // Auto-select the first populated entity tab on initial load or save switch so users
  // never land on an empty tab while another category (e.g. Clubs or Staff) has data.
  useEffect(() => {
    if (userPickedTab) return;
    if (allGroups.length === 0) return;
    if (tabCounts.player > 0) setActiveTab("player");
    else if (tabCounts.staff > 0) setActiveTab("staff");
    else if (tabCounts.club > 0) setActiveTab("club");
    else if (tabCounts.world > 0) setActiveTab("world");
    else setActiveTab("all");
  }, [allGroups.length, tabCounts.player, tabCounts.staff, tabCounts.club, tabCounts.world, userPickedTab]);

  const selectTab = (next: PreservationTab) => {
    setUserPickedTab(true);
    setActiveTab(next);
  };

  const tabStats = useMemo(() => {
    let entityCount = 0;
    let changedCount = 0;
    let frozenEnabled = 0;
    let frozenTotal = 0;
    const restorable: VaultRecord[] = [];
    for (const grp of allGroups) {
      if (!matchesPreservationTab(grp.entityCategory, activeTab)) continue;
      entityCount += 1;
      changedCount += grp.activeRecords.length;
      frozenEnabled += grp.enabledRuleCount;
      frozenTotal += grp.rules.length;
      for (const r of grp.activeRecords) {
        if (!hasActiveSave || r.saveGuid === saveGuid) restorable.push(r);
      }
    }
    return { entityCount, changedCount, frozenEnabled, frozenTotal, restorable };
  }, [allGroups, activeTab, hasActiveSave, saveGuid]);

  const visibleGroups = useMemo<MergedGroup[]>(() => {
    const q = search.trim();
    const list: MergedGroup[] = [];
    for (const grp of allGroups) {
      if (!matchesPreservationTab(grp.entityCategory, activeTab)) continue;
      const rows = grp.rows.filter((row) => {
        const rec = row.record && (showRestored || !row.record.restored);
        if (!rec && !row.rule) return false;
        if (view === "changed" && !(row.record && !row.record.restored)) return false;
        if (view === "frozen" && !row.rule?.enabled) return false;
        if (view === "paused" && !(row.rule && !row.rule.enabled)) return false;
        if (q) {
          const r = row.record;
          const hay = `${grp.entityName} ${grp.entityUid} ${row.fieldName} ${row.fieldPath} ${cleanPathLabel(row.fieldPath)} ${r?.originalDisplay ?? ""} ${r?.currentDisplay ?? ""} ${row.rule?.displayValue ?? ""}`;
          if (!matchesQuery(hay, q)) return false;
        }
        return true;
      });
      if (rows.length === 0) continue;
      rows.sort((a, b) => {
        const rankA = (a.rule?.enabled ? 0 : 2) + (a.record && !a.record.restored ? 0 : 1);
        const rankB = (b.rule?.enabled ? 0 : 2) + (b.record && !b.record.restored ? 0 : 1);
        if (rankA !== rankB) return rankA - rankB;
        return b.stamp.localeCompare(a.stamp);
      });
      list.push({ ...grp, rows });
    }
    list.sort((a, b) => b.latest.localeCompare(a.latest));
    return list;
  }, [allGroups, activeTab, view, search, showRestored]);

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

  const allVisibleExpanded = useMemo(
    () =>
      visibleGroups.length > 0 &&
      visibleGroups.every((g) => Boolean(expandedGroups[g.key])),
    [visibleGroups, expandedGroups]
  );

  const toggleExpandAllVisible = () => {
    setExpandedGroups((prev) => {
      const next = { ...prev };
      const target = !allVisibleExpanded;
      for (const g of visibleGroups) {
        next[g.key] = target;
      }
      return next;
    });
  };

  const handleExportJson = async () => {
    try {
      const guidTag = showAllSaves || !hasActiveSave ? "all" : String(saveGuid);
      const filename = `fm27-vault-${guidTag}.json`;
      const payload = {
        app: "FM27 Studio",
        exportedAt: new Date().toISOString(),
        saveGuid: showAllSaves || !hasActiveSave ? null : saveGuid ?? null,
        summary: {
          totalRecords: scopedRecords.length,
          activeModified: activeRecords.length,
          restored: restoredRecords.length,
          freezeRules: scopedRules.length,
          actionLogCount: scopedActionLog.length,
        },
        records: scopedRecords,
        freezeRules: scopedRules,
        actionLog: scopedActionLog,
      };
      const res = await desktopApi.exportJsonFile(
        filename,
        JSON.stringify(payload, null, 2)
      );
      onToast(
        "Đã xuất file sao lưu",
        res.method === "native" && res.path
          ? `Đã lưu tại: ${res.path}`
          : `${filename} · ${scopedRecords.length} bản gốc · ${scopedRules.length} quy tắc đóng băng`,
        "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Không thể tạo file JSON";
      onToast("Xuất sao lưu thất bại", msg, "error");
    }
  };

  const toggleGroupFreeze = async (grp: MergedGroup) => {
    if (enforcing || isForeign(grp.saveGuid) || grp.rules.length === 0) return;
    const pauseAll = grp.enabledRuleCount > 0;
    const targets = grp.rules.filter((r) => r.enabled === pauseAll);
    for (const r of targets) await onToggleRule(r.id);
    onToast(
      pauseAll
        ? `Đã tạm dừng ${targets.length} quy tắc đóng băng`
        : `Đã bật lại ${targets.length} quy tắc đóng băng`,
      grp.entityName,
      "info"
    );
  };

  const isRestoringGlobal = Boolean(restoreProgress?.active);
  const restorePct =
    restoreProgress && restoreProgress.total > 0
      ? Math.min(100, Math.round((restoreProgress.current / restoreProgress.total) * 100))
      : 0;
  const enforcePct =
    enforceProgress && enforceProgress.total > 0
      ? Math.min(100, Math.round((enforceProgress.current / enforceProgress.total) * 100))
      : 0;

  const emeraldPill = dark
    ? "bg-emerald-500/14 text-emerald-400"
    : "bg-emerald-600/12 text-emerald-700";
  const cyanPill = dark ? "bg-cyan-500/14 text-cyan-300" : "bg-cyan-600/12 text-cyan-700";
  const cyanText = dark ? "text-cyan-300" : "text-cyan-700";
  const foreignPill = dark
    ? "bg-amber-500/14 text-amber-300"
    : "bg-amber-600/12 text-amber-700";

  const isAutoLive = connected && autoEnabled && enabledRulesCount > 0;
  const pauseReason = autoPauseReason?.trim() || "";
  const isSafetyPaused = Boolean(autoEnabled && pauseReason);
  const hasFilter = search.trim() !== "" || view !== "all";
  const isEmpty = scopedRecords.length === 0 && scopedRules.length === 0;
  const isEntityTab = activeTab !== "actions";

  const activeTabTitle =
    activeTab === "player"
      ? "Cầu thủ"
      : activeTab === "staff"
      ? "HLV & Nhân sự"
      : activeTab === "club"
      ? "Câu lạc bộ"
      : activeTab === "world"
      ? "Giải đấu & QG"
      : activeTab === "all"
      ? "Tất cả đối tượng"
      : "Nhật ký 1-Click";

  const resetFilters = () => {
    setSearch("");
    setView("all");
  };

  const presets = [
    {
      id: "squad_fitness_100" as const,
      title: "Thể lực & Tinh thần 100%",
      desc: `Khóa Condition/Sharpness 100%, Fatigue -300, Morale 20 (${squadCount} cầu thủ)`,
      icon: HeartPulse,
      tint: dark ? "text-emerald-400" : "text-emerald-600",
    },
    {
      id: "veterans_no_decline" as const,
      title: "Chống tụt lão tướng (≥30t)",
      desc: `↑ Chỉ chặn giảm thể chất & CA (${veteranCount} cầu thủ ≥30 tuổi)`,
      icon: ShieldCheck,
      tint: dark ? "text-sky-400" : "text-sky-600",
    },
    {
      id: "squad_model_citizen" as const,
      title: "Khóa Model Citizen cả đội",
      desc: `↑ Chỉ chặn giảm Prof ≥18 & Det ≥17 (${squadCount} cầu thủ)`,
      icon: Sparkles,
      tint: dark ? "text-violet-400" : "text-violet-600",
    },
    {
      id: "club_finances_lock" as const,
      title: "Khóa Ngân sách CLB",
      desc: `Khóa Balance, Transfer & Wage Budget (${clubName || "CLB hiện tại"})`,
      icon: Wallet,
      tint: dark ? "text-amber-400" : "text-amber-600",
    },
  ];

  const renderRow = (grp: MergedGroup, row: MergedRow) => {
    const rec = row.record && (showRestored || !row.record.restored) ? row.record : undefined;
    const rule = row.rule;
    const foreign = isForeign(grp.saveGuid);
    const breadcrumb = cleanPathLabel(row.fieldPath) || row.fieldGroup || "";
    const kind = rec?.fieldKind ?? rule?.fieldKind ?? "";

    const origLabel = rec ? rec.originalDisplay || rec.originalValue || "—" : "";
    const currLabel = rec ? rec.currentDisplay || rec.currentValue || "—" : "";
    const lockedLabel = rule ? rule.displayValue || rule.targetValue || "—" : "";
    const isRestoring = rec ? restoringIds.has(rec.id) : false;

    let modeButton: React.ReactNode = null;
    if (rule && onToggleAllowIncrease && isNumericFreezeRule(rule)) {
      const reason = getAllowIncreaseDisallowReason(rule);
      const floor = Boolean(rule.allowIncreaseOnly) && reason === null;
      modeButton = (
        <button
          type="button"
          disabled={enforcing || reason !== null || foreign}
          aria-pressed={floor}
          title={
            reason ??
            (floor
              ? "Cho phép chỉ số tự tăng, chỉ ghi lại nếu bị tụt xuống dưới mốc. Bấm để chuyển sang Khóa cứng."
              : "Luôn giữ đúng giá trị mốc. Bấm để chuyển sang Chỉ chặn giảm (cho phép tăng).")
          }
          onClick={() => onToggleAllowIncrease(rule.id)}
          className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
            floor
              ? dark
                ? "bg-emerald-500/16 text-emerald-300 hover:bg-emerald-500/24"
                : "bg-emerald-600/12 text-emerald-700 hover:bg-emerald-600/20"
              : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
          }`}
        >
          {floor ? "↑ Chỉ chặn giảm" : "= Khóa cứng"}
        </button>
      );
    }

    return (
      <div
        key={row.key}
        className="row-zebra row-interactive px-3 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2"
      >
        {/* Field name */}
        <div className="min-w-0 lg:w-[26%]">
          <div className="text-[12.5px] font-semibold ink-primary truncate">
            {row.fieldName}
          </div>
          {breadcrumb && (
            <div className="text-[10.5px] ink-muted truncate">{breadcrumb}</div>
          )}
        </div>

        {/* Original → current, then the frozen value */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 lg:flex-1">
          {rec ? (
            <>
              <span
                className="surface-well inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-mono-code text-[11.5px] ink-secondary tabular-nums max-w-[150px]"
                title={`Giá trị gốc: ${origLabel}`}
              >
                <Swatch color={extractColorHexSwatch(kind, origLabel, rec.originalValue)} dark={dark} />
                <span className="truncate">{origLabel}</span>
              </span>
              <ArrowRight className="w-3 h-3 ink-muted shrink-0" />
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-mono-code text-[11.5px] font-bold tabular-nums max-w-[150px] ${
                  rec.restored ? emeraldPill : "bg-accent-soft text-accent"
                }`}
                title={`Giá trị hiện tại: ${currLabel}`}
              >
                <Swatch color={extractColorHexSwatch(kind, currLabel, rec.currentValue)} dark={dark} />
                <span className="truncate">{currLabel}</span>
              </span>
            </>
          ) : (
            <span className="text-[11px] ink-muted italic" title="Chỉ số này chưa có bản gốc trong kho">
              Chưa có bản gốc
            </span>
          )}

          {rule && (
            <>
              <span className="w-px h-4 bg-[var(--ink-muted)] opacity-30 mx-1 shrink-0" aria-hidden="true" />
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg font-mono-code text-[11.5px] font-bold tabular-nums max-w-[150px] ${
                  rule.enabled ? cyanPill : "surface-well ink-muted"
                }`}
                title={
                  rule.enabled
                    ? `Đang đóng băng ở ${lockedLabel}`
                    : `Đóng băng tạm dừng (mốc ${lockedLabel})`
                }
              >
                <Snowflake className="w-3 h-3 shrink-0" />
                <Swatch color={extractColorHexSwatch(kind, lockedLabel, rule.targetValue)} dark={dark} />
                <span className="truncate">{lockedLabel}</span>
              </span>
              {modeButton}
            </>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-[11px] ink-muted tabular-nums">
            {rec && (
              <span className="surface-well px-1.5 py-0.5 rounded-md font-medium">
                Sửa {rec.editCount}x
              </span>
            )}
            <span
              className="inline-flex items-center gap-1"
              title={
                rule
                  ? rule.lastEnforcedAt
                    ? "Lần Auto-Keep ghi lại gần nhất"
                    : "Auto-Keep chưa phải ghi lại lần nào"
                  : "Lần sửa gần nhất"
              }
            >
              <Clock className="w-3 h-3" />
              {rule && !rec
                ? rule.lastEnforcedAt
                  ? formatRelativeTime(rule.lastEnforcedAt)
                  : "Chưa áp dụng"
                : formatRelativeTime(row.stamp)}
            </span>
          </div>

          {rec &&
            (rec.restored ? (
              <span
                className={`h-7 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center ${emeraldPill}`}
              >
                Đã khôi phục ✓
              </span>
            ) : (
              <button
                type="button"
                disabled={!connected || foreign || isRestoring || isRestoringGlobal}
                title={
                  !connected
                    ? "Chưa kết nối FM27"
                    : foreign
                    ? "Không thể khôi phục dữ liệu từ Save khác"
                    : rule?.enabled
                    ? "Khôi phục giá trị gốc (sẽ tạm dừng đóng băng của chỉ số này)"
                    : "Khôi phục giá trị gốc"
                }
                onClick={() => void restoreRecords([rec])}
                className="btn-tonal h-7 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isRestoring ? (
                  <Loader2 className="w-3 h-3 animate-spin text-accent" />
                ) : (
                  <RotateCcw className="w-3 h-3 text-accent" />
                )}
                <span>Khôi phục</span>
              </button>
            ))}

          {rule && (
            <>
              <Switch
                checked={rule.enabled}
                disabled={enforcing || foreign}
                label={
                  rule.enabled
                    ? `Tạm dừng đóng băng ${rule.fieldName}`
                    : `Bật đóng băng ${rule.fieldName}`
                }
                onChange={() => void onToggleRule(rule.id)}
              />
              <button
                type="button"
                disabled={enforcing}
                onClick={() => onDeleteRule(rule.id)}
                title="Bỏ đóng băng (xóa quy tắc)"
                aria-label={`Bỏ đóng băng ${rule.fieldName}`}
                className={`btn-ghost w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  dark ? "hover:text-rose-400" : "hover:text-rose-600"
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const entityTabs: Array<{
    id: Exclude<PreservationTab, "actions">;
    label: string;
    count: number;
    icon: React.FC<{ className?: string }>;
    activeCls: string;
    badgeCls: string;
  }> = [
    {
      id: "player",
      label: "Cầu thủ",
      count: tabCounts.player,
      icon: User,
      activeCls: dark
        ? "bg-sky-500/18 text-sky-300 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.32)]"
        : "bg-sky-600/12 text-sky-700 shadow-[inset_0_0_0_1px_rgba(2,132,199,0.28)]",
      badgeCls: dark ? "bg-sky-400/20 text-sky-200" : "bg-sky-600/15 text-sky-800",
    },
    {
      id: "staff",
      label: "HLV & Nhân sự",
      count: tabCounts.staff,
      icon: UserCog,
      activeCls: dark
        ? "bg-emerald-500/18 text-emerald-300 shadow-[inset_0_0_0_1px_rgba(52,211,153,0.32)]"
        : "bg-emerald-600/12 text-emerald-700 shadow-[inset_0_0_0_1px_rgba(5,150,105,0.28)]",
      badgeCls: dark ? "bg-emerald-400/20 text-emerald-200" : "bg-emerald-600/15 text-emerald-800",
    },
    {
      id: "club",
      label: "Câu lạc bộ",
      count: tabCounts.club,
      icon: Building2,
      activeCls: dark
        ? "bg-amber-500/18 text-amber-300 shadow-[inset_0_0_0_1px_rgba(251,191,36,0.32)]"
        : "bg-amber-600/12 text-amber-700 shadow-[inset_0_0_0_1px_rgba(217,119,6,0.28)]",
      badgeCls: dark ? "bg-amber-400/20 text-amber-200" : "bg-amber-600/15 text-amber-800",
    },
    ...(tabCounts.world > 0 || activeTab === "world"
      ? [
          {
            id: "world" as const,
            label: "Giải đấu & QG",
            count: tabCounts.world,
            icon: Trophy,
            activeCls: dark
              ? "bg-violet-500/18 text-violet-300 shadow-[inset_0_0_0_1px_rgba(167,139,250,0.32)]"
              : "bg-violet-600/12 text-violet-700 shadow-[inset_0_0_0_1px_rgba(124,58,237,0.28)]",
            badgeCls: dark
              ? "bg-violet-400/20 text-violet-200"
              : "bg-violet-600/15 text-violet-800",
          },
        ]
      : []),
    {
      id: "all",
      label: "Tất cả",
      count: tabCounts.all,
      icon: Layers,
      activeCls: dark
        ? "bg-white/10 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.16)]"
        : "bg-slate-900/10 text-slate-900 shadow-[inset_0_0_0_1px_rgba(15,23,42,0.18)]",
      badgeCls: dark ? "bg-white/12 text-white/90" : "bg-slate-900/10 text-slate-800",
    },
  ];

  const viewFilterPills: Array<{ id: ViewFilter; label: string }> = [
    { id: "all", label: "Tất cả dòng" },
    { id: "changed", label: "Đang đổi" },
    { id: "frozen", label: "Đang đóng băng" },
    { id: "paused", label: "Tạm dừng" },
  ];

  return (
    <div className="space-y-3 min-w-0 animate-enter">
      {/* Hero Command Deck */}
      <div className="surface-hero rounded-2xl p-4 sm:p-5 space-y-4 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0 shadow-[inset_0_0_0_1px_rgba(34,197,94,0.22)]">
              <ArchiveRestore className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[17px] font-extrabold tracking-tight ink-primary leading-tight whitespace-nowrap">
                  Kho gốc &amp; Đóng băng
                </h1>
                {saveGuid !== undefined && (
                  <span
                    className="surface-well px-2.5 py-0.5 rounded-full font-mono-code text-[10.5px] font-semibold ink-secondary tabular-nums whitespace-nowrap"
                    title={`ID sự nghiệp ổn định #${saveGuid}, giữ nguyên qua mọi file autosave của cùng sự nghiệp`}
                  >
                    {saveLabel ? `Save · ${saveLabel}` : `Save #${saveGuid}`}
                  </span>
                )}
                {isSafetyPaused && (
                  <span
                    role="status"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-500/15 whitespace-nowrap ${
                      dark ? "text-amber-300" : "text-amber-700"
                    }`}
                    title="Auto-Keep tạm hoãn để an toàn cho dữ liệu FM27, sẽ tự chạy lại khi trận đấu hoặc tác vụ đang khóa kết thúc."
                  >
                    <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Tạm hoãn · {pauseReason}</span>
                  </span>
                )}
              </div>
              <p className="text-[12px] ink-secondary mt-0.5 max-w-2xl leading-relaxed">
                Quản lý bản gốc theo từng nhóm đối tượng để khôi phục 1-Click. Quy tắc đóng băng được Auto-Keep duy trì tự động theo chu kỳ.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportJson}
              className="btn-tonal h-8.5 px-3 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 ink-secondary" />
              <span>Xuất sao lưu JSON</span>
            </button>
            {activeRecords.length > 0 && (
              <button
                type="button"
                disabled={!connected || isRestoringGlobal || restorableActiveRecords.length === 0}
                title={!connected ? "Chưa kết nối FM27" : undefined}
                onClick={() => setConfirm("restoreAll")}
                className="btn-primary h-8.5 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isRestoringGlobal ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span className="tabular-nums">
                  Khôi phục tất cả ({restorableActiveRecords.length})
                </span>
              </button>
            )}
          </div>
        </div>

        {/* 4-Card Telemetry & Auto-Keep Deck */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
          {/* KPI 1: Modified Originals */}
          <button
            type="button"
            onClick={() => {
              if (!isEntityTab) selectTab("all");
              setView((v) => (v === "changed" ? "all" : "changed"));
            }}
            aria-pressed={isEntityTab && view === "changed"}
            className={`relative overflow-hidden rounded-xl p-3 text-left transition-all cursor-pointer ${
              isEntityTab && view === "changed"
                ? dark
                  ? "bg-emerald-500/14 shadow-[inset_0_0_0_1px_rgba(52,211,153,0.34)]"
                  : "bg-emerald-600/10 shadow-[inset_0_0_0_1px_rgba(5,150,105,0.3)]"
                : "surface-card hover:surface-elevated"
            }`}
          >
            <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-emerald-400" />
            <div className="pl-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                  Đang chỉnh sửa
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[22px] font-black font-mono-code tabular-nums text-accent leading-none">
                    {activeRecords.length}
                  </span>
                  <span className="text-[11px] font-semibold ink-secondary tabular-nums">
                    chỉ số gốc
                  </span>
                </div>
              </div>
              <span className="surface-well px-2 py-0.5 rounded-lg text-[10.5px] font-mono-code font-semibold ink-secondary tabular-nums shrink-0">
                {allGroups.length} hồ sơ
              </span>
            </div>
            <div className="pl-2 mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px] ink-muted">
              <span className="tabular-nums">{tabCounts.player} cầu thủ</span>
              <span>·</span>
              <span className="tabular-nums">{tabCounts.staff} HLV</span>
              <span>·</span>
              <span className="tabular-nums">{tabCounts.club} CLB</span>
            </div>
          </button>

          {/* KPI 2: Frozen Rules */}
          <button
            type="button"
            onClick={() => {
              if (!isEntityTab) selectTab("all");
              setView((v) => (v === "frozen" ? "all" : "frozen"));
            }}
            aria-pressed={isEntityTab && view === "frozen"}
            className={`relative overflow-hidden rounded-xl p-3 text-left transition-all cursor-pointer ${
              isEntityTab && view === "frozen"
                ? dark
                  ? "bg-cyan-500/14 shadow-[inset_0_0_0_1px_rgba(34,211,238,0.34)]"
                  : "bg-cyan-600/10 shadow-[inset_0_0_0_1px_rgba(8,145,178,0.3)]"
                : "surface-card hover:surface-elevated"
            }`}
          >
            <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-cyan-400" />
            <div className="pl-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                  Đang đóng băng
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className={`text-[22px] font-black font-mono-code tabular-nums leading-none ${cyanText}`}>
                    {enabledRulesCount}
                  </span>
                  <span className="text-[11px] font-semibold ink-secondary tabular-nums">
                    / {scopedRules.length} quy tắc
                  </span>
                </div>
              </div>
              <Snowflake className={`w-4 h-4 shrink-0 ${cyanText} opacity-80`} />
            </div>
            <div className="pl-2 mt-2 flex flex-wrap items-center gap-2 text-[10.5px]">
              <span className={`font-semibold tabular-nums ${dark ? "text-emerald-300" : "text-emerald-700"}`}>
                ↑ {floorRulesCount} chỉ chặn giảm
              </span>
              {pausedRulesCount > 0 && (
                <span className="ink-muted tabular-nums">· {pausedRulesCount} tạm dừng</span>
              )}
            </div>
          </button>

          {/* KPI 3: Auto-Keep Live Control Console */}
          <div className="relative overflow-hidden surface-card rounded-xl p-3 flex flex-col justify-between gap-2">
            <span
              className={`absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full ${
                isAutoLive && !isSafetyPaused
                  ? "bg-emerald-400"
                  : isSafetyPaused
                  ? "bg-amber-400"
                  : "bg-slate-400/60"
              }`}
            />
            <div className="pl-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Switch
                  checked={autoEnabled}
                  label="Bật hoặc tắt Auto-Keep"
                  onChange={() => onToggleAuto(!autoEnabled)}
                />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-bold ink-primary leading-tight truncate">
                    Auto-Keep
                  </div>
                  <div
                    className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                      !connected
                        ? dark
                          ? "text-amber-300"
                          : "text-amber-700"
                        : isAutoLive
                        ? "text-accent"
                        : "ink-muted"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isAutoLive && !isSafetyPaused
                          ? "bg-accent animate-pulse"
                          : "bg-current opacity-50"
                      }`}
                    />
                    {!connected
                      ? "Chờ FM27"
                      : isAutoLive
                      ? `Mỗi ${intervalSec}s`
                      : autoEnabled
                      ? "Chưa có mục băng"
                      : "Đang tắt"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={!connected || enforcing || enabledRulesCount === 0}
                title={!connected ? "Chờ kết nối FM27" : "Ghi lại toàn bộ chỉ số đang đóng băng ngay lập tức"}
                onClick={() => void onEnforceNow()}
                className="btn-primary h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
              >
                {enforcing ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Play className="w-2.5 h-2.5 fill-current" />
                )}
                <span>Áp dụng</span>
              </button>
            </div>
            <div className="pl-2 flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10.5px] ink-muted">
                <Timer className="w-3 h-3" />
                Chu kỳ
              </span>
              <div className="surface-well p-0.5 rounded-lg inline-flex items-center gap-0.5">
                {INTERVAL_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onChangeInterval(sec)}
                    className={`h-6 px-2 rounded-[5px] text-[10.5px] font-mono-code font-semibold tabular-nums transition-all cursor-pointer inline-flex items-center ${
                      intervalSec === sec
                        ? "bg-accent"
                        : "ink-secondary hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* KPI 4: Restored & Action Log Quick Deck */}
          <div className="relative overflow-hidden surface-card rounded-xl p-3 flex flex-col justify-between gap-2">
            <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-violet-400" />
            <div className="pl-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                  Đã khôi phục &amp; Nhật ký
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[22px] font-black font-mono-code tabular-nums ink-primary leading-none">
                    {restoredRecords.length}
                  </span>
                  <span className="text-[11px] font-semibold ink-secondary tabular-nums">
                    đã hoàn tác
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isEntityTab) selectTab("all");
                  setShowRestored((v) => !v);
                }}
                aria-pressed={showRestored}
                title="Hiện hoặc ẩn các chỉ số đã khôi phục trong danh sách"
                className={`h-6.5 px-2 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                  showRestored
                    ? "bg-accent-soft text-accent"
                    : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                <span>{showRestored ? "Đang hiện" : "Hiện"}</span>
              </button>
            </div>
            <div className="pl-2 flex flex-wrap items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() => selectTab("actions")}
                className="text-[10.5px] font-semibold text-accent hover:underline inline-flex items-center gap-1 cursor-pointer tabular-nums"
              >
                <History className="w-3 h-3" />
                <span>Nhật ký 1-Click ({scopedActionLog.length})</span>
              </button>
              {activeSaveRestoredCount > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirm("clearRestored")}
                  className={`text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer tabular-nums ${
                    dark
                      ? "text-rose-300/90 hover:text-rose-300"
                      : "text-rose-600 hover:text-rose-700"
                  }`}
                  title="Dọn các mục đã khôi phục khỏi kho. Không ảnh hưởng chỉ số đang đổi hay đóng băng."
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Dọn {activeSaveRestoredCount}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible Power Tools Strip: Smart Freeze Presets + Batch Restore Points */}
      {(onApplySmartPreset || batchRestoreGroups.length > 0) && (
        <div
          className={`grid gap-2.5 ${
            onApplySmartPreset && batchRestoreGroups.length > 0 && !presetsOpen && !batchSectionOpen
              ? "grid-cols-1 lg:grid-cols-2"
              : "grid-cols-1"
          }`}
        >
          {onApplySmartPreset && (
            <section className="surface-card rounded-xl px-3.5 py-2.5 space-y-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setPresetsOpen((o) => !o)}
                aria-expanded={presetsOpen}
                className="w-full flex items-center justify-between gap-2 min-w-0 text-left cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-6 h-6 rounded-lg surface-well flex items-center justify-center ink-secondary shrink-0">
                    {presetsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  </span>
                  <Zap className="w-3.5 h-3.5 text-accent shrink-0" />
                  <h2 className="text-[12.5px] font-bold ink-primary truncate">
                    Đóng băng nhanh theo mẫu
                  </h2>
                  <span className="surface-well px-1.5 py-0.5 rounded-md text-[10px] font-semibold ink-secondary shrink-0">
                    4 mẫu
                  </span>
                </div>
                <span className="text-[11px] ink-muted hidden sm:inline truncate">
                  Tạo nhanh quy tắc cho đội hình hiện tại
                </span>
              </button>
              {presetsOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {presets.map((preset) => {
                    const Icon = preset.icon;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={!connected || applyingPreset !== null || enforcing}
                        onClick={async () => {
                          setApplyingPreset(preset.id);
                          try {
                            await onApplySmartPreset(preset.id);
                          } finally {
                            setApplyingPreset(null);
                          }
                        }}
                        className="surface-well hover:surface-elevated rounded-xl p-2.5 text-left transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed space-y-1"
                      >
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold ink-primary">
                          {applyingPreset === preset.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                          ) : (
                            <Icon className={`w-3.5 h-3.5 shrink-0 ${preset.tint}`} />
                          )}
                          {preset.title}
                        </span>
                        <div className="text-[10.5px] ink-muted leading-snug">{preset.desc}</div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {batchRestoreGroups.length > 0 && (
            <section aria-label="Điểm khôi phục theo đợt" className="surface-card rounded-xl px-3.5 py-2.5 space-y-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setBatchSectionOpen((o) => !o)}
                aria-expanded={batchSectionOpen}
                className="w-full flex items-center justify-between gap-2 min-w-0 text-left cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-6 h-6 rounded-lg surface-well flex items-center justify-center ink-secondary shrink-0">
                    {batchSectionOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  </span>
                  <History className="w-3.5 h-3.5 text-accent shrink-0" />
                  <h2 className="text-[12.5px] font-bold ink-primary truncate">
                    Điểm khôi phục theo đợt
                  </h2>
                  <span className="surface-well px-1.5 py-0.5 rounded-md font-mono-code text-[10px] font-semibold ink-secondary tabular-nums shrink-0">
                    {batchRestoreGroups.length} đợt
                  </span>
                </div>
                <span className="text-[11px] ink-muted hidden sm:inline truncate">
                  Hoàn tác nguyên đợt sửa hàng loạt
                </span>
              </button>
              {batchSectionOpen && (
                <div className="space-y-1.5">
                  {batchRestoreGroups.map((batch) => {
                    const foreign = isForeign(batch.saveGuid);
                    const busy = batch.records.some((r) => restoringIds.has(r.id));
                    const disabled = !connected || restoringIds.size > 0 || isRestoringGlobal || foreign;
                    return (
                      <div key={batch.key} className="surface-well rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 flex-1">
                          <span className="text-[12px] font-semibold ink-primary truncate max-w-[320px]">{batch.batchLabel}</span>
                          <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent font-mono-code text-[10.5px] font-semibold tabular-nums whitespace-nowrap">
                            {batch.records.length} trường
                          </span>
                          <span className="surface-elevated px-1.5 py-0.5 rounded-md font-mono-code text-[10.5px] font-medium ink-secondary tabular-nums whitespace-nowrap">
                            {batch.entityCount} đối tượng
                          </span>
                          {foreign && (
                            <span className={`px-1.5 py-0.5 rounded-full font-mono-code text-[10px] font-semibold tabular-nums whitespace-nowrap ${foreignPill}`}>
                              Save #{batch.saveGuid} · Chỉ xem
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[11px] ink-muted tabular-nums whitespace-nowrap">
                            <Clock className="w-3 h-3 shrink-0" />
                            {formatRelativeTime(batch.lastEditedAt)}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={disabled}
                          title={foreign ? "Không thể khôi phục đợt sửa của Save khác" : undefined}
                          onClick={() => void restoreRecords(batch.records)}
                          className="btn-tonal h-7 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          {busy ? <Loader2 className="w-3 h-3 animate-spin text-accent" /> : <RotateCcw className="w-3 h-3 text-accent" />}
                          <span className="tabular-nums">Hoàn tác cả đợt ({batch.records.length})</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Progress bars */}
      {[
        restoreProgress?.active
          ? { key: "restore", label: restoreProgress.label || "Đang khôi phục giá trị gốc...", current: restoreProgress.current, total: restoreProgress.total, pct: restorePct }
          : null,
        enforceProgress
          ? { key: "enforce", label: enforceProgress.label || "Đang ghi lại chỉ số đóng băng...", current: enforceProgress.current, total: enforceProgress.total, pct: enforcePct }
          : null,
      ].map((p) =>
        p ? (
          <div key={p.key} className="surface-card rounded-xl px-4 py-3 space-y-2 animate-enter">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
                <span className="text-[12.5px] font-semibold ink-primary truncate">{p.label}</span>
              </div>
              <span className="text-[11.5px] font-mono-code font-bold text-accent tabular-nums shrink-0">
                {p.current}/{p.total} ({p.pct}%)
              </span>
            </div>
            <div className="surface-well h-1.5 rounded-full overflow-hidden">
              <div className="h-full bg-accent rounded-full transition-all duration-300" style={{ width: `${p.pct}%` }} />
            </div>
          </div>
        ) : null
      )}

      {/* Dedicated First-Class Entity Tab Bar */}
      <div className="surface-card rounded-2xl p-2 flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div role="tablist" aria-label="Phân loại đối tượng trong kho" className="flex flex-wrap items-center gap-1 min-w-0">
          {entityTabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => selectTab(t.id)}
                className={`h-9 px-3 rounded-xl text-[12px] font-bold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? t.activeCls
                    : dark
                    ? "ink-secondary hover:text-[var(--ink-primary)] hover:bg-white/[0.05]"
                    : "ink-secondary hover:text-[var(--ink-primary)] hover:bg-slate-900/[0.05]"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md font-mono-code text-[10.5px] font-bold tabular-nums leading-none ${
                    active ? t.badgeCls : "surface-well ink-muted"
                  }`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            role="tab"
            aria-selected={activeTab === "actions"}
            type="button"
            onClick={() => selectTab("actions")}
            className={`h-9 px-3 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === "actions"
                ? dark
                  ? "bg-violet-500/18 text-violet-300 shadow-[inset_0_0_0_1px_rgba(167,139,250,0.32)]"
                  : "bg-violet-600/12 text-violet-700 shadow-[inset_0_0_0_1px_rgba(124,58,237,0.28)]"
                : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span>Nhật ký 1-Click</span>
            <span className="px-1.5 py-0.5 rounded-md font-mono-code text-[10.5px] font-bold tabular-nums leading-none surface-elevated">
              {scopedActionLog.length}
            </span>
          </button>

          {hasActiveSave && otherSaveCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAllSaves((v) => !v)}
              className={`h-9 px-2.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                showAllSaves ? `${foreignPill}` : "btn-tonal"
              }`}
              title="Hiện thêm dữ liệu của các Save khác (chỉ xem)"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Tất cả Save</span>
              <span className="font-mono-code text-[10.5px] tabular-nums opacity-85">+{otherSaveCount}</span>
            </button>
          )}
        </div>
      </div>

      {/* Tab-Scoped Toolbar */}
      <div className="surface-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
        {isEntityTab ? (
          <>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="flex items-center gap-1.5 text-[11.5px] ink-secondary tabular-nums">
                <span className="font-bold ink-primary">{activeTabTitle}:</span>
                <span>{tabStats.entityCount} hồ sơ</span>
                <span className="opacity-45">·</span>
                <span className="text-accent font-semibold">{tabStats.changedCount} đang đổi</span>
                <span className="opacity-45">·</span>
                <span className={`${cyanText} font-semibold`}>
                  {tabStats.frozenEnabled}/{tabStats.frozenTotal} băng
                </span>
              </div>
              <div className="surface-well p-0.5 rounded-lg inline-flex items-center gap-0.5">
                {viewFilterPills.map((fp) => (
                  <button
                    key={fp.id}
                    type="button"
                    onClick={() => setView(fp.id)}
                    className={`h-6.5 px-2.5 rounded-[6px] text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                      view === fp.id
                        ? "bg-accent-soft text-accent"
                        : "ink-secondary hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {fp.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 flex-1 justify-end min-w-[200px]">
              <div className="surface-well flex items-center gap-1.5 h-8 px-2.5 rounded-lg flex-1 max-w-[260px] min-w-[160px]">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Tìm trong ${activeTabTitle.toLowerCase()} (tên, UID, chỉ số)...`}
                  className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:opacity-60 min-w-0"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
                    aria-label="Xóa tìm kiếm"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {visibleGroups.length > 1 && (
                <button
                  type="button"
                  onClick={toggleExpandAllVisible}
                  className="btn-tonal h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  {allVisibleExpanded ? (
                    <>
                      <ChevronDown className="w-3.5 h-3.5 ink-secondary" />
                      <span>Thu gọn hết</span>
                    </>
                  ) : (
                    <>
                      <ChevronRight className="w-3.5 h-3.5 ink-secondary" />
                      <span>Mở rộng hết</span>
                    </>
                  )}
                </button>
              )}

              {activeTab !== "all" && tabStats.restorable.length > 0 && (
                <button
                  type="button"
                  disabled={!connected || isRestoringGlobal}
                  onClick={() => setConfirm("restoreTab")}
                  className="btn-tonal h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed tabular-nums"
                  title={`Khôi phục toàn bộ bản gốc thuộc tab ${activeTabTitle}`}
                >
                  <RotateCcw className="w-3.5 h-3.5 text-accent" />
                  <span>Khôi phục tab ({tabStats.restorable.length})</span>
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="text-[12px] font-semibold ink-secondary tabular-nums">
              Hiển thị <span className="font-bold ink-primary">{filteredActionLog.length}</span> / {scopedActionLog.length} lệnh 1-Click gần đây
            </div>
            <div className="flex flex-wrap items-center gap-1.5 flex-1 justify-end min-w-[200px]">
              <div className="surface-well flex items-center gap-1.5 h-8 px-2.5 rounded-lg flex-1 max-w-[280px] min-w-[160px]">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  type="text"
                  value={actionSearch}
                  onChange={(e) => setActionSearch(e.target.value)}
                  placeholder="Lọc nhật ký lệnh, tên, UID..."
                  className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:opacity-60 min-w-0"
                />
                {actionSearch && (
                  <button
                    type="button"
                    onClick={() => setActionSearch("")}
                    className="ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
                    aria-label="Xóa tìm kiếm"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              {activeSaveActionLogCount > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirm("clearLog")}
                  className="btn-tonal h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap tabular-nums"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa nhật ký ({activeSaveActionLogCount})</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Main Content Area */}
      {isEntityTab ? (
        isEmpty ? (
          <div className="surface-card rounded-2xl py-10 px-6 text-center">
            <div className="w-12 h-12 rounded-2xl surface-elevated mx-auto flex items-center justify-center mb-3 shadow-[inset_0_0_0_1px_rgba(34,197,94,0.2)]">
              <ShieldCheck className="w-6 h-6 text-accent" />
            </div>
            <h2 className="text-[15.5px] font-bold ink-primary">
              Chưa có bản gốc hay chỉ số đóng băng nào
            </h2>
            <p className="text-[12.5px] ink-secondary mt-1.5 max-w-lg mx-auto leading-relaxed">
              Mỗi lần bạn sửa Cầu thủ, HLV, CLB hay Giải đấu, giá trị gốc sẽ tự động lưu theo từng tab ở đây để khôi phục.
              Bấm biểu tượng <Snowflake className={`inline w-3.5 h-3.5 ${cyanText}`} /> trong Trình sửa để đóng băng chỉ số.
            </p>
            {hasActiveSave && otherSaveCount > 0 && !showAllSaves && (
              <button
                type="button"
                onClick={() => setShowAllSaves(true)}
                className="btn-tonal h-8 px-3.5 rounded-xl text-[12px] font-semibold mt-4 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Xem {otherSaveCount} mục từ Save khác (chỉ xem)</span>
              </button>
            )}
          </div>
        ) : visibleGroups.length === 0 ? (
          <div className="surface-card rounded-2xl py-10 px-6 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-xl surface-elevated mx-auto flex items-center justify-center">
              <ArchiveRestore className="w-5 h-5 ink-muted" />
            </div>
            <p className="text-[14px] font-bold ink-primary">
              {tabStats.entityCount === 0
                ? `Chưa có dữ liệu trong tab ${activeTabTitle}`
                : !hasFilter && !showRestored && restoredRecords.length > 0
                ? `Mọi chỉ số trong ${activeTabTitle} đã được khôi phục về bản gốc`
                : `Không có mục nào trong ${activeTabTitle} khớp bộ lọc`}
            </p>
            <p className="text-[12px] ink-secondary max-w-md mx-auto leading-relaxed">
              {tabStats.entityCount === 0
                ? TAB_EMPTY_HINT[activeTab]
                : "Thử đổi trạng thái lọc, xóa từ khóa hoặc chuyển sang tab đối tượng khác."}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {tabStats.entityCount === 0 && activeTab !== "all" && allGroups.length > 0 && (
                <button
                  type="button"
                  onClick={() => selectTab("all")}
                  className="btn-primary h-8 px-3.5 rounded-xl text-[12px] font-semibold cursor-pointer"
                >
                  Xem tất cả ({allGroups.length} hồ sơ)
                </button>
              )}
              {!showRestored && restoredRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowRestored(true)}
                  className="btn-primary h-8 px-3.5 rounded-xl text-[12px] font-semibold cursor-pointer"
                >
                  Hiện {restoredRecords.length} mục đã khôi phục
                </button>
              )}
              {hasFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="btn-tonal h-8 px-3.5 rounded-xl text-[12px] font-semibold cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleGroups.map((grp) => {
              const meta = CATEGORY_META[grp.entityCategory] ?? CATEGORY_META.other;
              const CatIcon = meta.icon;
              const isOpen = Boolean(expandedGroups[grp.key]) || search.trim().length > 0;
              const foreign = isForeign(grp.saveGuid);
              const groupRestoring = grp.activeRecords.some((r) => restoringIds.has(r.id));
              const visibleActive = grp.rows
                .map((row) => row.record)
                .filter((r): r is VaultRecord => Boolean(r && !r.restored));
              const freezeRatio =
                grp.rules.length > 0
                  ? Math.round((grp.enabledRuleCount / grp.rules.length) * 100)
                  : 0;

              return (
                <div
                  key={grp.key}
                  className={`relative surface-card rounded-2xl overflow-hidden transition-all ${
                    isOpen
                      ? dark
                        ? "shadow-[0_10px_28px_-14px_rgba(0,0,0,0.65),inset_0_0_0_1px_rgba(255,255,255,0.08)]"
                        : "shadow-[0_10px_24px_-14px_rgba(15,23,42,0.16),inset_0_0_0_1px_rgba(15,23,42,0.08)]"
                      : "hover:surface-elevated"
                  }`}
                >
                  <span
                    className={`absolute left-0 top-0 bottom-0 w-1 ${meta.barClass} ${
                      isOpen ? "opacity-95" : "opacity-65"
                    }`}
                  />
                  <div className="pl-4 pr-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => setExpandedGroups((prev) => ({ ...prev, [grp.key]: !prev[grp.key] }))}
                      aria-expanded={isOpen}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span className="w-6.5 h-6.5 rounded-lg surface-well flex items-center justify-center ink-secondary shrink-0">
                        {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </span>
                      <div
                        className={`rounded-xl shrink-0 ${
                          grp.enabledRuleCount > 0
                            ? "ring-2 ring-cyan-400/55 ring-offset-1 ring-offset-transparent"
                            : ""
                        }`}
                      >
                        <GameAvatar
                          uid={extractUidFromRefKey(grp.entityRefKey, grp.entityUid)}
                          refKey={grp.entityRefKey}
                          name={grp.entityName}
                          kind={mapEntityKindToImageKind(grp.entityKind, grp.entityCategory)}
                          size="md"
                          dark={dark}
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-[14px] font-bold ink-primary truncate">
                            {grp.entityName}
                          </span>
                          {(activeTab === "all" || activeTab === "world") && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-semibold shrink-0 ${
                                dark ? meta.pillDark : meta.pillLight
                              }`}
                            >
                              <CatIcon className="w-3 h-3" />
                              {meta.shortLabel}
                            </span>
                          )}
                          <span className="font-mono-code text-[11px] ink-muted tabular-nums">
                            UID #{grp.entityUid}
                          </span>
                          {foreign && (
                            <span className={`px-2 py-0.5 rounded-full font-mono-code text-[10px] font-semibold tabular-nums shrink-0 ${foreignPill}`}>
                              Save #{grp.saveGuid} · Chỉ xem
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          {grp.activeRecords.length > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent-soft text-accent font-semibold tabular-nums">
                              {grp.activeRecords.length} đang đổi
                            </span>
                          )}
                          {grp.rules.length > 0 && (
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-semibold tabular-nums ${
                                grp.enabledRuleCount > 0 ? cyanPill : "surface-well ink-muted"
                              }`}
                            >
                              <Snowflake className="w-3 h-3 shrink-0" />
                              <span>
                                {grp.enabledRuleCount}/{grp.rules.length} đóng băng
                              </span>
                              <span className="w-8 h-1 rounded-full bg-current/20 overflow-hidden inline-block">
                                <span
                                  className="block h-full bg-current rounded-full"
                                  style={{ width: `${freezeRatio}%` }}
                                />
                              </span>
                            </span>
                          )}
                          {grp.activeRecords.length === 0 && grp.rules.length === 0 && (
                            <span className={`px-2 py-0.5 rounded-md font-semibold ${emeraldPill}`}>
                              Đã khôi phục
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 ink-muted tabular-nums">
                            <Clock className="w-3 h-3" />
                            {formatRelativeTime(grp.latest)}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={!connected || foreign}
                        title={!connected ? "Chưa kết nối FM27" : foreign ? "Đối tượng thuộc Save khác" : undefined}
                        onClick={() => onOpenEntity(grp.entityRefKey, grp.entityKind, grp.entityName, grp.entityUid)}
                        className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <ExternalLink className="w-3 h-3 ink-secondary" />
                        <span>Mở Trình sửa</span>
                      </button>
                      {grp.rules.length > 0 && (
                        <button
                          type="button"
                          disabled={enforcing || foreign}
                          onClick={() => void toggleGroupFreeze(grp)}
                          title={
                            grp.enabledRuleCount > 0
                              ? "Tạm dừng mọi đóng băng của đối tượng này"
                              : "Bật lại mọi đóng băng của đối tượng này"
                          }
                          className={`h-7.5 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            grp.enabledRuleCount > 0 ? cyanPill : "btn-tonal"
                          }`}
                        >
                          <Snowflake className="w-3 h-3" />
                          <span>{grp.enabledRuleCount > 0 ? "Tạm dừng băng" : "Bật lại băng"}</span>
                        </button>
                      )}
                      {visibleActive.length > 0 && (
                        <button
                          type="button"
                          disabled={!connected || foreign || groupRestoring || isRestoringGlobal}
                          title={!connected ? "Chưa kết nối FM27" : foreign ? "Không thể khôi phục dữ liệu từ Save khác" : undefined}
                          onClick={() => void restoreRecords(visibleActive)}
                          className="btn-primary h-7.5 px-2.5 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {groupRestoring ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                          <span className="tabular-nums">
                            {visibleActive.length < grp.activeRecords.length
                              ? `Khôi phục ${visibleActive.length} mục`
                              : "Khôi phục cả đối tượng"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <div
                      className={`py-1 ${
                        dark
                          ? "border-t border-white/[0.06] bg-black/[0.08]"
                          : "border-t border-slate-900/[0.06] bg-slate-900/[0.025]"
                      }`}
                    >
                      {grp.rows.map((row) => renderRow(grp, row))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : filteredActionLog.length === 0 ? (
        <div className="surface-card rounded-2xl py-10 px-6 text-center">
          <div className="w-12 h-12 rounded-2xl surface-elevated mx-auto flex items-center justify-center mb-3">
            <Zap className="w-5 h-5 text-accent" />
          </div>
          <h2 className="text-[15px] font-bold ink-primary">
            {scopedActionLog.length === 0 ? "Chưa có lệnh 1-Click nào được thực thi" : "Không có nhật ký nào khớp từ khóa"}
          </h2>
          <p className="text-[12.5px] ink-secondary mt-1.5 max-w-md mx-auto leading-relaxed">
            {scopedActionLog.length === 0
              ? "Các lệnh nhanh như Hồi phục thể lực, Chữa chấn thương, Đẩy tinh thần sẽ được ghi lại ở đây."
              : "Thử xóa từ khóa để xem toàn bộ lịch sử lệnh."}
          </p>
        </div>
      ) : (
        <div className="surface-card rounded-2xl overflow-hidden py-1">
          {filteredActionLog.map((entry) => {
            const imageKind = resolveActionLogImageKind(entry);
            return (
              <div
                key={entry.id}
                className="row-zebra row-interactive px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {imageKind ? (
                    <GameAvatar
                      uid={extractUidFromRefKey(undefined, entry.entityUid)}
                      name={entry.entityName}
                      kind={imageKind}
                      size="sm"
                      dark={dark}
                    />
                  ) : (
                    <div className="w-7.5 h-7.5 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
                      <Zap className="w-3.5 h-3.5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12.5px] font-bold ink-primary">{entry.label}</span>
                      <span className="surface-well px-1.5 py-0.5 rounded-md font-mono-code text-[10.5px] ink-muted">
                        {entry.action}
                      </span>
                      {isForeign(entry.saveGuid) && (
                        <span className={`px-1.5 py-0.5 rounded-full font-mono-code text-[10px] font-semibold tabular-nums ${foreignPill}`}>
                          Save #{entry.saveGuid}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] ink-secondary mt-0.5">
                      <span className="font-semibold ink-primary">{entry.entityName}</span>
                      {entry.entityUid !== undefined && (
                        <span className="font-mono-code text-[10.5px] ink-muted tabular-nums">UID #{entry.entityUid}</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[11px] ink-muted tabular-nums shrink-0 pl-10 sm:pl-0">
                  <Clock className="w-3 h-3" />
                  <span>{formatRelativeTime(entry.timestamp)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={confirm === "restoreAll"}
        title="Khôi phục tất cả về bản gốc?"
        message={`${restorableActiveRecords.length} chỉ số của Save hiện tại sẽ được ghi lại giá trị gốc vào FM27. Chỉ số nào đang đóng băng sẽ được tạm dừng đóng băng.`}
        confirmLabel="Khôi phục"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void restoreRecords(restorableActiveRecords);
        }}
      />
      <ConfirmDialog
        open={confirm === "restoreTab"}
        title={`Khôi phục toàn bộ tab ${activeTabTitle}?`}
        message={`${tabStats.restorable.length} chỉ số thuộc nhóm ${activeTabTitle} của Save hiện tại sẽ được ghi lại giá trị gốc vào FM27. Chỉ số nào đang đóng băng sẽ được tạm dừng đóng băng.`}
        confirmLabel={`Khôi phục ${activeTabTitle}`}
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void restoreRecords(tabStats.restorable);
        }}
      />
      <ConfirmDialog
        open={confirm === "clearRestored"}
        title="Dọn các mục đã khôi phục?"
        message={`Xóa ${activeSaveRestoredCount} mục đã khôi phục của Save hiện tại khỏi kho. Chỉ số đang đổi và đóng băng không bị ảnh hưởng.`}
        confirmLabel="Dọn"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          onClearRestored();
        }}
      />
      <ConfirmDialog
        open={confirm === "clearLog"}
        title="Xóa nhật ký 1-Click?"
        message={`Xóa ${activeSaveActionLogCount} mục nhật ký của Save hiện tại.`}
        confirmLabel="Xóa"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          onClearActionLog();
        }}
      />
    </div>
  );
};
