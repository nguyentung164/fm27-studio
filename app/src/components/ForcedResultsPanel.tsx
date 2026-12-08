import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Flame,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { ForcedResultItem } from "../types";
import type { FixtureItem } from "../utils/fixturePlanner";

export interface ForcedResultsPanelProps {
  dark: boolean;
  connected: boolean;
  clubName?: string;
  fixtures: FixtureItem[];
}

export const ForcedResultsPanel: React.FC<ForcedResultsPanelProps> = ({
  dark,
  connected,
  clubName = "CLB của bạn",
  fixtures,
}) => {
  const [items, setItems] = useState<ForcedResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  const upcoming = fixtures.filter((f) => !f.isPlayed);
  const [selectedFixtureId, setSelectedFixtureId] = useState<string>(
    () => upcoming[0]?.id ?? ""
  );
  const [homeScore, setHomeScore] = useState<number>(3);
  const [awayScore, setAwayScore] = useState<number>(0);

  useEffect(() => {
    if (!selectedFixtureId && upcoming[0]?.id) {
      setSelectedFixtureId(upcoming[0].id);
    }
  }, [upcoming, selectedFixtureId]);

  const loadForced = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    try {
      const res = await bridgeApi.getForcedResults();
      if (res.ok) {
        setItems(res.items ?? []);
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [connected]);

  useEffect(() => {
    if (connected) {
      void loadForced();
    }
  }, [connected, loadForced]);

  const selectedFixture =
    upcoming.find((f) => f.id === selectedFixtureId) ?? upcoming[0] ?? null;

  const handleAddForcedResult = async () => {
    if (!connected || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await bridgeApi.mutateForcedResult({
        op: "add",
        opponentRefKey: selectedFixture?.opponentRefKey || undefined,
        date: selectedFixture?.date || undefined,
        isHome: selectedFixture ? selectedFixture.isHome : true,
        homeScore,
        awayScore,
      });
      if (res.ok) {
        setFeedback({
          tone: "ok",
          text: `Đã đặt kết quả ép ${homeScore}-${awayScore}${
            selectedFixture ? ` (gặp ${selectedFixture.opponentName})` : ""
          }.`,
        });
        void loadForced();
      } else {
        setFeedback({
          tone: "err",
          text: res.error || "FM27 không chấp nhận lệnh Forced Result lúc này.",
        });
      }
    } catch (e) {
      setFeedback({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRowOp = async (
    op: "remove" | "move_up" | "move_down",
    item: ForcedResultItem
  ) => {
    if (!connected || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await bridgeApi.mutateForcedResult({
        op,
        index: item.index,
        refKey: item.refKey || undefined,
      });
      if (res.ok) {
        setFeedback({
          tone: "ok",
          text:
            op === "remove"
              ? "Đã xóa kết quả ép."
              : "Đã cập nhật thứ tự kết quả ép.",
        });
        void loadForced();
      } else {
        setFeedback({ tone: "err", text: res.error || "Thao tác thất bại." });
      }
    } catch (e) {
      setFeedback({
        tone: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="surface-card rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              dark
                ? "bg-rose-500/16 text-rose-300"
                : "bg-rose-500/14 text-rose-700"
            }`}
          >
            <Flame className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[13px] font-bold ink-primary">
              Ép kết quả trận đấu (Forced Match Results)
            </h3>
            <p className="text-[11px] ink-muted">
              Đặt trước tỷ số cho trận sắp đá qua sự kiện native FM27 (`EventFmxAddForcedResult`).
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!connected || loading}
          onClick={() => void loadForced()}
          className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Add Forced Result Strip */}
      <div className="surface-well rounded-xl p-2.5 flex flex-wrap items-center gap-2">
        <select
          value={selectedFixtureId}
          disabled={!connected || busy || upcoming.length === 0}
          onChange={(e) => setSelectedFixtureId(e.target.value)}
          className="h-8 surface-card rounded-lg px-2.5 text-[11.5px] font-semibold ink-primary outline-none flex-1 min-w-[200px] cursor-pointer"
        >
          {upcoming.length === 0 ? (
            <option value="">Trận kế tiếp của {clubName}</option>
          ) : (
            upcoming.slice(0, 10).map((fx) => (
              <option key={fx.id} value={fx.id}>
                {fx.date} · {fx.isHome ? `${clubName} vs ${fx.opponentName}` : `${fx.opponentName} vs ${clubName}`} ({fx.competition})
              </option>
            ))
          )}
        </select>

        <div className="inline-flex items-center gap-1.5 surface-card rounded-lg px-2.5 h-8 text-[11.5px] font-bold">
          <span className="ink-muted text-[10.5px]">Chủ</span>
          <input
            type="number"
            min={0}
            max={25}
            value={homeScore}
            disabled={!connected || busy}
            onChange={(e) =>
              setHomeScore(Math.max(0, Math.min(25, Number(e.target.value) || 0)))
            }
            className="w-10 text-center bg-transparent ink-primary outline-none tabular-nums"
          />
          <span className="ink-muted">-</span>
          <input
            type="number"
            min={0}
            max={25}
            value={awayScore}
            disabled={!connected || busy}
            onChange={(e) =>
              setAwayScore(Math.max(0, Math.min(25, Number(e.target.value) || 0)))
            }
            className="w-10 text-center bg-transparent ink-primary outline-none tabular-nums"
          />
          <span className="ink-muted text-[10.5px]">Khách</span>
        </div>

        <div className="inline-flex items-center gap-1">
          {[
            { label: "3-0", h: 3, a: 0 },
            { label: "2-0", h: 2, a: 0 },
            { label: "5-0", h: 5, a: 0 },
            { label: "0-3", h: 0, a: 3 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={!connected || busy}
              onClick={() => {
                setHomeScore(preset.h);
                setAwayScore(preset.a);
              }}
              className="btn-tonal h-7 px-2 rounded-md text-[10.5px] font-bold tabular-nums cursor-pointer disabled:opacity-45"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={!connected || busy}
          onClick={() => void handleAddForcedResult()}
          className="btn-primary h-8 px-3.5 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
        >
          {busy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Plus className="w-3.5 h-3.5" />
          )}
          <span>Đặt kết quả ép</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-3 py-1.5 text-[11.5px] font-medium flex items-center gap-1.5 ${
            feedback.tone === "ok"
              ? dark
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-emerald-500/14 text-emerald-700"
              : dark
              ? "bg-rose-500/15 text-rose-300"
              : "bg-rose-500/14 text-rose-700"
          }`}
        >
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {items.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10.5px] font-bold uppercase tracking-wider ink-muted px-1">
            Danh sách đang ép ({items.length})
          </div>
          {items.map((it) => (
            <div
              key={`${it.index}_${it.refKey}`}
              className="surface-well rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
            >
              <div className="min-w-0">
                <div className="font-semibold ink-primary truncate">
                  {it.homeTeam || "Chủ nhà"}{" "}
                  <span className="text-accent font-extrabold tabular-nums">
                    {it.homeScore} - {it.awayScore}
                  </span>{" "}
                  {it.awayTeam || "Đội khách"}
                </div>
                <div className="text-[10.5px] ink-muted truncate">
                  {it.date}
                  {it.competition ? ` · ${it.competition}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRowOp("move_up", it)}
                  className="btn-ghost w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer"
                  title="Đưa lên"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRowOp("move_down", it)}
                  className="btn-ghost w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer"
                  title="Đưa xuống"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRowOp("remove", it)}
                  className="btn-ghost w-7 h-7 rounded-lg flex items-center justify-center text-rose-400 cursor-pointer"
                  title="Xóa kết quả ép"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
