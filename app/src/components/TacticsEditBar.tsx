import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronLeft,
  Crosshair,
  Layers,
  Loader2,
  MoreHorizontal,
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
  /** Team the edits target; omitted = managed first team. */
  team?: { scope: "club" | "nation"; index: number };
  /** Label of the targeted team, shown in confirmations. */
  teamLabel?: string;
}

type TacticsOp =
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
  | "set_piece_auto_category";

interface TacticsAction {
  op: TacticsOp;
  /** Label used in the status pill after it runs. */
  label: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  slot?: number;
  /**
   * Every op here is a native FM27 command dispatched through the Bridge (Quick Pick,
   * Team Maximise Tactical Understanding, …). FM27 keeps no history Studio could read
   * back, so they cannot be undone and are confirmed first. Slot switching is the only
   * exception: picking another slot is itself the way back.
   */
  undoable: false | "reselect";
}

interface ActionGroup {
  title: string;
  actions: TacticsAction[];
}

const BEST_XI: TacticsAction = {
  op: "quick_pick_best_xi",
  label: "Quick Pick Best XI",
  title: "Đẩy Best XI vào FM27",
  subtitle: "FM27 tự chọn 11 cầu thủ mạnh nhất cho đội hình đang dùng",
  icon: <Sparkles className="w-3.5 h-3.5" />,
  undoable: false,
};

const ACTION_GROUPS: ActionGroup[] = [
  {
    title: "Chọn đội hình",
    actions: [
      {
        op: "quick_pick_rotated",
        label: "Xoay tua nhẹ",
        title: "Xoay tua nhẹ",
        subtitle: "Quick Pick xoay tua: cho cầu thủ mệt nghỉ, đưa người dự bị khỏe vào",
        icon: <RefreshCw className="w-3.5 h-3.5" />,
        undoable: false,
      },
      {
        op: "quick_pick_youngsters",
        label: "Đội hình cầu thủ trẻ",
        title: "Ưu tiên cầu thủ trẻ",
        subtitle: "Quick Pick ưu tiên cầu thủ trẻ để tích lũy thời gian thi đấu",
        icon: <Users className="w-3.5 h-3.5" />,
        undoable: false,
      },
    ],
  },
  {
    title: "Vai trò",
    actions: [
      {
        op: "quick_pick_roles_ip",
        label: "Tối ưu vai trò Có bóng (IP)",
        title: "Auto Vai trò IP",
        subtitle: "FM27 gán vai trò khi có bóng phù hợp nhất cho từng vị trí",
        icon: <Crosshair className="w-3.5 h-3.5 text-accent" />,
        undoable: false,
      },
      {
        op: "quick_pick_roles_oop",
        label: "Tối ưu vai trò Không bóng (OOP)",
        title: "Auto Vai trò OOP",
        subtitle: "FM27 gán vai trò khi không có bóng phù hợp nhất cho từng vị trí",
        icon: <Crosshair className="w-3.5 h-3.5 text-sky-400" />,
        undoable: false,
      },
    ],
  },
  {
    title: "Độ hiểu chiến thuật",
    actions: [
      {
        op: "maximise_familiarity",
        label: "Max 100% Thông thạo chiến thuật",
        title: "Max Thông thạo 100%",
        subtitle: "Lệnh FM27 đẩy độ thông thạo chiến thuật của đội lên tối đa",
        icon: <Brain className="w-3.5 h-3.5 text-emerald-400" />,
        undoable: false,
      },
      {
        op: "improve_cohesion",
        label: "Tăng gắn kết đội hình",
        title: "Tăng Gắn kết",
        subtitle: "Lệnh FM27 tăng độ gắn kết giữa các cầu thủ trong đội",
        icon: <Users className="w-3.5 h-3.5 text-teal-400" />,
        undoable: false,
      },
    ],
  },
  {
    title: "Bóng chết",
    actions: [
      {
        op: "set_piece_auto_takers",
        label: "Tự phân công Người đá Bóng chết",
        title: "Auto Người đá Bóng chết",
        subtitle: "FM27 chọn lại người đá phạt, phạt góc, penalty và ném biên",
        icon: <Target className="w-3.5 h-3.5 text-amber-400" />,
        undoable: false,
      },
      {
        op: "set_piece_auto_category",
        label: "Tự phân công Hạng mục Bóng chết",
        title: "Auto Sơ đồ Bóng chết",
        subtitle: "FM27 tự sắp xếp các sơ đồ/hạng mục bóng chết theo đội hình",
        icon: <Target className="w-3.5 h-3.5 text-violet-400" />,
        undoable: false,
      },
    ],
  },
];

