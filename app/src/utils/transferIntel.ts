import { matchesQuery, normalizeSearch } from "./text";

export type TransferClauseDirection = "in" | "out" | "buyback";
export type TransferClauseBucket = "in" | "out";
export type TransferClauseFilterTab = "all" | "in" | "out" | "actionable";
export type TransferClauseSortBy =
  | "buyout_desc"
  | "actionable_first"
  | "expiry_asc"
  | "player_asc";

export type TransferIntelActionOp =
  | "persuade_agent_reengage"
  | "ask_agent_availability"
  | "ask_agent_renewal"
  | "ask_agent_offer_clubs"
  | "ask_intermediaries_offer"
  | "trigger_auto_extend"
  | "generate_market_interest"
  | "withdraw_transfer_offer"
  | "withdraw_contract_offer"
  | "add_transfer_target"
  | "remove_transfer_target";

export type TransferClauseActionOp =
  | "buy_clause"
  | "sell_clause"
  | "buyback_clause";

export type TransferOfferedSource =
  | "agent_tdd"
  | "transfer_room"
  | "pitch_opportunity"
  | "advert_response"
  | "dof_target";

export type TransferBargainTier =
  | "steal"
  | "bargain"
  | "solid"
  | "overpriced"
  | "unknown";

export type TransferOfferedSortBy =
  | "score_desc"
  | "pa_desc"
  | "ca_desc"
  | "age_asc"
  | "value_asc";

export interface TransferClausesSummary {
  allCount: number;
  inCount: number;
  inSellableCount: number;
  inSellableTotalValue: number;
  outCount: number;
  outBuyableCount: number;
  outBuyableTotalValue: number;
  loadedInCount?: number;
  loadedOutCount?: number;
}

export interface TransferClauseItem {
  id: string;
  clauseRefKey?: string;
  direction: TransferClauseDirection;
  bucket: TransferClauseBucket;
  playerName: string;
  playerUid?: number;
  playerRefKey?: string;
  buyingClub: string;
  buyingClubUid?: number;
  sellingClub: string;
  sellingClubUid?: number;
  clauseType?: string;
  title: string;
  description: string;
  progress?: string;
  valueString?: string;
  buyoutString?: string;
  buyoutCashValue: number;
  expiryDate?: string;
  startDate?: string;
  monthsLeft?: number;
  paymentsLeft?: number;
  humanIsBuying?: boolean;
  canBuyClause: boolean;
  canSellClause: boolean;
  canBuyBackClause: boolean;
}

export interface TransferOfferedPlayer {
  refKey: string;
  uid?: number;
  name: string;
  age: number;
  position: string;
  club: string;
  clubUid?: number;
  nationality?: string;
  valueRange?: string;
  estimatedValueMax: number;
  ca: number;
  pa: number;
  headroom?: number;
  professionalism?: number;
  ambition?: number;
  consistency?: number;
  importantMatches?: number;
  injuryProneness?: number;
  source: TransferOfferedSource | string;
  sourceLabel?: string;
  isTransferTarget?: boolean;
}

export interface TransferRoomSnapshot {
  opportunitiesCount: number;
  advertsCount: number;
  activitiesCount: number;
  deadlineDayCountdown?: string;
  offeredPlayers: TransferOfferedPlayer[];
  dofTargets: TransferOfferedPlayer[];
}

export interface AgentProfileInfo {
  refKey?: string;
  uid?: number;
  name: string;
  feePercentage?: number;
  ability?: number;
  scope?: string;
  areaCovered?: string;
  averageResponseTime?: string;
  basedCountry?: string;
  clientCount?: number;
  description?: string;
}

export interface AgentDemandsInfo {
  interestLevel?: string;
  isContractRenewal?: boolean;
  date?: string;
  items: string[];
}

export interface IntermediaryOfferInfo {
  minValue: number;
  maxValue: number;
  minMaxString?: string;
  expectedDate?: string;
  offerType?: string;
}

