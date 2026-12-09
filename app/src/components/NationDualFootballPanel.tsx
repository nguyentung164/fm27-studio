import React, { useEffect, useMemo, useState } from "react";
import {
  Flag,
  Globe2,
  Loader2,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Users,
} from "lucide-react";

export interface NationFootballProfile {
  importance: string | number;
  fifaPoints: number;
  reputation: number; // 0..10000
  faFinancialPower: number; // 0..20
  faPatience: number; // 0..20
  foreignManagerLikelihood: number; // 0..20
  youthRating: number; // 1..200
  maxYouthAge: number;
  avgAttendance: number;
  minAttendance: number;
  maxAttendance: number;
}

export interface NationDualData {
  uid?: number;
  fullName: string;
  code: string;
  continent: string;
  population: number;
  stateOfDevelopment: string;
  economicFactor: number; // 1..20
  yearsToGainNationality: number;
  disallowDualNationality: boolean;
  nationalityGainType: string;
  men: NationFootballProfile;
  women?: NationFootballProfile | null;
}

export interface NationSelectOption {
  value: string;
  label: string;
}

export interface NationDualFootballPanelProps {
  dark: boolean;
  nation: NationDualData;
  readOnly?: boolean;
  /** Lock non-RAM metadata fields (fullName, code, continent, population) as read-only */
  readOnlyMeta?: boolean;
  busy?: boolean;
  importanceOptions?: readonly NationSelectOption[];
  developmentOptions?: readonly NationSelectOption[];
  nationalityGainTypeOptions?: readonly NationSelectOption[];
  onSave?: (updated: NationDualData, changedPaths: string[]) => void | Promise<void>;
  onChange?: (draft: NationDualData) => void;
}

const DEFAULT_DEVELOPMENT_OPTIONS: readonly NationSelectOption[] = [
  { value: "Developed", label: "Phát triển (Developed)" },
  { value: "Developing", label: "Đang phát triển (Developing)" },
  { value: "Third World", label: "Kém phát triển (Underdeveloped)" },
];

const DEFAULT_GAIN_TYPE_OPTIONS: readonly NationSelectOption[] = [
  { value: "Continuous", label: "Liên tục (Continuous)" },
  { value: "Accumulative", label: "Tích lũy (Accumulative)" },
  { value: "Continuous (No Break)", label: "Liên tục không gián đoạn" },
  { value: "Cannot Gain", label: "Không cho phép nhập tịch" },
];

const DEFAULT_IMPORTANCE_OPTIONS: readonly NationSelectOption[] = [
  { value: "Very Important", label: "Rất quan trọng (Very Important)" },
  { value: "Important", label: "Quan trọng (Important)" },
  { value: "Unimportant", label: "Ít quan trọng (Unimportant)" },
  { value: "Completely Unimportant", label: "Không quan trọng" },
];

function cloneNationData(n: NationDualData): NationDualData {
  return {
    ...n,
    men: { ...n.men },
    women: n.women ? { ...n.women } : n.women ?? null,
  };
}

