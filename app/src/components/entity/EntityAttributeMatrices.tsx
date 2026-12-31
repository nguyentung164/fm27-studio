import React from "react";
import { Check, ChevronDown, Eye, EyeOff, Palette, Snowflake } from "lucide-react";
import type { FieldItem } from "../../types";
import {
  NEGATIVE_HIDDEN_ATTR_RX,
  SKIP_SUPERSTAR_ATTR_RX,
} from "../../utils/fieldMeta";
import {
  buildAttrDeltaChanges,
  classifyFieldForRole,
  countIrrelevantRoleFields,
  EDITOR_POSITIONS,
  filterColumnFieldsByRole,
  type computeRoleHighlightFit,
  type detectPlayerNaturalPositions,
  type EditorPositionCode,
  type EditorRoleProfile,
  type rankRolesForPosition,
  type RolePhase,
} from "../../utils/roleAttributes";
import { normalizeSearch } from "../../utils/text";
import {
  renderCompactAbilityCard,
  renderCompactAttrRow,
  renderCompactReputationCard,
  type EntityFieldRenderContext,
} from "./EntityAttrControls";
import { renderCompactFieldPanels } from "./EntityGeneralFieldRows";


/** Snowflake button that freezes / unfreezes every shown, editable field of a group. */
function GroupFreezeButton({
  ctx,
  fields,
  title,
}: {
  ctx: EntityFieldRenderContext;
  fields: FieldItem[];
  title: string;
}) {
  const { onSetFreezeFields, getFreezeRule, getValue } = ctx;
  const targets = fields.filter((f) => !f.isReadOnly);
  if (!onSetFreezeFields || targets.length === 0) return null;
  const frozenCount = targets.filter((f) => getFreezeRule(f)?.enabled).length;
  const allFrozen = frozenCount === targets.length;
  return (
    <button
      type="button"
      onClick={() =>
        void onSetFreezeFields(
          targets.map((field) => ({ field, value: getValue(field) })),
          !allFrozen
        )
      }
      title={
        allFrozen
          ? `Bỏ đóng băng ${targets.length} chỉ số đang hiện của ${title}`
          : `Đóng băng ${targets.length} chỉ số đang hiện của ${title} (chặn giảm, vẫn cho tăng)` +
            (frozenCount > 0 ? ` · đã đóng băng ${frozenCount}` : "")
      }
      aria-label={`Đóng băng nhóm ${title}`}
      className={`h-[21px] px-1.5 rounded-md inline-flex items-center gap-1 text-[10.5px] font-bold tabular-nums transition cursor-pointer ${
        allFrozen
          ? "bg-sky-500/20 text-sky-400 hover:bg-sky-500/30"
          : frozenCount > 0
          ? "surface-well text-sky-400/80 hover:text-sky-400"
          : "surface-well ink-secondary hover:text-sky-400"
      }`}
    >
      <Snowflake className="w-3 h-3" />
      {frozenCount > 0 && !allFrozen && <span>{frozenCount}</span>}
    </button>
  );
}

export interface InspectorColumnDef {
  title: string;
  primary: FieldItem[];
  secondaryTitle?: string;
  secondary: FieldItem[];
}

export interface HiddenMatrixBucketDef {
  key: "personality" | "consistency" | "risk";
  title: string;
  hint?: string;
  fields: FieldItem[];
  inverted: boolean;
  actionLabel: string;
  actionTitle: string;
}

export interface EntityThreeColumnAttrStageProps {
  ctx: EntityFieldRenderContext;
  colAbility: FieldItem[];
  colExtraNonNumeric: FieldItem[];
  inspectorColumns: InspectorColumnDef[];
  highlightMuted: boolean;
  setHighlightMuted: (v: boolean) => void;
  effectiveHighlightPos: EditorPositionCode | null;
  setHighlightPos: (p: EditorPositionCode | null) => void;
  highlightPhase: RolePhase;
  setHighlightPhase: (phase: RolePhase) => void;
  setHighlightRoleId: (id: string | null) => void;
  hideNonRoleAttrs: boolean;
  setHideNonRoleAttrs: React.Dispatch<React.SetStateAction<boolean>>;
  showRolePicker: boolean;
  setShowRolePicker: React.Dispatch<React.SetStateAction<boolean>>;
  rolePickerRef: React.RefObject<HTMLDivElement | null>;
  naturalPosMap: Map<
    EditorPositionCode,
    ReturnType<typeof detectPlayerNaturalPositions>[number]
  >;
  activeRoleProfile: EditorRoleProfile | null;
  activeRoleFit: ReturnType<typeof computeRoleHighlightFit> | null;
  activePosMeta: (typeof EDITOR_POSITIONS)[number] | null;
  rankedRolesForPos: ReturnType<typeof rankRolesForPosition>;
}

