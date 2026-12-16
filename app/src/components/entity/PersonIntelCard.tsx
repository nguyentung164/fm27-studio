import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  Briefcase,
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  Globe2,
  Heart,
  HeartCrack,
  Loader2,
  RefreshCw,
  ScrollText,
  Sparkles,
  Tag,
  Users,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../../api";
import type {
  EntityKind,
  RamContractClauseEntry,
  RamPersonContractSnapshot,
  RamPersonIntelResponse,
  WagePeriod,
} from "../../types";
import { formatIsoDateDisplay } from "../../utils/fieldMeta";
import {
  extractPersonIntelExtended,
  formatWageForPeriod,
  getContractJobLabel,
  getContractSquadStatusLabel,
  getContractTransferTypeLabel,
  getEntityKindShortLabel,
  getRelationshipMeta,
} from "../../utils/personIntel";
import { formatClauseSummaryVi } from "../../utils/releaseClauseScanner";
import { formatMoney } from "../../utils/text";

export interface PersonIntelCardProps {
  refKey: string;
  uid?: number;
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  wagePeriod?: WagePeriod;
  onOpenRelatedEntity?: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
  compact?: boolean;
}

function formatLatencyBadge(ms?: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 1) return "<1ms";
  return `${Math.round(ms)}ms`;
}

function getHiddenToneClass(
  value: number,
  dark: boolean,
  inverted = false
): string {
  if (!Number.isFinite(value) || value <= 0) {
    return "surface-well ink-muted";
  }
  const effective = inverted ? 21 - value : value;
  if (effective >= 15) {
    return dark
      ? "bg-emerald-500/18 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (effective >= 11) {
    return dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/14 text-sky-700";
  }
  if (effective >= 7) {
    return dark
      ? "bg-amber-500/16 text-amber-300"
      : "bg-amber-500/15 text-amber-800";
  }
  return dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700";
}

interface ContractBlockProps {
  title: string;
  contract: RamPersonContractSnapshot;
  dark: boolean;
  currencySymbol: string;
  wagePeriod: WagePeriod;
  compact: boolean;
  onOpenRelatedEntity?: PersonIntelCardProps["onOpenRelatedEntity"];
}

