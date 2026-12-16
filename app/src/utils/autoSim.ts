import type { AutoSimConfig, AutoSimPreset, AutoSimPresetId } from "../types";

export const DEFAULT_AUTO_SIM_CONFIG: AutoSimConfig = {
  mode: "autopilot",
  stopMode: "days",
  targetDate: "",
  targetDays: 7,
  targetMatches: 3,

  instantResultEnabled: true,
  lineupStrategy: "fix_unavailable",
  matchPlanIndex: -1,
  applyOppInstructions: true,
  handOverTeamTalk: true,
  autoSkipPostMatch: true,

  pressPolicy: "assistant",
  squadNumbersPolicy: "auto_number",
  registrationPolicy: "auto_select",
  cupDrawPolicy: "draw_all",
  advicePolicy: "acknowledge",
  transferOfferPolicy: "pause",
  expiringContractPolicy: "ignore",
  captainPolicy: "quick_pick",
  bonusPolicy: "normal",
  injuryTreatmentPolicy: "physio",
  dismissForcedScreens: true,
  markInboxRead: false,
  unknownTaskFallback: "pause",

  stopBeforeBigMatch: false,
  stopOnKeyInjury: false,
  keyPlayerMinCa: 140,
  stopOnLosingStreak: 0,
  stopOnTransferOffer: true,
  stopOnYouthIntake: true,
  stopOnPivotalMoment: false,

  // Pre-Match Studio Buffs — strictly OFF by default!
  buffHealTeam: false,
  buffMaxFitness: false,
  buffRemoveBans: false,
  buffMaxMorale: false,
  buffOnlyCongested: false,

  turboDetailLevels: false,
  autoSaveBeforeStart: false,
  autoSaveEveryMatches: 0,

  holidayUseCurrentTactics: true,
  holidayUseTeamSelection: true,
  holidayOnlySellListed: false,
  holidayTransferOffersType: -1,
  holidayApplyForJobs: false,
  holidayApplyForJobsOption: 0,
};