const SLOT_ACTIONS: TacticsAction[] = [0, 1, 2].map((slot) => ({
  op: "set_slot",
  label: `Chuyển sang Slot chiến thuật ${slot + 1}`,
  title: `Slot ${slot + 1}`,
  subtitle: `Chuyển FM27 sang chiến thuật ở Slot ${slot + 1}`,
  icon: <Layers className="w-3.5 h-3.5" />,
  slot,
  undoable: "reselect",
}));

export const TacticsEditBar: React.FC<TacticsEditBarProps> = ({
  dark,
  connected,
  onAfterEdit,
  team,
  teamLabel,
}) => {
  const [busyOp, setBusyOp] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  /** Action waiting for confirmation (shown inside the menu or under the primary button). */
  const [pending, setPending] = useState<TacticsAction | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen && !pending) return;
    const onPointer = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setPending(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setPending(null);
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen, pending]);

  const runOp = async (op: TacticsOp, label: string, slot?: number) => {
    if (!connected || busyOp) return;
    setBusyOp(`${op}_${slot ?? ""}`);
    setStatusMsg(null);
    try {
      const res = await bridgeApi.editTactics({
        op,
        slot,
        ...(team && (team.scope === "nation" || team.index > 0)
          ? { scope: team.scope, teamIndex: team.index }
          : {}),
      });
      if (res.ok) {
        setStatusMsg({
          tone: "ok",
          text: `Đã áp dụng vào FM27${teamLabel ? ` (${teamLabel})` : ""}: ${label}`,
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

  const request = (action: TacticsAction) => {
    if (action.undoable === "reselect") {
      setMenuOpen(false);
      void runOp(action.op, action.label, action.slot);
      return;
    }
    setPending(action);
  };

  const confirmPending = () => {
    const action = pending;
    if (!action) return;
    setPending(null);
    setMenuOpen(false);
    void runOp(action.op, action.label, action.slot);
  };

  const disabled = !connected || busyOp !== null;
  const isBusy = (a: TacticsAction) => busyOp === `${a.op}_${a.slot ?? ""}`;

  const confirmPanel = (action: TacticsAction, onBack: () => void) => (
    <div className="space-y-2.5 p-1">
      <button
        type="button"
        onClick={onBack}
        className="w-full h-8 px-1.5 rounded-lg flex items-center gap-1.5 text-[12px] font-semibold ink-primary btn-ghost cursor-pointer"
      >
        <ChevronLeft className="w-3.5 h-3.5" />
        {action.title}
      </button>
      <div
        className={`rounded-xl px-3 py-2 text-[11px] flex items-start gap-2 ${
          dark ? "bg-amber-500/15 text-amber-200" : "bg-amber-500/12 text-amber-800"
        }`}
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          {action.subtitle}. Đây là lệnh gốc của FM27 — <b>không thể hoàn tác</b> từ Studio.
        </span>
      </div>
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onBack}
          className="btn-ghost h-7.5 px-3 rounded-lg text-[11px] font-semibold cursor-pointer"
        >
          Hủy
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={confirmPending}
          className="btn-primary h-7.5 px-3 rounded-lg text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
        >
          <Check className="w-3 h-3" />
          Chạy trong FM27
        </button>
      </div>
    </div>
  );

  const menuItem = (a: TacticsAction) => (
    <button
      key={`${a.op}_${a.slot ?? ""}`}
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => request(a)}
      className="w-full px-2.5 py-1.5 rounded-lg flex items-start gap-2.5 text-left btn-ghost cursor-pointer disabled:opacity-45"
    >
      <span className="w-4 mt-0.5 flex justify-center ink-secondary shrink-0">
        {isBusy(a) ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : a.icon}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[12px] font-semibold ink-primary truncate">{a.title}</span>
        <span className="block text-[10.5px] ink-muted leading-snug">{a.subtitle}</span>
        <span
          className={`block text-[10px] font-semibold mt-0.5 ${
            a.undoable === "reselect" ? "text-accent" : dark ? "text-amber-300/90" : "text-amber-700"
          }`}
        >
          {a.undoable === "reselect" ? "Chọn slot khác để quay lại" : "Không thể hoàn tác"}
        </span>
      </span>
    </button>
  );

  const pendingIsPrimary = pending?.op === BEST_XI.op;

  return (
    <div className="surface-card rounded-2xl px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Wand2 className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[12.5px] font-bold ink-primary truncate">
              Đẩy Chiến thuật, Đội hình &amp; Bóng chết vào FM27
            </div>
            {statusMsg ? (
              <div
                className={`text-[10.5px] font-semibold flex items-center gap-1 ${
                  statusMsg.tone === "ok"
                    ? dark
                      ? "text-emerald-300"
                      : "text-emerald-700"
                    : dark
                    ? "text-rose-300"
                    : "text-rose-700"
                }`}
              >
                {statusMsg.tone === "ok" ? (
                  <Check className="w-3 h-3 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                )}
                <span className="truncate">{statusMsg.text}</span>
              </div>
            ) : (
              <div className="text-[10.5px] ink-muted truncate">
                Quick Pick, Vai trò IP/OOP, Slot, Thông thạo &amp; Bóng chết — lệnh gốc FM27
              </div>
            )}
          </div>
        </div>

        <div ref={containerRef} className="relative flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setMenuOpen(false);
              setPending(BEST_XI);
            }}
            title={`${BEST_XI.subtitle} (không thể hoàn tác)`}
            className="btn-primary h-7.5 px-3 rounded-lg text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {isBusy(BEST_XI) ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
            <span>{BEST_XI.title}</span>
          </button>

          <button
            type="button"
            disabled={!connected}
            onClick={() => {
              setPending(null);
              setMenuOpen((o) => !o);
            }}
            className={`w-7.5 h-7.5 rounded-lg flex items-center justify-center transition cursor-pointer disabled:opacity-45 ${
              menuOpen ? "bg-accent-soft text-accent" : "btn-tonal"
            }`}
            title="Thêm lệnh chiến thuật: Xoay tua, Vai trò, Thông thạo, Slot, Bóng chết"
            aria-label="Mở menu lệnh chiến thuật"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            {busyOp && !busyOp.startsWith(BEST_XI.op) ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <MoreHorizontal className="w-3.5 h-3.5" />
            )}
          </button>

          {pendingIsPrimary && pending && !menuOpen && (
            <div className="animate-enter surface-modal absolute right-0 top-9 z-50 w-[300px] rounded-2xl p-2">
              {confirmPanel(pending, () => setPending(null))}
            </div>
          )}

          {menuOpen && (
            <div
              role="menu"
              className="animate-enter surface-modal absolute right-0 top-9 z-50 w-[320px] max-h-[70vh] overflow-y-auto rounded-2xl p-2"
            >
              {pending ? (
                confirmPanel(pending, () => setPending(null))
              ) : (
                <div className="space-y-1">
                  {ACTION_GROUPS.map((g) => (
                    <div key={g.title}>
                      <div className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider ink-muted">
                        {g.title}
                      </div>
                      {g.actions.map(menuItem)}
                    </div>
                  ))}
                  <div>
                    <div className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider ink-muted">
                      Slot chiến thuật
                    </div>
                    <div className="px-2.5 pb-1 text-[10.5px] ink-muted">
                      Chuyển FM27 sang chiến thuật đã lưu ở slot — chọn slot khác để quay lại.
                    </div>
                    <div className="surface-well mx-2 mb-1 grid grid-cols-3 gap-1 p-1 rounded-xl">
                      {SLOT_ACTIONS.map((a) => (
                        <button
                          key={a.slot}
                          type="button"
                          role="menuitem"
                          disabled={disabled}
                          onClick={() => request(a)}
                          title={a.subtitle}
                          className="h-7 rounded-lg text-[11px] font-semibold ink-secondary hover:surface-card hover:text-[var(--ink-primary)] inline-flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-45"
                        >
                          {isBusy(a) ? <Loader2 className="w-3 h-3 animate-spin" /> : <Layers className="w-3 h-3" />}
                          {a.title}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