export const EntityThreeColumnAttrStage: React.FC<
  EntityThreeColumnAttrStageProps
> = ({
  ctx,
  colAbility,
  colExtraNonNumeric,
  inspectorColumns,
  highlightMuted,
  setHighlightMuted,
  effectiveHighlightPos,
  setHighlightPos,
  highlightPhase,
  setHighlightPhase,
  setHighlightRoleId,
  hideNonRoleAttrs,
  setHideNonRoleAttrs,
  showRolePicker,
  setShowRolePicker,
  rolePickerRef,
  naturalPosMap,
  activeRoleProfile,
  activeRoleFit,
  activePosMeta,
  rankedRolesForPos,
}) => {
  const { dark, isPlayer, getValue, commitBatchChanges } = ctx;

  return (
    <div className="@container space-y-2.5">
      {/* Compact CA / Recommended CA / PA Highlight Strip */}
      {colAbility.length > 0 && (
        <div className="grid grid-cols-1 @[560px]:grid-cols-3 gap-2.5">
          {colAbility.map((f) => renderCompactAbilityCard(ctx, f))}
        </div>
      )}

      {/* FM / FMRTE Position & Role Attribute Highlight Toolbar (Player Attributes Tab) */}
      {isPlayer && (
        <div className="surface-card rounded-xl px-3 py-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ink-secondary mr-1 shrink-0">
                <Palette className="w-3.5 h-3.5 text-accent" />
                Tô màu vị trí
              </span>

              <button
                type="button"
                onClick={() => {
                  setHighlightMuted(true);
                  setShowRolePicker(false);
                }}
                className={`h-6 px-2 rounded-md text-[10.5px] font-semibold transition cursor-pointer shrink-0 ${
                  highlightMuted
                    ? "bg-accent-soft text-accent font-bold"
                    : "surface-well ink-muted hover:text-[var(--ink-primary)]"
                }`}
                title="Tắt tô màu chỉ số theo vị trí"
              >
                Tắt
              </button>

              {EDITOR_POSITIONS.map((pos) => {
                const isSelected = !highlightMuted && effectiveHighlightPos === pos.code;
                const nat = naturalPosMap.get(pos.code);
                const natLabel =
                  nat?.tier === "natural"
                    ? `Sở trường ${nat.rating}/20`
                    : nat?.tier === "accomplished"
                    ? `Đá tốt ${nat.rating}/20`
                    : nat
                    ? `Đá được ${nat.rating}/20`
                    : null;
                return (
                  <button
                    key={pos.code}
                    type="button"
                    onClick={() => {
                      setShowRolePicker(false);
                      if (isSelected) {
                        setHighlightMuted(true);
                      } else {
                        setHighlightMuted(false);
                        setHighlightPos(pos.code);
                        setHighlightRoleId(null);
                      }
                    }}
                    title={`${pos.shortLabel} · ${pos.nameVi} (${pos.fmLabel})${
                      natLabel ? ` — ${natLabel}` : ""
                    }`}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-semibold inline-flex items-center gap-1 transition cursor-pointer shrink-0 ${
                      isSelected
                        ? "bg-accent-soft text-accent font-bold"
                        : nat
                        ? "surface-elevated ink-primary hover:bg-[var(--bg-elevated-hover)]"
                        : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {nat && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          nat.tier === "natural"
                            ? dark
                              ? "bg-emerald-400"
                              : "bg-emerald-500"
                            : dark
                            ? "bg-sky-400"
                            : "bg-sky-500"
                        }`}
                      />
                    )}
                    <span>{pos.shortLabel}</span>
                    {nat && (
                      <span
                        className={`text-[9.5px] tabular-nums ${
                          isSelected ? "opacity-85" : "ink-muted"
                        }`}
                      >
                        {nat.rating}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {!highlightMuted &&
              activeRoleProfile &&
              activeRoleFit &&
              (() => {
                const allMatrixAttrs = inspectorColumns.flatMap((c) => [
                  ...c.primary,
                  ...c.secondary,
                ]);
                const irrelevantCount = countIrrelevantRoleFields(
                  allMatrixAttrs,
                  activeRoleProfile
                );
                const relevantCount = allMatrixAttrs.length - irrelevantCount;
                return (
                  <div className="flex flex-wrap items-center gap-2 text-[10.5px] shrink-0">
                    <span className="inline-flex items-center gap-1 font-semibold ink-secondary">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          dark ? "bg-emerald-400" : "bg-emerald-500"
                        }`}
                      />
                      <span>Chính</span>
                      <span className="tabular-nums ink-muted">
                        ({activeRoleFit.matchedKey})
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold ink-secondary">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          dark ? "bg-sky-400" : "bg-sky-500"
                        }`}
                      />
                      <span>Phụ</span>
                      <span className="tabular-nums ink-muted">
                        ({activeRoleFit.matchedPref})
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-pressed={hideNonRoleAttrs}
                      onClick={() => setHideNonRoleAttrs((v) => !v)}
                      title={
                        hideNonRoleAttrs
                          ? `Đang chỉ hiển thị ${relevantCount} chỉ số Chính/Phụ của ${activeRoleProfile.code} (${activeRoleProfile.nameVi}) — bấm để hiện lại đầy đủ ${allMatrixAttrs.length} chỉ số`
                          : `Ẩn ${irrelevantCount} chỉ số không liên quan đến vai trò ${activeRoleProfile.code} (${activeRoleProfile.nameVi}) — tự cập nhật linh động khi đổi vị trí`
                      }
                      className={`h-6 px-2 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
                        hideNonRoleAttrs
                          ? "bg-accent-soft text-accent font-bold"
                          : "surface-well ink-secondary hover:text-[var(--ink-primary)] hover:bg-[var(--bg-elevated)]"
                      }`}
                    >
                      {hideNonRoleAttrs ? (
                        <Eye className="w-3 h-3 shrink-0" />
                      ) : (
                        <EyeOff className="w-3 h-3 shrink-0" />
                      )}
                      <span>Chỉ Chính/Phụ</span>
                      {irrelevantCount > 0 && (
                        <span
                          className={`tabular-nums text-[9.5px] ${
                            hideNonRoleAttrs ? "opacity-85" : "ink-muted"
                          }`}
                        >
                          {hideNonRoleAttrs
                            ? `· ẩn ${irrelevantCount}`
                            : `(${relevantCount}/${allMatrixAttrs.length})`}
                        </span>
                      )}
                    </button>
                  </div>
                );
              })()}
          </div>

          {!highlightMuted &&
            activeRoleProfile &&
            activeRoleFit &&
            (() => {
              const displayedMatrixFields = inspectorColumns.flatMap((c) => [
                ...c.primary,
                ...c.secondary,
              ]);
              const displayedEditableAttrs = displayedMatrixFields.filter((f) => {
                if (f.isReadOnly || f.semanticType !== "attr20") return false;
                const normName = normalizeSearch(f.name);
                if (
                  NEGATIVE_HIDDEN_ATTR_RX.test(normName) ||
                  SKIP_SUPERSTAR_ATTR_RX.test(normName)
                ) {
                  return false;
                }
                return true;
              });
              const roleAllEditable = displayedEditableAttrs.filter(
                (f) => classifyFieldForRole(f, activeRoleProfile) !== null
              );
              const roleKeyEditable = displayedEditableAttrs.filter(
                (f) => classifyFieldForRole(f, activeRoleProfile) === "key"
              );
              const fitScoreTone = (score: number) => {
                if (score >= 80) {
                  return {
                    text: dark ? "text-emerald-400" : "text-emerald-600",
                    pill: dark
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700",
                    bar: dark ? "#34d399" : "#10b981",
                  };
                }
                if (score >= 68) {
                  return {
                    text: dark ? "text-sky-400" : "text-sky-600",
                    pill: dark
                      ? "bg-sky-500/15 text-sky-300"
                      : "bg-sky-500/14 text-sky-700",
                    bar: dark ? "#38bdf8" : "#0284c7",
                  };
                }
                if (score >= 55) {
                  return {
                    text: dark ? "text-amber-400" : "text-amber-600",
                    pill: dark
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-amber-500/14 text-amber-700",
                    bar: dark ? "#fbbf24" : "#d97706",
                  };
                }
                return {
                  text: "ink-muted",
                  pill: "surface-elevated ink-muted",
                  bar: dark ? "rgba(148,163,184,0.45)" : "rgba(100,116,139,0.45)",
                };
              };

              const activeTone = fitScoreTone(activeRoleFit.score);

              return (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted shrink-0">
                      Vai trò
                    </span>

                    {/* FM27 Dual-Phase Toggle: In-Possession (40 roles) vs Out-of-Possession (39 roles) */}
                    <div
                      role="group"
                      aria-label="Pha chiến thuật FM27"
                      className="surface-well p-0.5 rounded-xl inline-flex items-center gap-0.5 shrink-0"
                    >
                      <button
                        type="button"
                        aria-pressed={highlightPhase === "ip"}
                        onClick={() => {
                          if (highlightPhase !== "ip") {
                            setHighlightPhase("ip");
                            setHighlightRoleId(null);
                            setShowRolePicker(false);
                          }
                        }}
                        title="Vai trò Khi có bóng (In Possession — 40 vai trò FM27)"
                        className={`h-7 px-2 rounded-lg text-[10.5px] font-bold transition cursor-pointer ${
                          highlightPhase === "ip"
                            ? "bg-accent-soft text-accent"
                            : "ink-muted hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        Có bóng
                      </button>
                      <button
                        type="button"
                        aria-pressed={highlightPhase === "oop"}
                        onClick={() => {
                          if (highlightPhase !== "oop") {
                            setHighlightPhase("oop");
                            setHighlightRoleId(null);
                            setShowRolePicker(false);
                          }
                        }}
                        title="Vai trò Khi không bóng (Out of Possession — 39 vai trò FM27)"
                        className={`h-7 px-2 rounded-lg text-[10.5px] font-bold transition cursor-pointer ${
                          highlightPhase === "oop"
                            ? "bg-accent-soft text-accent"
                            : "ink-muted hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        Không bóng
                      </button>
                    </div>

                    {/* Custom Zero-Border Frosted-Glass Role Selector */}
                    <div ref={rolePickerRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setShowRolePicker((o) => !o)}
                        aria-label="Chọn vai trò để tô màu chỉ số"
                        aria-haspopup="listbox"
                        aria-expanded={showRolePicker}
                        className={`h-8 pl-1.5 pr-2.5 rounded-xl inline-flex items-center gap-2 transition cursor-pointer ${
                          showRolePicker
                            ? "surface-elevated"
                            : "surface-well hover:bg-[var(--bg-elevated)]"
                        }`}
                      >
                        <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10.5px] font-bold tracking-wide shrink-0">
                          {activeRoleProfile.code}
                        </span>
                        <span className="text-[12px] font-semibold ink-primary truncate max-w-[185px]">
                          {activeRoleProfile.nameVi}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums shrink-0 ${activeTone.pill}`}
                        >
                          {activeRoleFit.score}%
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 ink-muted transition-transform shrink-0 ${
                            showRolePicker ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {showRolePicker && (
                        <div
                          role="listbox"
                          aria-label="Danh sách vai trò theo vị trí"
                          className="surface-modal absolute left-0 top-9.5 z-40 w-[392px] max-w-[calc(100vw-2rem)] rounded-2xl p-2 animate-enter"
                        >
                          <div className="px-2 pb-1.5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[11px] font-bold uppercase tracking-wider ink-primary truncate">
                                {activePosMeta
                                  ? `${activePosMeta.shortLabel} · ${activePosMeta.nameVi}`
                                  : effectiveHighlightPos}
                              </span>
                              {activePosMeta && (
                                <span className="text-[10px] font-semibold ink-muted">
                                  ({activePosMeta.fmLabel} ·{" "}
                                  {highlightPhase === "oop"
                                    ? "Không bóng"
                                    : "Có bóng"}
                                  )
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-medium ink-muted shrink-0">
                              Xếp theo % phù hợp
                            </span>
                          </div>

                          <div className="max-h-[340px] overflow-y-auto space-y-0.5 pr-0.5">
                            {rankedRolesForPos.map((item) => {
                              const isCurrent = item.profile.id === activeRoleProfile.id;
                              const tone = fitScoreTone(item.fit.score);
                              return (
                                <React.Fragment key={item.profile.id}>
                                  {item.isOverview && (
                                    <div className="px-2.5 pt-2 pb-0.5 text-[9.5px] font-bold uppercase tracking-wider ink-muted">
                                      Tổng quan vị trí
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    role="option"
                                    aria-selected={isCurrent}
                                    onClick={() => {
                                      setHighlightRoleId(item.profile.id);
                                      setShowRolePicker(false);
                                    }}
                                    className={`w-full text-left px-2 py-2 rounded-xl transition cursor-pointer flex items-center gap-2.5 ${
                                      isCurrent ? "bg-accent-soft" : "row-interactive"
                                    }`}
                                  >
                                    {/* Role Code Anchor Badge */}
                                    <span
                                      className={`w-12 h-7 rounded-lg flex items-center justify-center text-[10px] font-bold tracking-wide shrink-0 ${
                                        isCurrent
                                          ? "bg-accent"
                                          : "surface-elevated ink-secondary"
                                      }`}
                                    >
                                      {item.profile.code}
                                    </span>

                                    {/* Vietnamese + English + Counts */}
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span
                                          className={`text-[12px] font-semibold truncate ${
                                            isCurrent ? "text-accent" : "ink-primary"
                                          }`}
                                        >
                                          {item.profile.nameVi}
                                        </span>
                                        {item.isBestMatch && (
                                          <span
                                            className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold leading-none shrink-0 ${
                                              dark
                                                ? "bg-emerald-500/18 text-emerald-300"
                                                : "bg-emerald-500/16 text-emerald-800"
                                            }`}
                                          >
                                            Gợi ý nhất
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10.5px] ink-muted flex items-center gap-1.5 truncate mt-0.5">
                                        <span className="truncate">
                                          {item.profile.nameEn}
                                        </span>
                                        <span>·</span>
                                        <span className="tabular-nums shrink-0">
                                          {item.fit.matchedKey} chính · {item.fit.matchedPref}{" "}
                                          phụ
                                        </span>
                                      </div>
                                    </div>

                                    {/* Live Suitability % + Mini Tonal Bar + Check */}
                                    <div className="shrink-0 flex items-center gap-2">
                                      <div className="w-[68px] flex flex-col items-end">
                                        <div className="flex items-baseline gap-1">
                                          <span
                                            className={`text-[12.5px] font-bold tabular-nums leading-none ${tone.text}`}
                                          >
                                            {item.fit.score}%
                                          </span>
                                          {item.fit.keyAvg > 0 && (
                                            <span className="text-[9.5px] font-medium tabular-nums ink-muted leading-none">
                                              {item.fit.keyAvg}
                                            </span>
                                          )}
                                        </div>
                                        <div className="w-full h-1.5 rounded-full surface-well overflow-hidden mt-1">
                                          <div
                                            className="h-full rounded-full transition-all"
                                            style={{
                                              width: `${Math.max(
                                                4,
                                                Math.min(100, item.fit.score)
                                              )}%`,
                                              backgroundColor: tone.bar,
                                            }}
                                          />
                                        </div>
                                      </div>
                                      <Check
                                        className={`w-3.5 h-3.5 shrink-0 ${
                                          isCurrent
                                            ? "text-accent opacity-100"
                                            : "opacity-0"
                                        }`}
                                      />
                                    </div>
                                  </button>
                                </React.Fragment>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Compact Key / Preferable Average Capsule */}
                    <span
                      className="surface-elevated h-7 px-2.5 rounded-xl inline-flex items-center gap-2 text-[10.5px] font-semibold ink-secondary tabular-nums"
                      title={`Trung bình chỉ số Chính: ${activeRoleFit.keyAvg}/20 · Trung bình chỉ số Phụ: ${activeRoleFit.prefAvg}/20`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <span className="ink-muted">TB Chính</span>
                        <span
                          className={
                            dark
                              ? "text-emerald-300 font-bold"
                              : "text-emerald-700 font-bold"
                          }
                        >
                          {activeRoleFit.keyAvg}
                        </span>
                      </span>
                      {activeRoleFit.prefAvg > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <span className="ink-muted">· Phụ</span>
                          <span
                            className={
                              dark ? "text-sky-300 font-bold" : "text-sky-700 font-bold"
                            }
                          >
                            {activeRoleFit.prefAvg}
                          </span>
                        </span>
                      )}
                    </span>
                  </div>

                  {roleAllEditable.length > 0 && (
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] font-semibold uppercase tracking-wider ink-muted mr-0.5">
                        Bộ chỉ số vai trò:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const changes = buildAttrDeltaChanges(
                            roleAllEditable,
                            getValue,
                            -1
                          );
                          if (changes.length > 0) commitBatchChanges(changes);
                        }}
                        title={`Giảm -1 cho ${roleAllEditable.length} chỉ số Chính & Phụ của ${activeRoleProfile.code} (${activeRoleProfile.nameVi})`}
                        className="surface-well h-[22px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--ink-primary)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const changes = buildAttrDeltaChanges(
                            roleAllEditable,
                            getValue,
                            1
                          );
                          if (changes.length > 0) commitBatchChanges(changes);
                        }}
                        title={`Tăng +1 cho ${roleAllEditable.length} chỉ số Chính & Phụ của ${activeRoleProfile.code} (${activeRoleProfile.nameVi})`}
                        className="surface-well h-[22px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--accent)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                      >
                        +1
                      </button>
                      {roleKeyEditable.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            commitBatchChanges(
                              roleKeyEditable.map((field) => ({
                                field,
                                value: "20",
                              }))
                            )
                          }
                          title={`Đặt ${roleKeyEditable.length} chỉ số CHÍNH của vai trò ${activeRoleProfile.code} lên 20`}
                          className={`h-[22px] px-2 rounded-md text-[10.5px] font-semibold transition cursor-pointer ${
                            dark
                              ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                              : "bg-emerald-500/14 text-emerald-800 hover:bg-emerald-500/24"
                          }`}
                        >
                          Max 20 Chính
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
        </div>
      )}

      {/* Container-Aware 1/2/3-Column FM Attribute Matrix (Zero Overflow Regardless of Sidebar Width!) */}
      <div className="grid grid-cols-1 @[560px]:grid-cols-2 @[820px]:grid-cols-3 gap-2.5">
        {inspectorColumns.map((col) => {
          const filterByRoleActive = Boolean(
            isPlayer && !highlightMuted && activeRoleProfile && hideNonRoleAttrs
          );
          const totalColCount = col.primary.length + col.secondary.length;
          const visiblePrimary = filterColumnFieldsByRole(
            col.primary,
            activeRoleProfile,
            filterByRoleActive
          );
          const visibleSecondary = filterColumnFieldsByRole(
            col.secondary,
            activeRoleProfile,
            filterByRoleActive
          );
          const allColFields = [...visiblePrimary, ...visibleSecondary];
          const editableAttr20 = allColFields.filter((f) => {
            if (f.isReadOnly || f.semanticType !== "attr20") return false;
            if (isPlayer) {
              const normName = normalizeSearch(f.name);
              if (
                NEGATIVE_HIDDEN_ATTR_RX.test(normName) ||
                SKIP_SUPERSTAR_ATTR_RX.test(normName)
              ) {
                return false;
              }
            }
            return true;
          });

          return (
            <div
              key={col.title}
              className="surface-card rounded-xl overflow-hidden flex flex-col min-w-0"
            >
              <div className="surface-elevated px-3 py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                    {col.title}
                  </span>
                  <span className="text-[10.5px] font-semibold tabular-nums ink-muted">
                    {filterByRoleActive
                      ? `${allColFields.length}/${totalColCount}`
                      : allColFields.length}
                  </span>
                </div>
                {(editableAttr20.length > 0 || allColFields.some((f) => !f.isReadOnly)) && (
                  <div className="inline-flex items-center gap-1 shrink-0">
                    <GroupFreezeButton ctx={ctx} fields={allColFields} title={col.title} />
                    {editableAttr20.length > 0 && (<>
                    <button
                      type="button"
                      onClick={() => {
                        const changes = buildAttrDeltaChanges(
                          editableAttr20,
                          getValue,
                          -1
                        );
                        if (changes.length > 0) commitBatchChanges(changes);
                      }}
                      title={`Giảm -1 cho các chỉ số trong cột ${col.title}`}
                      aria-label={`Giảm -1 cột ${col.title}`}
                      className="surface-well h-[21px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--ink-primary)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                    >
                      -1
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const changes = buildAttrDeltaChanges(
                          editableAttr20,
                          getValue,
                          1
                        );
                        if (changes.length > 0) commitBatchChanges(changes);
                      }}
                      title={`Tăng +1 cho các chỉ số trong cột ${col.title}`}
                      aria-label={`Tăng +1 cột ${col.title}`}
                      className="surface-well h-[21px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--accent)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitBatchChanges(
                          editableAttr20.map((field) => ({ field, value: "20" }))
                        )
                      }
                      title={
                        isPlayer
                          ? "Đặt các chỉ số tích cực trong cột này lên 20 (bỏ qua Độ lập dị & chỉ số ẩn tiêu cực)"
                          : "Đặt tất cả chỉ số trong cột này lên 20"
                      }
                      className="px-1.5 h-[21px] rounded-md text-[10.5px] font-semibold ink-secondary hover:text-[var(--accent)] hover:bg-[var(--bg-row-hover)] transition cursor-pointer"
                    >
                      Max 20
                    </button>
                    </>)}
                  </div>
                )}
              </div>

              {allColFields.length === 0 ? (
                <div className="py-7 px-3 text-center space-y-2">
                  <div className="text-[11.5px] ink-muted">
                    {filterByRoleActive && totalColCount > 0
                      ? "Không có chỉ số Chính/Phụ ở cột này"
                      : "Không có chỉ số trong nhóm này"}
                  </div>
                  {filterByRoleActive && totalColCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setHideNonRoleAttrs(false)}
                      className="btn-tonal h-6 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3 h-3 text-accent" />
                      <span>Hiện đủ {totalColCount}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="p-1 flex flex-col gap-0.5">
                  {visiblePrimary.map((f) =>
                    renderCompactAttrRow(
                      ctx,
                      f,
                      false,
                      isPlayer ? classifyFieldForRole(f, activeRoleProfile) : null
                    )
                  )}
                  {visibleSecondary.length > 0 && (
                    <>
                      {col.secondaryTitle && (
                        <div className="px-2 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider ink-muted">
                          {col.secondaryTitle}
                        </div>
                      )}
                      {visibleSecondary.map((f) =>
                        renderCompactAttrRow(
                          ctx,
                          f,
                          false,
                          isPlayer ? classifyFieldForRole(f, activeRoleProfile) : null
                        )
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Non-numeric fields that landed on attributes/coaching tab render cleanly as compact rows */}
      {colExtraNonNumeric.length > 0 &&
        renderCompactFieldPanels(ctx, colExtraNonNumeric, "Thông tin bổ sung")}
    </div>
  );
};

export interface EntityHiddenAttrMatrixStageProps {
  ctx: EntityFieldRenderContext;
  hiddenReputationFields: FieldItem[];
  hiddenMatrixBuckets: HiddenMatrixBucketDef[];
  hiddenOtherFields: FieldItem[];
}

export const EntityHiddenAttrMatrixStage: React.FC<
  EntityHiddenAttrMatrixStageProps
> = ({ ctx, hiddenReputationFields, hiddenMatrixBuckets, hiddenOtherFields }) => {
  const { dark, getValue, commitBatchChanges } = ctx;

  return (
    <div className="@container space-y-2.5">
      {/* Compact Equal-Height Reputation Strip (0–10,000) */}
      {hiddenReputationFields.length > 0 && (
        <div
          className={`grid items-stretch gap-2.5 ${
            hiddenReputationFields.length === 1
              ? "grid-cols-1"
              : hiddenReputationFields.length === 2
              ? "grid-cols-1 @[560px]:grid-cols-2"
              : "grid-cols-1 @[560px]:grid-cols-2 @[820px]:grid-cols-3"
          }`}
        >
          {hiddenReputationFields.map((f) => renderCompactReputationCard(ctx, f))}
        </div>
      )}

      {/* Container-Aware Equal-Height Hidden Attributes Matrix */}
      <div
        className={`grid items-stretch gap-2.5 ${
          hiddenMatrixBuckets.length === 1
            ? "grid-cols-1"
            : hiddenMatrixBuckets.length === 2
            ? "grid-cols-1 @[560px]:grid-cols-2"
            : "grid-cols-1 @[560px]:grid-cols-2 @[820px]:grid-cols-3"
        }`}
      >
        {hiddenMatrixBuckets.map((bucket) => {
          const editableFields = bucket.fields.filter((f) => !f.isReadOnly);

          return (
            <div
              key={bucket.key}
              className="surface-card rounded-xl overflow-hidden flex flex-col min-w-0 h-full"
            >
              <div className="surface-elevated px-3 py-2 flex items-center justify-between gap-2 min-h-[36px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`text-[11px] font-bold uppercase tracking-wider ${
                      bucket.hint ? "shrink-0" : "truncate"
                    } ${
                      bucket.inverted
                        ? dark
                          ? "text-[#fb7185]"
                          : "text-[#e11d48]"
                        : "ink-secondary"
                    }`}
                    title={bucket.title}
                  >
                    {bucket.title}
                  </span>
                  <span className="text-[10.5px] font-semibold tabular-nums ink-muted shrink-0">
                    {bucket.fields.length}
                  </span>
                  {bucket.hint && (
                    <span
                      className="text-[10px] font-medium ink-muted truncate"
                      title={bucket.hint}
                    >
                      · {bucket.hint}
                    </span>
                  )}
                </div>

                {editableFields.length > 0 && (
                  <div className="inline-flex items-center gap-1 shrink-0">
                    <GroupFreezeButton ctx={ctx} fields={bucket.fields} title={bucket.title} />
                    <button
                      type="button"
                      onClick={() => {
                        const changes = buildAttrDeltaChanges(
                          editableFields,
                          getValue,
                          -1
                        );
                        if (changes.length > 0) commitBatchChanges(changes);
                      }}
                      title={`Giảm -1 cho nhóm ${bucket.title}`}
                      aria-label={`Giảm -1 nhóm ${bucket.title}`}
                      className="surface-well h-[21px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--ink-primary)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                    >
                      -1
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const changes = buildAttrDeltaChanges(
                          editableFields,
                          getValue,
                          1
                        );
                        if (changes.length > 0) commitBatchChanges(changes);
                      }}
                      title={`Tăng +1 cho nhóm ${bucket.title}`}
                      aria-label={`Tăng +1 nhóm ${bucket.title}`}
                      className="surface-well h-[21px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--accent)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitBatchChanges(
                          editableFields.map((field) => ({
                            field,
                            value: bucket.inverted
                              ? String(Math.max(field.min ?? 1, 1))
                              : String(field.max ?? 20),
                          }))
                        )
                      }
                      title={bucket.actionTitle}
                      className={
                        bucket.inverted
                          ? `px-2 py-0.5 rounded-full text-[10.5px] font-semibold transition cursor-pointer shrink-0 ${
                              dark
                                ? "bg-emerald-500/15 text-[#30d158] hover:bg-emerald-500/25"
                                : "bg-emerald-500/14 text-[#15803d] hover:bg-emerald-500/22"
                            }`
                          : bucket.key === "personality"
                          ? "px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold hover:brightness-110 transition cursor-pointer shrink-0"
                          : "px-2 py-0.5 rounded-full surface-well ink-secondary hover:text-[var(--accent)] text-[10.5px] font-semibold transition cursor-pointer shrink-0"
                      }
                    >
                      {bucket.actionLabel}
                    </button>
                  </div>
                )}
              </div>

              <div className="p-1 flex-1 flex flex-col gap-0.5">
                {bucket.fields.map((f) =>
                  renderCompactAttrRow(ctx, f, bucket.inverted)
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Non-1..20 / non-reputation hidden fields rendered below so zero fields vanish */}
      {hiddenOtherFields.length > 0 &&
        renderCompactFieldPanels(ctx, hiddenOtherFields, "Chỉ số ẩn bổ sung")}
    </div>
  );
};