export const AUTO_SIM_PRESETS: AutoSimPreset[] = [
  {
    id: "matchday_turbo",
    name: "Tới trận & Đấu nhanh",
    badge: "Nhanh gọn",
    subtitle: "Vá cầu thủ chấn thương/thẻ phạt, gửi trợ lý họp báo, Instant Result ngay trận tiếp theo.",
    accent: "emerald",
    patch: {
      mode: "autopilot",
      stopMode: "next_match_after",
      targetMatches: 1,
      instantResultEnabled: true,
      lineupStrategy: "fix_unavailable",
      applyOppInstructions: true,
      handOverTeamTalk: true,
      autoSkipPostMatch: true,
      pressPolicy: "assistant",
      injuryTreatmentPolicy: "physio",
      squadNumbersPolicy: "auto_number",
      registrationPolicy: "auto_select",
      cupDrawPolicy: "draw_all",
      advicePolicy: "acknowledge",
      transferOfferPolicy: "pause",
      unknownTaskFallback: "pause",
      stopBeforeBigMatch: false,
      stopOnTransferOffer: true,
      turboDetailLevels: false,
    },
  },
  {
    id: "smart_season",
    name: "Mùa giải Thông minh",
    badge: "Khuyên dùng",
    subtitle: "Xoay tua theo đối thủ, dừng đúng trước Big Match, Youth Intake & tin chuyển nhượng lớn.",
    accent: "sky",
    patch: {
      mode: "autopilot",
      stopMode: "end_of_season",
      instantResultEnabled: true,
      lineupStrategy: "smart_opponent",
      applyOppInstructions: true,
      handOverTeamTalk: true,
      autoSkipPostMatch: true,
      pressPolicy: "assistant",
      squadNumbersPolicy: "auto_number",
      registrationPolicy: "auto_select",
      cupDrawPolicy: "draw_all",
      advicePolicy: "acknowledge",
      transferOfferPolicy: "pause",
      captainPolicy: "quick_pick",
      bonusPolicy: "normal",
      injuryTreatmentPolicy: "specialist",
      unknownTaskFallback: "pause",
      stopBeforeBigMatch: true,
      stopOnTransferOffer: true,
      stopOnYouthIntake: true,
      stopOnPivotalMoment: true,
      turboDetailLevels: true,
      autoSaveEveryMatches: 5,
    },
  },
  {
    id: "unattended_fast",
    name: "Xuyên suốt Không kẹt",
    badge: "Tự vượt rào",
    subtitle: "Tua 30 ngày không gián đoạn — tự áp dụng Advice & dùng Holiday 1 ngày vượt Must-Respond lạ.",
    accent: "violet",
    patch: {
      mode: "autopilot",
      stopMode: "days",
      targetDays: 30,
      instantResultEnabled: true,
      lineupStrategy: "best_xi",
      applyOppInstructions: true,
      handOverTeamTalk: true,
      autoSkipPostMatch: true,
      pressPolicy: "assistant",
      squadNumbersPolicy: "auto_number",
      registrationPolicy: "auto_select",
      cupDrawPolicy: "draw_all",
      advicePolicy: "apply_all",
      transferOfferPolicy: "delay_week",
      expiringContractPolicy: "dof_negotiate",
      captainPolicy: "quick_pick",
      bonusPolicy: "normal",
      injuryTreatmentPolicy: "physio",
      dismissForcedScreens: true,
      markInboxRead: true,
      unknownTaskFallback: "holiday_1day",
      stopBeforeBigMatch: false,
      stopOnTransferOffer: false,
      stopOnYouthIntake: false,
      stopOnPivotalMoment: false,
      turboDetailLevels: true,
    },
  },
  {
    id: "holiday_pro",
    name: "Go on Holiday Native",
    badge: "Tốc độ tối đa",
    subtitle: "Nhân C++ của FM27 tự chạy cực nhanh, giữ nguyên chiến thuật & đội hình, 0% kẹt hộp thoại.",
    accent: "amber",
    patch: {
      mode: "holiday",
      stopMode: "days",
      targetDays: 30,
      holidayUseCurrentTactics: true,
      holidayUseTeamSelection: true,
      holidayOnlySellListed: false,
      holidayApplyForJobs: false,
      turboDetailLevels: true,
    },
  },
];

export function getAutoSimPresetById(id: AutoSimPresetId): AutoSimPreset | undefined {
  return AUTO_SIM_PRESETS.find((p) => p.id === id);
}

export function sanitizeAutoSimConfig(raw?: Partial<AutoSimConfig> | null): AutoSimConfig {
  const base = { ...DEFAULT_AUTO_SIM_CONFIG };
  if (!raw || typeof raw !== "object") return base;
  const mergedMode = raw.mode === "holiday" ? "holiday" : "autopilot";
  const rawStopMode = raw.stopMode ?? base.stopMode;
  const safeStopMode =
    mergedMode === "holiday" && rawStopMode === "matches" ? "days" : rawStopMode;
  return {
    ...base,
    ...raw,
    mode: mergedMode,
    stopMode: safeStopMode,
    targetDays: clampInt(raw.targetDays, base.targetDays, 1, 1825),
    targetMatches: clampInt(raw.targetMatches, base.targetMatches, 1, 100),
    matchPlanIndex: clampInt(raw.matchPlanIndex, base.matchPlanIndex, -1, 100000),
    keyPlayerMinCa: clampInt(raw.keyPlayerMinCa, base.keyPlayerMinCa, 80, 200),
    stopOnLosingStreak: clampInt(raw.stopOnLosingStreak, base.stopOnLosingStreak, 0, 10),
    autoSaveEveryMatches: clampInt(raw.autoSaveEveryMatches, base.autoSaveEveryMatches, 0, 50),
    holidayTransferOffersType: clampInt(raw.holidayTransferOffersType, base.holidayTransferOffersType, -1, 10),
    holidayApplyForJobsOption: clampInt(raw.holidayApplyForJobsOption, base.holidayApplyForJobsOption, 0, 12),
  };
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  const r = Math.round(val);
  if (r < min) return min;
  if (r > max) return max;
  return r;
}