export interface AgentIntelSnapshot {
  personRefKey: string;
  personUid?: number;
  personName: string;
  age?: number;
  position?: string;
  club?: string;
  clubUid?: number;
  ca?: number;
  pa?: number;
  valueRange?: string;
  estimatedValueMax?: number;
  transferConfidence?: string;
  transferStatusDetails?: string;
  activeTransferOffersCount?: number;
  isTransferTarget?: boolean;
  canMakeTransferOffer?: boolean;
  canChangeTransferOffer?: boolean;
  agentSaleBio?: string;
  agentOfferToClubsInfo?: string;
  agent: AgentProfileInfo | null;
  demands: AgentDemandsInfo | null;
  intermediary?: IntermediaryOfferInfo | null;
}

export interface TransferIntelResponse {
  ok: boolean;
  error?: string;
  clubName?: string;
  clubRefKey?: string;
  ramTurbo?: boolean;
  elapsedMs?: number;
  clausesSummary: TransferClausesSummary;
  clausesIn: TransferClauseItem[];
  clausesOut: TransferClauseItem[];
  transferRoom: TransferRoomSnapshot;
  agentIntel: AgentIntelSnapshot | null;
}

export interface AgentQuickActionMeta {
  op: TransferIntelActionOp;
  label: string;
  shortLabel: string;
  description: string;
  category: "featured" | "negotiation" | "market" | "target";
  tone: "primary" | "emerald" | "amber" | "sky" | "rose";
  featured?: boolean;
}

export interface TransferClauseFilterOptions {
  tab?: TransferClauseFilterTab;
  query?: string;
  sortBy?: TransferClauseSortBy;
}

export interface SellableBuyableSummary {
  totalClausesCount: number;
  inCount: number;
  outCount: number;
  sellableCount: number;
  sellableCashTotal: number;
  buyableCount: number;
  buyableCashTotal: number;
  loadedSellableCount: number;
  loadedSellableCash: number;
  loadedBuyableCount: number;
  loadedBuyableCash: number;
  buybackCount: number;
  actionableLoadedCount: number;
  netCashPosition: number;
}

export interface OfferedPlayerScore {
  score: number;
  tier: TransferBargainTier;
  tierLabel: string;
  headroom: number;
  fairValueEstimate: number;
  valueRatioPct: number | null;
  tags: string[];
}

export interface ScoredOfferedPlayer extends TransferOfferedPlayer {
  valuation: OfferedPlayerScore;
}

export const TRANSFER_INTEL_ACTION_OPS: ReadonlyArray<TransferIntelActionOp> = [
  "persuade_agent_reengage",
  "ask_agent_availability",
  "ask_agent_renewal",
  "ask_agent_offer_clubs",
  "ask_intermediaries_offer",
  "trigger_auto_extend",
  "generate_market_interest",
  "withdraw_transfer_offer",
  "withdraw_contract_offer",
  "add_transfer_target",
  "remove_transfer_target",
];

const ACTION_OP_SET = new Set<string>(TRANSFER_INTEL_ACTION_OPS);

