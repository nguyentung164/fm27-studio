import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Copy,
  Flame,
  Plus,
  RotateCcw,
  Save,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type { CustomWeightProfile } from "../types";
import {
  BUILT_IN_WEIGHT_PROFILES,
  FM_ARENA_GK_WEIGHTS,
  FM_ARENA_OUTFIELD_WEIGHTS,
  META_ATTR_CATEGORIES,
  isBuiltInWeightProfile,
} from "../utils/metaScore";
import { ATTR_LABELS_VI, type AttrKey } from "../utils/tacticalFit";

export interface RoleWeightEditorModalProps {
  open: boolean;
  onClose: () => void;
  dark: boolean;
  profiles: CustomWeightProfile[];
  activeProfileId: string | null;
  onSelectProfile: (id: string | null) => void;
  onSaveProfile: (profile: CustomWeightProfile) => void;
  onDeleteProfile: (id: string) => void;
}

type PositionGroup = CustomWeightProfile["positionGroup"];

const POSITION_GROUP_OPTIONS: ReadonlyArray<{
  value: PositionGroup;
  label: string;
  short: string;
}> = [
  { value: "ALL", label: "Tất cả", short: "ALL" },
  { value: "GK", label: "Thủ môn", short: "GK" },
  { value: "DEF", label: "Hậu vệ", short: "DEF" },
  { value: "MID", label: "Tiền vệ", short: "MID" },
  { value: "ATT", label: "Tiền đạo", short: "ATT" },
];

const CORE_META_HIGHLIGHT_KEYS = new Set<AttrKey>([
  "pace",
  "acceleration",
  "stamina",
  "jumpingReach",
  "agility",
  "anticipation",
  "workRate",
  "concentration",
  "reflexes",
  "aerialReach",
  "oneOnOnes",
  "handling",
]);

function roundHalf(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Math.min(5, Math.max(0, Math.round(val * 2) / 2));
}

function buildFmArenaDefaults(positionGroup: PositionGroup): Record<string, number> {
  if (positionGroup === "GK") {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(FM_ARENA_GK_WEIGHTS)) {
      if (typeof v === "number" && v > 0) {
        out[k] = roundHalf(v);
      }
    }
    return out;
  }

  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(FM_ARENA_OUTFIELD_WEIGHTS)) {
    if (typeof v === "number" && v > 0) {
      out[k] = roundHalf(v);
    }
  }
  if (positionGroup === "DEF") {
    out.jumpingReach = 3.0;
    out.tackling = 2.5;
    out.marking = 2.0;
    out.positioning = 2.5;
    out.strength = 2.5;
  } else if (positionGroup === "MID") {
    out.passing = 2.5;
    out.vision = 2.0;
    out.decisions = 2.0;
    out.firstTouch = 2.0;
  } else if (positionGroup === "ATT") {
    out.jumpingReach = 3.0;
    out.finishing = 2.5;
    out.offTheBall = 2.5;
    out.composure = 2.0;
    out.dribbling = 2.5;
  } else {
    // Include GK core defaults for ALL profiles
    out.reflexes = 5.0;
    out.aerialReach = 3.5;
    out.oneOnOnes = 3.0;
    out.handling = 2.5;
  }
  return out;
}

function createDraftFromProfile(profile: CustomWeightProfile): CustomWeightProfile {
  return {
    id: profile.id,
    name: profile.name,
    description: profile.description ?? "",
    positionGroup: profile.positionGroup,
    weights: { ...profile.weights },
    updatedAt: profile.updatedAt,
  };
}

