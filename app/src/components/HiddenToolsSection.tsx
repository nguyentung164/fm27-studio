import React, { useCallback, useEffect, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCopy,
  ClipboardPaste,
  FastForward,
  Globe,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Trophy,
  UserPlus,
  UserRoundPen,
  Users,
  Wand2,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { StoreItemEntry, ToastMsg } from "../types";

export interface HiddenToolsSectionProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  gameDate?: string;
  onToast: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
}

function addDaysToIso(baseIso: string | undefined, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((baseIso ?? "").trim());
  const d = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    : new Date();
  d.setUTCDate(d.getUTCDate() + days);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

export const HiddenToolsSection: React.FC<HiddenToolsSectionProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  gameDate,
  onToast,
}) => {
  const [targetDate, setTargetDate] = useState(() => addDaysToIso(gameDate, 7));
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [storeItems, setStoreItems] = useState<StoreItemEntry[]>([]);
  const [storeLoading, setStoreLoading] = useState(false);
  const [storeLoaded, setStoreLoaded] = useState(false);
  const [youthPa, setYouthPa] = useState<number>(185);
  const [youthMaxAge, setYouthMaxAge] = useState<number>(19);

  useEffect(() => {
    if (gameDate && /^\d{4}-\d{2}-\d{2}$/.test(gameDate.trim())) {
      setTargetDate(addDaysToIso(gameDate, 7));
    }
  }, [gameDate]);

  const disabled = !connected || readOnlyMode || busyKey !== null;

  const loadStore = useCallback(async () => {
    if (!connected) return;
    setStoreLoading(true);
    try {
      const res = await bridgeApi.getStoreItems();
      setStoreItems(res.items ?? []);
      setStoreLoaded(true);
      if (!res.ok && res.error) {
        onToast("Không thể đọc Store Items", res.error, "error");
      }
    } catch (e) {
      onToast(
        "Lỗi đọc Store Items",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      setStoreLoading(false);
    }
  }, [connected, onToast]);

  const handleRunToDate = async (iso?: string) => {
    const dt = (iso ?? targetDate).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) {
      onToast("Ngày không hợp lệ", "Vui lòng chọn định dạng YYYY-MM-DD.", "error");
      return;
    }
    setBusyKey("run_to_date");
    try {
      const res = await bridgeApi.runToDate(dt);
      if (res.ok) {
        onToast(
          "Đã gửi lệnh Tua tới ngày",
          `FM27 đang mô phỏng tới ${dt} (EventFmxDebugRunToDate).`,
          "success"
        );
      } else {
        onToast("Tua ngày thất bại", res.error || "FM27 từ chối lệnh.", "error");
      }
    } catch (e) {
      onToast(
        "Lỗi Tua ngày",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleStoreOp = async (
    op:
      | "unlock_item"
      | "apply_item"
      | "reset_unlocks"
      | "unlock_all_achievements"
      | "clear_achievements",
    label: string,
    item?: StoreItemEntry
  ) => {
    setBusyKey(`store_${op}_${item?.id ?? "all"}`);
    try {
      const res = await bridgeApi.unlockStore({
        op,
        itemId: item?.id,
        refKey: item?.refKey,
      });
      if (res.ok) {
        onToast(`Đã thực thi: ${label}`, res.event || op, "success");
        if (storeLoaded) void loadStore();
      } else {
        onToast(`Lỗi ${label}`, res.error || "Bridge từ chối thao tác.", "error");
      }
    } catch (e) {
      onToast(
        `Lỗi ${label}`,
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleLeagueOp = async (
    op:
      | "add_league"
      | "confirm_leagues"
      | "undo_leagues"
      | "edit_manager_appearance"
      | "add_manager",
    label: string
  ) => {
    setBusyKey(`league_${op}`);
    try {
      const res = await bridgeApi.manageLeagues({ op });
      if (res.ok) {
        onToast(`Đã kích hoạt: ${label}`, res.event || op, "success");
      } else {
        onToast(`Lỗi ${label}`, res.error || "FM27 chưa hỗ trợ lúc này.", "error");
      }
    } catch (e) {
      onToast(
        `Lỗi ${label}`,
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleTrainingOp = async (
    op:
      | "recommended_intensity"
      | "copy_week"
      | "paste_week"
      | "reset_week"
      | "set_all_available"
      | "set_all_unavailable"
      | "auto_training_focus",
    label: string
  ) => {
    setBusyKey(`train_${op}`);
    try {
      const res = await bridgeApi.runTrainingAction(op);
      if (res.ok) {
        onToast(`Đã thực thi: ${label}`, res.event || res.action || op, "success");
      } else {
        onToast(`Lỗi ${label}`, res.error || "Không thể áp dụng lịch tập.", "error");
      }
    } catch (e) {
      onToast(
        `Lỗi ${label}`,
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleBoostYouth = async () => {
    setBusyKey("youth_boost");
    try {
      const res = await bridgeApi.boostYouthIntake({
        targetPa: youthPa,
        maxAge: youthMaxAge,
        minDetermination: 17,
        minProfessionalism: 17,
        minConsistency: 15,
      });
      if (res.ok) {
        onToast(
          "Golden Generation hoàn tất!",
          `Đã nâng cấp ${res.boostedPlayers ?? 0}/${res.candidates ?? 0} cầu thủ ≤${youthMaxAge} tuổi lên PA ≥ ${youthPa} + Determination/Professionalism ≥ 17.`,
          "success"
        );
      } else {
        onToast(
          "Không thể Buff lứa trẻ",
          res.error || res.message || "Chưa sẵn sàng RAM Turbo.",
          "error"
        );
      }
    } catch (e) {
      onToast(
        "Lỗi Buff lứa trẻ",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="space-y-2.5 min-w-0">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider ink-muted">
            Tính năng ẩn FM27 (Tua ngày · Store · Giải đấu · Lịch tập · Lứa trẻ)
          </h3>
        </div>
        <span className="text-[10.5px] ink-muted">Native C++ Events & RAM</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
        {/* 1. Run To Date (Fast-Forward) */}
        <div className="surface-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  dark
                    ? "bg-amber-500/16 text-amber-300"
                    : "bg-amber-500/14 text-amber-700"
                }`}
              >
                <CalendarClock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-bold ink-primary truncate">
                  Tua nhanh tới ngày bất kỳ
                </div>
                <div className="text-[10.5px] ink-muted truncate">
                  EventFmxDebugRunToDate · Hiện tại: {gameDate || "—"}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="date"
              value={targetDate}
              disabled={disabled}
              onChange={(e) => setTargetDate(e.target.value)}
              className="h-8 surface-well rounded-lg px-2.5 text-[11.5px] font-semibold ink-primary outline-none tabular-nums"
            />
            {[
              { label: "+7 ngày", days: 7 },
              { label: "+14 ngày", days: 14 },
              { label: "+30 ngày", days: 30 },
            ].map((q) => (
              <button
                key={q.days}
                type="button"
                disabled={disabled}
                onClick={() => {
                  const next = addDaysToIso(gameDate, q.days);
                  setTargetDate(next);
                  void handleRunToDate(next);
                }}
                className="btn-tonal h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
              >
                {q.label}
              </button>
            ))}
            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleRunToDate()}
              className="btn-primary h-8 px-3 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 ml-auto cursor-pointer disabled:opacity-45"
            >
              {busyKey === "run_to_date" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FastForward className="w-3.5 h-3.5" />
              )}
              <span>Tua ngay</span>
            </button>
          </div>
        </div>

        {/* 2. Golden Generation 1-Click Youth Booster */}
        <div className="surface-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  dark
                    ? "bg-emerald-500/16 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-bold ink-primary truncate">
                  Golden Generation — Buff cả lứa trẻ
                </div>
                <div className="text-[10.5px] ink-muted truncate">
                  Đẩy PA, Quyết tâm, Chuyên nghiệp & Ổn định cho toàn bộ cầu thủ trẻ CLB qua RAM
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="surface-well h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11px]">
              <span className="ink-muted">PA ≥</span>
              <select
                value={youthPa}
                disabled={disabled}
                onChange={(e) => setYouthPa(Number(e.target.value))}
                className="bg-transparent font-bold ink-primary outline-none cursor-pointer"
              >
                <option value={170}>170</option>
                <option value={180}>180</option>
                <option value={185}>185</option>
                <option value={195}>195</option>
                <option value={200}>200</option>
              </select>
            </div>

            <div className="surface-well h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11px]">
              <span className="ink-muted">Tuổi ≤</span>
              <select
                value={youthMaxAge}
                disabled={disabled}
                onChange={(e) => setYouthMaxAge(Number(e.target.value))}
                className="bg-transparent font-bold ink-primary outline-none cursor-pointer"
              >
                <option value={17}>17</option>
                <option value={18}>18</option>
                <option value={19}>19</option>
                <option value={21}>21</option>
              </select>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleBoostYouth()}
              className="btn-primary h-8 px-3 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 ml-auto cursor-pointer disabled:opacity-45"
            >
              {busyKey === "youth_boost" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wand2 className="w-3.5 h-3.5" />
              )}
              <span>Buff lứa trẻ</span>
            </button>
          </div>
        </div>

        {/* 3. Store Unlockables & Achievements */}
        <div className="surface-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  dark
                    ? "bg-violet-500/16 text-violet-300"
                    : "bg-violet-500/14 text-violet-700"
                }`}
              >
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-bold ink-primary truncate">
                  Store Unlockables &amp; Thành tích (Achievements)
                </div>
                <div className="text-[10.5px] ink-muted truncate">
                  Mở khóa đặc quyền in-game Store và toàn bộ Achievements
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={!connected || storeLoading}
              onClick={() => void loadStore()}
              className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${storeLoading ? "animate-spin" : ""}`} />
              <span>Đọc Store</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void handleStoreOp(
                  "unlock_all_achievements",
                  "Mở khóa toàn bộ Achievements"
                )
              }
              className="btn-tonal h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
              <span>Mở khóa toàn bộ Achievements</span>
            </button>

            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void handleStoreOp("reset_unlocks", "Đặt lại Store Unlocks")
              }
              className="btn-ghost h-8 px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Store</span>
            </button>
          </div>

          {storeLoaded && (
            <div className="surface-well rounded-xl p-2 max-h-40 overflow-y-auto space-y-1">
              {storeItems.length === 0 ? (
                <div className="text-[11px] ink-muted text-center py-2">
                  Bản save FM27 hiện tại không liệt kê vật phẩm Store mở rộng nào.
                </div>
              ) : (
                storeItems.map((it) => (
                  <div
                    key={`${it.id}_${it.refKey}`}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg row-interactive text-[11.5px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold ink-primary truncate">
                        {it.name}
                      </div>
                      {it.description && (
                        <div className="text-[10px] ink-muted truncate">
                          {it.description}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {it.unlocked ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-400 px-1.5 py-0.5 rounded-full bg-emerald-500/15">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          Đã mở
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            void handleStoreOp("unlock_item", `Mở ${it.name}`, it)
                          }
                          className="bg-accent-soft text-accent px-2 py-0.5 rounded-md text-[10.5px] font-bold cursor-pointer disabled:opacity-45"
                        >
                          Mở khóa
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          void handleStoreOp("apply_item", `Áp dụng ${it.name}`, it)
                        }
                        className="btn-tonal px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer disabled:opacity-45"
                      >
                        Áp dụng
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* 4. Leagues, Manager & Training Week Controls */}
        <div className="surface-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                dark
                  ? "bg-sky-500/16 text-sky-300"
                  : "bg-sky-500/14 text-sky-700"
              }`}
            >
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-bold ink-primary truncate">
                Giải đấu, Ngoại hình HLV &amp; Lịch tập tuần
              </div>
              <div className="text-[10.5px] ink-muted truncate">
                Thêm giải giữa save, mở sửa HLV và điều khiển lịch tập toàn đội
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleLeagueOp("add_league", "Thêm/Chỉnh giải đấu")}
              className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <Globe className="w-3 h-3 text-accent" />
              <span>Thêm giải đấu</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void handleLeagueOp("edit_manager_appearance", "Sửa ngoại hình HLV")
              }
              className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <UserRoundPen className="w-3 h-3 text-sky-400" />
              <span>Sửa ngoại hình HLV</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleLeagueOp("add_manager", "Thêm HLV mới")}
              className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <UserPlus className="w-3 h-3 text-emerald-400" />
              <span>Thêm HLV</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void handleTrainingOp("auto_training_focus", "Tự chọn Focus tập luyện")
              }
              className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <Sparkles className="w-3 h-3 text-violet-400" />
              <span>Auto Focus tập</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleTrainingOp("copy_week", "Sao chép tuần tập")}
              className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <ClipboardCopy className="w-3 h-3" />
              <span>Copy tuần tập</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleTrainingOp("paste_week", "Dán tuần tập")}
              className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <ClipboardPaste className="w-3 h-3" />
              <span>Paste tuần tập</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleTrainingOp("reset_week", "Reset tuần tập")}
              className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset tuần tập</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                void handleTrainingOp(
                  "set_all_available",
                  "Đặt cả đội sẵn sàng thi đấu"
                )
              }
              className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
            >
              <Users className="w-3 h-3 text-emerald-400" />
              <span>Cả đội sẵn sàng</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