const ContractBlock: React.FC<ContractBlockProps> = ({
  title,
  contract,
  dark,
  currencySymbol,
  wagePeriod,
  compact,
  onOpenRelatedEntity,
}) => {
  const wageText = formatWageForPeriod(
    contract.weeklyWage,
    currencySymbol,
    wagePeriod
  );
  const startLabel = contract.startDateIso
    ? formatIsoDateDisplay(contract.startDateIso)
    : "—";
  const expiryLabel = contract.expiryDateIso
    ? formatIsoDateDisplay(contract.expiryDateIso)
    : "—";
  const transferLabel =
    contract.contractKind === "loan"
      ? "Cho mượn"
      : getContractTransferTypeLabel(contract.transferType);
  const squadStatusLabel = getContractSquadStatusLabel(contract.squadStatus);
  const jobLabel = getContractJobLabel(contract.job);
  const canOpenClub = Boolean(
    contract.clubRefKey && contract.clubRefKey.trim() && onOpenRelatedEntity
  );

  // Partition decoded Phase 4 contract clauses & bonuses without duplicating release clauses
  const decodedGroups = useMemo(() => {
    const rawRelease = Array.isArray(contract.releaseClauses)
      ? contract.releaseClauses
      : [];
    const rawClauses = Array.isArray(contract.clauses) ? contract.clauses : [];
    const rawBonuses = Array.isArray(contract.bonuses) ? contract.bonuses : [];

    const releaseClauses: RamContractClauseEntry[] =
      rawRelease.length > 0
        ? rawRelease
        : rawClauses.filter(
            (c) => c.isReleaseClause || c.category === "release_clause"
          );

    const otherClauses: RamContractClauseEntry[] = rawClauses.filter(
      (c) =>
        !c.isReleaseClause &&
        c.category !== "release_clause" &&
        c.category !== "bonus"
    );

    const bonuses: RamContractClauseEntry[] =
      rawBonuses.length > 0
        ? rawBonuses
        : rawClauses.filter((c) => c.category === "bonus");

    return {
      releaseClauses,
      otherClauses,
      bonuses,
      totalCount: releaseClauses.length + otherClauses.length + bonuses.length,
    };
  }, [contract.releaseClauses, contract.clauses, contract.bonuses]);

  const hasDecodedDetails = decodedGroups.totalCount > 0;
  const hasMinReleaseFee =
    typeof contract.minReleaseFee === "number" &&
    Number.isFinite(contract.minReleaseFee) &&
    contract.minReleaseFee > 0;

  const [expandedDetails, setExpandedDetails] = useState<boolean>(
    () => !compact && decodedGroups.totalCount > 0 && decodedGroups.totalCount <= 6
  );

  useEffect(() => {
    setExpandedDetails(
      !compact && decodedGroups.totalCount > 0 && decodedGroups.totalCount <= 6
    );
  }, [compact, decodedGroups.totalCount, contract.clubUid, contract.expiryDateIso]);

  return (
    <div
      className={`surface-elevated rounded-lg ${
        compact ? "p-2 space-y-1.5" : "p-2.5 space-y-2"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold ink-secondary">
            <ScrollText className="w-3.5 h-3.5 text-accent shrink-0" />
            {title}
          </span>
          {transferLabel !== "—" && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium ${
                contract.contractKind === "loan" || contract.transferType === 4
                  ? dark
                    ? "bg-sky-500/18 text-sky-300"
                    : "bg-sky-500/14 text-sky-700"
                  : "surface-well ink-secondary"
              }`}
            >
              {transferLabel}
            </span>
          )}
          {contract.isRolling && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                dark
                  ? "bg-amber-500/18 text-amber-300"
                  : "bg-amber-500/15 text-amber-800"
              }`}
            >
              Rolling
            </span>
          )}
          {squadStatusLabel !== "—" && squadStatusLabel !== "Chưa thiết lập" && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                dark
                  ? "bg-emerald-500/16 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
              }`}
            >
              {squadStatusLabel}
            </span>
          )}
          {!compact && jobLabel !== "—" && jobLabel !== "Không xác định" && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] surface-well ink-secondary">
              <Briefcase className="w-2.5 h-2.5 shrink-0" />
              {jobLabel}
            </span>
          )}
          {typeof contract.squadNumber === "number" &&
            contract.squadNumber > 0 && (
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums surface-well ink-primary">
                #{contract.squadNumber}
              </span>
            )}
          {hasMinReleaseFee && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums ${
                dark
                  ? "bg-rose-500/20 text-rose-300"
                  : "bg-rose-500/14 text-rose-700"
              }`}
            >
              <Tag className="w-2.5 h-2.5 shrink-0" />
              Phá vỡ HĐ: {formatMoney(contract.minReleaseFee!, currencySymbol)}
            </span>
          )}
        </div>

        {canOpenClub && (
          <button
            type="button"
            onClick={() =>
              onOpenRelatedEntity?.(
                contract.clubRefKey!,
                "club",
                contract.clubUid ? `CLB #${contract.clubUid}` : "Câu lạc bộ",
                contract.clubUid && contract.clubUid > 0
                  ? contract.clubUid
                  : undefined
              )
            }
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-accent-soft text-accent hover:brightness-110 transition-all cursor-pointer shrink-0"
          >
            <Building2 className="w-3 h-3" />
            Mở CLB
            <ArrowUpRight className="w-3 h-3" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[13px] font-bold tabular-nums ink-primary">
            {wageText}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] tabular-nums ink-secondary">
            <Calendar className="w-3 h-3 ink-muted shrink-0" />
            {startLabel}
            <span className="ink-muted">→</span>
            <span className="font-medium ink-primary">{expiryLabel}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasDecodedDetails ? (
            <button
              type="button"
              onClick={() => setExpandedDetails((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold surface-well text-accent hover:brightness-110 transition-all cursor-pointer"
            >
              <span>
                Chi tiết điều khoản &amp; thưởng ({decodedGroups.totalCount})
              </span>
              {expandedDetails ? (
                <ChevronUp className="w-3 h-3 shrink-0" />
              ) : (
                <ChevronDown className="w-3 h-3 shrink-0" />
              )}
            </button>
          ) : (
            <>
              {typeof contract.bonusCount === "number" &&
                contract.bonusCount >= 0 && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium tabular-nums surface-well ink-secondary">
                    Thưởng:{" "}
                    <strong className="ink-primary">{contract.bonusCount}</strong>
                  </span>
                )}
              {typeof contract.clauseCount === "number" &&
                contract.clauseCount >= 0 && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium tabular-nums surface-well ink-secondary">
                    Điều khoản:{" "}
                    <strong className="ink-primary">
                      {contract.clauseCount}
                    </strong>
                  </span>
                )}
            </>
          )}
        </div>
      </div>

      {hasDecodedDetails && expandedDetails && (
        <div className="surface-well rounded-lg p-2 space-y-1.5">
          {decodedGroups.releaseClauses.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider ink-muted mr-0.5">
                Phá vỡ HĐ
              </span>
              {decodedGroups.releaseClauses.map((entry, idx) => (
                <span
                  key={`rc_${entry.typeId}_${entry.code}_${idx}`}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold tabular-nums ${
                    dark
                      ? "bg-rose-500/18 text-rose-300"
                      : "bg-rose-500/13 text-rose-700"
                  }`}
                >
                  <Tag className="w-2.5 h-2.5 shrink-0 opacity-85" />
                  {formatClauseSummaryVi(entry, currencySymbol)}
                </span>
              ))}
            </div>
          )}

          {decodedGroups.otherClauses.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider ink-muted mr-0.5">
                Điều khoản
              </span>
              {decodedGroups.otherClauses.map((entry, idx) => {
                const toneClass =
                  entry.category === "sell_on"
                    ? dark
                      ? "bg-amber-500/16 text-amber-300"
                      : "bg-amber-500/14 text-amber-800"
                    : entry.category === "extension"
                    ? dark
                      ? "bg-emerald-500/16 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                    : dark
                    ? "bg-sky-500/16 text-sky-300"
                    : "bg-sky-500/13 text-sky-700";
                return (
                  <span
                    key={`cl_${entry.typeId}_${entry.code}_${idx}`}
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-medium tabular-nums ${toneClass}`}
                  >
                    {formatClauseSummaryVi(entry, currencySymbol)}
                  </span>
                );
              })}
            </div>
          )}

          {decodedGroups.bonuses.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider ink-muted mr-0.5">
                Thưởng
              </span>
              {decodedGroups.bonuses.map((entry, idx) => (
                <span
                  key={`bn_${entry.typeId}_${entry.code}_${idx}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium tabular-nums surface-elevated ink-primary"
                >
                  <Award className="w-2.5 h-2.5 shrink-0 text-accent" />
                  {formatClauseSummaryVi(entry, currencySymbol)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const PersonIntelCard: React.FC<PersonIntelCardProps> = ({
  refKey,
  uid,
  dark,
  connected,
  currencySymbol,
  wagePeriod = "weekly",
  onOpenRelatedEntity,
  compact = false,
}) => {
  const [intel, setIntel] = useState<RamPersonIntelResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [showAllRelationships, setShowAllRelationships] = useState(false);

  const fetchSeqRef = useRef(0);
  const lastTargetKeyRef = useRef("");

  const hasValidTarget = Boolean(
    (refKey && refKey.trim().length > 0) ||
      (typeof uid === "number" && Number.isFinite(uid) && uid > 0)
  );
  const targetIdentity = `${(refKey ?? "").trim()}::${uid ?? 0}`;

  const fetchIntel = useCallback(
    async (isManualRefresh: boolean) => {
      if (!connected || !hasValidTarget) return;
      const seq = ++fetchSeqRef.current;
      setLoading(true);
      setRefreshError(null);

      try {
        const res = await bridgeApi.getRamPersonIntel({
          ...(refKey && refKey.trim() ? { refKey: refKey.trim() } : {}),
          ...(typeof uid === "number" && uid > 0 ? { uid } : {}),
        });
        if (fetchSeqRef.current !== seq) return;

        if (res && res.ok) {
          setIntel(res);
          setRefreshError(null);
        } else if (isManualRefresh) {
          setRefreshError(res?.error || "Không thể làm mới thông tin chi tiết.");
        } else {
          setIntel(null);
        }
      } catch (err) {
        if (fetchSeqRef.current !== seq) return;
        if (isManualRefresh) {
          setRefreshError(
            err instanceof Error ? err.message : "Lỗi kết nối khi đọc thông tin chi tiết."
          );
        } else {
          setIntel(null);
        }
      } finally {
        if (fetchSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    [connected, hasValidTarget, refKey, uid]
  );

  useEffect(() => {
    if (!connected || !hasValidTarget) {
      fetchSeqRef.current += 1;
      setIntel(null);
      setLoading(false);
      setRefreshError(null);
      return;
    }

    if (lastTargetKeyRef.current !== targetIdentity) {
      lastTargetKeyRef.current = targetIdentity;
      setIntel(null);
      setShowAllRelationships(false);
    }

    void fetchIntel(false);
  }, [connected, hasValidTarget, targetIdentity, fetchIntel]);

  const extended = useMemo(
    () => extractPersonIntelExtended(intel?.extended),
    [intel?.extended]
  );

  const relationships = useMemo(
    () => intel?.relationships?.entries ?? [],
    [intel?.relationships?.entries]
  );

  const totalRelCount = intel?.relationships?.count ?? relationships.length;

  // Graceful silent hide when disconnected, no valid target, or RAM intel unavailable
  if (!connected || !hasValidTarget) return null;

  if (!intel) {
    if (!loading) return null;
    return (
      <div className="surface-card rounded-xl p-3 flex items-center gap-2.5">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
        <span className="text-xs ink-secondary">
          Đang đọc thông tin chi tiết...
        </span>
      </div>
    );
  }

  const maxVisibleRels = compact ? 8 : 14;
  const visibleRels = showAllRelationships
    ? relationships
    : relationships.slice(0, maxVisibleRels);
  const hiddenRelCount = Math.max(0, relationships.length - visibleRels.length);

  const hasContract = Boolean(intel.contract || intel.secondaryContract);
  const hasHiddenMetrics = Boolean(extended.player || extended.personality);
  const hasRelationships = totalRelCount > 0 && relationships.length > 0;

  return (
    <div
      className={`surface-card rounded-xl ${
        compact ? "p-2.5 space-y-2" : "p-3 space-y-2.5"
      } animate-enter`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-accent-soft text-accent shrink-0">
            <Zap className="w-3.5 h-3.5" />
          </span>
          <span className="text-xs font-bold ink-primary tracking-tight">
            Thông tin chi tiết
          </span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${
              dark
                ? "bg-emerald-500/16 text-emerald-300"
                : "bg-emerald-500/14 text-emerald-700"
            }`}
          >
            {formatLatencyBadge(intel.elapsedMs)}
          </span>
          {intel.isNewgen && (
            <span
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                dark
                  ? "bg-violet-500/20 text-violet-300"
                  : "bg-violet-500/15 text-violet-700"
              }`}
            >
              <Sparkles className="w-2.5 h-2.5" />
              Newgen
            </span>
          )}
          {extended.intlCaps > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium tabular-nums surface-elevated ink-secondary">
              <Globe2 className="w-2.5 h-2.5 text-accent" />
              ĐTQG: {extended.intlCaps} trận
              {extended.intlGoals > 0 ? ` · ${extended.intlGoals} bàn` : ""}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void fetchIntel(true)}
          disabled={loading}
          title="Làm mới thông tin chi tiết"
          className="btn-ghost rounded-lg p-1.5 cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading ? "animate-spin text-accent" : ""}`}
          />
        </button>
      </div>

      {refreshError && (
        <div
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] ${
            dark
              ? "bg-amber-500/15 text-amber-300"
              : "bg-amber-500/14 text-amber-800"
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{refreshError}</span>
        </div>
      )}

      {/* Contracts */}
      {hasContract && (
        <div className="space-y-1.5">
          {intel.contract && (
            <ContractBlock
              title="Hợp đồng chính"
              contract={intel.contract}
              dark={dark}
              currencySymbol={currencySymbol}
              wagePeriod={wagePeriod}
              compact={compact}
              onOpenRelatedEntity={onOpenRelatedEntity}
            />
          )}
          {intel.secondaryContract && (
            <ContractBlock
              title="Hợp đồng phụ"
              contract={intel.secondaryContract}
              dark={dark}
              currencySymbol={currencySymbol}
              wagePeriod={wagePeriod}
              compact={compact}
              onOpenRelatedEntity={onOpenRelatedEntity}
            />
          )}
        </div>
      )}

      {/* Hidden & Personality Quick Strip */}
      {hasHiddenMetrics && (
        <div className="surface-well rounded-lg p-2 space-y-1.5">
          {extended.player && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider ink-muted mr-0.5">
                Chỉ số ẩn
              </span>
              {[
                {
                  label: "Ổn định",
                  val: extended.player.consistency,
                  inv: false,
                },
                {
                  label: "Trận lớn",
                  val: extended.player.importantMatches,
                  inv: false,
                },
                {
                  label: "Đa năng",
                  val: extended.player.versatility,
                  inv: false,
                },
                {
                  label: "Chấn thương",
                  val: extended.player.injuryProneness,
                  inv: true,
                },
                {
                  label: "Chơi bẩn",
                  val: extended.player.dirtiness,
                  inv: true,
                },
              ].map((item) => (
                <span
                  key={item.label}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${getHiddenToneClass(
                    item.val,
                    dark,
                    item.inv
                  )}`}
                >
                  <span className="opacity-85 font-medium">{item.label}</span>
                  <span>{item.val}</span>
                </span>
              ))}
            </div>
          )}

          {extended.personality && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider ink-muted mr-0.5">
                Tính cách
              </span>
              {[
                {
                  label: "Chuyên nghiệp",
                  val: extended.personality.professionalism,
                  inv: false,
                },
                {
                  label: "Tham vọng",
                  val: extended.personality.ambition,
                  inv: false,
                },
                {
                  label: "Áp lực",
                  val: extended.personality.pressure,
                  inv: false,
                },
                {
                  label: "Trung thành",
                  val: extended.personality.loyalty,
                  inv: false,
                },
                {
                  label: "Thích nghi",
                  val: extended.personality.adaptability,
                  inv: false,
                },
                {
                  label: "Khí chất",
                  val: extended.personality.temperament,
                  inv: false,
                },
                {
                  label: "Thể thao",
                  val: extended.personality.sportsmanship,
                  inv: false,
                },
                {
                  label: "Tranh cãi",
                  val: extended.personality.controversy,
                  inv: true,
                },
              ].map((item) => (
                <span
                  key={item.label}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${getHiddenToneClass(
                    item.val,
                    dark,
                    item.inv
                  )}`}
                >
                  <span className="opacity-85 font-medium">{item.label}</span>
                  <span>{item.val}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Relationships */}
      {hasRelationships && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold ink-secondary">
              <Users className="w-3.5 h-3.5 text-accent" />
              Mối quan hệ
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums surface-elevated ink-primary">
                {totalRelCount}
              </span>
            </span>

            {relationships.length > maxVisibleRels && (
              <button
                type="button"
                onClick={() => setShowAllRelationships((v) => !v)}
                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-accent hover:underline cursor-pointer"
              >
                {showAllRelationships ? (
                  <>
                    Thu gọn <ChevronUp className="w-3 h-3" />
                  </>
                ) : (
                  <>
                    +{hiddenRelCount} thêm <ChevronDown className="w-3 h-3" />
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {visibleRels.map((entry, idx) => {
              const meta = getRelationshipMeta(entry);
              const kindBadge = getEntityKindShortLabel(meta.jumpKind);
              const idLabel =
                entry.targetUid && entry.targetUid > 0
                  ? `#${entry.targetUid}`
                  : entry.targetRefKey || `#${idx + 1}`;
              const canJump = Boolean(
                meta.jumpKind &&
                  entry.targetRefKey &&
                  entry.targetRefKey.trim() &&
                  onOpenRelatedEntity
              );

              const pillTone = meta.isNegative
                ? dark
                  ? "bg-rose-500/16 text-rose-300 hover:bg-rose-500/24"
                  : "bg-rose-500/13 text-rose-700 hover:bg-rose-500/20"
                : dark
                ? "bg-sky-500/14 text-sky-200 hover:bg-sky-500/22"
                : "bg-sky-500/12 text-sky-800 hover:bg-sky-500/18";

              const content = (
                <>
                  {meta.isNegative ? (
                    <HeartCrack className="w-3 h-3 shrink-0 opacity-85" />
                  ) : (
                    <Heart className="w-3 h-3 shrink-0 opacity-80" />
                  )}
                  <span className="px-1 py-0.2 rounded text-[9px] font-bold uppercase tracking-wide bg-black/10 dark:bg-white/10">
                    {kindBadge}
                  </span>
                  <span className="font-medium truncate max-w-[130px]">
                    {meta.label}
                  </span>
                  <span className="font-mono-code text-[10px] opacity-80 tabular-nums">
                    {idLabel}
                  </span>
                  {canJump && (
                    <ArrowUpRight className="w-3 h-3 shrink-0 opacity-75" />
                  )}
                </>
              );

              if (canJump && meta.jumpKind && entry.targetRefKey) {
                const targetKind = meta.jumpKind;
                const targetKey = entry.targetRefKey;
                const displayTitle = `${kindBadge} ${idLabel}`;
                return (
                  <button
                    key={`${targetKey}_${idx}`}
                    type="button"
                    onClick={() =>
                      onOpenRelatedEntity?.(
                        targetKey,
                        targetKind,
                        displayTitle,
                        entry.targetUid && entry.targetUid > 0
                          ? entry.targetUid
                          : undefined
                      )
                    }
                    title={`Mở ${displayTitle} (${meta.label})`}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] transition-colors cursor-pointer ${pillTone}`}
                  >
                    {content}
                  </button>
                );
              }

              return (
                <span
                  key={`${entry.targetRefKey || "rel"}_${idx}`}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] ${
                    meta.isNegative
                      ? dark
                        ? "bg-rose-500/14 text-rose-300"
                        : "bg-rose-500/12 text-rose-700"
                      : "surface-elevated ink-secondary"
                  }`}
                >
                  {content}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {!hasContract && !hasHiddenMetrics && !hasRelationships && (
        <p className="text-[11px] ink-muted">
          Không có dữ liệu hợp đồng hay quan hệ mở rộng cho nhân sự này.
        </p>
      )}
    </div>
  );
};
