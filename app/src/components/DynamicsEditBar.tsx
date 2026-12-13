import React, { useState } from "react";
import {
  Check,
  Crown,
  Gavel,
  GraduationCap,
  Handshake,
  HeartHandshake,
  Loader2,
  Megaphone,
  Minus,
  Plus,
  Smile,
  Sparkles,
  Target,
  ThumbsUp,
  Trash2,
  Undo2,
  Wand2,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { InteractionActionOp, RamDirectBatchEdit, RamDirectBatchResponse } from "../types";
import type { DynamicsPlayer } from "../utils/dynamicsOptimizer";

/**
 * Originals captured from the last "Model Citizen cả đội" RAM batch. Kept at module
 * level so the undo survives the dressing-room tab being switched away and back.
 */
interface ModelCitizenUndoSnapshot {
  at: number;
  playerCount: number;
  edits: RamDirectBatchEdit[];
}
let lastModelCitizenSnapshot: ModelCitizenUndoSnapshot | null = null;

/** Builds "set back to previous value" edits for every field the batch actually wrote. */
function buildModelCitizenUndoEdits(
  sent: RamDirectBatchEdit[],
  results: RamDirectBatchResponse["results"] | undefined
): RamDirectBatchEdit[] {
  const byKey = new Map(sent.map((e) => [e.key, e]));
  const undo: RamDirectBatchEdit[] = [];
  for (const r of results ?? []) {
    if (!r.written) continue;
    const orig = byKey.get(r.key);
    const prev = (r.previousValue ?? "").trim();
    if (!orig || prev === "") continue;
    undo.push({
      ...orig,
      mode: "set",
      value: prev,
      // Only restore when the field still holds what we wrote (skip if FM27 changed it since).
      ...(r.value !== undefined && r.value !== "" ? { expectedPrev: r.value } : {}),
    });
  }
  return undo;
}

export interface DynamicsEditBarProps {
  dark: boolean;
  connected: boolean;
  players: DynamicsPlayer[];
  mentoringGroupCount: number;
  onAfterEdit?: () => void;
}

export const DynamicsEditBar: React.FC<DynamicsEditBarProps> = ({
  dark,
  connected,
  players,
  mentoringGroupCount,
  onAfterEdit,
}) => {
  const [busyOp, setBusyOp] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [undoSnapshot, setUndoSnapshot] = useState<ModelCitizenUndoSnapshot | null>(
    () => lastModelCitizenSnapshot
  );
  const storeUndoSnapshot = (snap: ModelCitizenUndoSnapshot | null) => {
    lastModelCitizenSnapshot = snap;
    setUndoSnapshot(snap);
  };
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  const runDynamicsOp = async (
    op:
      | "add_mentoring_group"
      | "delete_mentoring_group"
      | "auto_mentoring"
      | "resolve_group_unhappiness"
      | "resolve_concerns"
      | "remove_all_unhappiness"
      | "max_morale",
    label: string,
    extra?: { groupIndex?: number; name?: string }
  ) => {
    if (!connected || busyOp) return;
    setBusyOp(op);
    setFeedback(null);
    try {
      const res = await bridgeApi.editDynamics({ op, ...extra });
      if (res.ok) {
        setFeedback({ tone: "ok", text: `Đã thực thi: ${label}` });
        if (op === "add_mentoring_group") setNewGroupName("");
        onAfterEdit?.();
      } else {
        setFeedback({ tone: "err", text: res.error || `Không thể chạy ${label}.` });
      }
    } catch (e) {
      setFeedback({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusyOp(null);
    }
  };

  const handleModelCitizenSquad = async () => {
    if (!connected || busyOp || players.length === 0) return;
    const edits: RamDirectBatchEdit[] = [];
    for (const p of players) {
      if (!p.uid || p.uid <= 0) continue;
      edits.push(
        { key: `dyn_${p.uid}_prof`, uid: p.uid, refKey: p.refKey, sectionGroup: "Sections", path: "details", name: "professionalism", mode: "enforce_min", value: "18" },
        { key: `dyn_${p.uid}_amb`, uid: p.uid, refKey: p.refKey, sectionGroup: "Sections", path: "details", name: "ambition", mode: "enforce_min", value: "16" },
        { key: `dyn_${p.uid}_loy`, uid: p.uid, refKey: p.refKey, sectionGroup: "Sections", path: "details", name: "loyalty", mode: "enforce_min", value: "16" },
        { key: `dyn_${p.uid}_pres`, uid: p.uid, refKey: p.refKey, sectionGroup: "Sections", path: "details", name: "pressure", mode: "enforce_min", value: "16" },
        { key: `dyn_${p.uid}_temp`, uid: p.uid, refKey: p.refKey, sectionGroup: "Sections", path: "details", name: "temperament", mode: "enforce_min", value: "16" },
        { key: `dyn_${p.uid}_spor`, uid: p.uid, refKey: p.refKey, sectionGroup: "Sections", path: "details", name: "sportsmanship", mode: "enforce_min", value: "15" },
        { key: `dyn_${p.uid}_cont`, uid: p.uid, refKey: p.refKey, sectionGroup: "Sections", path: "details", name: "controversy", mode: "enforce_max", value: "4" },
        { key: `dyn_${p.uid}_det`, uid: p.uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "attributes", name: "determination", mode: "enforce_min", value: "17" }
      );
    }
    if (edits.length === 0) return;
    setBusyOp("model_citizen");
    setFeedback(null);
    try {
      const res = await bridgeApi.ramDirectBatch(edits);
      if (res.ok && res.applied > 0) {
        const undoEdits = buildModelCitizenUndoEdits(edits, res.results);
        const writtenCount = new Set(
          (res.results ?? [])
            .filter((r) => r.written)
            .map((r) => r.key.split("_")[1] || r.key)
        ).size;
        setFeedback({
          tone: "ok",
          text: `Đã nâng tính cách Model Citizen (Prof ≥18, Det ≥17, Controversy ≤4) cho ${writtenCount || players.length} cầu thủ qua RAM!`,
        });
        if (undoEdits.length > 0) {
          storeUndoSnapshot({
            at: Date.now(),
            playerCount: new Set(undoEdits.map((e) => e.uid)).size,
            edits: undoEdits,
          });
        }
        onAfterEdit?.();
      } else {
        setFeedback({
          tone: "err",
          text: res.error || "RAM Turbo chưa sẵn sàng hoặc đang ở chế độ Chỉ đọc.",
        });
      }
    } catch (e) {
      setFeedback({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusyOp(null);
    }
  };

  const handleUndoModelCitizen = async () => {
    const snap = undoSnapshot;
    if (!connected || busyOp || !snap || snap.edits.length === 0) return;
    setBusyOp("model_citizen_undo");
    setFeedback(null);
    try {
      const res = await bridgeApi.ramDirectBatch(snap.edits);
      if (res.ok) {
        const restored = (res.results ?? []).filter((r) => r.written || r.skipped).length;
        const changed = (res.results ?? []).filter((r) => r.code === "fallback_needed").length;
        storeUndoSnapshot(null);
        setFeedback({
          tone: "ok",
          text:
            `Đã hoàn tác Model Citizen: khôi phục ${restored}/${snap.edits.length} chỉ số tính cách gốc` +
            (changed > 0 ? ` (bỏ qua ${changed} chỉ số đã bị FM27 thay đổi từ lúc ghi).` : "."),
        });
        onAfterEdit?.();
      } else {
        setFeedback({
          tone: "err",
          text: res.error || "Không thể hoàn tác — RAM Turbo chưa sẵn sàng hoặc đang ở chế độ Chỉ đọc.",
        });
      }
    } catch (e) {
      setFeedback({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusyOp(null);
    }
  };

  const runInteractionOp = async (
    op: InteractionActionOp,
    label: string,
    opts?: { scope?: "squad" | "single" }
  ) => {
    if (!connected || busyOp) return;
    setBusyOp(`int_${op}`);
    setFeedback(null);
    try {
      const res = await bridgeApi.runInteractionAction({
        op,
        scope: opts?.scope,
      });
      if (res.ok) {
        const extra =
          typeof res.dispatched === "number" && res.dispatched > 0
            ? ` (${res.dispatched}/${res.total ?? res.dispatched} cầu thủ)`
            : "";
        setFeedback({ tone: "ok", text: `Đã thực thi: ${label}${extra}` });
        onAfterEdit?.();
      } else {
        setFeedback({ tone: "err", text: res.error || `Không thể chạy ${label}.` });
      }
    } catch (e) {
      setFeedback({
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
              Chỉnh sửa Phòng thay đồ, Mentoring &amp; Tính cách ẩn trực tiếp
            </div>
            <div className="text-[10.5px] ink-muted">
              Hóa giải bất mãn, quản lý nhóm Mentoring hoặc nâng toàn đội lên Model Citizen tức thì qua RAM
            </div>
          </div>
        </div>

        {feedback && (
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              feedback.tone === "ok"
                ? dark
                  ? "bg-emerald-500/18 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
                : dark
                ? "bg-rose-500/18 text-rose-300"
                : "bg-rose-500/14 text-rose-700"
            }`}
          >
            <Check className="w-3 h-3 shrink-0" />
            <span>{feedback.text}</span>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || players.length === 0}
          onClick={() => void handleModelCitizenSquad()}
          className="btn-primary h-7.5 px-3 rounded-lg text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
        >
          {busyOp === "model_citizen" ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Sparkles className="w-3 h-3" />
          )}
          <span>Model Citizen cả đội (RAM)</span>
        </button>

        {undoSnapshot && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => void handleUndoModelCitizen()}
            title={`Khôi phục giá trị tính cách gốc của ${undoSnapshot.playerCount} cầu thủ (${undoSnapshot.edits.length} chỉ số) trước lần chạy Model Citizen lúc ${new Date(undoSnapshot.at).toLocaleTimeString("vi-VN")}`}
            className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
          >
            {busyOp === "model_citizen_undo" ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Undo2 className="w-3 h-3 text-amber-400" />
            )}
            <span>Hoàn tác Model Citizen</span>
          </button>
        )}

        <button
          type="button"
          disabled={disabled}
          onClick={() => void runDynamicsOp("max_morale", "Kéo tinh thần cả đội lên Max")}
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Smile className="w-3 h-3 text-emerald-400" />
          <span>Max Tinh thần</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runDynamicsOp("resolve_group_unhappiness", "Hòa giải bất mãn nhóm")
          }
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Handshake className="w-3 h-3 text-cyan-400" />
          <span>Hòa giải nhóm</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runDynamicsOp("resolve_concerns", "Xử lý lo ngại & lời hứa cầu thủ")
          }
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <HeartHandshake className="w-3 h-3 text-indigo-400" />
          <span>Xử lý lo ngại</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => void runDynamicsOp("auto_mentoring", "Tự tối ưu nhóm Mentoring")}
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <GraduationCap className="w-3 h-3 text-violet-400" />
          <span>Auto Mentoring</span>
        </button>

        {/* Inline Add Mentoring Group */}
        <div className="surface-well h-7.5 rounded-lg px-2 inline-flex items-center gap-1">
          <input
            type="text"
            value={newGroupName}
            disabled={disabled}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="Tên nhóm Mentoring..."
            className="w-36 bg-transparent text-[11px] ink-primary placeholder:opacity-55 outline-none"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void runDynamicsOp("add_mentoring_group", "Thêm nhóm Mentoring mới", {
                name: newGroupName.trim() || "Nhóm Mentoring mới",
              })
            }
            className="bg-accent-soft text-accent px-2 py-0.5 rounded-md text-[10.5px] font-bold inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-45"
          >
            <Plus className="w-3 h-3" />
            <span>Thêm</span>
          </button>
        </div>

        {mentoringGroupCount > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void runDynamicsOp("delete_mentoring_group", "Xóa nhóm Mentoring cuối", {
                groupIndex: Math.max(0, mentoringGroupCount - 1),
              })
            }
            className="btn-ghost h-7.5 px-2 rounded-lg text-[11px] font-medium text-rose-400 inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
          >
            <Trash2 className="w-3 h-3" />
            <span>Xóa nhóm cuối</span>
          </button>
        )}
      </div>

      {/* A.3 Bulk Squad Praise, Team Meeting, Auto Captain/Penalty & Code of Conduct */}
      <div className="surface-well rounded-xl p-2.5 flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider ink-muted px-1">
          Phòng thay đồ &amp; Thủ quân:
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runInteractionOp("praise_performance", "Khen phong độ cả đội", {
              scope: "squad",
            })
          }
          className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <ThumbsUp className="w-3 h-3 text-emerald-400" />
          <span>Khen phong độ cả đội</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runInteractionOp("praise_training", "Khen tập luyện cả đội", {
              scope: "squad",
            })
          }
          className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <ThumbsUp className="w-3 h-3 text-sky-400" />
          <span>Khen tập luyện cả đội</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runInteractionOp("praise_conduct", "Khen thái độ cả đội", {
              scope: "squad",
            })
          }
          className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <ThumbsUp className="w-3 h-3 text-violet-400" />
          <span>Khen thái độ cả đội</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void runInteractionOp("team_meeting", "Họp toàn đội (Team Meeting)")}
          className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Megaphone className="w-3 h-3 text-amber-400" />
          <span>Họp toàn đội</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void runInteractionOp("quick_pick_captain", "Auto chọn Đội trưởng")}
          className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Crown className="w-3 h-3 text-amber-400" />
          <span>Auto Đội trưởng</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void runInteractionOp("quick_pick_penalty", "Auto chọn người đá Penalty")}
          className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <Target className="w-3 h-3 text-cyan-400" />
          <span>Auto Penalty</span>
        </button>
        <div className="inline-flex items-center gap-0.5 surface-card rounded-lg px-1.5 h-7">
          <Gavel className="w-3 h-3 ink-muted mr-0.5" />
          <span className="text-[10px] ink-muted mr-1">Mức phạt:</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void runInteractionOp("code_of_conduct_dec", "Giảm mức phạt nội quy")}
            className="btn-ghost w-5 h-5 rounded flex items-center justify-center cursor-pointer disabled:opacity-45"
            title="Giảm mức phạt Code of Conduct"
          >
            <Minus className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void runInteractionOp("code_of_conduct_inc", "Tăng mức phạt nội quy")}
            className="btn-ghost w-5 h-5 rounded flex items-center justify-center cursor-pointer disabled:opacity-45"
            title="Tăng mức phạt Code of Conduct"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
};