export const AGENT_QUICK_ACTIONS: ReadonlyArray<AgentQuickActionMeta> = [
  {
    op: "persuade_agent_reengage",
    label: "Thuyết phục Agent đàm phán lại",
    shortLabel: "Đàm phán lại",
    description:
      "Bỏ qua lần đàm phán hợp đồng thất bại gần nhất để mở lại bàn thương thảo ngay.",
    category: "featured",
    tone: "primary",
    featured: true,
  },
  {
    op: "ask_agent_availability",
    label: "Hỏi tính khả dụng",
    shortLabel: "Hỏi Agent",
    description:
      "Thăm dò mức độ quan tâm, mức lương kỳ vọng và khả năng chuyển nhượng từ Agent.",
    category: "featured",
    tone: "sky",
    featured: true,
  },
  {
    op: "trigger_auto_extend",
    label: "Kích hoạt tự gia hạn 1 năm",
    shortLabel: "Tự gia hạn",
    description:
      "Kích hoạt điều khoản gia hạn hợp đồng tùy chọn của CLB ngay lập tức.",
    category: "featured",
    tone: "emerald",
    featured: true,
  },
  {
    op: "ask_intermediaries_offer",
    label: "Nhờ Trung gian chào bán",
    shortLabel: "Trung gian bán",
    description:
      "Ủy quyền cho nhà môi giới (Intermediary) tìm lời đề nghị mua cầu thủ này.",
    category: "featured",
    tone: "amber",
    featured: true,
  },
  {
    op: "generate_market_interest",
    label: "Tạo sức hút thị trường",
    shortLabel: "Tạo sức hút",
    description:
      "Yêu cầu Agent khuấy động thị trường để thu hút thêm CLB quan tâm.",
    category: "featured",
    tone: "sky",
    featured: true,
  },
  {
    op: "ask_agent_renewal",
    label: "Hỏi Agent gia hạn HĐ",
    shortLabel: "Hỏi gia hạn",
    description:
      "Đánh giá yêu cầu lương và thưởng khi gia hạn hợp đồng cầu thủ nhà.",
    category: "negotiation",
    tone: "emerald",
  },
  {
    op: "ask_agent_offer_clubs",
    label: "Nhờ Agent chào bán CLB",
    shortLabel: "Agent chào bán",
    description:
      "Yêu cầu người đại diện chủ động giới thiệu cầu thủ tới các CLB khác.",
    category: "market",
    tone: "amber",
  },
  {
    op: "add_transfer_target",
    label: "Đưa vào Mục tiêu DoF",
    shortLabel: "Thêm Mục tiêu",
    description:
      "Giao cầu thủ này vào danh sách Transfer Targets để Giám đốc Thể thao theo đuổi.",
    category: "target",
    tone: "sky",
  },
  {
    op: "remove_transfer_target",
    label: "Gỡ khỏi Mục tiêu DoF",
    shortLabel: "Gỡ Mục tiêu",
    description: "Xóa cầu thủ khỏi danh sách Transfer Targets hiện tại.",
    category: "target",
    tone: "rose",
  },
  {
    op: "withdraw_transfer_offer",
    label: "Rút đề nghị chuyển nhượng",
    shortLabel: "Rút đề nghị mua",
    description: "Hủy bỏ đề nghị chuyển nhượng đang chờ phản hồi với CLB chủ quản.",
    category: "negotiation",
    tone: "rose",
  },
  {
    op: "withdraw_contract_offer",
    label: "Rút đề nghị hợp đồng",
    shortLabel: "Rút HĐ",
    description: "Thu hồi đề nghị hợp đồng đã gửi cho cầu thủ và Agent.",
    category: "negotiation",
    tone: "rose",
  },
];

export function normalizeTransferIntelActionOp(
  raw: string | null | undefined
): TransferIntelActionOp | null {
  if (!raw) return null;
  const norm = raw
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, "_");
  return ACTION_OP_SET.has(norm) ? (norm as TransferIntelActionOp) : null;
}

export function normalizeTransferClauseAction(
  raw: string | null | undefined
): TransferClauseActionOp | null {
  if (!raw) return null;
  const norm = raw
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, "_");
  if (
    norm === "buy_clause" ||
    norm === "sell_clause" ||
    norm === "buyback_clause"
  ) {
    return norm;
  }
  return null;
}

export function classifyClauseDirection(
  clause: Pick<
    TransferClauseItem,
    "bucket" | "direction" | "canBuyBackClause" | "title" | "description"
  >
): TransferClauseDirection {
  const combined = normalizeSearch(
    `${clause.title ?? ""} ${clause.description ?? ""}`
  );
  if (
    clause.canBuyBackClause ||
    clause.direction === "buyback" ||
    combined.includes("buy back") ||
    combined.includes("buy-back") ||
    combined.includes("buyback") ||
    combined.includes("mua lai")
  ) {
    return "buyback";
  }
  if (clause.bucket === "in" || clause.direction === "in") return "in";
  return "out";
}

