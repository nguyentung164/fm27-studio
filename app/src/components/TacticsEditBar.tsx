import React, { useState } from "react";
import {
  Brain,
  Check,
  Crosshair,
  Loader2,
  RefreshCw,
  Sparkles,
  Target,
  Users,
  Wand2,
} from "lucide-react";
import { bridgeApi } from "../api";

export interface TacticsEditBarProps {
  dark: boolean;
  connected: boolean;
  onAfterEdit?: () => void;
}

export const TacticsEditBar: React.FC<TacticsEditBarProps> = ({
  dark,
  connected,
  onAfterEdit,
}) => {
  const [busyOp, setBusyOp] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  const runOp = async (
    op:
      | "quick_pick_best_xi"
      | "quick_pick_rotated"
      | "quick_pick_youngsters"
      | "quick_pick_roles_ip"
      | "quick_pick_roles_oop"
      | "set_slot"
      | "set_primary_training_slot"
      | "maximise_familiarity"
      | "improve_cohesion"
      | "set_piece_auto_takers"
      | "set_piece_auto_category",
    label: string,
    slot?: number
  ) => {
    if (!connected || busyOp) return;
    setBusyOp(`${op}_${slot ?? ""}`);
    setStatusMsg(null);
    try {
      const res = await bridgeApi.editTactics({ op, slot });
      if (res.ok) {
        setStatusMsg({
          tone: "ok",
          text: `Đã áp dụng vào FM27: ${label}`,
        });
        onAfterEdit?.();
      } else {
        setStatusMsg({
          tone: "err",
          text: res.error || `Không thể chạy ${label}.`,
        });
      }
    } catch (e) {
      setStatusMsg({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusyOp(null);
    }
  };

  const disabled = !connected || busyOp !== null;

  return (
    <div className="surface-card rounded-2xl p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Wand2 className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[12.5px] font-bold ink-primary">
              Đẩy Chiến thuật, Đội hình &amp; Bóng chết trực tiếp vào FM27
            </div>
            <div className="text-[10.5px] ink-muted">
              Áp dụng Quick Pick, Vai trò IP/OOP, Slot chiến thuật, Độ thông thạo 100% và Người đá phạt cố định
            </div>
          </div>
        </div>

        {statusMsg && (
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              statusMsg.tone === "ok"
                ? dark
                  ? "bg-emerald-500/18 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
                : dark
                ? "bg-rose-500/18 text-rose-300"
                : "bg-rose-500/14 text-rose-700"
            }`}
          >
            <Check className="w-3 h-3 shrink-0" />
            <span>{statusMsg.text}</span>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => void runOp("quick_pick_best_xi", "Quick Pick Best XI")}
          className="btn-primary h-7.5 px-3 rounded-lg text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
        >
          {busyOp === "quick_pick_best_xi_" ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Sparkles className="w-3 h-3" />
          )}
          <span>Đẩy Best XI vào FM27</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => void runOp("quick_pick_rotated", "Xoay tua nhẹ")}
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Xoay tua nhẹ</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => void runOp("quick_pick_youngsters", "Đội hình cầu thủ trẻ")}
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Users className="w-3 h-3" />
          <span>Ưu tiên cầu thủ trẻ</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => void runOp("quick_pick_roles_ip", "Tối ưu vai trò Có bóng (IP)")}
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Crosshair className="w-3 h-3 text-accent" />
          <span>Auto Vai trò IP</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runOp("quick_pick_roles_oop", "Tối ưu vai trò Không bóng (OOP)")
          }
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Crosshair className="w-3 h-3 text-sky-400" />
          <span>Auto Vai trò OOP</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runOp("maximise_familiarity", "Max 100% Thông thạo chiến thuật")
          }
          className={`h-7.5 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 ${
            dark
              ? "bg-emerald-500/18 hover:bg-emerald-500/28 text-emerald-300"
              : "bg-emerald-500/14 hover:bg-emerald-500/24 text-emerald-700"
          }`}
        >
          <Brain className="w-3 h-3" />
          <span>Max Thông thạo 100%</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => void runOp("improve_cohesion", "Tăng gắn kết đội hình")}
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Users className="w-3 h-3 text-teal-400" />
          <span>Tăng Gắn kết</span>
        </button>

        {/* Tactic Slots */}
        <div className="surface-well inline-flex items-center gap-0.5 p-0.5 rounded-lg">
          {[0, 1, 2].map((slot) => (
            <button
              key={slot}
              type="button"
              disabled={disabled}
              onClick={() => void runOp("set_slot", `Chuyển sang Slot chiến thuật ${slot + 1}`, slot)}
              title={`Chuyển sang Slot chiến thuật ${slot + 1}`}
              className="h-6.5 px-2 rounded-md text-[10.5px] font-semibold ink-secondary hover:ink-primary hover:surface-card transition cursor-pointer disabled:opacity-45"
            >
              Slot {slot + 1}
            </button>
          ))}
        </div>

        {/* Set Pieces Controls */}
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runOp("set_piece_auto_takers", "Tự phân công Người đá Bóng chết")
          }
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Target className="w-3 h-3 text-amber-400" />
          <span>Auto Người đá Bóng chết</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runOp("set_piece_auto_category", "Tự phân công Hạng mục Bóng chết")
          }
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Target className="w-3 h-3 text-violet-400" />
          <span>Auto Sơ đồ Bóng chết</span>
        </button>
      </div>
    </div>
  );
};
