import { useState } from "react";
import { Check, ChevronDown, Lightbulb, Plus, ShieldAlert, ThumbsUp, X } from "lucide-react";
import type { FieldItem } from "../../types";
import {
  CORE_TRAIT_COUNT,
  TRAIT_ROLE_LABELS,
  type TraitRoleOption,
  disableAvoidChanges,
  enableSuggestionChanges,
  suggestTraitsForPlayer,
  type TraitSuggestion,
} from "../../utils/traitSuggestions";

interface TraitSuggestionsPanelProps {
  fields: readonly FieldItem[];
  getValue: (field: FieldItem) => string;
  isGk: boolean;
  readOnly: boolean;
  /** Identifies the player so the chosen role is remembered for the session. */
  playerKey?: string | number | null;
  /** Same draft/write path as the regular trait toggles (batched so conflicts flip together). */
  onApply: (changes: Array<{ field: FieldItem; value: string }>) => void;
}

const MAX_SUGGESTED_ACTIVE = 6;
const VISIBLE_ROLE_CHIPS = 6;

/** Session memory of the role picked per player (survives panel remounts / tab switches). */
const chosenRoleByPlayer = new Map<string, string>();

const fitText = (fit: number | null) => (fit === null ? "—" : `${fit}%`);
const fitTone = (fit: number | null) =>
  fit === null ? "ink-muted" : fit >= 70 ? "text-emerald-500" : fit >= 55 ? "text-accent" : "ink-muted";

