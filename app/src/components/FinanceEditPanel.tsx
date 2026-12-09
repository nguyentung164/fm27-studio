import React, { useCallback, useEffect, useState } from "react";
import {
  Award,
  Briefcase,
  Check,
  Coins,
  Handshake,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Target,
  Trash2,
  Trophy,
  Unlink,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { ClubExtrasResponse, InteractionActionOp } from "../types";
import { formatMoney } from "../utils/text";
import { MoneyInput } from "./MoneyInput";

export interface FinanceEditPanelProps {
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  initialBalance: number;
  initialTransferBudget: number;
  initialWageBudget: number;
  onRefreshFinances?: () => void;
}

export const FinanceEditPanel: React.FC<FinanceEditPanelProps> = ({
  dark,
  connected,
  currencySymbol,
  initialBalance,
  initialTransferBudget,
  initialWageBudget,
  onRefreshFinances,
}) => {
  const [balanceInput, setBalanceInput] = useState(String(Math.round(initialBalance || 0)));
  const [transferInput, setTransferInput] = useState(
    String(Math.round(initialTransferBudget || 0))
  );
  const [wageInput, setWageInput] = useState(String(Math.round(initialWageBudget || 0)));
  const [extras, setExtras] = useState<ClubExtrasResponse | null>(null);
  const [sliderPct, setSliderPct] = useState<number>(50);
  const [loadingExtras, setLoadingExtras] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    setBalanceInput(String(Math.round(initialBalance || 0)));
    setTransferInput(String(Math.round(initialTransferBudget || 0)));
    setWageInput(String(Math.round(initialWageBudget || 0)));
  }, [initialBalance, initialTransferBudget, initialWageBudget]);

  const loadExtras = useCallback(async () => {
    if (!connected) return;
    setLoadingExtras(true);
    try {
      const res = await bridgeApi.getClubExtras();
      if (res.ok) {
        setExtras(res);
        if (res.budgetAdjustment && Number.isFinite(res.budgetAdjustment.sliderValue)) {
          setSliderPct(Math.max(0, Math.min(100, Math.round(res.budgetAdjustment.sliderValue))));
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingExtras(false);
    }
  }, [connected]);

  useEffect(() => {
    if (connected) void loadExtras();
  }, [connected, loadExtras]);

  const parseOptionalAmount = (raw: string): number | undefined => {
    const cleaned = raw.replace(/[^\d-]/g, "").trim();
    if (!cleaned || cleaned === "-") return undefined;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : undefined;
  };

  const handleSaveFinances = async () => {
    if (!connected || busyKey) return;
    const bal = parseOptionalAmount(balanceInput);
    const tb = parseOptionalAmount(transferInput);
    const wb = parseOptionalAmount(wageInput);
    setBusyKey("save_fin");
    setFeedback(null);
    try {
      const res = await bridgeApi.editFinances({
        op: "set_club_finances",
        ...(bal !== undefined ? { balance: bal } : {}),
        ...(tb !== undefined ? { transferBudget: tb } : {}),
        ...(wb !== undefined ? { wageBudget: wb } : {}),
      });
      if (res.ok) {
        setFeedback({
          tone: "ok",
          text: "Đã cập nhật trực tiếp Số dư / Quỹ chuyển nhượng / Quỹ lương vào FM27!",
        });
        onRefreshFinances?.();
      } else {
        setFeedback({
          tone: "err",
          text: res.error || "Không thể ghi tài chính CLB.",
        });
      }
    } catch (e) {
      setFeedback({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleApplySlider = async () => {
    if (!connected || busyKey) return;
    setBusyKey("slider");
    setFeedback(null);
    try {
      const res = await bridgeApi.editFinances({
        op: "adjust_budget",
        sliderValue: sliderPct,
      });
      if (res.ok) {
        setFeedback({
          tone: "ok",
          text: `Đã điều chỉnh tỷ lệ Quỹ chuyển nhượng ↔ Quỹ lương (${sliderPct}%).`,
        });
        void loadExtras();
        onRefreshFinances?.();
      } else {
        setFeedback({
          tone: "err",
          text: res.error || "FM27 hiện không cho phép kéo thanh trượt ngân sách.",
        });
      }
    } catch (e) {
      setFeedback({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleFinanceAction = async (
    op:
      | "remove_board_objective"
      | "remove_supporter_objective"
      | "remove_vision_objective"
      | "regenerate_vision"
      | "cancel_affiliate",
    label: string,
    index?: number,
    refKey?: string
  ) => {
    if (!connected || busyKey) return;
    setBusyKey(`${op}_${index ?? ""}`);
    setFeedback(null);
    try {
      const res = await bridgeApi.editFinances({ op, index, refKey });
      if (res.ok) {
        setFeedback({ tone: "ok", text: `Đã thực thi: ${label}` });
        void loadExtras();
        onRefreshFinances?.();
      } else {
        setFeedback({ tone: "err", text: res.error || `Không thể chạy ${label}.` });
      }
    } catch (e) {
      setFeedback({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleBoardOrBonusAction = async (
    op: InteractionActionOp,
    label: string
  ) => {
    if (!connected || busyKey) return;
    setBusyKey(`int_${op}`);
    setFeedback(null);
    try {
      const res = await bridgeApi.runInteractionAction({ op });
      if (res.ok) {
        setFeedback({ tone: "ok", text: `Đã gửi lệnh BLĐ / Thưởng: ${label}` });
        void loadExtras();
        onRefreshFinances?.();
      } else {
        setFeedback({ tone: "err", text: res.error || `Không thể chạy ${label}.` });
      }
    } catch (e) {
      setFeedback({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const disabled = !connected || busyKey !== null;

  return (
    <div className="surface-card rounded-2xl p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Coins className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-[13px] font-bold ink-primary">
              Chỉnh sửa trực tiếp Tài chính, Ngân sách, Mục tiêu BLĐ &amp; CLB Liên kết
            </h2>
            <p className="text-[11px] ink-muted">
              Ghi thẳng vào nhân FM27 ngay tại Radar Tài chính mà không cần chuyển tab.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!connected || loadingExtras}
          onClick={() => void loadExtras()}
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <RefreshCw className={`w-3 h-3 ${loadingExtras ? "animate-spin" : ""}`} />
          <span>Đồng bộ BLĐ &amp; Affiliates</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-3 py-1.5 text-[11.5px] font-semibold flex items-center gap-1.5 ${
            feedback.tone === "ok"
              ? dark
                ? "bg-emerald-500/16 text-emerald-300"
                : "bg-emerald-500/14 text-emerald-700"
              : dark
              ? "bg-rose-500/16 text-rose-300"
              : "bg-rose-500/14 text-rose-700"
          }`}
        >
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Row 1: Direct Balance / Transfer / Wage Editor + Budget Slider */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-7 surface-well rounded-xl p-3 space-y-2.5">
          <div className="text-[11px] font-bold uppercase tracking-wider ink-muted">
            Sửa trực tiếp Số dư &amp; Quỹ ({currencySymbol})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="flex items-center justify-between gap-1 text-[10.5px] font-medium ink-muted">
                <span>Số dư tổng</span>
                {parseOptionalAmount(balanceInput) !== undefined && (
                  <span className="text-[10px] font-bold text-accent tabular-nums">
                    {formatMoney(parseOptionalAmount(balanceInput), currencySymbol)}
                  </span>
                )}
              </span>
              <MoneyInput
                value={balanceInput}
                allowNegative
                disabled={disabled}
                onValueChange={setBalanceInput}
                className="w-full h-8 surface-card rounded-lg px-2.5 text-[12px] font-mono-code font-bold ink-primary outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="flex items-center justify-between gap-1 text-[10.5px] font-medium ink-muted">
                <span>Quỹ chuyển nhượng</span>
                {parseOptionalAmount(transferInput) !== undefined && (
                  <span className="text-[10px] font-bold text-accent tabular-nums">
                    {formatMoney(parseOptionalAmount(transferInput), currencySymbol)}
                  </span>
                )}
              </span>
              <MoneyInput
                value={transferInput}
                disabled={disabled}
                onValueChange={setTransferInput}
                className="w-full h-8 surface-card rounded-lg px-2.5 text-[12px] font-mono-code font-bold ink-primary outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="flex items-center justify-between gap-1 text-[10.5px] font-medium ink-muted">
                <span>Quỹ lương (tuần)</span>
                {parseOptionalAmount(wageInput) !== undefined && (
                  <span className="text-[10px] font-bold text-accent tabular-nums">
                    {formatMoney(parseOptionalAmount(wageInput), currencySymbol)}/w
                  </span>
                )}
              </span>
              <MoneyInput
                value={wageInput}
                disabled={disabled}
                onValueChange={setWageInput}
                className="w-full h-8 surface-card rounded-lg px-2.5 text-[12px] font-mono-code font-bold ink-primary outline-none"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1">
              {[
                { label: "+50M", add: 50_000_000 },
                { label: "+200M", add: 200_000_000 },
                { label: "500M / 250M", bal: 500_000_000, tb: 250_000_000 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    if ("add" in p && p.add) {
                      setBalanceInput(String((parseOptionalAmount(balanceInput) ?? 0) + p.add));
                      setTransferInput(String((parseOptionalAmount(transferInput) ?? 0) + p.add));
                    } else if (p.bal && p.tb) {
                      setBalanceInput(String(p.bal));
                      setTransferInput(String(p.tb));
                    }
                  }}
                  className="btn-tonal h-7 px-2 rounded-md text-[10.5px] font-bold cursor-pointer disabled:opacity-45"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void handleSaveFinances()}
              className="btn-primary h-8 px-3.5 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              {busyKey === "save_fin" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>Áp dụng Tài chính</span>
            </button>
          </div>
        </div>

        {/* Budget Adjustment Slider */}
        <div className="lg:col-span-5 surface-well rounded-xl p-3 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider ink-muted inline-flex items-center gap-1">
              <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
              Điều chỉnh Quỹ CN ↔ Quỹ Lương
            </span>
            <span className="text-[11px] font-bold text-accent tabular-nums">
              {sliderPct}%
            </span>
          </div>
          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={100}
              value={sliderPct}
              disabled={disabled}
              onChange={(e) => setSliderPct(Number(e.target.value))}
              className="w-full accent-[var(--accent)] cursor-pointer"
            />
            <div className="flex items-center justify-between text-[10px] ink-muted">
              <span>Ưu tiên Quỹ lương</span>
              <span>Cân bằng</span>
              <span>Ưu tiên Quỹ CN</span>
            </div>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void handleApplySlider()}
            className="btn-tonal h-8 px-3 rounded-lg text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {busyKey === "slider" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <SlidersHorizontal className="w-3.5 h-3.5" />
            )}
            <span>Xác nhận điều chỉnh ngân sách</span>
          </button>
        </div>
      </div>

      {/* Row 2: Board Vision Objectives & Affiliates Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Board Objectives */}
        <div className="surface-well rounded-xl p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider ink-muted inline-flex items-center gap-1">
              <Award className="w-3.5 h-3.5 text-amber-400" />
              Mục tiêu Ban lãnh đạo ({extras?.boardObjectives.length ?? 0})
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  void handleFinanceAction(
                    "remove_board_objective",
                    "Xóa mục tiêu BLĐ"
                  )
                }
                className="btn-tonal h-6.5 px-2 rounded-md text-[10px] font-semibold cursor-pointer disabled:opacity-45"
              >
                Xóa mục tiêu BLĐ
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  void handleFinanceAction(
                    "remove_supporter_objective",
                    "Xóa mục tiêu CĐV"
                  )
                }
                className="btn-tonal h-6.5 px-2 rounded-md text-[10px] font-semibold cursor-pointer disabled:opacity-45"
              >
                Xóa mục tiêu CĐV
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  void handleFinanceAction("regenerate_vision", "Tái tạo Tầm nhìn CLB")
                }
                className="btn-tonal h-6.5 px-2 rounded-md text-[10px] font-semibold inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-45"
              >
                <Target className="w-2.5 h-2.5" />
                Tái tạo Vision
              </button>
            </div>
          </div>

          {extras && extras.boardObjectives.length > 0 ? (
            <div className="max-h-36 overflow-y-auto space-y-1">
              {extras.boardObjectives.map((obj) => (
                <div
                  key={`${obj.index}_${obj.title}`}
                  className="surface-card rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px]"
                >
                  <div className="min-w-0">
                    <div className="font-semibold ink-primary truncate">
                      {obj.title}
                    </div>
                    {(obj.importance || obj.status) && (
                      <div className="text-[10px] ink-muted truncate">
                        {[obj.importance, obj.status].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      void handleFinanceAction(
                        "remove_vision_objective",
                        `Xóa mục tiêu "${obj.title}"`,
                        obj.index,
                        obj.refKey
                      )
                    }
                    title="Xóa mục tiêu này"
                    className="btn-ghost w-6.5 h-6.5 rounded-md flex items-center justify-center text-rose-400 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] ink-muted py-1">
              Chưa có danh sách mục tiêu riêng lẻ — dùng nút nhanh ở trên để gỡ áp lực BLĐ/CĐV.
            </div>
          )}
        </div>

        {/* Affiliates */}
        <div className="surface-well rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider ink-muted inline-flex items-center gap-1">
              <Handshake className="w-3.5 h-3.5 text-sky-400" />
              CLB Liên kết / Sân sau ({extras?.affiliates.length ?? 0})
            </span>
          </div>

          {extras && extras.affiliates.length > 0 ? (
            <div className="max-h-36 overflow-y-auto space-y-1">
              {extras.affiliates.map((aff) => (
                <div
                  key={`${aff.index}_${aff.refKey}`}
                  className="surface-card rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px]"
                >
                  <div className="min-w-0">
                    <div className="font-semibold ink-primary truncate">
                      {aff.name}
                    </div>
                    {aff.linkType && (
                      <div className="text-[10px] ink-muted truncate">
                        {aff.linkType}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      void handleFinanceAction(
                        "cancel_affiliate",
                        `Hủy liên kết với ${aff.name}`,
                        aff.index,
                        aff.refKey
                      )
                    }
                    title="Hủy liên kết CLB này"
                    className="btn-tonal h-6.5 px-2 rounded-md text-[10px] font-semibold text-rose-400 inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-45"
                  >
                    <Unlink className="w-3 h-3" />
                    <span>Hủy liên kết</span>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] ink-muted py-1">
              CLB hiện chưa có CLB liên kết nào (hoặc bấm Đồng bộ để kiểm tra).
            </div>
          )}
        </div>
      </div>

      {/* Row 3 (A.3): Board Requests & Collective Competition Bonuses */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="surface-well rounded-xl p-3 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider ink-muted inline-flex items-center gap-1">
            <Briefcase className="w-3.5 h-3.5 text-emerald-400" />
            Yêu cầu Ban lãnh đạo (Board Requests)
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["board_request", "Gửi yêu cầu BLĐ"],
                ["request_increase_budgets", "Xin tăng Ngân sách"],
                ["request_affiliate", "Xin CLB Sân sau"],
                ["request_senior_affiliate", "Xin CLB Đối tác lớn"],
                ["request_manager_contract", "Xin gia hạn HĐ HLV"],
                ["propose_affiliate", "Đề xuất Liên kết"],
                ["cancel_affiliate_proposal", "Hủy đề xuất Liên kết"],
              ] as Array<[InteractionActionOp, string]>
            ).map(([op, label]) => (
              <button
                key={op}
                type="button"
                disabled={disabled}
                onClick={() => void handleBoardOrBonusAction(op, label)}
                className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold cursor-pointer disabled:opacity-45"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="surface-well rounded-xl p-3 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider ink-muted inline-flex items-center gap-1">
            <Trophy className="w-3.5 h-3.5 text-amber-400" />
            Thưởng tập thể đầu mùa (Collective Bonuses)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                {
                  title: "VĐQG (League)",
                  low: "bonus_league_low" as InteractionActionOp,
                  normal: "bonus_league_normal" as InteractionActionOp,
                  high: "bonus_league_high" as InteractionActionOp,
                },
                {
                  title: "Cúp QG (Cup)",
                  low: "bonus_cup_low" as InteractionActionOp,
                  normal: "bonus_cup_normal" as InteractionActionOp,
                  high: "bonus_cup_high" as InteractionActionOp,
                },
                {
                  title: "Châu lục",
                  low: "bonus_continental_low" as InteractionActionOp,
                  normal: "bonus_continental_normal" as InteractionActionOp,
                  high: "bonus_continental_high" as InteractionActionOp,
                },
              ] as const
            ).map((row) => (
              <div key={row.title} className="surface-card rounded-lg p-2 space-y-1.5">
                <div className="text-[10.5px] font-bold ink-primary">{row.title}</div>
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      void handleBoardOrBonusAction(row.low, `${row.title}: Thưởng Thấp`)
                    }
                    className="btn-tonal h-6 rounded text-[10px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Thấp
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      void handleBoardOrBonusAction(row.normal, `${row.title}: Thưởng Chuẩn`)
                    }
                    className="btn-tonal h-6 rounded text-[10px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Chuẩn
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      void handleBoardOrBonusAction(row.high, `${row.title}: Thưởng Cao`)
                    }
                    className="bg-accent-soft text-accent h-6 rounded text-[10px] font-bold cursor-pointer disabled:opacity-45"
                  >
                    Cao
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