export function addDaysToIsoDate(baseIso: string | undefined, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((baseIso ?? "").trim());
  if (!m) return "";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function daysBetweenIso(startIso: string | undefined, endIso: string | undefined): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec((startIso ?? "").trim());
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec((endIso ?? "").trim());
  if (!m1 || !m2) return 0;
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((t2 - t1) / 86_400_000);
}

export function computeAutoSimProgressPct(
  cfg: Partial<AutoSimConfig> | undefined,
  startDate: string | undefined,
  currentDate: string | undefined,
  daysAdvanced: number,
  matchesSimulated: number
): number | null {
  if (!cfg) return null;
  switch (cfg.stopMode) {
    case "days": {
      const target = Math.max(1, cfg.targetDays ?? 1);
      return Math.max(0, Math.min(100, Math.round((daysAdvanced / target) * 100)));
    }
    case "matches": {
      const target = Math.max(1, cfg.targetMatches ?? 1);
      return Math.max(0, Math.min(100, Math.round((matchesSimulated / target) * 100)));
    }
    case "date":
    case "transfer_window":
    case "end_of_season": {
      const total = daysBetweenIso(startDate, cfg.targetDate);
      if (total <= 0) return null;
      const done = Math.max(daysAdvanced, daysBetweenIso(startDate, currentDate));
      return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
    }
    default:
      return null;
  }
}

export function formatIsoDateVi(iso?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso ?? "").trim());
  if (!m) return iso || "—";
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function computeTargetSummary(gameDate: string | undefined, cfg: AutoSimConfig): string {
  switch (cfg.stopMode) {
    case "next_match_before":
      return "Dừng ngay trước trận tiếp theo";
    case "next_match_after":
      return "Đấu nhanh xong trận tiếp theo";
    case "matches":
      return `Mô phỏng ${cfg.targetMatches} trận đấu`;
    case "days": {
      const target = gameDate ? addDaysToIsoDate(gameDate, cfg.targetDays) : "";
      return target ? `+${cfg.targetDays} ngày (tới ${formatIsoDateVi(target)})` : `+${cfg.targetDays} ngày`;
    }
    case "date":
      return cfg.targetDate ? `Tới ngày ${formatIsoDateVi(cfg.targetDate)}` : "Chọn ngày đích";
    case "transfer_window":
      return "Tới hết kỳ Chuyển nhượng";
    case "end_of_season":
      return "Tới cuối mùa giải (01/06)";
    case "indefinite":
      return "Chạy liên tục cho tới khi bấm Dừng";
    default:
      return "Tùy chỉnh";
  }
}

export interface FlowStateBadgeInfo {
  label: string;
  detail: string;
  tone: "emerald" | "sky" | "amber" | "rose" | "violet";
  canQuickContinue: boolean;
  canInstantResult: boolean;
}

