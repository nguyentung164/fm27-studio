import type {
  DevSnapshot,
  LiveAlertCategory,
  LiveAlertItem,
  LiveAlertPrefs,
  LiveAlertSeverity,
  RamReleaseClauseHit,
  SquadPlayer,
} from "../types";
import { effectivePotential } from "./fieldMeta";
import { getClauseLabelVi } from "./releaseClauseScanner";
import { formatMoney, normalizeSearch } from "./text";
import {
  evaluateIntakeCalendar,
  parseGameDateParts,
} from "./youthIntakeCalendar";

// ---------------------------------------------------------------------------
// Live Alert Center — Radar Cảnh báo Chuyển nhượng & Phát triển Tự động
// ---------------------------------------------------------------------------

export const LIVE_ALERT_CATEGORIES: readonly LiveAlertCategory[] = [
  "contract",
  "development",
  "intake",
  "release_clause",
  "injury",
];

export const DEFAULT_LIVE_ALERT_PREFS: LiveAlertPrefs = {
  enabled: true,
  categories: {
    contract: true,
    development: true,
    intake: true,
    release_clause: true,
    injury: true,
  },
  maxReleaseFee: 30_000_000,
  minReleaseClausePa: 150,
  dismissedIds: [],
  readIds: [],
};

export const LIVE_ALERT_CATEGORY_META: Record<
  LiveAlertCategory,
  { label: string; shortLabel: string; description: string }
> = {
  contract: {
    label: "Hợp đồng",
    shortLabel: "Hợp đồng",
    description: "Cảnh báo cầu thủ đội nhà còn ≤ 6 tháng hợp đồng (nguy cơ Bosman)",
  },
  development: {
    label: "Phát triển",
    shortLabel: "Phát triển",
    description: "Theo dõi cầu thủ trẻ ≤ 23 tuổi tăng tốc CA hoặc đình trệ dài ngày",
  },
  intake: {
    label: "Lò trẻ Intake",
    shortLabel: "Intake",
    description: "Thông báo khi các quốc gia đào tạo hàng đầu mở cửa sổ Youth Intake",
  },
  release_clause: {
    label: "Phá vỡ HĐ",
    shortLabel: "Phá vỡ HĐ",
    description: "Phát hiện mục tiêu PA cao có phí phá vỡ hợp đồng hấp dẫn trong RAM",
  },
  injury: {
    label: "Chấn thương",
    shortLabel: "Chấn thương",
    description: "Báo động cầu thủ chấn thương, ưu tiên trụ cột và ca nghỉ dài hạn",
  },
};

export interface EvaluateLiveAlertsInput {
  saveGuid: number;
  currentGameDate?: string;
  currencySymbol?: string;
  squad: SquadPlayer[];
  devSnapshots?: DevSnapshot[];
  releaseClauses?: RamReleaseClauseHit[];
  prefs?: LiveAlertPrefs;
}

const MS_PER_DAY = 86_400_000;
const DAYS_PER_MONTH = 30.4375;
const MAX_ALERTS_CAP = 60;
const MAX_RELEASE_CLAUSE_ALERTS = 8;
const MAX_STORED_IDS = 500;
const MIN_RELEASE_FEE_BOUND = 100_000;
const MAX_RELEASE_FEE_BOUND = 1_000_000_000;

const SEVERITY_PRIORITY: Readonly<Record<LiveAlertSeverity, number>> = {
  critical: 0,
  opportunity: 1,
  warning: 2,
  info: 3,
};

const CATEGORY_PRIORITY: Readonly<Record<LiveAlertCategory, number>> = {
  contract: 0,
  injury: 1,
  release_clause: 2,
  development: 3,
  intake: 4,
};

const MONTH_ABBR_MAP: Readonly<Record<string, number>> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const LONG_TERM_INJURY_PATTERNS: readonly RegExp[] = [
  /\bcruciate\b/i,
  /\bachilles\b/i,
  /\bbroken\b/i,
  /\bfracture[ds]?\b/i,
  /\bmonths?\b/i,
  /dut\s+day\s+chang/i,
  /\bgay\b/i,
  /\bthang\b/i,
];