export function parseBuyoutAmount(
  raw: string | number | null | undefined
): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }
  if (!raw || typeof raw !== "string") return 0;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("%")) return 0;

  // Handle range like "£2M - £4.5M" -> take upper bound
  const rangeParts = trimmed.split(/\s+-\s+/);
  if (rangeParts.length > 1) {
    const right = parseBuyoutAmount(rangeParts[rangeParts.length - 1]);
    if (right > 0) return right;
  }

  const lower = normalizeSearch(trimmed);
  let mult = 1;
  if (
    /\b\d[\d.,]*\s*(b|bn|ty)\b/.test(lower) ||
    /[\d.,](b|bn)\b/.test(lower)
  ) {
    mult = 1_000_000_000;
  } else if (
    /\b\d[\d.,]*\s*(m|tr|trieu)\b/.test(lower) ||
    /[\d.,]m\b/.test(lower)
  ) {
    mult = 1_000_000;
  } else if (
    /\b\d[\d.,]*\s*(k|nghin)\b/.test(lower) ||
    /[\d.,]k\b/.test(lower)
  ) {
    mult = 1_000;
  }

  const numMatch = trimmed.match(/\d[\d.,]*/);
  if (!numMatch) return 0;
  let numStr = numMatch[0].replace(/[.,]+$/, "");
  if (!numStr) return 0;

  const lastDot = numStr.lastIndexOf(".");
  const lastComma = numStr.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    numStr =
      lastComma > lastDot
        ? numStr.replace(/\./g, "").replace(",", ".")
        : numStr.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const after = numStr.length - lastComma - 1;
    numStr =
      after === 3 && (mult === 1 || numStr.indexOf(",") !== lastComma)
        ? numStr.replace(/,/g, "")
        : numStr.replace(",", ".");
  } else if (lastDot >= 0) {
    const after = numStr.length - lastDot - 1;
    if (after === 3 && (mult === 1 || numStr.indexOf(".") !== lastDot)) {
      numStr = numStr.replace(/\./g, "");
    }
  }

  const parsed = Number.parseFloat(numStr);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.round(parsed * mult);
}

export function isClauseActionable(clause: TransferClauseItem): boolean {
  return Boolean(
    clause.canSellClause || clause.canBuyClause || clause.canBuyBackClause
  );
}