function getWeightPillClass(weight: number, dark: boolean): string {
  if (weight >= 4.0) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (weight >= 2.5) {
    return dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (weight > 0) {
    return dark
      ? "bg-amber-500/18 text-amber-300"
      : "bg-amber-500/15 text-amber-800";
  }
  return "surface-elevated ink-muted";
}

export const RoleWeightEditorModal: React.FC<RoleWeightEditorModalProps> = ({
  open,
  onClose,
  dark,
  profiles,
  activeProfileId,
  onSelectProfile,
  onSaveProfile,
  onDeleteProfile,
}) => {
  // Deduplicate user profiles against built-in IDs
  const customProfiles = useMemo(
    () =>
      (Array.isArray(profiles) ? profiles : []).filter(
        (p) => p && p.id && !isBuiltInWeightProfile(p.id)
      ),
    [profiles]
  );

  const allProfiles = useMemo(
    () => [...BUILT_IN_WEIGHT_PROFILES, ...customProfiles],
    [customProfiles]
  );

  const [selectedId, setSelectedId] = useState<string>(
    BUILT_IN_WEIGHT_PROFILES[0].id
  );
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [draft, setDraft] = useState<CustomWeightProfile>(() =>
    createDraftFromProfile(BUILT_IN_WEIGHT_PROFILES[0])
  );
  const [isDirty, setIsDirty] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [hideZeroWeights, setHideZeroWeights] = useState(false);

  // Sync initial selection when modal opens
  useEffect(() => {
    if (!open) return;
    const target =
      (activeProfileId
        ? allProfiles.find((p) => p.id === activeProfileId)
        : null) ?? BUILT_IN_WEIGHT_PROFILES[0];
    setSelectedId(target.id);
    setDraft(createDraftFromProfile(target));
    setIsCreatingNew(false);
    setIsDirty(false);
    setNameError(null);
    setHideZeroWeights(false);
  }, [open]);

  // IME-safe Escape close support
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [open, onClose]);

  const isSelectedBuiltIn = !isCreatingNew && isBuiltInWeightProfile(selectedId);
  const isSelectedSavedCustom =
    !isCreatingNew &&
    !isSelectedBuiltIn &&
    customProfiles.some((p) => p.id === selectedId);
  const isSelectedActive = !isCreatingNew && activeProfileId === selectedId;

  const weightStats = useMemo(() => {
    const entries = Object.entries(draft.weights)
      .filter(([, w]) => typeof w === "number" && Number.isFinite(w) && w > 0)
      .sort((a, b) => b[1] - a[1]);
    const totalWeight = entries.reduce((sum, [, w]) => sum + w, 0);
    return {
      activeCount: entries.length,
      totalWeight,
      topThree: entries.slice(0, 3).map(([k, w]) => ({
        key: k,
        labelVi: ATTR_LABELS_VI[k as AttrKey] ?? k,
        weight: w,
      })),
    };
  }, [draft.weights]);

  if (!open) return null;

  const accent =
    typeof document !== "undefined"
      ? document.querySelector("[data-accent]")?.getAttribute("data-accent") ??
        "emerald"
      : "emerald";

  const handleSelectListItem = (profile: CustomWeightProfile) => {
    setSelectedId(profile.id);
    setDraft(createDraftFromProfile(profile));
    setIsCreatingNew(false);
    setIsDirty(false);
    setNameError(null);
  };

  const handleCreateNew = () => {
    const newId = `role_weight_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    setSelectedId(newId);
    setIsCreatingNew(true);
    setDraft({
      id: newId,
      name: "Bộ trọng số tuỳ chỉnh",
      description: "Chấm điểm cầu thủ theo triết lý chiến thuật cá nhân.",
      positionGroup: "ALL",
      weights: buildFmArenaDefaults("ALL"),
      updatedAt: nowIso,
    });
    setIsDirty(true);
    setNameError(null);
    setHideZeroWeights(false);
  };

  const handleDuplicateBuiltIn = () => {
    const newId = `role_weight_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    setSelectedId(newId);
    setIsCreatingNew(true);
    setDraft((prev) => ({
      ...prev,
      id: newId,
      name: `${prev.name} (Bản sao)`,
      updatedAt: new Date().toISOString(),
    }));
    setIsDirty(true);
    setNameError(null);
  };

  const handleWeightChange = (key: AttrKey, nextValue: number) => {
    const clamped = roundHalf(nextValue);
    setDraft((prev) => {
      const nextWeights = { ...prev.weights };
      if (clamped <= 0) {
        delete nextWeights[key];
      } else {
        nextWeights[key] = clamped;
      }
      return { ...prev, weights: nextWeights };
    });
    setIsDirty(true);
  };

  const handleResetToFmArena = () => {
    setDraft((prev) => ({
      ...prev,
      weights: buildFmArenaDefaults(prev.positionGroup),
    }));
    setIsDirty(true);
  };

  const handleSave = () => {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      setNameError("Vui lòng nhập tên bộ trọng số trước khi lưu.");
      return;
    }

    const cleanWeights: Record<string, number> = {};
    for (const [k, v] of Object.entries(draft.weights)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        cleanWeights[k] = Math.min(5, Math.max(0.5, Math.round(v * 10) / 10));
      }
    }

    // If user modified a built-in profile directly, persist as a new custom profile
    const targetId = isSelectedBuiltIn
      ? `role_weight_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      : draft.id;
    const targetName =
      isSelectedBuiltIn &&
      BUILT_IN_WEIGHT_PROFILES.some((b) => b.name === cleanName)
        ? `${cleanName} (Tuỳ chỉnh)`
        : cleanName;

    const saved: CustomWeightProfile = {
      id: targetId,
      name: targetName,
      description: (draft.description ?? "").trim() || undefined,
      positionGroup: draft.positionGroup,
      weights: cleanWeights,
      updatedAt: new Date().toISOString(),
    };

    onSaveProfile(saved);
    setSelectedId(saved.id);
    setDraft(createDraftFromProfile(saved));
    setIsCreatingNew(false);
    setIsDirty(false);
    setNameError(null);
  };

  const handleActivateCurrent = () => {
    if (isCreatingNew || (isSelectedBuiltIn && isDirty)) {
      // Save first, then activate
      const cleanName = draft.name.trim();
      if (!cleanName) {
        setNameError("Vui lòng nhập tên bộ trọng số trước khi áp dụng.");
        return;
      }
      const cleanWeights: Record<string, number> = {};
      for (const [k, v] of Object.entries(draft.weights)) {
        if (typeof v === "number" && Number.isFinite(v) && v > 0) {
          cleanWeights[k] = Math.min(5, Math.max(0.5, Math.round(v * 10) / 10));
        }
      }
      const targetId = isSelectedBuiltIn
        ? `role_weight_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        : draft.id;
      const saved: CustomWeightProfile = {
        id: targetId,
        name:
          isSelectedBuiltIn &&
          BUILT_IN_WEIGHT_PROFILES.some((b) => b.name === cleanName)
            ? `${cleanName} (Tuỳ chỉnh)`
            : cleanName,
        description: (draft.description ?? "").trim() || undefined,
        positionGroup: draft.positionGroup,
        weights: cleanWeights,
        updatedAt: new Date().toISOString(),
      };
      onSaveProfile(saved);
      onSelectProfile(saved.id);
      setSelectedId(saved.id);
      setDraft(createDraftFromProfile(saved));
      setIsCreatingNew(false);
      setIsDirty(false);
      setNameError(null);
      return;
    }

    if (isDirty && isSelectedSavedCustom) {
      handleSave();
    }
    onSelectProfile(selectedId);
  };

  const handleDeleteCurrent = () => {
    if (!isSelectedSavedCustom) return;
    const deletingId = selectedId;
    onDeleteProfile(deletingId);
    if (activeProfileId === deletingId) {
      onSelectProfile(null);
    }
    const fallback = BUILT_IN_WEIGHT_PROFILES[0];
    setSelectedId(fallback.id);
    setDraft(createDraftFromProfile(fallback));
    setIsCreatingNew(false);
    setIsDirty(false);
    setNameError(null);
  };

  return createPortal(
    <div
      data-accent={accent}
      className="fixed inset-0 z-[65] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Trình chỉnh sửa Trọng số Vai trò & FM-Arena Meta"
    >
      <div className="surface-modal rounded-2xl w-full max-w-5xl h-[88vh] max-h-[820px] flex flex-col overflow-hidden animate-enter min-w-0">
        {/* ==================== HEADER ==================== */}
        <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent inline-flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[15.5px] font-bold ink-primary truncate">
                  Trọng số Vai trò &amp; FM-Arena Meta
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-accent-soft text-accent">
                  Rating Editor
                </span>
              </div>
              <p className="text-[11.5px] ink-muted truncate">
                Tuỳ biến trọng số chỉ số từ 0.0 đến 5.0 (bước 0.5) để chấm điểm
                cầu thủ theo hệ chiến thuật riêng
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeProfileId && (
              <button
                type="button"
                onClick={() => onSelectProfile(null)}
                className="btn-tonal px-2.5 h-8 rounded-xl text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer"
                title="Tắt bộ trọng số tuỳ chỉnh và quay về chấm điểm Meta mặc định"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Tắt bộ tuỳ chỉnh</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost w-8 h-8 rounded-xl inline-flex items-center justify-center cursor-pointer"
              title="Đóng (Esc)"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ==================== BODY SPLIT ==================== */}
        <div className="flex-1 min-h-0 px-5 pb-4 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden">
          {/* LEFT SIDEBAR: Built-in + Custom Profiles */}
          <aside className="lg:col-span-4 surface-card rounded-2xl p-3 flex flex-col gap-3 min-h-0 overflow-hidden">
            <button
              type="button"
              onClick={handleCreateNew}
              className="btn-primary w-full h-9 rounded-xl text-[12.5px] inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tạo bộ trọng số mới</span>
            </button>

            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 flex flex-col gap-3">
              {/* Built-in Presets */}
              <div className="flex flex-col gap-1.5">
                <div className="px-1.5 flex items-center justify-between">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                    Bộ chuẩn FM-Arena &amp; Chiến thuật
                  </span>
                  <span className="text-[10.5px] ink-muted tabular-nums">
                    {BUILT_IN_WEIGHT_PROFILES.length}
                  </span>
                </div>

                {BUILT_IN_WEIGHT_PROFILES.map((profile) => {
                  const selected = !isCreatingNew && selectedId === profile.id;
                  const active = activeProfileId === profile.id;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => handleSelectListItem(profile)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors cursor-pointer flex flex-col gap-1 ${
                        selected
                          ? "bg-accent-soft"
                          : "surface-elevated hover:opacity-95"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[12.5px] font-semibold truncate ${
                            selected ? "text-accent" : "ink-primary"
                          }`}
                        >
                          {profile.name}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {active && (
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                dark
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-emerald-500/15 text-emerald-700"
                              }`}
                            >
                              Đang dùng
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold surface-well ink-muted">
                            {profile.positionGroup}
                          </span>
                        </div>
                      </div>
                      {profile.description && (
                        <p className="text-[11px] ink-muted line-clamp-2 leading-snug">
                          {profile.description}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* User Custom Profiles */}
              <div className="flex flex-col gap-1.5">
                <div className="px-1.5 flex items-center justify-between">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                    Bộ trọng số của bạn
                  </span>
                  <span className="text-[10.5px] ink-muted tabular-nums">
                    {customProfiles.length}
                  </span>
                </div>

                {isCreatingNew && (
                  <div className="w-full text-left px-3 py-2.5 rounded-xl bg-accent-soft flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-accent truncate">
                        {draft.name.trim() || "Bộ trọng số mới"}
                      </div>
                      <div className="text-[10.5px] ink-muted">
                        Bản nháp chưa lưu
                      </div>
                    </div>
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold surface-well text-accent shrink-0">
                      Mới
                    </span>
                  </div>
                )}

                {customProfiles.length === 0 && !isCreatingNew ? (
                  <div className="surface-well rounded-xl px-3 py-4 text-center">
                    <p className="text-[11.5px] ink-muted leading-relaxed">
                      Chưa có bộ trọng số tuỳ chỉnh nào. Nhấn{" "}
                      <span className="ink-secondary font-semibold">
                        + Tạo bộ trọng số mới
                      </span>{" "}
                      hoặc nhân bản từ bộ chuẩn ở trên.
                    </p>
                  </div>
                ) : (
                  customProfiles.map((profile) => {
                    const selected =
                      !isCreatingNew && selectedId === profile.id;
                    const active = activeProfileId === profile.id;
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => handleSelectListItem(profile)}
                        className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors cursor-pointer flex flex-col gap-1 ${
                          selected
                            ? "bg-accent-soft"
                            : "surface-elevated hover:opacity-95"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[12.5px] font-semibold truncate ${
                              selected ? "text-accent" : "ink-primary"
                            }`}
                          >
                            {profile.name}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {active && (
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                  dark
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-emerald-500/15 text-emerald-700"
                                }`}
                              >
                                Đang dùng
                              </span>
                            )}
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold surface-well ink-muted">
                              {profile.positionGroup}
                            </span>
                          </div>
                        </div>
                        {profile.description && (
                          <p className="text-[11px] ink-muted line-clamp-2 leading-snug">
                            {profile.description}
                          </p>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </aside>

          {/* RIGHT EDITOR PANEL */}
          <section className="lg:col-span-8 surface-card rounded-2xl p-4 flex flex-col gap-3 min-h-0 overflow-hidden">
            {/* Profile Metadata Inputs */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 shrink-0">
              <div className="md:col-span-6 flex flex-col gap-1">
                <label className="text-[11px] font-semibold ink-secondary px-1">
                  Tên bộ trọng số
                </label>
                <div className="surface-well rounded-xl px-3 h-9 flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => {
                      setDraft((prev) => ({ ...prev, name: e.target.value }));
                      setIsDirty(true);
                      if (nameError) setNameError(null);
                    }}
                    placeholder="VD: Wing-Back Pressing FM27..."
                    className="w-full bg-transparent text-[13px] font-medium ink-primary placeholder:ink-muted outline-none"
                  />
                </div>
                {nameError && (
                  <span
                    className={`text-[11px] px-1 ${
                      dark ? "text-rose-400" : "text-rose-600"
                    }`}
                  >
                    {nameError}
                  </span>
                )}
              </div>

              <div className="md:col-span-6 flex flex-col gap-1">
                <label className="text-[11px] font-semibold ink-secondary px-1">
                  Nhóm vị trí áp dụng
                </label>
                <div className="surface-well rounded-xl p-1 h-9 grid grid-cols-5 gap-1">
                  {POSITION_GROUP_OPTIONS.map((opt) => {
                    const active = draft.positionGroup === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setDraft((prev) => ({
                            ...prev,
                            positionGroup: opt.value,
                          }));
                          setIsDirty(true);
                        }}
                        className={`rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer ${
                          active
                            ? "bg-accent-soft text-accent"
                            : "ink-secondary hover:ink-primary"
                        }`}
                        title={opt.label}
                      >
                        {opt.short}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="md:col-span-12 flex flex-col gap-1">
                <label className="text-[11px] font-semibold ink-secondary px-1">
                  Mô tả ngắn
                </label>
                <div className="surface-well rounded-xl px-3 h-9 flex items-center">
                  <input
                    type="text"
                    value={draft.description ?? ""}
                    onChange={(e) => {
                      setDraft((prev) => ({
                        ...prev,
                        description: e.target.value,
                      }));
                      setIsDirty(true);
                    }}
                    placeholder="Ghi chú triết lý chiến thuật hoặc vai trò mục tiêu..."
                    className="w-full bg-transparent text-[12.5px] ink-primary placeholder:ink-muted outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Live Weight Summary & Controls */}
            <div className="surface-elevated rounded-xl px-3 py-2 flex items-center justify-between gap-2 flex-wrap shrink-0">
              <div className="flex items-center gap-2 flex-wrap text-[11.5px]">
                <span className="ink-secondary font-medium tabular-nums">
                  Đang chấm{" "}
                  <strong className="ink-primary">
                    {weightStats.activeCount}
                  </strong>{" "}
                  chỉ số
                </span>
                <span className="ink-muted">·</span>
                <span className="ink-secondary tabular-nums">
                  Tổng trọng số{" "}
                  <strong className="ink-primary">
                    {weightStats.totalWeight.toFixed(1)}
                  </strong>
                </span>
                {weightStats.topThree.length > 0 && (
                  <>
                    <span className="ink-muted hidden sm:inline">·</span>
                    <div className="hidden sm:flex items-center gap-1">
                      {weightStats.topThree.map((item) => (
                        <span
                          key={item.key}
                          className="px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold bg-accent-soft text-accent tabular-nums"
                        >
                          {item.labelVi} {item.weight.toFixed(1)}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHideZeroWeights((v) => !v)}
                  className={`px-2.5 h-7 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    hideZeroWeights
                      ? "bg-accent-soft text-accent"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  {hideZeroWeights ? "Đang ẩn 0.0" : "Ẩn chỉ số 0.0"}
                </button>
                <button
                  type="button"
                  onClick={handleResetToFmArena}
                  className="btn-tonal px-2.5 h-7 rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  title="Đặt lại toàn bộ thanh trượt về chuẩn FM-Arena Match Engine"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Đặt lại FM-Arena</span>
                </button>
              </div>
            </div>

            {isSelectedBuiltIn && (
              <div className="surface-well rounded-xl px-3 py-2 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Shield className="w-3.5 h-3.5 text-accent shrink-0" />
                  <p className="text-[11.5px] ink-secondary truncate">
                    {isDirty
                      ? "Bạn đã chỉnh sửa bộ chuẩn — nhấn Lưu để tạo thành bộ tuỳ chỉnh mới."
                      : "Đây là bộ chuẩn hệ thống. Bạn có thể kích hoạt ngay hoặc kéo thanh trượt để tạo bản tuỳ chỉnh."}
                  </p>
                </div>
                {!isDirty && (
                  <button
                    type="button"
                    onClick={handleDuplicateBuiltIn}
                    className="btn-tonal px-2.5 h-7 rounded-lg text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Nhân bản</span>
                  </button>
                )}
              </div>
            )}

            {/* Categorized Attribute Sliders (0.0 .. 5.0, step 0.5) */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-3">
              {META_ATTR_CATEGORIES.map((category) => {
                const visibleKeys = hideZeroWeights
                  ? category.keys.filter((k) => (draft.weights[k] ?? 0) > 0)
                  : category.keys;

                if (hideZeroWeights && visibleKeys.length === 0) {
                  return null;
                }

                const activeInGroup = category.keys.filter(
                  (k) => (draft.weights[k] ?? 0) > 0
                ).length;

                return (
                  <div
                    key={category.id}
                    className="surface-elevated rounded-2xl p-3 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 px-1">
                      <div className="flex items-center gap-2 min-w-0">
                        {category.id === "physical" ? (
                          <Flame className="w-3.5 h-3.5 text-accent shrink-0" />
                        ) : (
                          <Zap className="w-3.5 h-3.5 ink-muted shrink-0" />
                        )}
                        <div className="min-w-0">
                          <h3 className="text-[12.5px] font-bold ink-primary truncate">
                            {category.labelVi}
                          </h3>
                          <p className="text-[10.5px] ink-muted truncate">
                            {category.subtitleVi}
                          </p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold surface-well ink-secondary tabular-nums shrink-0">
                        {activeInGroup}/{category.keys.length}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {visibleKeys.map((attrKey) => {
                        const rawWeight = draft.weights[attrKey] ?? 0;
                        const weight = Number.isFinite(rawWeight)
                          ? Math.min(5, Math.max(0, rawWeight))
                          : 0;
                        const isMetaCore = CORE_META_HIGHLIGHT_KEYS.has(attrKey);

                        return (
                          <div
                            key={attrKey}
                            className="surface-well rounded-xl px-3 py-2 flex flex-col gap-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[12px] font-medium ink-primary truncate">
                                  {ATTR_LABELS_VI[attrKey]}
                                </span>
                                {isMetaCore && (
                                  <span className="px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-accent-soft text-accent shrink-0">
                                    META
                                  </span>
                                )}
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums shrink-0 ${getWeightPillClass(
                                  weight,
                                  dark
                                )}`}
                              >
                                {weight.toFixed(1)}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <input
                                type="range"
                                min={0}
                                max={5}
                                step={0.5}
                                value={roundHalf(weight)}
                                onChange={(e) =>
                                  handleWeightChange(
                                    attrKey,
                                    parseFloat(e.target.value)
                                  )
                                }
                                aria-label={`Trọng số ${ATTR_LABELS_VI[attrKey]}`}
                                className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-[var(--accent)]"
                                style={{
                                  background: `linear-gradient(to right, var(--accent) ${
                                    (weight / 5) * 100
                                  }%, ${
                                    dark
                                      ? "rgba(255,255,255,0.12)"
                                      : "rgba(15,23,42,0.12)"
                                  } ${(weight / 5) * 100}%)`,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Action Bar */}
            <div className="pt-2 flex items-center justify-between gap-2 flex-wrap shrink-0">
              <div className="flex items-center gap-2">
                {isSelectedSavedCustom && (
                  <button
                    type="button"
                    onClick={handleDeleteCurrent}
                    className={`h-9 px-3 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      dark
                        ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
                        : "bg-rose-500/12 text-rose-700 hover:bg-rose-500/20"
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xoá bộ này</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-ghost h-9 px-3.5 rounded-xl text-[12.5px] cursor-pointer"
                >
                  Đóng
                </button>

                {(!isSelectedBuiltIn || isDirty) && (
                  <button
                    type="button"
                    onClick={handleSave}
                    className="btn-tonal h-9 px-3.5 rounded-xl text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {isSelectedBuiltIn
                        ? "Lưu thành bộ mới"
                        : "Lưu bộ trọng số"}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleActivateCurrent}
                  className="btn-primary h-9 px-4 rounded-xl text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isSelectedActive && !isDirty
                      ? "Đang áp dụng"
                      : "Áp dụng bộ này"}
                  </span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default RoleWeightEditorModal;