function parseClampedInt(raw: string, min: number, max: number): number {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return min;
  const n = parseInt(digits, 10);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function parseClampedFloat(raw: string, min: number, max: number): number {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return min;
  const n = parseFloat(cleaned);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
}

function withCurrentOption(
  options: readonly NationSelectOption[],
  currentValue: string
): NationSelectOption[] {
  const list = [...options];
  if (
    currentValue &&
    !list.some((o) => o.value.toLowerCase() === currentValue.toLowerCase())
  ) {
    list.unshift({ value: currentValue, label: currentValue });
  }
  return list;
}

function computeChangedPaths(
  base: NationDualData,
  draft: NationDualData
): string[] {
  const changed: string[] = [];
  const topKeys: Array<keyof Omit<NationDualData, "men" | "women" | "uid">> = [
    "fullName",
    "code",
    "continent",
    "population",
    "stateOfDevelopment",
    "economicFactor",
    "yearsToGainNationality",
    "disallowDualNationality",
    "nationalityGainType",
  ];
  for (const k of topKeys) {
    if (draft[k] !== base[k]) {
      changed.push(k);
    }
  }

  const profileKeys: Array<keyof NationFootballProfile> = [
    "importance",
    "fifaPoints",
    "reputation",
    "faFinancialPower",
    "faPatience",
    "foreignManagerLikelihood",
    "youthRating",
    "maxYouthAge",
    "avgAttendance",
    "minAttendance",
    "maxAttendance",
  ];

  for (const k of profileKeys) {
    if (draft.men[k] !== base.men[k]) {
      changed.push(`men.${k}`);
    }
  }

  if (draft.women && base.women) {
    for (const k of profileKeys) {
      if (draft.women[k] !== base.women[k]) {
        changed.push(`women.${k}`);
      }
    }
  }

  return changed;
}

// ---------------------------------------------------------------------------
// Internal Dirty-Aware Field Helpers
// ---------------------------------------------------------------------------

interface FieldShellProps {
  label: string;
  dirty: boolean;
  hint?: string;
  children: React.ReactNode;
}

const FieldShell: React.FC<FieldShellProps> = ({
  label,
  dirty,
  hint,
  children,
}) => (
  <div
    className={`rounded-xl px-2.5 py-2 space-y-1 transition ${
      dirty ? "field-dirty" : "surface-well"
    }`}
  >
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-medium ink-secondary truncate">{label}</span>
      <div className="flex items-center gap-1.5 shrink-0">
        {hint && <span className="text-[10px] ink-muted tabular-nums">{hint}</span>}
        {dirty && (
          <span className="px-1.5 py-0.5 rounded-full bg-accent text-[var(--accent-fg)] text-[9px] font-extrabold uppercase leading-none">
            Đã sửa
          </span>
        )}
      </div>
    </div>
    {children}
  </div>
);

interface FootballProfileColumnProps {
  title: string;
  subtitle: string;
  prefix: "men" | "women";
  profile: NationFootballProfile | null | undefined;
  dirtySet: ReadonlySet<string>;
  dark: boolean;
  readOnly: boolean;
  importanceOptions: readonly NationSelectOption[];
  onPatch: <K extends keyof NationFootballProfile>(
    key: K,
    val: NationFootballProfile[K]
  ) => void;
}

const FootballProfileColumn: React.FC<FootballProfileColumnProps> = ({
  title,
  subtitle,
  prefix,
  profile,
  dirtySet,
  dark,
  readOnly,
  importanceOptions,
  onPatch,
}) => {
  const isWomen = prefix === "women";

  return (
    <div className="surface-card rounded-2xl p-4 flex flex-col gap-2.5">
      {/* Column Header */}
      <div className="flex items-center justify-between gap-2 pb-1">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-8 h-8 rounded-xl flex items-center justify-center text-[15px] font-extrabold shrink-0 ${
              isWomen
                ? dark
                  ? "bg-pink-500/18 text-pink-300"
                  : "bg-pink-500/15 text-pink-700"
                : dark
                ? "bg-sky-500/18 text-sky-300"
                : "bg-sky-500/15 text-sky-700"
            }`}
          >
            {isWomen ? "♀" : "♂"}
          </span>
          <div className="min-w-0">
            <h4 className="text-[13px] font-bold ink-primary truncate">{title}</h4>
            <p className="text-[10.5px] ink-muted truncate">{subtitle}</p>
          </div>
        </div>
      </div>

      {/* Graceful Empty State for Absent Women's Container */}
      {!profile ? (
        <div className="flex-1 min-h-[260px] rounded-xl surface-well p-5 flex flex-col items-center justify-center text-center gap-2.5">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center ${
              dark ? "bg-pink-500/15 text-pink-300" : "bg-pink-500/12 text-pink-600"
            }`}
          >
            <Users className="w-5 h-5" />
          </div>
          <div className="text-[13px] font-bold ink-primary">
            Chưa có dữ liệu Nữ
          </div>
          <p className="text-[11.5px] ink-muted max-w-[240px] leading-relaxed">
            Quốc gia này chưa có dữ liệu đội tuyển hoặc giải đấu Bóng đá Nữ trong file save hiện tại.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {/* Importance */}
          <FieldShell
            label="Tầm quan trọng (Importance)"
            dirty={dirtySet.has(`${prefix}.importance`)}
          >
            <select
              disabled={readOnly}
              value={String(profile.importance ?? "")}
              onChange={(e) => onPatch("importance", e.target.value)}
              className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-medium ink-primary outline-none cursor-pointer disabled:opacity-65 disabled:cursor-default"
            >
              {withCurrentOption(
                importanceOptions,
                String(profile.importance ?? "")
              ).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </FieldShell>

          {/* FIFA Points + Reputation */}
          <div className="grid grid-cols-2 gap-2">
            <FieldShell
              label="Điểm FIFA"
              dirty={dirtySet.has(`${prefix}.fifaPoints`)}
            >
              <input
                type="text"
                inputMode="decimal"
                disabled={readOnly}
                value={String(profile.fifaPoints)}
                onChange={(e) =>
                  onPatch("fifaPoints", parseClampedFloat(e.target.value, 0, 5000))
                }
                className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-bold ink-primary text-right tabular-nums outline-none disabled:opacity-65"
              />
            </FieldShell>

            <FieldShell
              label="Danh tiếng"
              hint="0–10,000"
              dirty={dirtySet.has(`${prefix}.reputation`)}
            >
              <input
                type="text"
                inputMode="numeric"
                disabled={readOnly}
                value={profile.reputation.toLocaleString("en-US")}
                onChange={(e) =>
                  onPatch("reputation", parseClampedInt(e.target.value, 0, 10000))
                }
                className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-bold ink-primary text-right tabular-nums outline-none disabled:opacity-65"
              />
            </FieldShell>
          </div>

          {/* Youth Rating (Highlighted) + Max Youth Age */}
          <div className="grid grid-cols-2 gap-2">
            <FieldShell
              label="Youth Rating"
              hint="1–200"
              dirty={dirtySet.has(`${prefix}.youthRating`)}
            >
              <div className="space-y-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={readOnly}
                  value={String(profile.youthRating)}
                  onChange={(e) =>
                    onPatch("youthRating", parseClampedInt(e.target.value, 1, 200))
                  }
                  className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-extrabold text-accent text-right tabular-nums outline-none disabled:opacity-65"
                />
                <div className="h-1.5 w-full rounded-full surface-elevated overflow-hidden">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-200"
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(100, (profile.youthRating / 200) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </FieldShell>

            <FieldShell
              label="Tuổi trẻ tối đa"
              hint="tuổi"
              dirty={dirtySet.has(`${prefix}.maxYouthAge`)}
            >
              <input
                type="text"
                inputMode="numeric"
                disabled={readOnly}
                value={String(profile.maxYouthAge)}
                onChange={(e) =>
                  onPatch("maxYouthAge", parseClampedInt(e.target.value, 14, 30))
                }
                className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-bold ink-primary text-right tabular-nums outline-none disabled:opacity-65"
              />
            </FieldShell>
          </div>

          {/* FA Metrics (0..20) */}
          <div className="grid grid-cols-3 gap-1.5">
            <FieldShell
              label="Tiềm lực LĐBĐ"
              hint="0–20"
              dirty={dirtySet.has(`${prefix}.faFinancialPower`)}
            >
              <input
                type="text"
                inputMode="numeric"
                disabled={readOnly}
                value={String(profile.faFinancialPower)}
                onChange={(e) =>
                  onPatch(
                    "faFinancialPower",
                    parseClampedInt(e.target.value, 0, 20)
                  )
                }
                className="w-full h-7 px-1.5 rounded-lg surface-card text-[12px] font-bold ink-primary text-center tabular-nums outline-none disabled:opacity-65"
              />
            </FieldShell>

            <FieldShell
              label="Kiên nhẫn LĐ"
              hint="0–20"
              dirty={dirtySet.has(`${prefix}.faPatience`)}
            >
              <input
                type="text"
                inputMode="numeric"
                disabled={readOnly}
                value={String(profile.faPatience)}
                onChange={(e) =>
                  onPatch("faPatience", parseClampedInt(e.target.value, 0, 20))
                }
                className="w-full h-7 px-1.5 rounded-lg surface-card text-[12px] font-bold ink-primary text-center tabular-nums outline-none disabled:opacity-65"
              />
            </FieldShell>

            <FieldShell
              label="HLV ngoại"
              hint="0–20"
              dirty={dirtySet.has(`${prefix}.foreignManagerLikelihood`)}
            >
              <input
                type="text"
                inputMode="numeric"
                disabled={readOnly}
                value={String(profile.foreignManagerLikelihood)}
                onChange={(e) =>
                  onPatch(
                    "foreignManagerLikelihood",
                    parseClampedInt(e.target.value, 0, 20)
                  )
                }
                className="w-full h-7 px-1.5 rounded-lg surface-card text-[12px] font-bold ink-primary text-center tabular-nums outline-none disabled:opacity-65"
              />
            </FieldShell>
          </div>

          {/* Attendance TB / Min / Max */}
          <div
            className={`rounded-xl px-2.5 py-2 space-y-1.5 transition ${
              dirtySet.has(`${prefix}.avgAttendance`) ||
              dirtySet.has(`${prefix}.minAttendance`) ||
              dirtySet.has(`${prefix}.maxAttendance`)
                ? "field-dirty"
                : "surface-well"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium ink-secondary">
                Khán giả (TB / Min / Max)
              </span>
              {(dirtySet.has(`${prefix}.avgAttendance`) ||
                dirtySet.has(`${prefix}.minAttendance`) ||
                dirtySet.has(`${prefix}.maxAttendance`)) && (
                <span className="px-1.5 py-0.5 rounded-full bg-accent text-[var(--accent-fg)] text-[9px] font-extrabold uppercase leading-none">
                  Đã sửa
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { key: "avgAttendance", tag: "TB" },
                  { key: "minAttendance", tag: "Min" },
                  { key: "maxAttendance", tag: "Max" },
                ] as const
              ).map(({ key, tag }) => (
                <div key={key} className="space-y-0.5">
                  <div className="text-[9.5px] ink-muted text-center">{tag}</div>
                  <input
                    type="text"
                    inputMode="numeric"
                    disabled={readOnly}
                    aria-label={`${title} khán giả ${tag}`}
                    value={profile[key].toLocaleString("en-US")}
                    onChange={(e) =>
                      onPatch(key, parseClampedInt(e.target.value, 0, 250_000))
                    }
                    className="w-full h-7 px-1.5 rounded-lg surface-card text-[11.5px] font-semibold ink-primary text-right tabular-nums outline-none disabled:opacity-65"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export const NationDualFootballPanel: React.FC<NationDualFootballPanelProps> = ({
  dark,
  nation,
  readOnly = false,
  readOnlyMeta = false,
  busy = false,
  importanceOptions = DEFAULT_IMPORTANCE_OPTIONS,
  developmentOptions = DEFAULT_DEVELOPMENT_OPTIONS,
  nationalityGainTypeOptions = DEFAULT_GAIN_TYPE_OPTIONS,
  onSave,
  onChange,
}) => {
  const [draft, setDraft] = useState<NationDualData>(() => cloneNationData(nation));
  const nationSignature = useMemo(() => JSON.stringify(nation), [nation]);

  useEffect(() => {
    setDraft(cloneNationData(nation));
    // Only resync local draft when underlying nation payload actually changes,
    // NOT when parent re-renders with a freshly allocated object reference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nationSignature]);

  const changedPaths = useMemo(
    () => computeChangedPaths(nation, draft),
    [nation, draft]
  );
  const dirtySet = useMemo(() => new Set(changedPaths), [changedPaths]);
  const dirtyCount = changedPaths.length;

  const updateDraft = (updater: (prev: NationDualData) => NationDualData) => {
    setDraft((prev) => {
      const next = updater(prev);
      onChange?.(next);
      return next;
    });
  };

  const patchTop = <K extends keyof Omit<NationDualData, "men" | "women" | "uid">>(
    key: K,
    value: NationDualData[K]
  ) => {
    updateDraft((prev) => ({ ...prev, [key]: value }));
  };

  const patchProfile = <K extends keyof NationFootballProfile>(
    side: "men" | "women",
    key: K,
    value: NationFootballProfile[K]
  ) => {
    updateDraft((prev) => {
      if (side === "men") {
        return { ...prev, men: { ...prev.men, [key]: value } };
      }
      if (!prev.women) return prev;
      return { ...prev, women: { ...prev.women, [key]: value } };
    });
  };

  const handleReset = () => {
    const clean = cloneNationData(nation);
    setDraft(clean);
    onChange?.(clean);
  };

  const handleSave = () => {
    if (readOnly || busy || dirtyCount === 0 || !onSave) return;
    void onSave(draft, changedPaths);
  };

  return (
    <div className="space-y-3.5">
      {/* Top Action Header */}
      <div className="surface-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Flag className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[15.5px] font-bold ink-primary truncate">
                {draft.fullName || "Quốc gia"}
              </h3>
              {draft.code && (
                <span className="px-2 py-0.5 rounded-md bg-accent-soft text-accent text-[11px] font-extrabold tracking-wider uppercase">
                  {draft.code}
                </span>
              )}
              {draft.continent && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full surface-elevated text-[11px] ink-secondary">
                  <Globe2 className="w-3 h-3" />
                  {draft.continent}
                </span>
              )}
              {draft.uid !== undefined && draft.uid > 0 && (
                <span className="text-[11px] font-mono-code ink-muted tabular-nums">
                  #{draft.uid}
                </span>
              )}
            </div>
            <p className="text-[11.5px] ink-muted mt-0.5">
              Cấu trúc bóng đá kép FM27 — Quản lý độc lập Bóng đá Nam & Bóng đá Nữ
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {dirtyCount > 0 && (
            <>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent-soft text-accent text-[11px] font-bold tabular-nums">
                <Sparkles className="w-3 h-3" />
                {dirtyCount} thay đổi
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={handleReset}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-xl btn-ghost text-[12px] font-semibold cursor-pointer disabled:opacity-45"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Hoàn tác</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={readOnly || busy || dirtyCount === 0 || !onSave}
            onClick={handleSave}
            title={
              readOnly
                ? "Chế độ Chỉ Đọc đang bật"
                : dirtyCount === 0
                ? "Chưa có thay đổi nào để ghi"
                : "Ghi toàn bộ thay đổi vào game"
            }
            className="inline-flex items-center gap-1.5 h-8.5 px-4 rounded-xl btn-primary text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>Ghi thay đổi</span>
          </button>
        </div>
      </div>

      {/* 3-Column Dual Football Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-3.5 items-start">
        {/* Col 1: General Info & Naturalization Rules */}
        <div className="surface-card rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-2 pb-1">
            <span className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </span>
            <div>
              <h4 className="text-[13px] font-bold ink-primary">
                Thông tin & Luật nhập tịch
              </h4>
              <p className="text-[10.5px] ink-muted">
                Hồ sơ quốc gia, kinh tế & điều kiện quốc tịch
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <FieldShell
              label="Tên đầy đủ (Full Name)"
              hint={readOnlyMeta ? "Chỉ đọc" : undefined}
              dirty={dirtySet.has("fullName")}
            >
              <input
                type="text"
                disabled={readOnly || readOnlyMeta}
                value={draft.fullName}
                onChange={(e) => patchTop("fullName", e.target.value)}
                className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-semibold ink-primary outline-none disabled:opacity-65"
              />
            </FieldShell>

            <div className="grid grid-cols-2 gap-2">
              <FieldShell
                label="Mã quốc gia (Code)"
                hint={readOnlyMeta ? "Chỉ đọc" : undefined}
                dirty={dirtySet.has("code")}
              >
                <input
                  type="text"
                  disabled={readOnly || readOnlyMeta}
                  maxLength={5}
                  value={draft.code}
                  onChange={(e) =>
                    patchTop("code", e.target.value.toUpperCase())
                  }
                  className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-bold uppercase tracking-wider ink-primary outline-none disabled:opacity-65"
                />
              </FieldShell>

              <FieldShell
                label="Châu lục (Continent)"
                hint={readOnlyMeta ? "Chỉ đọc" : undefined}
                dirty={dirtySet.has("continent")}
              >
                <input
                  type="text"
                  disabled={readOnly || readOnlyMeta}
                  value={draft.continent}
                  onChange={(e) => patchTop("continent", e.target.value)}
                  className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-medium ink-primary outline-none disabled:opacity-65"
                />
              </FieldShell>
            </div>

            <FieldShell
              label="Dân số (Population)"
              hint={readOnlyMeta ? "Chỉ đọc" : undefined}
              dirty={dirtySet.has("population")}
            >
              <input
                type="text"
                inputMode="numeric"
                disabled={readOnly || readOnlyMeta}
                value={draft.population.toLocaleString("en-US")}
                onChange={(e) =>
                  patchTop(
                    "population",
                    parseClampedInt(e.target.value, 0, 2_000_000_000)
                  )
                }
                className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-bold ink-primary text-right tabular-nums outline-none disabled:opacity-65"
              />
            </FieldShell>

            <FieldShell
              label="Mức độ phát triển (State of Development)"
              dirty={dirtySet.has("stateOfDevelopment")}
            >
              <select
                disabled={readOnly}
                value={draft.stateOfDevelopment}
                onChange={(e) => patchTop("stateOfDevelopment", e.target.value)}
                className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-medium ink-primary outline-none cursor-pointer disabled:opacity-65 disabled:cursor-default"
              >
                {withCurrentOption(
                  developmentOptions,
                  draft.stateOfDevelopment
                ).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FieldShell>

            <div className="grid grid-cols-2 gap-2">
              <FieldShell
                label="Yếu tố kinh tế"
                hint="1–20"
                dirty={dirtySet.has("economicFactor")}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={readOnly}
                  value={String(draft.economicFactor)}
                  onChange={(e) =>
                    patchTop(
                      "economicFactor",
                      parseClampedInt(e.target.value, 1, 20)
                    )
                  }
                  className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-bold ink-primary text-right tabular-nums outline-none disabled:opacity-65"
                />
              </FieldShell>

              <FieldShell
                label="Số năm nhập tịch"
                hint="năm"
                dirty={dirtySet.has("yearsToGainNationality")}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={readOnly}
                  value={String(draft.yearsToGainNationality)}
                  onChange={(e) =>
                    patchTop(
                      "yearsToGainNationality",
                      parseClampedInt(e.target.value, 0, 30)
                    )
                  }
                  className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-bold ink-primary text-right tabular-nums outline-none disabled:opacity-65"
                />
              </FieldShell>
            </div>

            {/* Disallow Dual Nationality Toggle */}
            <div
              className={`rounded-xl px-2.5 py-2 transition ${
                dirtySet.has("disallowDualNationality")
                  ? "field-dirty"
                  : "surface-well"
              }`}
            >
              <button
                type="button"
                disabled={readOnly}
                aria-pressed={draft.disallowDualNationality}
                onClick={() =>
                  !readOnly &&
                  patchTop(
                    "disallowDualNationality",
                    !draft.disallowDualNationality
                  )
                }
                className={`w-full flex items-center justify-between gap-2 ${
                  readOnly ? "cursor-default opacity-75" : "cursor-pointer"
                }`}
              >
                <div className="text-left min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11.5px] font-semibold ink-primary">
                      Không cho đa quốc tịch
                    </span>
                    {dirtySet.has("disallowDualNationality") && (
                      <span className="px-1.5 py-0.5 rounded-full bg-accent text-[var(--accent-fg)] text-[9px] font-extrabold uppercase leading-none">
                        Đã sửa
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] ink-muted">
                    Disallow Dual Nationality
                  </div>
                </div>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition flex items-center shrink-0 ${
                    draft.disallowDualNationality
                      ? "bg-accent justify-end"
                      : "surface-elevated justify-start"
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow-sm" />
                </span>
              </button>
            </div>

            <FieldShell
              label="Kiểu nhập tịch (Nationality Gain Type)"
              dirty={dirtySet.has("nationalityGainType")}
            >
              <select
                disabled={readOnly}
                value={draft.nationalityGainType}
                onChange={(e) => patchTop("nationalityGainType", e.target.value)}
                className="w-full h-7 px-2 rounded-lg surface-card text-[12px] font-medium ink-primary outline-none cursor-pointer disabled:opacity-65 disabled:cursor-default"
              >
                {withCurrentOption(
                  nationalityGainTypeOptions,
                  draft.nationalityGainType
                ).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FieldShell>
          </div>
        </div>

        {/* Col 2: Men's Football */}
        <FootballProfileColumn
          title="Bóng đá Nam — Men's Football"
          subtitle="Đội tuyển quốc gia & hệ thống đào tạo Nam"
          prefix="men"
          profile={draft.men}
          dirtySet={dirtySet}
          dark={dark}
          readOnly={readOnly}
          importanceOptions={importanceOptions}
          onPatch={(k, v) => patchProfile("men", k, v)}
        />

        {/* Col 3: Women's Football */}
        <FootballProfileColumn
          title="Bóng đá Nữ — Women's Football"
          subtitle="Đội tuyển quốc gia & hệ thống đào tạo Nữ"
          prefix="women"
          profile={draft.women}
          dirtySet={dirtySet}
          dark={dark}
          readOnly={readOnly}
          importanceOptions={importanceOptions}
          onPatch={(k, v) => patchProfile("women", k, v)}
        />
      </div>
    </div>
  );
};
