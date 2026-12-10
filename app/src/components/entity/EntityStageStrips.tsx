import React from "react";
import {
  ChevronDown,
  ChevronUp,
  History,
  Languages,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Sprout,
  X,
} from "lucide-react";
import { bridgeApi } from "../../api";
import type {
  EntityResponse,
  FieldItem,
  SpokenLanguageItem,
  YouthIntakeInfo,
} from "../../types";
import {
  formatFieldDisplay,
  formatIsoDateDisplay,
  isValidIsoDate,
} from "../../utils/fieldMeta";

// ============================================================================
// Person Spoken Languages Strip (Hồ sơ / Tất cả)
// ============================================================================
export interface PersonSpokenLanguagesStripProps {
  dark: boolean;
  personLanguages: SpokenLanguageItem[];
  personPrimaryLangIndex: number | null;
  loadingPersonLanguages: boolean;
  hasLanguageTable: boolean;
  onOpenTablesTab: () => void;
}

export const PersonSpokenLanguagesStrip: React.FC<PersonSpokenLanguagesStripProps> = ({
  dark,
  personLanguages,
  personPrimaryLangIndex,
  loadingPersonLanguages,
  hasLanguageTable,
  onOpenTablesTab,
}) => {
  if (personLanguages.length === 0 && !hasLanguageTable) return null;

  return (
    <section className="surface-card rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 animate-enter">
      <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ink-secondary mr-1 shrink-0">
          <Languages className="w-3.5 h-3.5 text-accent shrink-0" />
          <span>Ngôn ngữ</span>
          {personLanguages.length > 0 && (
            <span className="text-[10.5px] font-semibold tabular-nums ink-muted">
              ({personLanguages.length})
            </span>
          )}
        </span>

        {personLanguages.length > 0 ? (
          personLanguages.map((lang) => {
            const isPrimary =
              personPrimaryLangIndex !== null &&
              lang.dbIndex === personPrimaryLangIndex;
            const isFluent = !lang.cannotSpeak && lang.proficiency >= 10;
            const profLabel = lang.cannotSpeak
              ? "Không nói được"
              : isFluent
              ? isPrimary
                ? `Ngôn ngữ chính · Lưu loát (${lang.proficiency}/10)`
                : `Lưu loát (${lang.proficiency}/10)`
              : lang.proficiency >= 6
              ? `Khá (${lang.proficiency}/10)`
              : `Cơ bản (${Math.max(1, lang.proficiency)}/10)`;
            const badgeClass = lang.cannotSpeak
              ? dark
                ? "bg-rose-500/12 text-rose-300/80 line-through"
                : "bg-rose-500/10 text-rose-600/80 line-through"
              : isFluent
              ? dark
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-emerald-500/14 text-emerald-700"
              : dark
              ? "bg-sky-500/15 text-sky-300"
              : "bg-sky-500/14 text-sky-700";

            return (
              <span
                key={`${lang.refKey || lang.dbIndex}_${lang.name}`}
                title={`${lang.name} — ${profLabel}`}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold leading-tight ${badgeClass}`}
              >
                <span>{lang.name}</span>
                {!lang.cannotSpeak && !isFluent && lang.proficiency > 0 && (
                  <span className="text-[10px] opacity-75 tabular-nums">
                    {lang.proficiency}/10
                  </span>
                )}
              </span>
            );
          })
        ) : loadingPersonLanguages ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] ink-muted">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>Đang đọc...</span>
          </span>
        ) : (
          <span className="text-[11px] ink-muted">Chưa có dữ liệu ngôn ngữ</span>
        )}
      </div>

      {hasLanguageTable && (
        <button
          type="button"
          onClick={onOpenTablesTab}
          title="Mở tab Bảng để thêm hoặc chỉnh sửa ngôn ngữ của nhân vật này"
          className="btn-tonal inline-flex items-center gap-1 h-6.5 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0"
        >
          <Plus className="w-3 h-3 text-accent shrink-0" />
          <span>Thêm / Sửa ngôn ngữ</span>
        </button>
      )}
    </section>
  );
};

// ============================================================================
// Club Youth Intake Preview Card (Cơ sở vật chất & Sân / Tất cả)
// ============================================================================
export interface ClubYouthIntakeCardProps {
  entity: EntityResponse;
  dark: boolean;
  connected: boolean;
  youthIntake: YouthIntakeInfo | null;
  youthIntakeLoading: boolean;
  youthIntakeError: string | null;
  boostingYouth: boolean;
  setBoostingYouth: (v: boolean) => void;
  youthBoostMsg: string | null;
  setYouthBoostMsg: (msg: string | null) => void;
  onReloadYouthIntake: () => Promise<void>;
}

export const ClubYouthIntakeCard: React.FC<ClubYouthIntakeCardProps> = ({
  entity,
  dark,
  connected,
  youthIntake,
  youthIntakeLoading,
  youthIntakeError,
  boostingYouth,
  setBoostingYouth,
  youthBoostMsg,
  setYouthBoostMsg,
  onReloadYouthIntake,
}) => {
  return (
    <section className="surface-card rounded-xl p-3 space-y-2 animate-enter">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Sprout className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-[13.5px] font-bold ink-primary">
                Lứa cầu thủ trẻ (Youth Intake)
              </h3>
              {youthIntake?.grade && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10.5px] font-extrabold ${
                    /^a/i.test(youthIntake.grade.trim())
                      ? dark
                        ? "bg-emerald-500/18 text-emerald-300"
                        : "bg-emerald-500/15 text-emerald-700"
                      : /^b/i.test(youthIntake.grade.trim())
                      ? dark
                        ? "bg-sky-500/18 text-sky-300"
                        : "bg-sky-500/15 text-sky-700"
                      : /^c/i.test(youthIntake.grade.trim())
                      ? dark
                        ? "bg-amber-500/18 text-amber-300"
                        : "bg-amber-500/16 text-amber-800"
                      : "surface-elevated ink-secondary"
                  }`}
                >
                  Hạng {youthIntake.grade}
                </span>
              )}
              {youthIntake?.setupCategory && (
                <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-semibold ink-secondary">
                  {youthIntake.setupCategory}
                </span>
              )}
              {youthIntake?.status && (
                <span className="px-2 py-0.5 rounded-full surface-well text-[10px] font-semibold ink-muted">
                  {youthIntake.status}
                </span>
              )}
            </div>
            <div className="text-[11px] ink-muted mt-0.5 truncate">
              Dự báo chất lượng và lịch trình khóa đào tạo trẻ sắp tới của{" "}
              {youthIntake?.clubName || entity.name}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!connected || boostingYouth}
            onClick={async () => {
              if (!connected || boostingYouth) return;
              setBoostingYouth(true);
              setYouthBoostMsg(null);
              try {
                const res = await bridgeApi.boostYouthIntake({
                  clubRefKey: entity.refKey,
                  targetPa: 185,
                  maxAge: 19,
                });
                setYouthBoostMsg(
                  res.ok
                    ? `Thế hệ vàng: đã buff ${res.boostedPlayers}/${res.candidates} cầu thủ ≤19t lên PA ≥185 & Tính cách đỉnh cao!`
                    : res.error || "Không thể buff lứa cầu thủ trẻ."
                );
              } catch (e) {
                setYouthBoostMsg(e instanceof Error ? e.message : String(e));
              } finally {
                setBoostingYouth(false);
              }
            }}
            title="Nâng cấp đồng loạt toàn bộ cầu thủ ≤19 tuổi của CLB lên PA ≥185, Determination ≥17, Professionalism ≥17 qua RAM"
            className="btn-primary inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {boostingYouth ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>Buff lứa trẻ (Golden Gen)</span>
          </button>

          <button
            type="button"
            disabled={!connected || youthIntakeLoading}
            onClick={() => void onReloadYouthIntake()}
            className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                youthIntakeLoading ? "animate-spin text-accent" : ""
              }`}
            />
            <span>{youthIntake ? "Tải lại" : "Xem dự báo lứa trẻ"}</span>
          </button>
        </div>
      </div>

      {youthBoostMsg && (
        <div className="surface-well rounded-lg px-3 py-1.5 text-[11.5px] font-medium text-accent">
          {youthBoostMsg}
        </div>
      )}

      {youthIntakeLoading && !youthIntake ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="h-12 rounded-xl skeleton" />
          <div className="h-12 rounded-xl skeleton" />
          <div className="h-12 rounded-xl skeleton" />
        </div>
      ) : youthIntakeError && !youthIntake ? (
        <div className="surface-well rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <span
            className={`text-[11.5px] font-medium ${
              dark ? "text-rose-400" : "text-rose-600"
            }`}
          >
            {youthIntakeError}
          </span>
          <button
            type="button"
            disabled={!connected}
            onClick={() => void onReloadYouthIntake()}
            className="btn-tonal h-6.5 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
          >
            Thử lại
          </button>
        </div>
      ) : youthIntake ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="surface-well rounded-xl px-2.5 py-1.5">
              <div className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted">
                Đếm ngược
              </div>
              <div className="text-[14px] font-bold tabular-nums text-accent mt-0.5">
                {youthIntake.daysUntilIntake >= 0
                  ? `${youthIntake.daysUntilIntake} ngày`
                  : "Chưa rõ"}
              </div>
            </div>

            <div className="surface-well rounded-xl px-2.5 py-1.5">
              <div className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted">
                Ngày đón lứa trẻ
              </div>
              <div className="text-[13.5px] font-bold tabular-nums ink-primary mt-0.5 truncate">
                {youthIntake.intakeDate
                  ? isValidIsoDate(youthIntake.intakeDate)
                    ? formatIsoDateDisplay(youthIntake.intakeDate)
                    : youthIntake.intakeDate
                  : "—"}
              </div>
            </div>

            <div className="surface-well rounded-xl px-2.5 py-1.5">
              <div className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted">
                Ứng viên thử việc
              </div>
              <div className="text-[14px] font-bold tabular-nums ink-primary mt-0.5">
                {youthIntake.candidatesCount} cầu thủ
              </div>
            </div>

            <div className="surface-well rounded-xl px-2.5 py-1.5">
              <div className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted">
                Đánh giá / Cấp độ
              </div>
              <div className="text-[13.5px] font-bold tabular-nums ink-primary mt-0.5 truncate">
                {youthIntake.grade || "—"}
                {youthIntake.rating > 0 ? ` · ${youthIntake.rating}` : ""}
              </div>
            </div>
          </div>

          {(youthIntake.previewTitle ||
            youthIntake.previewDescription ||
            youthIntake.feedback) && (
            <div className="surface-well rounded-xl p-2.5 space-y-1">
              {youthIntake.previewTitle && (
                <div className="text-[12px] font-bold ink-primary">
                  {youthIntake.previewTitle}
                </div>
              )}
              {youthIntake.previewDescription && (
                <div className="text-[11.5px] ink-secondary leading-snug">
                  {youthIntake.previewDescription}
                </div>
              )}
              {youthIntake.feedback && (
                <div className="text-[11px] text-accent font-medium">
                  &ldquo;{youthIntake.feedback}&rdquo;
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="surface-well rounded-xl px-3 py-2 text-[11.5px] ink-muted">
          Bấm &ldquo;Xem dự báo lứa trẻ&rdquo; để đọc đánh giá học viện trực tiếp từ FM27.
        </div>
      )}
    </section>
  );
};

// ============================================================================
// Sticky Centered Floating Batch Dock + Instant Mode Pill
// ============================================================================
export interface EntityBatchDockProps {
  instantMode: boolean;
  applying: boolean;
  currencySymbol: string;
  pendingCount: number;
  pendingDraftEntries: Array<{
    fieldId: string;
    field: FieldItem;
    nextValue: string;
  }>;
  showDiffPreview: boolean;
  setShowDiffPreview: React.Dispatch<React.SetStateAction<boolean>>;
  onOpenEditHistory: () => void;
  onDiscardSingleDraft: (fieldId: string) => void;
  onDiscardDrafts: () => void;
  onApplyBatch: () => Promise<void>;
}

export const EntityBatchDock: React.FC<EntityBatchDockProps> = ({
  instantMode,
  applying,
  currencySymbol,
  pendingCount,
  pendingDraftEntries,
  showDiffPreview,
  setShowDiffPreview,
  onOpenEditHistory,
  onDiscardSingleDraft,
  onDiscardDrafts,
  onApplyBatch,
}) => {
  return (
    <>
      {!instantMode && pendingCount > 0 && (
        <div className="sticky bottom-4 z-30 flex justify-center pointer-events-none pt-2">
          <div className="pointer-events-auto surface-dock rounded-[20px] p-2.5 animate-enter max-w-[660px] w-fit">
            {/* Expandable Inline Diff Preview */}
            {showDiffPreview && (
              <div className="mb-2.5 px-1.5 max-h-[240px] overflow-y-auto space-y-1">
                <div className="flex items-center justify-between px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                  <span>Xem trước thay đổi ({pendingCount})</span>
                  <span>Bấm × để bỏ từng mục</span>
                </div>
                {pendingDraftEntries.map(({ fieldId, field, nextValue }) => (
                  <div
                    key={fieldId}
                    className="row-zebra flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-[10px] text-[12px]"
                  >
                    <span
                      className="font-medium ink-primary truncate max-w-[200px]"
                      title={field.name}
                    >
                      {field.name}
                    </span>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="ink-muted line-through text-[11.5px]">
                        {formatFieldDisplay(field, field.value, currencySymbol)}
                      </span>
                      <span className="ink-muted">→</span>
                      <span className="text-accent font-bold">
                        {formatFieldDisplay(field, nextValue, currencySymbol)}
                      </span>
                      <button
                        type="button"
                        disabled={applying}
                        onClick={() => onDiscardSingleDraft(fieldId)}
                        title={`Hủy thay đổi ${field.name}`}
                        className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-40"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Compact Dock Action Bar */}
            <div className="flex flex-wrap items-center gap-3 px-2">
              <button
                type="button"
                onClick={() => setShowDiffPreview((v) => !v)}
                className="inline-flex items-center gap-2 text-[12.5px] font-semibold ink-primary cursor-pointer hover:opacity-85 transition"
                title="Xem chi tiết các thay đổi chờ ghi"
              >
                <span className="min-w-6 h-6 px-1.5 rounded-full bg-accent text-[11.5px] font-bold tabular-nums inline-flex items-center justify-center">
                  {pendingCount}
                </span>
                <span>thay đổi chờ ghi</span>
                {showDiffPreview ? (
                  <ChevronDown className="w-3.5 h-3.5 ink-muted" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 ink-muted" />
                )}
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenEditHistory}
                  title="Mở bảng đối chiếu 2 cột: Đã áp dụng (Hoàn tác) vs Chờ ghi (Hủy)"
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] cursor-pointer"
                >
                  <History className="w-3 h-3" /> Lịch sử 2 cột
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={onDiscardDrafts}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] cursor-pointer disabled:opacity-45"
                >
                  <RotateCcw className="w-3 h-3" /> Hủy tất cả
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => void onApplyBatch()}
                  className="btn-primary inline-flex items-center gap-1.5 h-8 px-4 rounded-full text-[12px] cursor-pointer disabled:opacity-60"
                >
                  {applying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {applying ? "Đang ghi..." : "Áp dụng (Ctrl+S)"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Instant Mode Pill */}
      {instantMode && (
        <div className="sticky bottom-4 z-30 flex justify-center pointer-events-none pt-1">
          <div className="pointer-events-auto surface-dock rounded-full px-3.5 py-1.5 inline-flex items-center gap-2 text-[11.5px] font-semibold text-accent">
            <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
            <span>Đang bật Ghi tức thì</span>
          </div>
        </div>
      )}
    </>
  );
};