interface ParsedYmd {
  y: number;
  m: number;
  d: number;
}

function daysInMonthUtc(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    return false;
  }
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Parses a contract expiry or game date string into `{ y, m, d }`.
 * Supports `YYYY-MM-DD`, `DD/MM/YYYY`, `DD.MM.YYYY`, `30 Jun 2027`, `Jun 30, 2027`,
 * month-only formats like `Jun 2027`, `June 2027`, `2027-06`, `06/2027`,
 * and Vietnamese month formats like `Thg 6 2027` / `Tháng 6 2027`.
 */
function parseFlexibleDateParts(raw?: string): ParsedYmd | null {
  const s = (raw ?? "").trim();
  if (!s) return null;

  // Standard full dates supported by youthIntakeCalendar
  const full = parseGameDateParts(s);
  if (full) return full;

  // Month-year English text: "Jun 2027", "June 2027", "Jun, 2027"
  const monthYearEn = /^([A-Za-z]{3,9}),?\s+(\d{4})$/.exec(s);
  if (monthYearEn) {
    const m = MONTH_ABBR_MAP[monthYearEn[1].slice(0, 3).toLowerCase()];
    const y = Number(monthYearEn[2]);
    if (m && y >= 1900 && y <= 2200) {
      return { y, m, d: daysInMonthUtc(y, m) };
    }
    return null;
  }

  // Vietnamese month-year: "Thg 6 2027", "Tháng 6/2027", "T6 2027"
  const norm = normalizeSearch(s);
  const monthYearVi = /^(?:thang|thg|t)\s*(\d{1,2})[\s/.-]+(\d{4})$/.exec(norm);
  if (monthYearVi) {
    const m = Number(monthYearVi[1]);
    const y = Number(monthYearVi[2]);
    if (m >= 1 && m <= 12 && y >= 1900 && y <= 2200) {
      return { y, m, d: daysInMonthUtc(y, m) };
    }
    return null;
  }

  // ISO year-month: "2027-06"
  const isoYm = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (isoYm) {
    const y = Number(isoYm[1]);
    const m = Number(isoYm[2]);
    if (m >= 1 && m <= 12 && y >= 1900 && y <= 2200) {
      return { y, m, d: daysInMonthUtc(y, m) };
    }
    return null;
  }

  // Numeric month-year: "06/2027" or "6-2027"
  const numMy = /^(\d{1,2})[./-](\d{4})$/.exec(s);
  if (numMy) {
    const m = Number(numMy[1]);
    const y = Number(numMy[2]);
    if (m >= 1 && m <= 12 && y >= 1900 && y <= 2200) {
      return { y, m, d: daysInMonthUtc(y, m) };
    }
    return null;
  }

  // Fallback for embedded dates inside parenthetical text, e.g. "30/06/2027 (6 tháng)"
  const embeddedIso = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (embeddedIso) {
    const y = Number(embeddedIso[1]);
    const m = Number(embeddedIso[2]);
    const d = Number(embeddedIso[3]);
    if (isValidYmd(y, m, d)) return { y, m, d };
  }

  const embeddedDmy = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(s);
  if (embeddedDmy) {
    const d = Number(embeddedDmy[1]);
    const m = Number(embeddedDmy[2]);
    const y = Number(embeddedDmy[3]);
    if (isValidYmd(y, m, d)) return { y, m, d };
  }

  return null;
}

function toUtcMs(parts: ParsedYmd): number {
  return Date.UTC(parts.y, parts.m - 1, parts.d);
}