/** "Gợi ý theo vai trò" card shown above the player trait toggles. */
export function TraitSuggestionsPanel({ fields, getValue, isGk, readOnly, playerKey, onApply }: TraitSuggestionsPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showAllRoles, setShowAllRoles] = useState(false);
  const memoKey = playerKey == null ? null : String(playerKey);
  const [, setRoleVersion] = useState(0);
  const roleId = chosenRoleByPlayer.get(memoKey ?? "") ?? null;
  const result = suggestTraitsForPlayer(fields, { getValue, isGk, roleId });

  if (result.totalTraits === 0 || (result.recommend.length === 0 && result.avoid.length === 0)) return null;

  const selected = result.selectedRole;
  const bestId = result.roles[0]?.id;
  const pickRole = (option: TraitRoleOption) => {
    chosenRoleByPlayer.set(memoKey ?? "", option.id);
    setRoleVersion((v) => v + 1);
  };
  const visibleRoles = showAllRoles ? result.roles : result.roles.slice(0, VISIBLE_ROLE_CHIPS);
  // Keep the selected role visible even when it ranks below the fold.
  if (!showAllRoles && selected && !visibleRoles.some((r) => r.id === selected.id)) visibleRoles.push(selected);
  const hiddenCount = result.roles.length - visibleRoles.length;
  const roleName = selected?.nameVi ?? "";
  const enableAll = enableSuggestionChanges(result.recommend);
  const enableCore = enableSuggestionChanges(result.recommend, { coreOnly: true });
  const disableAvoid = disableAvoidChanges(result.avoid);
  const recommendOn = result.recommend.filter((s) => s.active).length;
  const avoidOn = result.avoid.filter((s) => s.active).length;
  const tooMany = result.activeCount > MAX_SUGGESTED_ACTIVE;

  const toggle = (s: TraitSuggestion) => {
    if (readOnly || s.field.isReadOnly) return;
    onApply(s.active
      ? [{ field: s.field, value: "false" }]
      : enableSuggestionChanges([s]));
  };
  const bulkButton = (label: string, count: number, changes: typeof enableAll, tone: "accent" | "rose", title: string) => (
    <button
      type="button"
      disabled={readOnly || changes.length === 0}
      onClick={() => onApply(changes)}
      title={title}
      className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
        tone === "accent" ? "bg-accent-soft text-accent hover:brightness-110" : "bg-rose-500/12 text-rose-500 hover:bg-rose-500/20"
      }`}
    >
      {tone === "accent" ? <Plus className="size-3.5" /> : <X className="size-3.5" />}
      {label}
      <span className="tabular-nums opacity-80">{count}</span>
    </button>
  );

  return (
    <section className="surface-card rounded-xl p-3" aria-label="Gợi ý đặc điểm theo vai trò">
      <header className="flex flex-wrap items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Lightbulb className="size-4" />
        </span>
        <div className="min-w-0">
          <h3 className="text-[12.5px] font-bold ink-primary leading-tight">Gợi ý đặc điểm theo vai trò khi có bóng</h3>
          {selected && (
            <div className="mt-0.5 text-[10.5px] ink-secondary" title={`${selected.name} · ${TRAIT_ROLE_LABELS[selected.group]} · Độ phù hợp ước tính theo chỉ số`}>
              {selected.nameVi}
              <span className={`ml-1 font-semibold tabular-nums ${fitTone(selected.fit)}`}>{fitText(selected.fit)}</span>
              {selected.id === bestId && selected.fit !== null && <span className="ml-1 ink-muted">· hợp nhất</span>}
            </div>
          )}
        </div>
        <span
          className={`ml-auto rounded-lg px-2 py-1 text-[11px] tabular-nums ${tooMany ? "bg-amber-500/12 text-amber-500" : "surface-well ink-secondary"}`}
          title={tooMany ? `Nhiều hơn ${MAX_SUGGESTED_ACTIVE} đặc điểm — cân nhắc bớt những cái không hợp vai trò` : "Số đặc điểm đang bật"}
        >
          Đang bật <span className="font-semibold">{result.activeCount}</span>/{result.totalTraits}
        </span>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Mở gợi ý" : "Thu gọn gợi ý"}
          className="btn-ghost flex size-7 items-center justify-center rounded-lg cursor-pointer"
        >
          <ChevronDown className={`size-4 transition-transform ${collapsed ? "-rotate-90" : ""}`} />
        </button>
      </header>

      {!collapsed && (
        <>
          {result.roles.length > 1 && (
            <div className="mt-2.5 flex items-center gap-1.5" role="radiogroup" aria-label="Chọn vai trò">
              <span className="shrink-0 text-[10.5px] font-medium ink-muted">Vai trò</span>
              <div className={`flex min-w-0 flex-1 gap-1 ${showAllRoles ? "flex-wrap" : "overflow-x-auto"}`}>
                {visibleRoles.map((option) => {
                  const active = option.id === selected?.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => pickRole(option)}
                      title={`${option.name} · ${TRAIT_ROLE_LABELS[option.group]} · độ hợp ${fitText(option.fit)}`}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] transition cursor-pointer ${
                        active ? "bg-accent-soft text-accent font-semibold" : "surface-well ink-secondary hover:brightness-110"
                      }`}
                    >
                      <span className="whitespace-nowrap">{option.nameVi}</span>
                      <span className={`tabular-nums text-[10px] ${active ? "" : fitTone(option.fit)}`}>{fitText(option.fit)}</span>
                    </button>
                  );
                })}
              </div>
              {(hiddenCount > 0 || showAllRoles) && (
                <button
                  type="button"
                  onClick={() => setShowAllRoles((v) => !v)}
                  aria-expanded={showAllRoles}
                  className="btn-ghost shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium ink-secondary cursor-pointer"
                >
                  {showAllRoles ? "Thu gọn" : `Thêm ${hiddenCount}`}
                </button>
              )}
            </div>
          )}

          <div className="mt-3 grid gap-2.5 lg:grid-cols-[3fr_2fr]">
            {/* Recommended */}
            <div className="surface-well flex flex-col rounded-xl p-2.5">
              <div className="mb-2 flex items-center gap-1.5">
                <ThumbsUp className="size-3.5 text-accent" />
                <span className="text-[11.5px] font-semibold ink-primary">Nên có</span>
                <span className="text-[10.5px] tabular-nums ink-muted">{recommendOn}/{result.recommend.length} đã bật</span>
              </div>
              <div className="flex flex-1 flex-wrap content-start gap-1.5">
                {result.recommend.map((s) => {
                  const conflictNote = !s.active && s.conflicts.length > 0
                    ? `\nSẽ tắt: ${s.conflicts.map((f) => f.name).join(", ")}`
                    : "";
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={readOnly || s.field.isReadOnly}
                      onClick={() => toggle(s)}
                      aria-pressed={s.active}
                      title={`${s.active ? "Đang bật — bấm để tắt" : "Bấm để bật"} · hợp với ${s.roles.join(", ")}${s.core ? " · cốt lõi" : ""}${conflictNote}`}
                      className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-[11.5px] transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        s.active ? "bg-accent-soft text-accent font-medium" : "surface-card ink-primary hover:brightness-110"
                      }`}
                    >
                      {s.active ? <Check className="size-3 shrink-0" /> : <Plus className="size-3 shrink-0 text-accent" />}
                      <span className="truncate">{s.label}</span>
                      {s.core && <span className="shrink-0 text-[9.5px] font-bold text-amber-500" aria-label="cốt lõi">★</span>}
                      {!s.active && s.conflicts.length > 0 && <span className="shrink-0 text-[10px] text-amber-500">⇄</span>}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {bulkButton("Bật cốt lõi ★", enableCore.filter((c) => c.value === "true").length, enableCore, "accent",
                  `Bật ${CORE_TRAIT_COUNT} gợi ý quan trọng nhất cho vai trò ${roleName}`)}
                {bulkButton("Bật tất cả gợi ý", enableAll.filter((c) => c.value === "true").length, enableAll, "accent",
                  "Bật mọi gợi ý chưa bật; đặc điểm mâu thuẫn sẽ tự tắt")}
              </div>
            </div>

            {/* To avoid */}
            <div className="surface-well flex flex-col rounded-xl p-2.5">
              <div className="mb-2 flex items-center gap-1.5">
                <ShieldAlert className="size-3.5 text-rose-500" />
                <span className="text-[11.5px] font-semibold ink-primary">Nên tránh</span>
                <span className={`text-[10.5px] tabular-nums ${avoidOn > 0 ? "text-rose-500" : "ink-muted"}`}>
                  {avoidOn > 0 ? `${avoidOn} đang bật` : "không có cái nào đang bật"}
                </span>
              </div>
              <div className="flex flex-1 flex-wrap content-start gap-1.5">
                {result.avoid.map((s) => s.active ? (
                  <button
                    key={s.id}
                    type="button"
                    disabled={readOnly || s.field.isReadOnly}
                    onClick={() => toggle(s)}
                    title={`Đang bật — không hợp với ${s.roles.join(", ")}. Bấm để tắt.`}
                    className="inline-flex max-w-full items-center gap-1 rounded-full bg-rose-500/12 px-2 py-1 text-[11.5px] font-medium text-rose-500 transition cursor-pointer hover:bg-rose-500/20 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <X className="size-3 shrink-0" />
                    <span className="truncate">{s.label}</span>
                  </button>
                ) : (
                  <span
                    key={s.id}
                    title={`Không hợp với ${s.roles.join(", ")} — đang tắt`}
                    className="inline-flex max-w-full items-center gap-1 rounded-full surface-card px-2 py-1 text-[11.5px] ink-muted"
                  >
                    <Check className="size-3 shrink-0 opacity-60" />
                    <span className="truncate">{s.label}</span>
                  </span>
                ))}
              </div>
              <div className="mt-2.5">
                {bulkButton("Tắt tất cả nên tránh", disableAvoid.length, disableAvoid, "rose",
                  `Tắt mọi đặc điểm không hợp vai trò ${roleName} đang bật`)}
              </div>
            </div>
          </div>

          <p className="mt-2 text-[10.5px] leading-snug ink-muted">
            ★ cốt lõi = {CORE_TRAIT_COUNT} gợi ý quan trọng nhất cho vai trò đang chọn. % = độ hợp vai trò theo chỉ số. ⇄ = bật sẽ tự tắt đặc điểm mâu thuẫn.
            Mọi thay đổi vào bản nháp như các công tắc bên dưới.
          </p>
        </>
      )}
    </section>
  );
}