export function filterAndSortTransferClauses(
  clauses: ReadonlyArray<TransferClauseItem>,
  opts: TransferClauseFilterOptions = {}
): TransferClauseItem[] {
  const tab = opts.tab ?? "all";
  const query = (opts.query ?? "").trim();
  const sortBy = opts.sortBy ?? "buyout_desc";

  const filtered = clauses.filter((item) => {
    if (tab === "in" && item.bucket !== "in") return false;
    if (tab === "out" && item.bucket !== "out") return false;
    if (tab === "actionable" && !isClauseActionable(item)) return false;

    if (query) {
      const hay = [
        item.playerName,
        item.buyingClub,
        item.sellingClub,
        item.title,
        item.description,
        item.clauseType,
        item.valueString,
        item.buyoutString,
        item.progress,
      ]
        .filter(Boolean)
        .join(" ");
      if (!matchesQuery(hay, query)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    const aVal = a.buyoutCashValue > 0 ? a.buyoutCashValue : parseBuyoutAmount(a.buyoutString);
    const bVal = b.buyoutCashValue > 0 ? b.buyoutCashValue : parseBuyoutAmount(b.buyoutString);
    const aAct = isClauseActionable(a) ? 1 : 0;
    const bAct = isClauseActionable(b) ? 1 : 0;

    switch (sortBy) {
      case "actionable_first":
        return (
          bAct - aAct ||
          bVal - aVal ||
          a.playerName.localeCompare(b.playerName, "vi")
        );
      case "expiry_asc": {
        const aExp = (a.expiryDate ?? "").trim();
        const bExp = (b.expiryDate ?? "").trim();
        if (aExp && bExp && aExp !== bExp) return aExp.localeCompare(bExp);
        if (aExp && !bExp) return -1;
        if (!aExp && bExp) return 1;
        return bVal - aVal || a.playerName.localeCompare(b.playerName, "vi");
      }
      case "player_asc":
        return (
          a.playerName.localeCompare(b.playerName, "vi") || bVal - aVal
        );
      case "buyout_desc":
      default:
        return (
          bVal - aVal ||
          bAct - aAct ||
          a.playerName.localeCompare(b.playerName, "vi")
        );
    }
  });
}

export function summarizeSellableBuyableClauses(
  clausesIn: ReadonlyArray<TransferClauseItem>,
  clausesOut: ReadonlyArray<TransferClauseItem>,
  serverSummary?: Partial<TransferClausesSummary> | null
): SellableBuyableSummary {
  const safeIn = Array.isArray(clausesIn) ? clausesIn : [];
  const safeOut = Array.isArray(clausesOut) ? clausesOut : [];

  let loadedSellableCount = 0;
  let loadedSellableCash = 0;
  let loadedBuyableCount = 0;
  let loadedBuyableCash = 0;
  let buybackCount = 0;
  let actionableLoadedCount = 0;

  for (const c of safeIn) {
    const cash =
      c.buyoutCashValue > 0 ? c.buyoutCashValue : parseBuyoutAmount(c.buyoutString);
    if (c.canSellClause) {
      loadedSellableCount += 1;
      loadedSellableCash += cash;
    }
    if (c.canBuyBackClause || classifyClauseDirection(c) === "buyback") {
      buybackCount += 1;
    }
    if (isClauseActionable(c)) {
      actionableLoadedCount += 1;
    }
  }

  for (const c of safeOut) {
    const cash =
      c.buyoutCashValue > 0 ? c.buyoutCashValue : parseBuyoutAmount(c.buyoutString);
    if (c.canBuyClause) {
      loadedBuyableCount += 1;
      loadedBuyableCash += cash;
    }
    if (c.canBuyBackClause || classifyClauseDirection(c) === "buyback") {
      buybackCount += 1;
    }
    if (isClauseActionable(c)) {
      actionableLoadedCount += 1;
    }
  }

  const inCount =
    typeof serverSummary?.inCount === "number" && serverSummary.inCount > 0
      ? serverSummary.inCount
      : safeIn.length;
  const outCount =
    typeof serverSummary?.outCount === "number" && serverSummary.outCount > 0
      ? serverSummary.outCount
      : safeOut.length;
  const totalClausesCount =
    typeof serverSummary?.allCount === "number" && serverSummary.allCount > 0
      ? serverSummary.allCount
      : inCount + outCount;

  const sellableCount =
    typeof serverSummary?.inSellableCount === "number" &&
    serverSummary.inSellableCount > 0
      ? Math.max(serverSummary.inSellableCount, loadedSellableCount)
      : loadedSellableCount;
  const sellableCashTotal =
    typeof serverSummary?.inSellableTotalValue === "number" &&
    serverSummary.inSellableTotalValue > 0
      ? serverSummary.inSellableTotalValue
      : loadedSellableCash;

  const buyableCount =
    typeof serverSummary?.outBuyableCount === "number" &&
    serverSummary.outBuyableCount > 0
      ? Math.max(serverSummary.outBuyableCount, loadedBuyableCount)
      : loadedBuyableCount;
  const buyableCashTotal =
    typeof serverSummary?.outBuyableTotalValue === "number" &&
    serverSummary.outBuyableTotalValue > 0
      ? serverSummary.outBuyableTotalValue
      : loadedBuyableCash;

  return {
    totalClausesCount,
    inCount,
    outCount,
    sellableCount,
    sellableCashTotal,
    buyableCount,
    buyableCashTotal,
    loadedSellableCount,
    loadedSellableCash,
    loadedBuyableCount,
    loadedBuyableCash,
    buybackCount,
    actionableLoadedCount,
    netCashPosition: sellableCashTotal - buyableCashTotal,
  };
}

/**
 * Rough fair market value baseline in GBP for scoring TransferRoom & Agent-offered bargains.
 */
export function estimateOfferedFairValue(
  ca: number,
  pa: number,
  age: number
): number {
  const safeCa = Math.max(0, Math.min(200, Math.round(ca || 0)));
  const safePa = Math.max(safeCa, Math.min(200, Math.round(pa || safeCa)));
  const safeAge = age > 0 ? age : 24;

  // Weight PA heavily for youngsters (<= 22), CA for prime/veterans
  const paWeight = safeAge <= 20 ? 0.65 : safeAge <= 23 ? 0.45 : safeAge <= 27 ? 0.2 : 0.05;
  const effectiveAbility = safeCa * (1 - paWeight) + safePa * paWeight;

  let base = 500_000;
  if (effectiveAbility >= 170) base = 85_000_000 + (effectiveAbility - 170) * 3_500_000;
  else if (effectiveAbility >= 155) base = 45_000_000 + (effectiveAbility - 155) * 2_600_000;
  else if (effectiveAbility >= 140) base = 20_000_000 + (effectiveAbility - 140) * 1_650_000;
  else if (effectiveAbility >= 125) base = 7_000_000 + (effectiveAbility - 125) * 860_000;
  else if (effectiveAbility >= 110) base = 2_000_000 + (effectiveAbility - 110) * 330_000;
  else if (effectiveAbility >= 90) base = 500_000 + (effectiveAbility - 90) * 75_000;

  let ageFactor = 1.0;
  if (safeAge <= 20) ageFactor = 1.25;
  else if (safeAge <= 23) ageFactor = 1.15;
  else if (safeAge <= 27) ageFactor = 1.0;
  else if (safeAge <= 29) ageFactor = 0.78;
  else if (safeAge <= 31) ageFactor = 0.52;
  else ageFactor = 0.3;

  return Math.max(250_000, Math.round(base * ageFactor));
}

export function scoreOfferedPlayerValue(
  player: TransferOfferedPlayer
): OfferedPlayerScore {
  const ca = Math.max(0, Math.round(player.ca || 0));
  const pa = Math.max(ca, Math.round(player.pa || 0));
  const age = Math.max(0, Math.round(player.age || 0));
  const headroom = Math.max(0, pa - ca);

  if (ca <= 0 && pa <= 0) {
    return {
      score: 0,
      tier: "unknown",
      tierLabel: "Chưa rõ CA/PA",
      headroom: 0,
      fairValueEstimate: 0,
      valueRatioPct: null,
      tags: [],
    };
  }

  const fairValue = estimateOfferedFairValue(ca, pa, age);
  const price =
    player.estimatedValueMax > 0
      ? player.estimatedValueMax
      : parseBuyoutAmount(player.valueRange);
  const valueRatioPct =
    price > 0 && fairValue > 0 ? Math.round((price / fairValue) * 100) : null;

  // Base ability score (0..52)
  const caPts = Math.min(28, Math.max(0, ((ca - 85) / 85) * 28));
  const paPts = Math.min(26, Math.max(0, ((pa - 95) / 90) * 26));
  let score = 12 + caPts + paPts;

  // Youth & headroom upside (-10..+16)
  if (age > 0 && age <= 21) {
    score += 7;
    if (headroom >= 25) score += 6;
    else if (headroom >= 15) score += 3;
  } else if (age > 0 && age <= 24) {
    score += 3;
    if (headroom >= 18) score += 3;
  } else if (age >= 32) {
    score -= 9;
  } else if (age >= 30) {
    score -= 4;
  }

  // Price-to-fair-value bargain adjustment (-16..+18)
  if (price === 0) {
    // Unpriced / free transfer opportunity
    score += 10;
  } else if (valueRatioPct !== null) {
    if (valueRatioPct <= 45) score += 16;
    else if (valueRatioPct <= 70) score += 10;
    else if (valueRatioPct <= 95) score += 4;
    else if (valueRatioPct >= 165) score -= 14;
    else if (valueRatioPct >= 130) score -= 7;
  }

  // RAM hidden mental / durability bonus (-5..+8)
  const prof = player.professionalism ?? 0;
  const cons = player.consistency ?? 0;
  const imp = player.importantMatches ?? 0;
  const inj = player.injuryProneness ?? 0;
  if (prof >= 15) score += 3;
  else if (prof > 0 && prof <= 7) score -= 2;
  if (cons >= 14) score += 2;
  if (imp >= 14) score += 2;
  if (inj >= 15) score -= 4;
  else if (inj > 0 && inj <= 6) score += 1;

  const clamped = Math.max(0, Math.min(100, Math.round(score)));

  const tags: string[] = [];
  if (age > 0 && age <= 21 && pa >= 150) tags.push("Wonderkid");
  else if (pa >= 165) tags.push("PA Khủng");
  if (headroom >= 22 && (age === 0 || age <= 23)) {
    tags.push(`Tiềm năng +${headroom}`);
  }
  if (price === 0) {
    tags.push("Tự do / Không phí");
  } else if (valueRatioPct !== null && valueRatioPct <= 60) {
    tags.push("Giá hời");
  } else if (valueRatioPct !== null && valueRatioPct >= 140) {
    tags.push("Định giá cao");
  }
  if (prof >= 15) tags.push("Chuyên nghiệp cao");
  if (cons >= 15 && imp >= 14) tags.push("Ổn định trận lớn");
  if (inj >= 15) tags.push("Dễ chấn thương");

  let tier: TransferBargainTier;
  let tierLabel: string;
  if (clamped >= 80) {
    tier = "steal";
    tierLabel = "Món hời cực phẩm";
  } else if (clamped >= 66) {
    tier = "bargain";
    tierLabel = "Đáng mua";
  } else if (clamped >= 50) {
    tier = "solid";
    tierLabel = "Ổn định";
  } else {
    tier = "overpriced";
    tierLabel = "Cân nhắc giá";
  }

  return {
    score: clamped,
    tier,
    tierLabel,
    headroom,
    fairValueEstimate: fairValue,
    valueRatioPct,
    tags: tags.slice(0, 4),
  };
}

export function sortOfferedPlayers(
  players: ReadonlyArray<TransferOfferedPlayer>,
  sortBy: TransferOfferedSortBy = "score_desc"
): ScoredOfferedPlayer[] {
  const scored: ScoredOfferedPlayer[] = players.map((p) => ({
    ...p,
    valuation: scoreOfferedPlayerValue(p),
  }));

  return scored.sort((a, b) => {
    const aPrice = a.estimatedValueMax || parseBuyoutAmount(a.valueRange);
    const bPrice = b.estimatedValueMax || parseBuyoutAmount(b.valueRange);
    switch (sortBy) {
      case "pa_desc":
        return b.pa - a.pa || b.ca - a.ca || b.valuation.score - a.valuation.score;
      case "ca_desc":
        return b.ca - a.ca || b.pa - a.pa || b.valuation.score - a.valuation.score;
      case "age_asc": {
        const aAge = a.age > 0 ? a.age : 99;
        const bAge = b.age > 0 ? b.age : 99;
        return aAge - bAge || b.pa - a.pa || b.valuation.score - a.valuation.score;
      }
      case "value_asc": {
        const aVal = aPrice > 0 ? aPrice : Number.MAX_SAFE_INTEGER;
        const bVal = bPrice > 0 ? bPrice : Number.MAX_SAFE_INTEGER;
        return aVal - bVal || b.valuation.score - a.valuation.score;
      }
      case "score_desc":
      default:
        return (
          b.valuation.score - a.valuation.score ||
          b.pa - a.pa ||
          b.ca - a.ca ||
          a.name.localeCompare(b.name, "vi")
        );
    }
  });
}

export function classifyInterestSentiment(
  interestLevel?: string | null
): "positive" | "neutral" | "negative" {
  const text = normalizeSearch(interestLevel ?? "");
  if (!text) return "neutral";
  if (
    text.includes("not interested") ||
    text.includes("no interest") ||
    text.includes("dubious") ||
    text.includes("reluctant") ||
    text.includes("khong quan tam") ||
    text.includes("tu choi") ||
    text.includes("mien cuong") ||
    text.includes("do du")
  ) {
    return "negative";
  }
  if (
    text.includes("extremely") ||
    text.includes("very interested") ||
    text.includes("keen") ||
    text.includes("eager") ||
    text.includes("interested") ||
    text.includes("rat quan tam") ||
    text.includes("hao hung") ||
    text.includes("quan tam") ||
    text.includes("san sang")
  ) {
    return "positive";
  }
  return "neutral";
}