export function describeSimFlowState(
  classifiedKind?: string,
  continueState?: string,
  buttonText?: string,
  taskTitle?: string
): FlowStateBadgeInfo {
  const kind = (classifiedKind ?? "").trim().toLowerCase();
  switch (kind) {
    case "processing":
      return {
        label: "FM27 đang xử lý...",
        detail: "Đang mô phỏng ngày / trận đấu trong nhân game.",
        tone: "sky",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "holiday":
      return {
        label: "Đang Go on Holiday",
        detail: "Trợ lý đang tạm điều hành lịch thi đấu thay bạn.",
        tone: "violet",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "submit_team":
      return {
        label: "Sẵn sàng Nộp đội hình",
        detail: "Đã tới giờ bóng lăn — có thể bấm Đấu nhanh (Instant Result) ngay!",
        tone: "amber",
        canQuickContinue: true,
        canInstantResult: true,
      };
    case "injury_treatment":
      return {
        label: "Xử lý Chấn thương",
        detail: taskTitle || "Cầu thủ vừa chấn thương — chọn hướng điều trị trực tiếp ngay tại đây.",
        tone: "amber",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "press_conference":
      return {
        label: "Họp báo chờ xử lý",
        detail: taskTitle || "Có lời mời họp báo — gửi Trợ lý 1 chạm.",
        tone: "amber",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "squad_numbers":
      return {
        label: "Cần xác nhận Số áo",
        detail: taskTitle || "Cầu thủ mới chưa có số áo — tự đánh số 1 chạm.",
        tone: "amber",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "squad_registration":
      return {
        label: "Cần Đăng ký Đội hình",
        detail: taskTitle || "Mở cửa sổ đăng ký giải đấu — nhờ Trợ lý chọn 1 chạm.",
        tone: "amber",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "cup_draw":
      return {
        label: "Bốc thăm Cúp Live",
        detail: taskTitle || "Có thể bấm Bốc thăm nhanh hết ngay.",
        tone: "sky",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "team_talk":
      return {
        label: "Team Talk phòng thay đồ",
        detail: "Có thể giao nhanh cho Trợ lý nói chuyện đội bóng.",
        tone: "sky",
        canQuickContinue: true,
        canInstantResult: false,
      };
    case "post_match":
      return {
        label: "Hậu trận đấu",
        detail: "Đang ở báo cáo / phản ứng sau trận — bấm Tiếp tục để về Portal.",
        tone: "emerald",
        canQuickContinue: true,
        canInstantResult: false,
      };
    case "live_match":
      return {
        label: "Đang trong Trận đấu Live",
        detail: "Có thể dùng Live Match Assist để tua nhanh bình luận & bỏ qua Cutscene.",
        tone: "rose",
        canQuickContinue: true,
        canInstantResult: false,
      };
    case "penalty_takers":
      return {
        label: "Chọn danh sách Đá luân lưu",
        detail: "Trận đấu bước vào loạt Penalty — hãy chọn thứ tự đá luân lưu trong FM27.",
        tone: "rose",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "no_human_manager":
      return {
        label: "Chưa có HLV người chơi",
        detail: "FM27 đang ở trạng thái chưa có HLV điều khiển — hãy thêm HLV hoặc nạp Save.",
        tone: "rose",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "disabled":
      return {
        label: "Nút Tiếp tục tạm khóa",
        detail: "FM27 đang chuyển màn hình hoặc hộp thoại đang mở — tự chờ mở khóa.",
        tone: "sky",
        canQuickContinue: false,
        canInstantResult: false,
      };
    case "forced_screen": {
      const forcedLabels: Record<string, string> = {
        Fixtures: "Lịch thi đấu Hôm nay",
        NewsAggregator: "Tổng hợp Tin tức",
        CompetitionHub: "Trung tâm Giải đấu",
        TransferHub: "Trung tâm Chuyển nhượng",
        Training: "Tập luyện",
        AroundTheWorld: "Bóng đá Thế giới",
        ManagerVacancies: "Ghế HLV trống",
        NewsForYou: "Tin dành cho bạn",
        CompetitionOverview: "Tổng quan Giải đấu",
        DataHub: "Data Hub",
        YouthSetup: "Đào tạo trẻ",
      };
      const screenName = (continueState && forcedLabels[continueState]) || continueState || "Thông báo";
      return {
        label: `Màn hình ${screenName}`,
        detail: "Auto-Pilot sẽ tự tiếp tục qua màn hình thông báo này.",
        tone: "sky",
        canQuickContinue: true,
        canInstantResult: false,
      };
    }
    case "transfer_offer":
    case "contract_expiring":
    case "youth_intake":
    case "captain_selection":
    case "win_bonus":
    case "advice":
    case "unknown_must_respond":
      return {
        label: buttonText || "Cần phản hồi (Must Respond)",
        detail: taskTitle || `FM27 đang chờ quyết định (${kind}).`,
        tone: "rose",
        canQuickContinue: false,
        canInstantResult: false,
      };
    default:
      return {
        label: buttonText || "Sẵn sàng Tiếp tục",
        detail: "Không có mục chặn — bấm Next Date hoặc chạy Auto-Sim ngay.",
        tone: "emerald",
        canQuickContinue: true,
        canInstantResult: false,
      };
  }
}

export function countActiveBuffs(cfg: AutoSimConfig): number {
  let n = 0;
  if (cfg.buffHealTeam) n++;
  if (cfg.buffMaxFitness) n++;
  if (cfg.buffRemoveBans) n++;
  if (cfg.buffMaxMorale) n++;
  return n;
}

export function countActiveStopTriggers(cfg: AutoSimConfig): number {
  let n = 0;
  if (cfg.stopBeforeBigMatch) n++;
  if (cfg.stopOnKeyInjury) n++;
  if (cfg.stopOnLosingStreak > 0) n++;
  if (cfg.stopOnTransferOffer) n++;
  if (cfg.stopOnYouthIntake) n++;
  if (cfg.stopOnPivotalMoment) n++;
  return n;
}

export function countActiveAutoPolicies(cfg: AutoSimConfig): number {
  let n = 0;
  if (cfg.pressPolicy !== "pause") n++;
  if (cfg.squadNumbersPolicy !== "pause") n++;
  if (cfg.registrationPolicy !== "pause") n++;
  if (cfg.cupDrawPolicy !== "pause") n++;
  if (cfg.advicePolicy !== "ignore") n++;
  if (cfg.transferOfferPolicy !== "pause") n++;
  if (cfg.expiringContractPolicy !== "pause" && cfg.expiringContractPolicy !== "ignore") n++;
  if (cfg.captainPolicy !== "pause") n++;
  if (cfg.bonusPolicy !== "pause") n++;
  if (cfg.injuryTreatmentPolicy !== "pause") n++;
  if (cfg.dismissForcedScreens) n++;
  return n;
}

export type PreparedAutoPilotStartResult =
  | { ok: true; payload: AutoSimConfig; summary: string }
  | { ok: false; error: string; needsConfig: true };

/**
 * Prepares a saved Auto-Sim configuration for immediate 1-click launch from the top bar.
 * Recomputes dynamic `days` target dates against the live game date and prevents launching
 * with an expired explicit `date` target.
 */
export function prepareAutoPilotStartPayload(
  saved: Partial<AutoSimConfig> | null | undefined,
  currentGameDate?: string
): PreparedAutoPilotStartResult {
  const cfg = sanitizeAutoSimConfig(saved);
  const isoDate =
    typeof currentGameDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(currentGameDate.trim())
      ? currentGameDate.trim()
      : "";

  if (cfg.stopMode === "date") {
    if (!cfg.targetDate || (isoDate && cfg.targetDate <= isoDate)) {
      return {
        ok: false,
        needsConfig: true,
        error: isoDate
          ? `Ngày đích đã lưu (${formatIsoDateVi(cfg.targetDate)}) đã qua ngày hiện tại (${formatIsoDateVi(isoDate)}) — hãy chọn ngày mới trong tab Auto-Sim.`
          : "Hãy chọn ngày dừng mục tiêu trong tab Auto-Sim trước khi chạy.",
      };
    }
  }

  const payload: AutoSimConfig = {
    ...cfg,
    ...(cfg.stopMode === "days" && isoDate
      ? { targetDate: addDaysToIsoDate(isoDate, cfg.targetDays) }
      : {}),
  };

  return {
    ok: true,
    payload,
    summary: computeTargetSummary(isoDate || undefined, payload),
  };
}
