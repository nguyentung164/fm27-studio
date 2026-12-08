import React, { useCallback, useEffect, useState } from "react";
import {
  Briefcase,
  CalendarClock,
  CheckCircle2,
  ClipboardCopy,
  ClipboardPaste,
  FastForward,
  Globe,
  Inbox,
  Loader2,
  Megaphone,
  Radar,
  RefreshCw,
  RotateCcw,
  Save,
  ShoppingBag,
  Sparkles,
  Trophy,
  UserPlus,
  UserRoundPen,
  Users,
  Wand2,
} from "lucide-react";
import { bridgeApi } from "../api";
import type {
  InteractionActionOp,
  ScoutingActionOp,
  StoreItemEntry,
  ToastMsg,
  TransferActionOp,
  WorldActionOp,
} from "../types";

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
  const [nativeDeckTab, setNativeDeckTab] = useState<
    "world" | "press" | "scouting" | "transfers"
  >("world");
  const [dofGroupName, setDofGroupName] = useState("");
  const [trainIntensityVal, setTrainIntensityVal] = useState("2");
  const [debugLangCode, setDebugLangCode] = useState("english");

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

  const handleWorldOp = async (
    op: WorldActionOp,
    label: string,
    value?: string | number
  ) => {
    setBusyKey(`world_${op}`);
    try {
      const res = await bridgeApi.runWorldAction({ op, value });
      if (res.ok) {
        onToast(`Đã thực thi: ${label}`, res.event || res.action || op, "success");
      } else {
        onToast(`Lỗi ${label}`, res.error || "FM27 chưa hỗ trợ lúc này.", "error");
      }
    } catch (e) {
      onToast(`Lỗi ${label}`, e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleInteractionDeckOp = async (
    op: InteractionActionOp,
    label: string
  ) => {
    setBusyKey(`int_${op}`);
    try {
      const res = await bridgeApi.runInteractionAction({ op });
      if (res.ok) {
        onToast(`Đã thực thi: ${label}`, res.event || res.action || op, "success");
      } else {
        onToast(`Lỗi ${label}`, res.error || "FM27 từ chối thao tác.", "error");
      }
    } catch (e) {
      onToast(`Lỗi ${label}`, e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleScoutingDeckOp = async (
    op: ScoutingActionOp,
    label: string,
    extra?: { name?: string; value?: string | number }
  ) => {
    setBusyKey(`scout_${op}`);
    try {
      const res = await bridgeApi.runScoutingAction({ op, ...extra });
      if (res.ok) {
        onToast(`Đã thực thi: ${label}`, res.event || res.action || op, "success");
        if (op === "dof_create_group") setDofGroupName("");
      } else {
        onToast(`Lỗi ${label}`, res.error || "FM27 từ chối thao tác.", "error");
      }
    } catch (e) {
      onToast(`Lỗi ${label}`, e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleTransferDeckOp = async (
    op: TransferActionOp,
    label: string
  ) => {
    setBusyKey(`tr_${op}`);
    try {
      const res = await bridgeApi.runTransferAction({ op });
      if (res.ok) {
        onToast(`Đã thực thi: ${label}`, res.event || res.action || op, "success");
      } else {
        onToast(`Lỗi ${label}`, res.error || "Cần mở màn hình đàm phán/chuyển nhượng tương ứng trong FM27.", "error");
      }
    } catch (e) {
      onToast(`Lỗi ${label}`, e instanceof Error ? e.message : String(e), "error");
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

      {/* 5. FM27 Native Command Deck (A.2 Transfers · A.3 Press/Delegation · A.4 Scouting/Planner/Training · A.5 World/Save) */}
      <div className="surface-card rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Radar className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-bold ink-primary truncate">
                Bảng điều khiển Native FM27 mở rộng (A.2 – A.5)
              </div>
              <div className="text-[10.5px] ink-muted truncate">
                Toàn bộ lệnh Game World, Inbox, Họp báo, Phân quyền, Tuyển trạch, Squad Planner &amp; Đàm phán
              </div>
            </div>
          </div>

          <div className="surface-well p-1 rounded-xl inline-flex flex-wrap items-center gap-1">
            {(
              [
                { id: "world", label: "World & Inbox", icon: Inbox },
                { id: "press", label: "Họp báo & Phân quyền", icon: Megaphone },
                { id: "scouting", label: "Scout, Planner & Tập", icon: Radar },
                { id: "transfers", label: "Đàm phán CN/HĐ", icon: Briefcase },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = nativeDeckTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setNativeDeckTab(t.id)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "ink-muted hover:ink-primary"
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {nativeDeckTab === "world" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["mark_all_messages_read", "Đọc hết Inbox"],
                  ["mark_all_messages_unread", "Đánh dấu Chưa đọc hết"],
                  ["apply_all_advice", "Áp dụng hết Cố vấn BHL"],
                  ["acknowledge_all_advice", "Xác nhận hết Cố vấn"],
                  ["continue_game", "Tiếp tục (Continue)"],
                  ["force_continue_all", "Ép Tiếp tục (Force All)"],
                  ["break_processing", "Dừng xử lý (Break)"],
                  ["go_on_holiday", "Đi nghỉ phép (Holiday)"],
                  ["propose_friendly", "Đề nghị Giao hữu"],
                  ["confirm_arrange_friendly", "Xác nhận Giao hữu"],
                  ["cancel_friendly", "Hủy trận Giao hữu"],
                  ["confirm_detail_levels", "Xác nhận Detail Levels"],
                  ["set_match_rules", "Cập nhật Luật trận đấu"],
                  ["export_team", "Xuất đội hình (Export)"],
                  ["import_shortlist", "Nhập Shortlist"],
                  ["confirm_save_game", "Xác nhận Lưu Game"],
                  ["reset_iae_consumables", "Reset IAE Consumables"],
                  ["trigger_pivotal_moment", "Kích hoạt Pivotal Moment"],
                ] as Array<[WorldActionOp, string]>
              ).map(([op, label]) => (
                <button
                  key={op}
                  type="button"
                  disabled={disabled}
                  onClick={() => void handleWorldOp(op, label)}
                  className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  {busyKey === `world_${op}` ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : op === "confirm_save_game" ? (
                    <Save className="w-3 h-3 text-emerald-400" />
                  ) : null}
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <div className="surface-well rounded-xl p-2 flex flex-wrap items-center gap-2">
              <span className="text-[10.5px] font-semibold ink-muted">
                Đổi ngôn ngữ Debug:
              </span>
              <input
                type="text"
                value={debugLangCode}
                disabled={disabled}
                onChange={(e) => setDebugLangCode(e.target.value)}
                placeholder="english / vietnamese..."
                className="h-7 w-40 surface-card rounded-lg px-2 text-[11px] ink-primary outline-none"
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  void handleWorldOp(
                    "change_language",
                    `Đổi ngôn ngữ (${debugLangCode})`,
                    debugLangCode.trim()
                  )
                }
                className="bg-accent-soft text-accent h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-45"
              >
                Đổi ngôn ngữ
              </button>
            </div>
          </div>
        )}

        {nativeDeckTab === "press" && (
          <div className="space-y-2">
            <div className="text-[10.5px] font-bold uppercase tracking-wider ink-muted">
              Họp báo (Press Conference)
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["press_send_assistant", "Gửi Trợ lý họp báo"],
                  ["press_no_comment", "Miễn bình luận (No Comment)"],
                  ["press_early_exit", "Rời họp báo sớm"],
                  ["press_storm_out", "Bỏ ra ngoài (Storm Out)"],
                ] as Array<[InteractionActionOp, string]>
              ).map(([op, label]) => (
                <button
                  key={op}
                  type="button"
                  disabled={disabled}
                  onClick={() => void handleInteractionDeckOp(op, label)}
                  className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="text-[10.5px] font-bold uppercase tracking-wider ink-muted pt-1">
              Phân quyền BHL &amp; Tự động phân công Tập luyện
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["resp_take_control", "Tự nắm quyền nhóm công việc"],
                  ["resp_delegate_recommended", "Ủy quyền theo đề xuất"],
                  ["auto_assign_coaches", "Trợ lý xếp HLV tập luyện"],
                  ["auto_assign_individual_training", "Trợ lý xếp bài tập cá nhân"],
                  ["take_control_general_training", "Tự nắm toàn bộ Lịch tập đội"],
                  ["take_control_player_training", "Tự nắm toàn bộ Bài tập cá nhân"],
                ] as Array<[InteractionActionOp, string]>
              ).map(([op, label]) => (
                <button
                  key={op}
                  type="button"
                  disabled={disabled}
                  onClick={() => void handleInteractionDeckOp(op, label)}
                  className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {nativeDeckTab === "scouting" && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["create_recruitment_focus", "Tạo Recruitment Focus"],
                  ["create_recommended_focus", "Tạo Focus đề xuất AI"],
                  ["edit_scouting_range", "Chỉnh tầm Tuyển trạch"],
                  ["prioritise_scout_team", "Ưu tiên Scout đội"],
                  ["cancel_scout_team", "Hủy Scout đội"],
                  ["scouting_acknowledge", "Xác nhận Báo cáo Scout"],
                  ["scouting_discard", "Bỏ qua Báo cáo Scout"],
                  ["squad_planner_ask_assistant", "Trợ lý xếp Squad Planner"],
                  ["squad_planner_copy", "Sao chép Squad Planner"],
                  ["squad_planner_import", "Import từ Squad Planner"],
                  ["training_confirm_schedule", "Xác nhận Lịch tập"],
                  ["training_clear_schedule", "Xóa trắng Lịch tập"],
                  ["training_create_custom", "Tạo Lịch tập tùy chỉnh"],
                  ["training_save_custom", "Lưu Lịch tập tùy chỉnh"],
                  ["training_delete_custom", "Xóa Lịch tập tùy chỉnh"],
                  ["training_bulk_focus", "Đổi hàng loạt Focus tập"],
                  ["training_bulk_position", "Đổi hàng loạt Vị trí tập"],
                  ["training_bulk_oop", "Đổi hàng loạt Vai trò OOP"],
                ] as Array<[ScoutingActionOp, string]>
              ).map(([op, label]) => (
                <button
                  key={op}
                  type="button"
                  disabled={disabled}
                  onClick={() => void handleScoutingDeckOp(op, label)}
                  className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <div className="surface-well rounded-xl p-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] font-semibold ink-muted">
                  Nhóm mục tiêu DoF:
                </span>
                <input
                  type="text"
                  value={dofGroupName}
                  disabled={disabled}
                  onChange={(e) => setDofGroupName(e.target.value)}
                  placeholder="Tên nhóm DoF..."
                  className="h-7 flex-1 min-w-[110px] surface-card rounded-lg px-2 text-[11px] ink-primary outline-none"
                />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    void handleScoutingDeckOp("dof_create_group", "Tạo nhóm DoF", {
                      name: dofGroupName.trim() || "Mục tiêu ưu tiên",
                    })
                  }
                  className="bg-accent-soft text-accent h-7 px-2 rounded-lg text-[10.5px] font-bold cursor-pointer disabled:opacity-45"
                >
                  Tạo
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    void handleScoutingDeckOp("dof_rename_group", "Đổi tên nhóm DoF", {
                      name: dofGroupName.trim() || "Mục tiêu ưu tiên",
                    })
                  }
                  className="btn-tonal h-7 px-2 rounded-lg text-[10.5px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  Đổi tên
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    void handleScoutingDeckOp("dof_delete_group", "Xóa nhóm DoF")
                  }
                  className="btn-ghost h-7 px-2 rounded-lg text-[10.5px] font-semibold text-rose-400 cursor-pointer disabled:opacity-45"
                >
                  Xóa
                </button>
              </div>

              <div className="surface-well rounded-xl p-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] font-semibold ink-muted">
                  Cường độ tập (0–4):
                </span>
                <select
                  value={trainIntensityVal}
                  disabled={disabled}
                  onChange={(e) => setTrainIntensityVal(e.target.value)}
                  className="h-7 surface-card rounded-lg px-2 text-[11px] font-semibold ink-primary outline-none cursor-pointer"
                >
                  <option value="0">0 — Nghỉ (No Pitch)</option>
                  <option value="1">1 — Nhẹ (Half)</option>
                  <option value="2">2 — Bình thường</option>
                  <option value="3">3 — Gấp đôi (Double)</option>
                  <option value="4">4 — Tự động</option>
                </select>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    void handleScoutingDeckOp(
                      "training_set_intensity",
                      `Đặt cường độ tập (${trainIntensityVal})`,
                      { value: Number(trainIntensityVal) }
                    )
                  }
                  className="bg-accent-soft text-accent h-7 px-2.5 rounded-lg text-[10.5px] font-bold cursor-pointer disabled:opacity-45"
                >
                  Áp dụng lịch
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    void handleScoutingDeckOp(
                      "training_bulk_intensity",
                      `Đổi cường độ tập hàng loạt (${trainIntensityVal})`,
                      { value: Number(trainIntensityVal) }
                    )
                  }
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  Hàng loạt
                </button>
              </div>
            </div>
          </div>
        )}

        {nativeDeckTab === "transfers" && (
          <div className="space-y-2">
            <div className="text-[10.5px] ink-muted">
              Điều khiển nhanh phiên đàm phán Chuyển nhượng / Hợp đồng đang mở trong FM27:
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["event_immediate_transfer", "Yêu cầu Chuyển nhượng ngay"],
                  ["withdraw_transfer_offer", "Rút đề nghị Chuyển nhượng"],
                  ["remove_loan_to_buy_fees", "Xóa toàn bộ phí Mua đứt"],
                  ["remove_exchange_players", "Xóa toàn bộ Cầu thủ trao đổi"],
                  ["withdraw_contract_neg", "Rút đàm phán Hợp đồng"],
                  ["dof_negotiate_contract", "Giao DoF đàm phán HĐ"],
                  ["event_set_for_release", "Đặt diện Thanh lý"],
                  ["delay_one_week", "Hoãn chuyển nhượng 1 tuần"],
                  ["delay_end_current_season", "Hoãn cuối mùa CLB hiện tại"],
                  ["delay_end_new_season", "Hoãn cuối mùa CLB mới"],
                  ["discard_all_agent_offers", "Xóa hết danh sách Agent chào hàng"],
                ] as Array<[TransferActionOp, string]>
              ).map(([op, label]) => (
                <button
                  key={op}
                  type="button"
                  disabled={disabled}
                  onClick={() => void handleTransferDeckOp(op, label)}
                  className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