function formatYmdIso(parts: ParsedYmd): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${parts.y}-${pad(parts.m)}-${pad(parts.d)}`;
}

function resolveReferenceParts(currentGameDate?: string): ParsedYmd {
  const parsed = parseFlexibleDateParts(currentGameDate);
  if (parsed) return parsed;
  const now = new Date();
  return {
    y: now.getUTCFullYear(),
    m: now.getUTCMonth() + 1,
    d: now.getUTCDate(),
  };
}

/**
 * Computes months remaining until `contractExpiry` relative to `currentGameDate`.
 * Returns `null` when `contractExpiry` cannot be parsed.
 */
export function parseContractMonthsRemaining(
  contractExpiry?: string,
  currentGameDate?: string
): number | null {
  const expiryParts = parseFlexibleDateParts(contractExpiry);
  if (!expiryParts) return null;

  const refParts = resolveReferenceParts(currentGameDate);
  const diffDays = (toUtcMs(expiryParts) - toUtcMs(refParts)) / MS_PER_DAY;
  const months = diffDays / DAYS_PER_MONTH;
  return Math.round(months * 10) / 10;
}

function isLongTermInjury(injuryText?: string): boolean {
  const raw = (injuryText ?? "").trim();
  if (!raw) return false;
  const norm = normalizeSearch(raw);
  return LONG_TERM_INJURY_PATTERNS.some((re) => re.test(raw) || re.test(norm));
}

function sanitizeIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  if (out.length > MAX_STORED_IDS) {
    return out.slice(out.length - MAX_STORED_IDS);
  }
  return out;
}

/**
 * Normalizes persisted or partial `LiveAlertPrefs` safely against malformed inputs.
 */
export function sanitizeLiveAlertPrefs(raw: unknown): LiveAlertPrefs {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ...DEFAULT_LIVE_ALERT_PREFS,
      categories: { ...DEFAULT_LIVE_ALERT_PREFS.categories },
      dismissedIds: [],
      readIds: [],
    };
  }

  const obj = raw as Omit<Partial<LiveAlertPrefs>, "categories"> & {
    categories?: unknown;
  };

  const rawCats: Partial<Record<LiveAlertCategory, unknown>> =
    obj.categories &&
    typeof obj.categories === "object" &&
    !Array.isArray(obj.categories)
      ? (obj.categories as Partial<Record<LiveAlertCategory, unknown>>)
      : {};
  const categories: Record<LiveAlertCategory, boolean> = {
    contract:
      typeof rawCats.contract === "boolean"
        ? rawCats.contract
        : DEFAULT_LIVE_ALERT_PREFS.categories.contract,
    development:
      typeof rawCats.development === "boolean"
        ? rawCats.development
        : DEFAULT_LIVE_ALERT_PREFS.categories.development,
    intake:
      typeof rawCats.intake === "boolean"
        ? rawCats.intake
        : DEFAULT_LIVE_ALERT_PREFS.categories.intake,
    release_clause:
      typeof rawCats.release_clause === "boolean"
        ? rawCats.release_clause
        : DEFAULT_LIVE_ALERT_PREFS.categories.release_clause,
    injury:
      typeof rawCats.injury === "boolean"
        ? rawCats.injury
        : DEFAULT_LIVE_ALERT_PREFS.categories.injury,
  };

  const maxReleaseFee =
    typeof obj.maxReleaseFee === "number" &&
    Number.isFinite(obj.maxReleaseFee) &&
    obj.maxReleaseFee > 0
      ? Math.min(
          MAX_RELEASE_FEE_BOUND,
          Math.max(MIN_RELEASE_FEE_BOUND, Math.round(obj.maxReleaseFee))
        )
      : DEFAULT_LIVE_ALERT_PREFS.maxReleaseFee;

  const minReleaseClausePa =
    typeof obj.minReleaseClausePa === "number" &&
    Number.isFinite(obj.minReleaseClausePa)
      ? Math.min(200, Math.max(1, Math.round(obj.minReleaseClausePa)))
      : DEFAULT_LIVE_ALERT_PREFS.minReleaseClausePa;

  return {
    enabled:
      typeof obj.enabled === "boolean"
        ? obj.enabled
        : DEFAULT_LIVE_ALERT_PREFS.enabled,
    categories,
    maxReleaseFee,
    minReleaseClausePa,
    dismissedIds: sanitizeIdList(obj.dismissedIds),
    readIds: sanitizeIdList(obj.readIds),
  };
}

function resolveSnapshotTimestampMs(snap: DevSnapshot): number | null {
  const parsed = parseFlexibleDateParts(snap.gameDate);
  if (parsed) return toUtcMs(parsed);
  if (typeof snap.capturedAt === "number" && Number.isFinite(snap.capturedAt) && snap.capturedAt > 0) {
    return snap.capturedAt;
  }
  return null;
}

function findEarliestSnapshotsForSave(
  devSnapshots: readonly DevSnapshot[] | undefined,
  saveGuid: number
): { byUid: Map<number, DevSnapshot>; byRefKey: Map<string, DevSnapshot> } {
  const byUid = new Map<number, DevSnapshot>();
  const byRefKey = new Map<string, DevSnapshot>();

  if (!Array.isArray(devSnapshots) || devSnapshots.length === 0) {
    return { byUid, byRefKey };
  }

  const isEarlier = (candidate: DevSnapshot, current: DevSnapshot): boolean => {
    const cGame = parseFlexibleDateParts(candidate.gameDate);
    const eGame = parseFlexibleDateParts(current.gameDate);
    if (cGame && eGame) {
      const diff = toUtcMs(cGame) - toUtcMs(eGame);
      if (diff !== 0) return diff < 0;
    } else if (cGame && !eGame) {
      return true;
    } else if (!cGame && eGame) {
      return false;
    }
    const cCap = Number.isFinite(candidate.capturedAt) ? candidate.capturedAt : Number.MAX_SAFE_INTEGER;
    const eCap = Number.isFinite(current.capturedAt) ? current.capturedAt : Number.MAX_SAFE_INTEGER;
    return cCap < eCap;
  };

  for (const snap of devSnapshots) {
    if (!snap || snap.saveGuid !== saveGuid) continue;

    if (typeof snap.uid === "number" && Number.isFinite(snap.uid) && snap.uid > 0) {
      const existing = byUid.get(snap.uid);
      if (!existing || isEarlier(snap, existing)) {
        byUid.set(snap.uid, snap);
      }
    }

    const refKey = (snap.refKey ?? "").trim();
    if (refKey) {
      const existing = byRefKey.get(refKey);
      if (!existing || isEarlier(snap, existing)) {
        byRefKey.set(refKey, snap);
      }
    }
  }

  return { byUid, byRefKey };
}

interface InternalAlertEntry {
  item: LiveAlertItem;
  rankScore: number;
}

/**
 * Evaluates all 5 Live Alert Radar categories from live squad, development snapshots,
 * youth intake calendar, and RAM release clauses, returning deterministic sorted alerts.
 */
export function evaluateLiveAlerts(
  input: EvaluateLiveAlertsInput
): LiveAlertItem[] {
  const prefs = sanitizeLiveAlertPrefs(input.prefs);
  if (!prefs.enabled) return [];

  const saveKey =
    typeof input.saveGuid === "number" && Number.isFinite(input.saveGuid)
      ? Math.trunc(input.saveGuid)
      : 0;
  const currency = (input.currencySymbol || "£").trim() || "£";
  const refParts = resolveReferenceParts(input.currentGameDate);
  const refIso = formatYmdIso(refParts);
  const refMs = toUtcMs(refParts);
  const refMonthKey = `${refParts.y}-${String(refParts.m).padStart(2, "0")}`;
  const dismissedSet = new Set(prefs.dismissedIds);
  const squad = Array.isArray(input.squad) ? input.squad : [];

  const entries: InternalAlertEntry[] = [];

  // -------------------------------------------------------------------------
  // 1. CONTRACT: Squad players expiring within <= 6 months (Bosman risk)
  // -------------------------------------------------------------------------
  if (prefs.categories.contract) {
    for (const player of squad) {
      if (!player || player.isLoanIn) continue;
      const months = parseContractMonthsRemaining(
        player.contractExpiry,
        input.currentGameDate
      );
      if (months === null || months > 6 || months < -12) continue;

      const playerId = player.uid > 0 ? String(player.uid) : player.refKey;
      const id = `contract::${saveKey}::${playerId}`;
      if (dismissedSet.has(id)) continue;

      const effPa = effectivePotential(player.pa);
      const isCritical = months <= 3 || player.ca >= 140;
      const roundedMonths = Math.max(0, Math.round(months));
      const timePhrase =
        months <= 0
          ? "đã đáo hạn"
          : months < 1
          ? "còn chưa đầy 1 tháng"
          : `còn ~${roundedMonths} tháng`;
      const badge =
        months <= 0
          ? "Đáo hạn"
          : months < 1
          ? "< 1 tháng"
          : `${roundedMonths} tháng`;

      entries.push({
        item: {
          id,
          category: "contract",
          severity: isCritical ? "critical" : "warning",
          title:
            months <= 0
              ? `Hợp đồng ${player.name} đã đáo hạn`
              : `${player.name} sắp hết hạn HĐ`,
          detail: `Hợp đồng ${timePhrase} (${player.contractExpiry}) · CA ${player.ca} / PA ${effPa} · Nguy cơ mất trắng theo luật Bosman`,
          badge,
          createdAt: refIso,
          entityRefKey: player.refKey,
          entityName: player.name,
          entityKind: "person",
          targetTab: "squad",
        },
        rankScore: (6 - Math.max(-1, months)) * 100 + player.ca,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 2. DEVELOPMENT: Youth (<= 23) CA Surge (+4) or Stagnation (>=90d, 0 CA)
  // -------------------------------------------------------------------------
  if (prefs.categories.development && Array.isArray(input.devSnapshots) && input.devSnapshots.length > 0) {
    const { byUid, byRefKey } = findEarliestSnapshotsForSave(
      input.devSnapshots,
      input.saveGuid
    );

    for (const player of squad) {
      if (!player) continue;
      if (
        typeof player.age !== "number" ||
        !Number.isFinite(player.age) ||
        player.age <= 0 ||
        player.age > 23
      ) {
        continue;
      }

      const earliest =
        (player.uid > 0 ? byUid.get(player.uid) : undefined) ??
        byRefKey.get(player.refKey);
      if (!earliest) continue;

      const earliestMs = resolveSnapshotTimestampMs(earliest);
      const parsedCurrent = parseFlexibleDateParts(input.currentGameDate);
      const compareRefMs = parsedCurrent
        ? toUtcMs(parsedCurrent)
        : earliest.capturedAt > 0
        ? Date.now()
        : refMs;
      const daysElapsed =
        earliestMs !== null
          ? Math.max(0, Math.floor((compareRefMs - earliestMs) / MS_PER_DAY))
          : 0;

      const deltaCa = player.ca - earliest.ca;
      const effPa = effectivePotential(player.pa);
      const headroom = effPa - player.ca;
      const playerId = player.uid > 0 ? String(player.uid) : player.refKey;

      if (deltaCa >= 4) {
        const id = `development::surge::${saveKey}::${playerId}`;
        if (!dismissedSet.has(id)) {
          entries.push({
            item: {
              id,
              category: "development",
              severity: "opportunity",
              title: `${player.name}: Tăng trưởng bứt phá +${deltaCa} CA`,
              detail: `CA tăng ${earliest.ca} → ${player.ca} (+${deltaCa}) / PA ${effPa}${
                daysElapsed > 0 ? ` trong ${daysElapsed} ngày` : ""
              } · ${player.age} tuổi`,
              badge: `+${deltaCa} CA`,
              createdAt: refIso,
              entityRefKey: player.refKey,
              entityName: player.name,
              entityKind: "person",
              targetTab: "squad",
            },
            rankScore: deltaCa * 50 + effPa,
          });
        }
      } else if (daysElapsed >= 90 && deltaCa <= 0 && headroom >= 12) {
        const id = `development::stagnation::${saveKey}::${playerId}`;
        if (!dismissedSet.has(id)) {
          entries.push({
            item: {
              id,
              category: "development",
              severity: "warning",
              title: `${player.name}: Đình trệ phát triển (${deltaCa} CA sau ${daysElapsed} ngày)`,
              detail: `CA vẫn ở mức ${player.ca} / PA ${effPa} (dư địa +${headroom}) sau ${daysElapsed} ngày · Nên tăng phút thi đấu hoặc cho mượn`,
              badge: `${deltaCa} CA · ${daysElapsed}d`,
              createdAt: refIso,
              entityRefKey: player.refKey,
              entityName: player.name,
              entityKind: "person",
              targetTab: "squad",
            },
            rankScore: headroom * 10 + daysElapsed,
          });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. INTAKE: Reuse evaluateIntakeCalendar(currentGameDate) for top nations
  // -------------------------------------------------------------------------
  if (prefs.categories.intake) {
    const calendar = evaluateIntakeCalendar(input.currentGameDate);
    const topNations = calendar.filter(
      (n) => n.youthRatingTier === "S" || n.youthRatingTier === "A"
    );
    const activeTop = topNations.filter((n) => n.status === "active");
    const soonTop = topNations.filter(
      (n) => n.status === "upcoming" && n.daysAway <= 10
    );

    if (activeTop.length >= 1) {
      const id = `intake::active::${saveKey}::${refMonthKey}`;
      if (!dismissedSet.has(id)) {
        const preview = activeTop
          .slice(0, 5)
          .map((n) => n.nation)
          .join(", ");
        const extra =
          activeTop.length > 5 ? ` (+${activeTop.length - 5} QG)` : "";
        entries.push({
          item: {
            id,
            category: "intake",
            severity: "opportunity",
            title: `Lò trẻ Youth Intake đang mở (${activeTop.length} quốc gia)`,
            detail: `${preview}${extra} đang trong cửa sổ ra lò newgen — thời điểm vàng để săn thần đồng`,
            badge: `Đang mở · ${activeTop.length} QG`,
            createdAt: refIso,
            targetTab: "squad",
          },
          rankScore: activeTop.length * 100,
        });
      }
    } else if (soonTop.length >= 1) {
      const id = `intake::soon::${saveKey}::${refMonthKey}`;
      if (!dismissedSet.has(id)) {
        const minDays = soonTop[0].daysAway;
        const preview = soonTop
          .slice(0, 4)
          .map((n) => `${n.nation} (${n.daysAway}d)`)
          .join(", ");
        const extra =
          soonTop.length > 4 ? ` (+${soonTop.length - 4} QG)` : "";
        entries.push({
          item: {
            id,
            category: "intake",
            severity: "info",
            title: `Sắp mở Youth Intake sau ${minDays} ngày (${soonTop.length} quốc gia)`,
            detail: `${preview}${extra} sắp bước vào đợt ra lò newgen hàng đầu`,
            badge: `Còn ${minDays} ngày`,
            createdAt: refIso,
            targetTab: "squad",
          },
          rankScore: (11 - minDays) * 50 + soonTop.length,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. RELEASE CLAUSE: Top 8 RAM gems matching PA & max fee thresholds
  // -------------------------------------------------------------------------
  if (prefs.categories.release_clause && Array.isArray(input.releaseClauses)) {
    const bestByPlayer = new Map<string, RamReleaseClauseHit>();

    for (const hit of input.releaseClauses) {
      if (!hit) continue;
      const effPa = effectivePotential(hit.pa);
      if (!Number.isFinite(effPa) || effPa < prefs.minReleaseClausePa) continue;
      if (
        typeof hit.releaseFee !== "number" ||
        !Number.isFinite(hit.releaseFee) ||
        hit.releaseFee <= 0 ||
        hit.releaseFee > prefs.maxReleaseFee
      ) {
        continue;
      }

      const key = hit.uid > 0 ? String(hit.uid) : hit.refKey;
      const existing = bestByPlayer.get(key);
      if (!existing || hit.releaseFee < existing.releaseFee) {
        bestByPlayer.set(key, hit);
      }
    }

    const sortedGems = Array.from(bestByPlayer.values())
      .sort((a, b) => {
        const paDiff = effectivePotential(b.pa) - effectivePotential(a.pa);
        if (paDiff !== 0) return paDiff;
        if (a.releaseFee !== b.releaseFee) return a.releaseFee - b.releaseFee;
        if (b.ca !== a.ca) return b.ca - a.ca;
        return (a.name || "").localeCompare(b.name || "");
      })
      .slice(0, MAX_RELEASE_CLAUSE_ALERTS);

    for (const hit of sortedGems) {
      const hitId = hit.uid > 0 ? String(hit.uid) : hit.refKey;
      const id = `release_clause::${saveKey}::${hitId}`;
      if (dismissedSet.has(id)) continue;

      const effPa = effectivePotential(hit.pa);
      const feeText = formatMoney(hit.releaseFee, currency);
      const clubPart = hit.clubName ? hit.clubName : "CLB tự do";
      const genderPart = hit.isFemale ? " · Nữ" : "";
      const clauseVi = getClauseLabelVi(hit.clauseCode, hit.clauseLabel);
      const clausePart = clauseVi ? ` · ${clauseVi}` : "";

      entries.push({
        item: {
          id,
          category: "release_clause",
          severity: "opportunity",
          title: `Phá vỡ HĐ: ${hit.name} (${feeText})`,
          detail: `CA ${hit.ca} / PA ${effPa} · ${hit.age} tuổi · ${clubPart}${genderPart}${clausePart}`,
          badge: `PA ${effPa} · ${feeText}`,
          createdAt: refIso,
          entityRefKey: hit.refKey,
          entityName: hit.name,
          entityKind: "person",
          targetTab: "bargains",
        },
        rankScore: effPa * 1000 - Math.round(hit.releaseFee / 100_000),
      });
    }
  }

  // -------------------------------------------------------------------------
  // 5. INJURY: Currently injured squad players (critical for CA >= 145 or long-term)
  // -------------------------------------------------------------------------
  if (prefs.categories.injury) {
    for (const player of squad) {
      if (!player) continue;
      const injuryDesc = (player.injuryText ?? "").trim();
      const injured = player.isInjured === true || injuryDesc.length > 0;
      if (!injured) continue;

      const playerId = player.uid > 0 ? String(player.uid) : player.refKey;
      const id = `injury::${saveKey}::${playerId}`;
      if (dismissedSet.has(id)) continue;

      const longTerm = isLongTermInjury(injuryDesc);
      const isCritical = player.ca >= 145 || longTerm;
      const effPa = effectivePotential(player.pa);

      entries.push({
        item: {
          id,
          category: "injury",
          severity: isCritical ? "critical" : "warning",
          title: `Chấn thương: ${player.name}`,
          detail: `${injuryDesc || "Đang điều trị chấn thương"} · ${player.position || "—"} · CA ${player.ca} / PA ${effPa}`,
          badge: longTerm
            ? "Dài hạn"
            : player.ca >= 145
            ? `Trụ cột CA ${player.ca}`
            : "Chấn thương",
          createdAt: refIso,
          entityRefKey: player.refKey,
          entityName: player.name,
          entityKind: "person",
          targetTab: "squad",
        },
        rankScore: (longTerm ? 500 : 0) + player.ca,
      });
    }
  }

  // Sort by severity (critical -> opportunity -> warning -> info), then category/rank
  entries.sort((a, b) => {
    const sevDiff =
      SEVERITY_PRIORITY[a.item.severity] - SEVERITY_PRIORITY[b.item.severity];
    if (sevDiff !== 0) return sevDiff;

    const catDiff =
      CATEGORY_PRIORITY[a.item.category] - CATEGORY_PRIORITY[b.item.category];
    if (catDiff !== 0) return catDiff;

    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    return a.item.title.localeCompare(b.item.title, "vi");
  });

  return entries.slice(0, MAX_ALERTS_CAP).map((e) => e.item);
}
