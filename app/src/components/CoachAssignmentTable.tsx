import React, { useMemo } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import type { CoachingAssignmentsResponse, StaffMember } from "../types";
import {
  formatCoachingStars,
  type CoachingAssignmentSlot,
  type CoachMatrix,
  type CoachTableCategoryId,
} from "../utils/coachingCalc";
import { usePersonContextMenu } from "./context/PersonContextMenu";

type ActualCategory = NonNullable<CoachingAssignmentsResponse["categories"]>[number];

export interface CoachAssignmentTableProps {
  slots: CoachingAssignmentSlot[];
  actual: ActualCategory[];
  staff: StaffMember[];
  dark: boolean;
  canUpgrade: boolean;
  busy: boolean;
  optimizingSlotId: string | null;
  /** Studio's full proposed assignment (lead + supporting coaches). */
  planned?: CoachMatrix;
  onUpgrade: (slot: CoachingAssignmentSlot, coach: StaffMember) => void;
}

const WORKLOAD_LABEL: Record<NonNullable<ActualCategory["workload"]>, string> = {
  light: "Nhẹ",
  average: "Trung bình",
  heavy: "Nặng",
  very_heavy: "Rất nặng",
};

const GROUP_LABEL: Record<string, string> = {
  attacking: "Tấn công",
  defending: "Phòng ngự",
  possession: "Kiểm soát",
};

/** Maps a planner slot to the id FM27's coach table uses for the same column. */
export function actualCategoryId(slot: CoachingAssignmentSlot): string {
  if (slot.categoryIds.includes("gk_shot")) return "goalkeeping";
  if (slot.categoryIds.includes("fit_quickness")) return "fitness";
  return slot.category.id;
}

function columnLabels(slot: CoachingAssignmentSlot): [string, string] {
  const parts = slot.category.label.split(" — ");
  if (parts.length === 2) return [GROUP_LABEL[slot.category.group] ?? parts[0], parts[1]];
  return [slot.category.label, ""];
}

const coachKey = (coach: StaffMember) => (coach.uid > 0 ? `uid:${coach.uid}` : coach.refKey);

function starTone(stars: number, dark: boolean): string {
  if (stars >= 5) return dark ? "text-emerald-300" : "text-emerald-700";
  if (stars >= 4) return dark ? "text-amber-300" : "text-amber-700";
  return dark ? "text-rose-300" : "text-rose-600";
}

/**
 * Coach × category grid laid out like FM27's Coach Assignments screen.
 * Cell stars are Studio's estimate from attributes; the footer rows are read from FM27.
 */
