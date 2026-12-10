import type {
  DevSnapshot,
  RamClubFinancesResponse,
  RamPersonContractSnapshot,
  RamPersonIntelResponse,
  SquadPlayer,
} from "../types";
import { compareChronological } from "./devTracker";
import { effectivePotential } from "./fieldMeta";
import { normalizeSaveGuid } from "./squadGrowth";
import { normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// FM27 Loan Army Hub — Loanee Development, Facility & Recall Evaluator
// ---------------------------------------------------------------------------

export type LoaneeStatus =
  | "thriving"
  | "steady"
  | "warning"
  | "recall_recommended";

export interface LoaneeEvaluation {
  player: SquadPlayer;
  deltaCa: number | null;
  paHeadroom: number;
  loanClubUid?: number;
  loanClubRefKey?: string;
  loanClubTrainingFacilities?: number;
  loanClubYouthFacilities?: number;
  loanExpiryIso?: string;
  status: LoaneeStatus;
  recommendation: string;
  alerts: string[];
}

export interface EvaluateLoanArmyParams {
  loanees: SquadPlayer[];
  devSnapshots: DevSnapshot[];
  saveGuid: string | number;
  intelByRefKey: Record<string, RamPersonIntelResponse>;
  clubFinancesByUid: Record<number, RamClubFinancesResponse>;
}

export interface LoanArmyEvaluationResult {
  rows: LoaneeEvaluation[];
  thrivingCount: number;
  warningCount: number;
  recallCount: number;
  avgDeltaCa: number;
}

const STATUS_PRIORITY: Record<LoaneeStatus, number> = {
  recall_recommended: 0,
  warning: 1,
  thriving: 2,
  steady: 3,
};

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function isExplicitLoanContract(
  c: RamPersonContractSnapshot | null | undefined
): boolean {
  if (!c || typeof c !== "object") return false;
  if (c.transferType === 4) return true;
  const kind = (c.contractKind ?? "").trim();
  if (kind && /loan/i.test(kind)) return true;
  return false;
}

function hasClubReference(
  c: RamPersonContractSnapshot | null | undefined
): boolean {
  if (!c || typeof c !== "object") return false;
  const hasUid =
    typeof c.clubUid === "number" && Number.isFinite(c.clubUid) && c.clubUid > 0;
  const hasRef =
    typeof c.clubRefKey === "string" && c.clubRefKey.trim().length > 0;
  return hasUid || hasRef;
}

/**
 * Extracts the active borrowing-club contract snapshot from a person's RAM intel.
 * Prefers contracts explicitly marked as loan (`transferType === 4` or `contractKind`
 * containing "loan"), then falls back to `secondaryContract` (which stores the loan
 * club on loaned-out players in FM27 RAM), and finally `contract`.
 */
export function extractActiveLoanContract(
  intel?: RamPersonIntelResponse | null
): RamPersonContractSnapshot | null {
  if (!intel || intel.ok === false) return null;

  const secondary = intel.secondaryContract ?? null;
  const primary = intel.contract ?? null;

  if (isExplicitLoanContract(secondary) && hasClubReference(secondary)) {
    return secondary;
  }
  if (isExplicitLoanContract(primary) && hasClubReference(primary)) {
    return primary;
  }
  if (isExplicitLoanContract(secondary)) {
    return secondary;
  }
  if (isExplicitLoanContract(primary)) {
    return primary;
  }
  if (hasClubReference(secondary)) {
    return secondary;
  }
  if (hasClubReference(primary)) {
    return primary;
  }
  return null;
}

/**
 * Detects whether a loaned-out player's injury represents a long-term absence
 * (>= 4 weeks, >= 1 month, >= 28 days, or severe structural injury keywords).
 */
export function isLongTermInjury(player: SquadPlayer): boolean {
  if (!player.isInjured) return false;
  const raw = (player.injuryText ?? "").trim();
  if (!raw) return false;

  const norm = normalizeSearch(raw);

  // Any mention of months (e.g. "2 thang", "3-4 months", "1 month")
  if (/\b\d+\s*(?:-\s*\d+\s*)?(thang|month|months|mo)\b/i.test(norm)) {
    return true;
  }
  if (/\b(thang|months)\b/i.test(norm) && !/\b0\s*(thang|month)\b/i.test(norm)) {
    return true;
  }

  // Weeks >= 4 (handles ranges like "3-5 tuan" or "4 weeks")
  const weekMatches = Array.from(
    norm.matchAll(/(\d+)\s*(?:[-–]\s*(\d+)\s*)?(tuan|week|weeks|wk|wks)\b/gi)
  );
  for (const m of weekMatches) {
    const low = Number(m[1]);
    const high = m[2] ? Number(m[2]) : low;
    if (Math.max(low, high) >= 4) return true;
  }

  // Days >= 28
  const dayMatches = Array.from(
    norm.matchAll(/(\d+)\s*(?:[-–]\s*(\d+)\s*)?(ngay|day|days)\b/gi)
  );
  for (const m of dayMatches) {
    const low = Number(m[1]);
    const high = m[2] ? Number(m[2]) : low;
    if (Math.max(low, high) >= 28) return true;
  }

  // Severe injury keywords (Vietnamese & English)
  if (
    /\b(acl|cruciate|day chang|gay chan|gay xuong|broken leg|fracture|achilles|gan achilles|rach co|dut day chang|dai han|long[- ]?term|het mua|rest of season)\b/i.test(
      norm
    )
  ) {
    return true;
  }

  return false;
}

function isPoorMorale(player: SquadPlayer): boolean {
  if (
    typeof player.morale === "number" &&
    Number.isFinite(player.morale) &&
    player.morale > 0 &&
    player.morale <= 6
  ) {
    return true;
  }
  const norm = normalizeSearch(player.moraleText ?? "");
  if (!norm) return false;
  return /\b(abysmal|very poor|poor|kem|hoi kem|kha kem|te|rat te|suy sup|that vong)\b/i.test(
    norm
  );
}

function readValidFacilityRating(val: unknown): number | undefined {
  if (typeof val !== "number" || !Number.isFinite(val)) return undefined;
  const rounded = Math.round(val);
  if (rounded < 0 || rounded > 20) return undefined;
  return rounded;
}

function resolveClubUidFromRefKey(refKey?: string): number | undefined {
  if (!refKey) return undefined;
  const m = refKey.trim().match(/^c_(\d+)(?:_.*)?$/i);
  if (!m) return undefined;
  const uid = Number(m[1]);
  return Number.isSafeInteger(uid) && uid > 0 ? uid : undefined;
}

/**
 * Evaluates all loaned-out players by combining:
 * 1) Earliest DevSnapshot in the active save vs current CA (ΔCA & PA headroom)
 * 2) RAM Person Intel (borrowing club UID, refKey, loan expiry)
 * 3) RAM Club Finances of the borrowing club (training & youth facilities /20)
 * 4) Live injury & morale status
 */
export function evaluateLoanArmy(
  params: EvaluateLoanArmyParams
): LoanArmyEvaluationResult {
  const loanees = Array.isArray(params.loanees) ? params.loanees : [];
  const devSnapshots = Array.isArray(params.devSnapshots)
    ? params.devSnapshots
    : [];
  const intelByRefKey = params.intelByRefKey ?? {};
  const clubFinancesByUid = params.clubFinancesByUid ?? {};
  const targetGuid = normalizeSaveGuid(params.saveGuid);

  // Index snapshots for this save by player UID and refKey
  const snapsByUid = new Map<number, DevSnapshot[]>();
  const snapsByRefKey = new Map<string, DevSnapshot[]>();

  if (targetGuid > 0) {
    for (const snap of devSnapshots) {
      if (!snap) continue;
      if (normalizeSaveGuid(snap.saveGuid) !== targetGuid) continue;

      if (typeof snap.uid === "number" && Number.isFinite(snap.uid) && snap.uid > 0) {
        const list = snapsByUid.get(snap.uid);
        if (list) list.push(snap);
        else snapsByUid.set(snap.uid, [snap]);
      }

      const rk = (snap.refKey ?? "").trim();
      if (rk) {
        const list = snapsByRefKey.get(rk);
        if (list) list.push(snap);
        else snapsByRefKey.set(rk, [snap]);
      }
    }
  }

  const rows: LoaneeEvaluation[] = loanees.map((player) => {
    const currentCa =
      typeof player.ca === "number" && Number.isFinite(player.ca)
        ? Math.round(player.ca)
        : 0;
    const currentPa =
      typeof player.pa === "number" && Number.isFinite(player.pa)
        ? Math.round(player.pa)
        : 0;
    const effPa = effectivePotential(currentPa);
    const paHeadroom =
      effPa > 0 && currentCa > 0 ? Math.max(0, Math.round(effPa - currentCa)) : 0;

    // Earliest snapshot for this player in this save
    const rawSnaps =
      (player.uid > 0 ? snapsByUid.get(player.uid) : undefined) ??
      (player.refKey ? snapsByRefKey.get(player.refKey.trim()) : undefined) ??
      [];
    const sortedSnaps =
      rawSnaps.length > 1 ? [...rawSnaps].sort(compareChronological) : rawSnaps;

    let deltaCa: number | null = null;
    if (sortedSnaps.length > 0) {
      const earliest = sortedSnaps[0];
      if (
        typeof earliest.ca === "number" &&
        Number.isFinite(earliest.ca) &&
        currentCa > 0
      ) {
        deltaCa = Math.round(currentCa - earliest.ca);
      }
    }

    // Borrowed club intel & facilities
    const intel =
      intelByRefKey[player.refKey] ??
      (player.uid > 0 ? intelByRefKey[`p_${player.uid}`] : undefined);
    const loanContract = extractActiveLoanContract(intel);

    const loanClubRefKey =
      typeof loanContract?.clubRefKey === "string" &&
      loanContract.clubRefKey.trim()
        ? loanContract.clubRefKey.trim()
        : undefined;

    const rawClubUid =
      typeof loanContract?.clubUid === "number" &&
      Number.isFinite(loanContract.clubUid) &&
      loanContract.clubUid > 0
        ? Math.trunc(loanContract.clubUid)
        : resolveClubUidFromRefKey(loanClubRefKey);

    const loanClubUid = rawClubUid;

    const clubFin =
      loanClubUid !== undefined ? clubFinancesByUid[loanClubUid] : undefined;
    const validClubFin = clubFin && clubFin.ok !== false ? clubFin : undefined;

    const loanClubTrainingFacilities = readValidFacilityRating(
      validClubFin?.trainingFacilities
    );
    const loanClubYouthFacilities = readValidFacilityRating(
      validClubFin?.youthFacilities
    );

    const loanExpiryIso =
      typeof loanContract?.expiryDateIso === "string" &&
      loanContract.expiryDateIso.trim()
        ? loanContract.expiryDateIso.trim()
        : undefined;

    // Evaluate alerts, status & Vietnamese recommendation
    const alerts: string[] = [];
    const longTermInj = isLongTermInjury(player);
    const poorFacilities =
      loanClubTrainingFacilities !== undefined &&
      loanClubTrainingFacilities < 12;
    const mediocreFacilitiesForYouth =
      loanClubTrainingFacilities !== undefined &&
      loanClubTrainingFacilities >= 12 &&
      loanClubTrainingFacilities < 14 &&
      paHeadroom >= 20 &&
      (player.age ?? 99) <= 21;
    const lowYouthFacilities =
      loanClubYouthFacilities !== undefined &&
      loanClubYouthFacilities < 10 &&
      (player.age ?? 99) <= 19;
    const poorMorale = isPoorMorale(player);

    if (longTermInj) {
      alerts.push(
        `Chấn thương dài hạn: ${player.injuryText?.trim() || "Nghỉ dài ngày"}`
      );
    } else if (player.isInjured) {
      alerts.push(
        `Đang chấn thương (${player.injuryText?.trim() || "chưa rõ thời gian"})`
      );
    }

    if (poorFacilities && loanClubTrainingFacilities !== undefined) {
      alerts.push(
        `Cơ sở tập luyện CLB mượn kém (${loanClubTrainingFacilities}/20)`
      );
    } else if (
      mediocreFacilitiesForYouth &&
      loanClubTrainingFacilities !== undefined
    ) {
      alerts.push(
        `Cơ sở tập luyện trung bình (${loanClubTrainingFacilities}/20) cho tài năng trẻ`
      );
    }

    if (lowYouthFacilities && loanClubYouthFacilities !== undefined) {
      alerts.push(`Đào tạo trẻ CLB mượn thấp (${loanClubYouthFacilities}/20)`);
    }

    if (deltaCa !== null && deltaCa < 0) {
      alerts.push(`CA giảm ${deltaCa} điểm so với mốc gốc`);
    } else if (deltaCa === 0 && paHeadroom >= 5) {
      alerts.push(`Chưa tăng CA dù còn +${paHeadroom} PA tiềm năng`);
    }

    if (poorMorale) {
      alerts.push(
        `Tinh thần thấp (${player.moraleText?.trim() || `${player.morale}/20`})`
      );
    }

    let status: LoaneeStatus;
    let recommendation: string;

    if (longTermInj) {
      status = "recall_recommended";
      recommendation = "Nên gọi về — chấn thương dài hạn";
    } else if (poorFacilities) {
      status = "recall_recommended";
      recommendation = "Nên gọi về — CLB mượn tập luyện kém (<12/20)";
    } else if (deltaCa !== null && deltaCa <= -3) {
      status = "recall_recommended";
      recommendation = "Nên gọi về — CA sụt giảm mạnh";
    } else if (deltaCa !== null && deltaCa < 0) {
      status = "warning";
      recommendation = "Theo dõi sát — CA giảm nhẹ";
    } else if (player.isInjured) {
      status = "warning";
      recommendation = "Theo dõi — đang chấn thương";
    } else if (deltaCa === 0 && paHeadroom >= 5) {
      status = "warning";
      recommendation = "Theo dõi — chưa tăng CA";
    } else if (poorMorale) {
      status = "warning";
      recommendation = "Theo dõi — tinh thần sa sút tại CLB mượn";
    } else if (
      mediocreFacilitiesForYouth &&
      (deltaCa === null || deltaCa <= 0)
    ) {
      status = "warning";
      recommendation = "Theo dõi — cơ sở tập luyện trung bình";
    } else if (
      deltaCa !== null &&
      (deltaCa >= 2 ||
        (deltaCa >= 1 && (loanClubTrainingFacilities ?? 0) >= 15))
    ) {
      status = "thriving";
      recommendation = "Giữ tiếp — đang phát triển tốt";
    } else {
      status = "steady";
      if (deltaCa !== null && deltaCa > 0) {
        recommendation = "Giữ tiếp — tiến bộ nhẹ";
      } else if (deltaCa === null) {
        recommendation = "Theo dõi — chưa có mốc CA gốc";
      } else {
        recommendation = "Ổn định — đã tiệm cận trần PA";
      }
    }

    return {
      player,
      deltaCa,
      paHeadroom,
      ...(loanClubUid !== undefined ? { loanClubUid } : {}),
      ...(loanClubRefKey !== undefined ? { loanClubRefKey } : {}),
      ...(loanClubTrainingFacilities !== undefined
        ? { loanClubTrainingFacilities }
        : {}),
      ...(loanClubYouthFacilities !== undefined
        ? { loanClubYouthFacilities }
        : {}),
      ...(loanExpiryIso !== undefined ? { loanExpiryIso } : {}),
      status,
      recommendation,
      alerts,
    };
  });

  // Sort by urgency (recall_recommended -> warning -> thriving -> steady), then ΔCA & PA
  rows.sort((a, b) => {
    const pDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (pDiff !== 0) return pDiff;

    if (a.status === "thriving") {
      const dDiff = (b.deltaCa ?? -999) - (a.deltaCa ?? -999);
      if (dDiff !== 0) return dDiff;
    } else if (a.status === "recall_recommended" || a.status === "warning") {
      const aFac = a.loanClubTrainingFacilities ?? 99;
      const bFac = b.loanClubTrainingFacilities ?? 99;
      if (aFac !== bFac) return aFac - bFac;
      const dDiff = (a.deltaCa ?? 0) - (b.deltaCa ?? 0);
      if (dDiff !== 0) return dDiff;
    }

    const paDiff = effectivePotential(b.player.pa) - effectivePotential(a.player.pa);
    if (paDiff !== 0) return paDiff;

    return a.player.name.localeCompare(b.player.name, "vi", {
      sensitivity: "base",
    });
  });

  const thrivingCount = rows.filter((r) => r.status === "thriving").length;
  const warningCount = rows.filter((r) => r.status === "warning").length;
  const recallCount = rows.filter(
    (r) => r.status === "recall_recommended"
  ).length;

  const trackedDeltas = rows
    .map((r) => r.deltaCa)
    .filter((d): d is number => d !== null);
  const avgDeltaCa =
    trackedDeltas.length > 0
      ? round1(
          trackedDeltas.reduce((sum, d) => sum + d, 0) / trackedDeltas.length
        )
      : 0;

  return {
    rows,
    thrivingCount,
    warningCount,
    recallCount,
    avgDeltaCa,
  };
}
