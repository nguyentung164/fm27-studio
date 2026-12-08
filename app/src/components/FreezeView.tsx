import React, { useMemo, useState } from "react";
import {
  Building2,
  Clock,
  ExternalLink,
  Flag,
  HeartPulse,
  Loader2,
  PauseCircle,
  Play,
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
import type { EntityKind, FreezeRule, VaultEntityCategory } from "../types";
import type { GameImageKind } from "../utils/gameImages";
import {
  cleanPathLabel,
  formatRelativeTime,
  matchesQuery,
  normalizeSearch,
} from "../utils/text";
import { GameAvatar } from "./GameAvatar";

export type SmartFreezePresetId =
  | "squad_fitness_100"
  | "veterans_no_decline"
  | "squad_model_citizen"
  | "club_finances_lock";

export interface FreezeViewProps {
  rules: FreezeRule[];
  connected: boolean;
  saveGuid?: number;
  saveLabel?: string;
  autoEnabled: boolean;
  autoPauseReason?: string | null;
  intervalSec: number;
  enforcing: boolean;
  enforceProgress: { current: number; total: number; label: string } | null;
  onToggleAuto: (enabled: boolean) => void;
  onChangeInterval: (sec: number) => void;
  onToggleRule: (id: string) => void;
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

type StatusFilter = "all" | "active" | "paused";

interface FreezeGroup {
  key: string;
  entityCategory: VaultEntityCategory;
  entityKind: EntityKind;
  entityUid: number;
  entityRefKey: string;
  entityName: string;
  rules: FreezeRule[];
  enabledCount: number;
  latestTime: string;
}

const INTERVAL_OPTIONS = [30, 60, 120, 300] as const;

const CATEGORY_META: Record<
  VaultEntityCategory,
  {
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
    pillDark: string;
    pillLight: string;
  }
> = {
  player: {
    shortLabel: "Cầu thủ",
    icon: User,
    pillDark: "bg-sky-500/14 text-sky-400",
    pillLight: "bg-sky-600/12 text-sky-700",
  },
  club: {
    shortLabel: "CLB",
    icon: Building2,
    pillDark: "bg-amber-500/14 text-amber-400",
    pillLight: "bg-amber-600/12 text-amber-700",
  },
  competition: {
    shortLabel: "Giải đấu",
    icon: Trophy,
    pillDark: "bg-violet-500/14 text-violet-400",
    pillLight: "bg-violet-600/12 text-violet-700",
  },
  staff: {
    shortLabel: "HLV",
    icon: UserCog,
    pillDark: "bg-emerald-500/14 text-emerald-400",
    pillLight: "bg-emerald-600/12 text-emerald-700",
  },
  nation: {
    shortLabel: "Quốc gia",
    icon: Flag,
    pillDark: "bg-rose-500/14 text-rose-400",
    pillLight: "bg-rose-600/12 text-rose-700",
  },
  other: {
    shortLabel: "Khác",
    icon: ShieldCheck,
    pillDark: "bg-slate-500/16 text-slate-300",
    pillLight: "bg-slate-600/12 text-slate-700",
  },
};

const NON_NUMERIC_FREEZE_KINDS = new Set<string>([
  "boolean",
  "bool",
  "string",
  "color",
  "date",
  "enum",
  "dbrecord",
  "ref",
  "null",
]);

const INVERSE_STAT_FREEZE_RX =
  /\b(fatigue|met moi|do met moi|injury proneness|kha nang chan thuong|de chan thuong|dirtiness|do choi ban|choi ban|controversy|gay tranh cai|tranh cai)\b/i;

export function isNumericFreezeRule(rule: FreezeRule): boolean {
  if (
    NON_NUMERIC_FREEZE_KINDS.has(String(rule.fieldKind || "").toLowerCase())
  ) {
    return false;
  }
  const raw = String(rule.targetValue ?? "").trim();
  if (!raw) return false;
  return Number.isFinite(Number(raw));
}

export function getAllowIncreaseDisallowReason(rule: FreezeRule): string | null {
  if (!isNumericFreezeRule(rule)) {
    return "Chế độ Chỉ chặn giảm chỉ hỗ trợ các trường dạng số.";
  }
  const targetNum = Number(String(rule.targetValue ?? "").trim());
  if (!Number.isFinite(targetNum) || targetNum < 0) {
    return "Không hỗ trợ Chỉ chặn giảm với giá trị âm (PA động -10..-1, -95..-15 hoặc số âm) — giữ Khóa cứng để tránh phá mốc.";
  }
  const normName = normalizeSearch(rule.fieldName || "");
  if (INVERSE_STAT_FREEZE_RX.test(normName)) {
    return "Không hỗ trợ Chỉ chặn giảm với chỉ số nghịch đảo (càng thấp càng tốt: Mệt mỏi, Khả năng chấn thương, Chơi bẩn, Gây tranh cãi) — giữ Khóa cứng.";
  }
  return null;
}

export function canAllowIncreaseOnlyRule(rule: FreezeRule): boolean {
  return getAllowIncreaseDisallowReason(rule) === null;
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

export const FreezeView: React.FC<FreezeViewProps> = ({
  rules,
  connected,
  saveGuid,
  saveLabel,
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
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [applyingPreset, setApplyingPreset] = useState<SmartFreezePresetId | null>(
    null
  );

  const hasActiveSave = Boolean(saveGuid);

  const scopedRules = useMemo(
    () => (hasActiveSave ? rules.filter((r) => r.saveGuid === saveGuid) : rules),
    [rules, hasActiveSave, saveGuid]
  );

  const otherSaveRulesCount = hasActiveSave
    ? rules.length - scopedRules.length
    : 0;

  const enabledRulesCount = useMemo(
    () => scopedRules.filter((r) => r.enabled).length,
    [scopedRules]
  );

  const pausedRulesCount = scopedRules.length - enabledRulesCount;

  const allowIncreaseCount = useMemo(
    () =>
      scopedRules.filter(
        (r) => Boolean(r.allowIncreaseOnly) && canAllowIncreaseOnlyRule(r)
      ).length,
    [scopedRules]
  );

  const groupedRules = useMemo<FreezeGroup[]>(() => {
    const filtered = scopedRules.filter((r) => {
      if (statusFilter === "active" && !r.enabled) return false;
      if (statusFilter === "paused" && r.enabled) return false;
      if (search.trim()) {
        const effectiveFloor =
          Boolean(r.allowIncreaseOnly) && canAllowIncreaseOnlyRule(r);
        const modeText = effectiveFloor
          ? "chi chan giam floor allow increase"
          : "khoa cung exact lock";
        const hay = `${r.entityName} ${r.entityUid} ${r.fieldName} ${r.fieldPath} ${cleanPathLabel(r.fieldPath)} ${r.displayValue} ${modeText}`;
        if (!matchesQuery(hay, search)) return false;
      }
      return true;
    });

    const map = new Map<string, FreezeGroup>();
    for (const r of filtered) {
      const key = `${r.saveGuid}::${r.entityCategory}::${r.entityUid}`;
      let grp = map.get(key);
      if (!grp) {
        grp = {
          key,
          entityCategory: r.entityCategory,
          entityKind: r.entityKind,
          entityUid: r.entityUid,
          entityRefKey: r.entityRefKey,
          entityName: r.entityName,
          rules: [],
          enabledCount: 0,
          latestTime: r.lastEnforcedAt ?? r.createdAt,
        };
        map.set(key, grp);
      }
      grp.rules.push(r);
      if (r.enabled) grp.enabledCount += 1;
      const stamp = r.lastEnforcedAt ?? r.createdAt;
      if (stamp > grp.latestTime) {
        grp.latestTime = stamp;
        if (r.entityName) grp.entityName = r.entityName;
        if (r.entityRefKey) grp.entityRefKey = r.entityRefKey;
      } else if (!grp.entityRefKey && r.entityRefKey) {
        grp.entityRefKey = r.entityRefKey;
      }
    }

    const list = Array.from(map.values());
    for (const grp of list) {
      grp.rules.sort((a, b) => {
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
    }
    list.sort((a, b) => b.latestTime.localeCompare(a.latestTime));
    return list;
  }, [scopedRules, statusFilter, search]);

  const progressPct =
    enforceProgress && enforceProgress.total > 0
      ? Math.min(
          100,
          Math.round((enforceProgress.current / enforceProgress.total) * 100)
        )
      : 0;

  const cyanPill = dark
    ? "bg-cyan-500/14 text-cyan-300"
    : "bg-cyan-600/12 text-cyan-700";

  const isAutoLive = connected && autoEnabled && enabledRulesCount > 0;
  const trimmedAutoPauseReason = autoPauseReason?.trim() || "";
  const isSafetyPaused = Boolean(autoEnabled && trimmedAutoPauseReason);

  return (
    <div className="space-y-2.5 min-w-0 animate-enter">
      {/* Compact Hero + Inline KPI Strip */}
      <div className="surface-hero rounded-xl px-4 py-3 space-y-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${cyanPill}`}
            >
              <Snowflake className="w-4 h-4" />
            </div>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h1 className="text-[15.5px] font-bold tracking-tight ink-primary leading-tight whitespace-nowrap">
                Đóng Băng Chỉ Số
              </h1>
              {saveGuid !== undefined && (
                <span
                  className="surface-well px-2 py-0.5 rounded-full font-mono-code text-[10.5px] font-medium ink-secondary tabular-nums whitespace-nowrap"
                  title={`ID sự nghiệp ổn định #${saveGuid} — tự giữ nguyên khi đóng/mở lại FM27 và qua mọi file autosave của cùng sự nghiệp`}
                >
                  {saveLabel ? `Save · ${saveLabel}` : `Save #${saveGuid}`}
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                  !connected
                    ? dark
                      ? "bg-amber-500/14 text-amber-300"
                      : "bg-amber-600/12 text-amber-700"
                    : isAutoLive
                    ? "bg-accent-soft text-accent"
                    : "surface-well ink-secondary"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isAutoLive && !isSafetyPaused
                      ? "bg-accent animate-pulse"
                      : "bg-current opacity-50"
                  }`}
                />
                <span>
                  {!connected
                    ? "Chờ kết nối FM27"
                    : isAutoLive
                    ? `Auto-Keep ${intervalSec}s`
                    : autoEnabled
                    ? "Auto-Keep · Chờ quy tắc"
                    : "Auto-Keep tắt"}
                </span>
              </span>
              {isSafetyPaused && (
                <span
                  role="status"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 whitespace-nowrap ${
                    dark ? "text-amber-300" : "text-amber-600"
                  }`}
                  title="Auto-Freeze đang tạm hoãn để bảo vệ an toàn dữ liệu FM27 và sẽ tự động tiếp tục ngay khi trận đấu hoặc khóa xử lý kết thúc."
                >
                  <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Tạm hoãn an toàn · {trimmedAutoPauseReason}</span>
                </span>
              )}
            </div>
          </div>

          {/* 4 Compact Inline KPI Chips */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 tabular-nums">
            <div className="surface-well rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 text-[11px]">
              <span className="ink-muted font-medium">Đang khóa</span>
              <span className="font-mono-code font-bold text-accent text-[12px]">
                {enabledRulesCount}
              </span>
            </div>
            <div
              className="surface-well rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 text-[11px]"
              title="Số quy tắc đang ở chế độ Chỉ chặn giảm: cho phép chỉ số tự tăng khi phát triển, chỉ ghi lại nếu bị tụt xuống dưới mốc"
            >
              <span className="ink-muted font-medium">Chỉ chặn giảm</span>
              <span
                className={`font-mono-code font-bold text-[12px] ${
                  dark ? "text-emerald-300" : "text-emerald-700"
                }`}
              >
                {allowIncreaseCount}
              </span>
            </div>
            <div className="surface-well rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 text-[11px]">
              <span className="ink-muted font-medium">Tạm dừng</span>
              <span className="font-mono-code font-bold ink-secondary text-[12px]">
                {pausedRulesCount}
              </span>
            </div>
            <div className="surface-well rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 text-[11px]">
              <span className="ink-muted font-medium">Chu kỳ</span>
              <span
                className={`font-mono-code font-bold text-[12px] ${
                  dark ? "text-cyan-300" : "text-cyan-700"
                }`}
              >
                {intervalSec}s
              </span>
            </div>
          </div>
        </div>

        {/* Concise 1-Line Legend */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] ink-muted">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold ${
              dark
                ? "bg-emerald-500/14 text-emerald-300"
                : "bg-emerald-600/12 text-emerald-700"
            }`}
          >
            ↑ Chỉ chặn giảm
          </span>
          <span>Cho phép tăng trưởng, chỉ khóa chống tụt mốc</span>
          <span className="opacity-45" aria-hidden="true">
            ·
          </span>
          <span className="surface-well px-1.5 py-0.5 rounded-md font-semibold ink-secondary">
            = Khóa cứng
          </span>
          <span>Giữ cố định đúng giá trị mốc chống suy giảm do tuổi tác &amp; CA</span>
        </div>
      </div>

      {/* Smart 1-Click Freeze Presets */}
      {onApplySmartPreset && (
        <div className="surface-card rounded-xl p-3 space-y-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[12px] font-bold ink-primary">
              <Zap className="w-3.5 h-3.5 text-accent" />
              <span>Preset Đóng băng thông minh (1-Click)</span>
            </div>
            <span className="text-[10.5px] ink-muted">
              Tự động tạo bộ quy tắc đóng băng tối ưu theo đội hình hiện tại
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {(
              [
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
              ] as const
            ).map((preset) => {
              const Icon = preset.icon;
              const isBusy = applyingPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={!connected || applyingPreset !== null || enforcing}
                  onClick={async () => {
                    if (!connected || applyingPreset) return;
                    setApplyingPreset(preset.id);
                    try {
                      await onApplySmartPreset(preset.id);
                    } finally {
                      setApplyingPreset(null);
                    }
                  }}
                  className="surface-well hover:surface-elevated rounded-xl p-2.5 text-left transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed space-y-1"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold ink-primary">
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                      ) : (
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${preset.tint}`} />
                      )}
                      {preset.title}
                    </span>
                  </div>
                  <div className="text-[10.5px] ink-muted leading-snug">
                    {preset.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Slim Auto-Keep Control Bar */}
      <div className="surface-card rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
        <div className="flex flex-wrap items-center gap-3.5 min-w-0">
          {/* Auto-Enforce Toggle Switch */}
          <div
            className="flex items-center gap-2.5"
            title="Tự động ghi lại các giá trị đang khóa vào FM27 theo chu kỳ"
          >
            <button
              type="button"
              role="switch"
              aria-checked={autoEnabled}
              aria-label="Bật hoặc tắt tự động áp dụng Freeze"
              onClick={() => onToggleAuto(!autoEnabled)}
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                autoEnabled ? "bg-accent" : "surface-well"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                  autoEnabled ? "translate-x-[18px]" : "translate-x-[3px]"
                }`}
              />
            </button>
            <span className="text-[12.5px] font-semibold ink-primary whitespace-nowrap">
              Tự động giữ chỉ số (Auto-Keep)
            </span>
          </div>

          {/* Interval Segmented Selector */}
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1 text-[11.5px] font-medium ink-secondary">
              <Timer className="w-3.5 h-3.5 ink-muted" />
              <span>Chu kỳ:</span>
            </div>
            <div className="surface-well p-0.5 rounded-lg inline-flex items-center gap-0.5">
              {INTERVAL_OPTIONS.map((sec) => {
                const active = intervalSec === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onChangeInterval(sec)}
                    className={`h-7 px-2.5 rounded-[6px] text-[11.5px] font-mono-code font-semibold tabular-nums transition-all cursor-pointer inline-flex items-center ${
                      active
                        ? "bg-accent"
                        : "ink-secondary hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Enforce Now CTA */}
        <button
          type="button"
          disabled={!connected || enforcing || enabledRulesCount === 0}
          title={!connected ? "Chờ kết nối FM27 để áp dụng đóng băng" : undefined}
          onClick={onEnforceNow}
          className="btn-primary h-8 px-3 rounded-lg text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
        >
          {enforcing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Play className="w-3 h-3 fill-current" />
          )}
          <span>Áp dụng tất cả Freeze ngay</span>
        </button>
      </div>

      {/* Subtle note when rules exist in other saves */}
      {otherSaveRulesCount > 0 && (
        <div className="surface-well rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 text-[11.5px] ink-secondary">
          <span>
            Đang hiển thị quy tắc của Save hiện tại (#{saveGuid}). Có{" "}
            <strong className="ink-primary tabular-nums">{otherSaveRulesCount}</strong>{" "}
            quy tắc đóng băng khác thuộc Save cũ đã được tự động tách riêng để tránh ghi nhầm.
          </span>
        </div>
      )}

      {/* Enforce Progress Bar */}
      {enforceProgress && (
        <div className="surface-card rounded-xl px-3.5 py-2.5 space-y-1.5 animate-enter">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
              <span className="text-[12.5px] font-semibold ink-primary truncate">
                {enforceProgress.label || "Đang đồng bộ chỉ số đóng băng..."}
              </span>
            </div>
            <span className="text-[11.5px] font-mono-code font-semibold text-accent tabular-nums shrink-0">
              {enforceProgress.current}/{enforceProgress.total} ({progressPct}%)
            </span>
          </div>
          <div className="surface-well h-1.5 rounded-full overflow-hidden">
            <div
              className="h-full bg-accent rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Search & Status Filter (shown when rules exist) */}
      {scopedRules.length > 0 && (
        <div className="surface-card rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="surface-well p-0.5 rounded-lg inline-flex items-center gap-0.5">
            {[
              { id: "all" as const, label: `Tất cả (${scopedRules.length})` },
              { id: "active" as const, label: `Đang khóa (${enabledRulesCount})` },
              { id: "paused" as const, label: `Tạm dừng (${pausedRulesCount})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold transition-all cursor-pointer tabular-nums inline-flex items-center ${
                  statusFilter === tab.id
                    ? dark
                      ? "surface-elevated text-accent"
                      : "surface-card text-accent"
                    : "ink-secondary hover:text-[var(--ink-primary)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="surface-well flex items-center gap-2 h-8 px-2.5 rounded-lg w-full sm:w-64">
            <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Lọc đối tượng, chỉ số..."
              className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:opacity-60 min-w-0"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
                aria-label="Xóa bộ lọc"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Empty State or Entity Groups */}
      {scopedRules.length === 0 ? (
        <div className="surface-card rounded-xl py-6 px-5 text-center space-y-4">
          <div className="space-y-1.5">
            <div
              className={`w-10 h-10 rounded-xl mx-auto flex items-center justify-center ${cyanPill}`}
            >
              <Snowflake className="w-5 h-5" />
            </div>
            <h2 className="text-[15px] font-bold ink-primary">
              Chưa có chỉ số nào được đóng băng
            </h2>
            <p className="text-[12.5px] ink-secondary max-w-lg mx-auto leading-snug">
              Mở bất kỳ Cầu thủ hoặc CLB trong Trình sửa và bấm biểu tượng{" "}
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded-md font-semibold ${cyanPill}`}
              >
                ❄
              </span>{" "}
              trên dòng chỉ số để đóng băng.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-3xl mx-auto text-left">
            {[
              {
                title: "Chống tụt thể lực",
                desc: "Khóa Condition & Sharpness ở mức 10,000 xuyên suốt lịch thi đấu dày đặc.",
              },
              {
                title: "Giữ phong độ đỉnh cao",
                desc: "Chặn suy giảm Tốc độ, Tăng tốc hay Sức bền khi cầu thủ bước qua tuổi 32.",
              },
              {
                title: "Bảo vệ ngân sách CLB",
                desc: "Khóa chặt Quỹ chuyển nhượng và Số dư ở đúng con số bạn mong muốn.",
              },
            ].map((tip) => (
              <div
                key={tip.title}
                className="surface-well h-full rounded-xl p-3 space-y-1"
              >
                <div className="flex items-center gap-1.5 text-[12px] font-bold ink-primary">
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>{tip.title}</span>
                </div>
                <p className="text-[11.5px] ink-secondary leading-snug">
                  {tip.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : groupedRules.length === 0 ? (
        <div className="surface-card rounded-xl py-8 px-5 text-center space-y-2">
          <p className="text-[13px] font-semibold ink-primary">
            Không có quy tắc đóng băng nào khớp bộ lọc
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setStatusFilter("all");
            }}
            className="btn-tonal h-7 px-3 rounded-lg text-[11.5px] cursor-pointer"
          >
            Xem tất cả ({scopedRules.length})
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {groupedRules.map((grp) => {
            const meta =
              CATEGORY_META[grp.entityCategory] ?? CATEGORY_META.other;
            const CatIcon = meta.icon;

            return (
              <div
                key={grp.key}
                className="surface-card rounded-xl overflow-hidden"
              >
                {/* Entity Group Header */}
                <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <GameAvatar
                      uid={extractUidFromRefKey(grp.entityRefKey, grp.entityUid)}
                      refKey={grp.entityRefKey}
                      name={grp.entityName}
                      kind={mapEntityKindToImageKind(
                        grp.entityKind,
                        grp.entityCategory
                      )}
                      size="sm"
                      dark={dark}
                    />

                    <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-[13.5px] font-bold ink-primary truncate">
                        {grp.entityName}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-semibold shrink-0 ${
                          dark ? meta.pillDark : meta.pillLight
                        }`}
                      >
                        <CatIcon className="w-3 h-3" />
                        <span>{meta.shortLabel}</span>
                      </span>
                      <span className="font-mono-code text-[11px] ink-muted tabular-nums">
                        UID #{grp.entityUid}
                      </span>
                      <span className="ink-muted opacity-45">·</span>
                      <span
                        className={`text-[11px] tabular-nums ${
                          grp.enabledCount > 0
                            ? dark
                              ? "text-cyan-300 font-semibold"
                              : "text-cyan-700 font-semibold"
                            : "ink-muted"
                        }`}
                      >
                        {grp.enabledCount}/{grp.rules.length} đang khóa
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!connected}
                    title={!connected ? "Chưa kết nối FM27" : undefined}
                    onClick={() => {
                      if (!connected) return;
                      onOpenEntity(
                        grp.entityRefKey,
                        grp.entityKind,
                        grp.entityName,
                        grp.entityUid
                      );
                    }}
                    className="btn-tonal h-7 px-2.5 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <ExternalLink className="w-3 h-3 ink-secondary" />
                    <span>Mở Trình sửa</span>
                  </button>
                </div>

                {/* Frozen Field Rows */}
                <div className="pb-1">
                  {grp.rules.map((rule) => {
                    const section = cleanPathLabel(rule.fieldPath);
                    const lockedDisplay =
                      rule.displayValue || rule.targetValue || "—";
                    const colorSwatch = extractColorHexSwatch(
                      rule.fieldKind,
                      lockedDisplay,
                      rule.targetValue
                    );

                    return (
                      <div
                        key={rule.id}
                        className={`row-zebra row-interactive px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-opacity ${
                          rule.enabled ? "opacity-100" : "opacity-65"
                        }`}
                      >
                        {/* Field Info */}
                        <div className="min-w-0 sm:w-[34%]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[12.5px] font-semibold ink-primary truncate">
                              {rule.fieldName}
                            </span>
                            {!rule.enabled && (
                              <span className="surface-well px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold ink-muted uppercase tracking-wide shrink-0">
                                Tạm dừng
                              </span>
                            )}
                          </div>
                          {section && (
                            <div className="text-[10.5px] ink-muted truncate">
                              {section}
                            </div>
                          )}
                        </div>

                        {/* Locked Target Value Pill + Allow-Increase-Only Floor Mode Pill */}
                        <div className="flex flex-wrap items-center gap-1.5 sm:flex-1">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg font-mono-code text-[12px] font-bold tabular-nums ${
                              rule.enabled
                                ? cyanPill
                                : "surface-well ink-muted"
                            }`}
                          >
                            <span aria-hidden="true">❄</span>
                            {colorSwatch && (
                              <span
                                aria-hidden="true"
                                className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                                style={{
                                  backgroundColor: colorSwatch,
                                  boxShadow: dark
                                    ? "inset 0 0 0 1px rgba(255,255,255,0.28)"
                                    : "inset 0 0 0 1px rgba(15,23,42,0.24)",
                                }}
                              />
                            )}
                            <span>{lockedDisplay}</span>
                          </span>

                          {onToggleAllowIncrease &&
                            isNumericFreezeRule(rule) &&
                            (() => {
                              const disallowReason =
                                getAllowIncreaseDisallowReason(rule);
                              const disallowed = disallowReason !== null;
                              const isFloorActive =
                                Boolean(rule.allowIncreaseOnly) && !disallowed;
                              return (
                                <button
                                  type="button"
                                  disabled={enforcing || disallowed}
                                  aria-pressed={isFloorActive}
                                  aria-label={
                                    disallowed
                                      ? `${rule.fieldName}: ${disallowReason}`
                                      : isFloorActive
                                      ? `Đang bật Chỉ chặn giảm cho ${rule.fieldName}, bấm để chuyển sang Khóa cứng`
                                      : `Đang Khóa cứng ${rule.fieldName}, bấm để chuyển sang Chỉ chặn giảm`
                                  }
                                  title={
                                    disallowReason ??
                                    (isFloorActive
                                      ? "Cho phép chỉ số tự tăng khi tập luyện/phát triển, chỉ ghi lại nếu bị tụt xuống dưới mốc này"
                                      : "Luôn giữ cố định đúng giá trị mốc — bấm để chuyển sang chế độ Chỉ chặn giảm (cho phép tăng)")
                                  }
                                  onClick={() => {
                                    if (enforcing || disallowed) return;
                                    onToggleAllowIncrease(rule.id);
                                  }}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                                    isFloorActive
                                      ? dark
                                        ? "bg-emerald-500/16 text-emerald-300 hover:bg-emerald-500/24"
                                        : "bg-emerald-600/12 text-emerald-700 hover:bg-emerald-600/20"
                                      : dark
                                      ? "surface-well ink-secondary hover:bg-[var(--bg-elevated)] hover:text-[var(--ink-primary)]"
                                      : "surface-well ink-secondary hover:bg-[var(--bg-elevated-hover)] hover:text-[var(--ink-primary)]"
                                  }`}
                                >
                                  <span>
                                    {isFloorActive
                                      ? "↑ Chỉ chặn giảm"
                                      : "= Khóa cứng"}
                                  </span>
                                </button>
                              );
                            })()}
                        </div>

                        {/* Timestamp + Switch + Delete */}
                        <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                          <span className="inline-flex items-center gap-1 text-[11px] ink-muted tabular-nums">
                            <Clock className="w-3 h-3" />
                            <span>
                              {rule.lastEnforcedAt
                                ? formatRelativeTime(rule.lastEnforcedAt)
                                : "Chưa áp dụng"}
                            </span>
                          </span>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={rule.enabled}
                            aria-label={`Bật hoặc tạm dừng khóa ${rule.fieldName}`}
                            disabled={enforcing}
                            onClick={() => {
                              if (enforcing) return;
                              onToggleRule(rule.id);
                            }}
                            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                              rule.enabled ? "bg-accent" : "surface-well"
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                                rule.enabled
                                  ? "translate-x-[18px]"
                                  : "translate-x-[3px]"
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            disabled={enforcing}
                            onClick={() => {
                              if (enforcing) return;
                              onDeleteRule(rule.id);
                            }}
                            title="Xóa quy tắc đóng băng"
                            aria-label={`Xóa quy tắc đóng băng ${rule.fieldName}`}
                            className={`btn-ghost w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                              dark
                                ? "hover:text-rose-400"
                                : "hover:text-rose-600"
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