export const CoachAssignmentTable: React.FC<CoachAssignmentTableProps> = ({
  slots,
  actual,
  staff,
  dark,
  canUpgrade,
  busy,
  optimizingSlotId,
  planned,
  onUpgrade,
}) => {
  const personMenu = usePersonContextMenu();
  const actualBySlot = useMemo(
    () => slots.map((slot) => actual.find(({ id }) => id === actualCategoryId(slot))),
    [slots, actual]
  );

  const rows = useMemo(() => {
    const byKey = new Map<string, StaffMember>();
    for (const slot of slots) for (const { coach } of slot.candidates) byKey.set(coachKey(coach), coach);
    for (const category of actual) {
      for (const uid of category.coachUids ?? []) {
        const member = staff.find((m) => m.uid === uid);
        if (member) byKey.set(coachKey(member), member);
      }
    }
    const assignedCount = (coach: StaffMember) =>
      actualBySlot.filter((a) => a?.coachUids?.includes(coach.uid)).length;
    return [...byKey.values()].sort(
      (a, b) => assignedCount(b) - assignedCount(a) || b.ca - a.ca || a.name.localeCompare(b.name, "vi")
    );
  }, [slots, actual, staff, actualBySlot]);

  const hasActual = actual.length > 0;

  return (
    <section className="surface-card rounded-2xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-[11.5px]">
          <thead>
            <tr className="surface-well">
              <th className="sticky left-0 z-10 surface-well text-left font-semibold ink-secondary px-3 py-2 min-w-[180px]">
                Huấn luyện viên
              </th>
              {slots.map((slot) => {
                const [group, sub] = columnLabels(slot);
                return (
                  <th key={slot.category.id} className="px-1.5 py-2 text-center font-semibold ink-secondary leading-tight">
                    <div className="ink-muted text-[10px] font-medium">{group}</div>
                    {sub && <div className="ink-primary">{sub}</div>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((coach) => (
              <tr
                key={coachKey(coach)}
                onContextMenu={(e) =>
                  personMenu.open(e, { refKey: coach.refKey, name: coach.name, uid: coach.uid, kind: "staff", isMine: true })
                }
                className="border-t border-[var(--border-subtle,rgba(127,127,127,0.12))]"
              >
                <td className="sticky left-0 z-10 surface-card px-3 py-1.5">
                  <div className="font-semibold ink-primary truncate max-w-[200px]">{coach.name}</div>
                  <div className="text-[10.5px] ink-muted truncate max-w-[200px]">
                    {coach.job || "Huấn luyện viên"} · CA {coach.ca}
                  </div>
                </td>
                {slots.map((slot, index) => {
                  const candidate = slot.candidates.find((c) => coachKey(c.coach) === coachKey(coach));
                  const assigned = actualBySlot[index]?.coachUids?.includes(coach.uid) ?? false;
                  const isLead = slot.bestCoach ? coachKey(slot.bestCoach) === coachKey(coach) : false;
                  const proposed = planned
                    ? planned[actualCategoryId(slot) as CoachTableCategoryId]?.includes(coach.uid) ?? false
                    : isLead;
                  if (!candidate) {
                    return (
                      <td key={slot.category.id} className="text-center ink-muted px-1.5 py-1.5">
                        {assigned ? <Check className="size-3.5 inline text-accent" /> : "—"}
                      </td>
                    );
                  }
                  const upgradable = canUpgrade && candidate.stars < 5;
                  const working = optimizingSlotId === slot.category.id && isLead;
                  const title = [
                    `${coach.name} · ${slot.category.label}`,
                    `Ước tính ${formatCoachingStars(candidate.stars)} theo chỉ số`,
                    assigned ? "FM27 đang phân công" : null,
                    isLead ? "Studio đề xuất làm HLV dẫn dắt mục này" : proposed ? "Studio đề xuất tham gia mục này" : null,
                    upgradable ? "Bấm để xem các chỉ số cần nâng lên 5★" : null,
                  ].filter(Boolean).join("\n");
                  return (
                    <td key={slot.category.id} className="px-1 py-1 text-center">
                      <button
                        type="button"
                        title={title}
                        disabled={!upgradable || busy}
                        onClick={() => onUpgrade(slot, coach)}
                        className={`w-full min-w-[62px] h-8 rounded-md inline-flex items-center justify-center gap-1 tabular-nums font-semibold transition ${
                          assigned ? "bg-accent-soft" : ""
                        } ${proposed ? "ring-1 ring-[var(--accent)]" : ""} ${
                          upgradable && !busy ? "cursor-pointer hover:surface-elevated" : "cursor-default"
                        }`}
                      >
                        {assigned && <Check className="size-3 text-accent shrink-0" />}
                        <span className={starTone(candidate.stars, dark)}>{formatCoachingStars(candidate.stars)}</span>
                        {working && <Loader2 className="size-3 animate-spin" />}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="surface-well border-t border-[var(--border-subtle,rgba(127,127,127,0.18))]">
              <th className="sticky left-0 z-10 surface-well text-left font-semibold ink-secondary px-3 py-2">
                Khối lượng công việc
              </th>
              {actualBySlot.map((a, index) => (
                <td
                  key={slots[index].category.id}
                  className={`text-center px-1.5 py-2 font-semibold ${
                    a?.workload === "light"
                      ? dark ? "text-emerald-300" : "text-emerald-700"
                      : a?.workload
                        ? dark ? "text-amber-300" : "text-amber-700"
                        : "ink-muted"
                  }`}
                >
                  {a?.workload ? WORKLOAD_LABEL[a.workload] : "—"}
                </td>
              ))}
            </tr>
            <tr className="surface-well">
              <th className="sticky left-0 z-10 surface-well text-left font-semibold ink-secondary px-3 py-2">
                Điểm đánh giá HLV
              </th>
              {actualBySlot.map((a, index) => (
                <td key={slots[index].category.id} className="text-center px-1.5 py-2 tabular-nums">
                  {a?.stars == null ? (
                    <span className="ink-muted">—</span>
                  ) : (
                    <>
                      <div className={`font-semibold ${starTone(a.stars, dark)}`}>{formatCoachingStars(a.stars)}</div>
                      {typeof a.rating === "number" && <div className="text-[10px] ink-muted">{a.rating}/20</div>}
                    </>
                  )}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-[10.5px] ink-muted">
        <span className="inline-flex items-center gap-1"><Check className="size-3 text-accent" /> FM27 đang phân công</span>
        <span className="inline-flex items-center gap-1"><span className="size-3 rounded-sm ring-1 ring-[var(--accent)]" /> Studio đề xuất</span>
        <span>Sao trong ô: ước tính theo chỉ số HLV</span>
        {canUpgrade && (
          <span className="inline-flex items-center gap-1"><Sparkles className="size-3 text-accent" /> Bấm ô dưới 5★ để xem chỉ số cần nâng</span>
        )}
        {!hasActual && <span>Hai hàng cuối cần Bridge đọc được bảng phân công trong FM27.</span>}
      </div>
    </section>
  );
};
