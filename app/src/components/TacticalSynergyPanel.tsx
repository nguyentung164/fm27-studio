import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Compass,
  Crown,
  Globe,
  Info,
  Languages,
  Layers,
  Loader2,
  RefreshCw,
  Shield,
  Sparkles,
  Target,
  Users,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../api";
import {
  FORMATIONS,
  type FormationId,
  type SlotAssignment,
  type TacticalPlayer,
} from "../utils/tacticalFit";
import {
  buildLanguageMapsFromRamItems,
  computeTacticalSynergy,
  type SynergyAxisId,
  type SynergyAxisScore,
  type SynergyGrade,
  type SynergyRecommendation,
} from "../utils/tacticalSynergy";

export interface TacticalSynergyPanelProps {
  dark: boolean;
  connected: boolean;
  formationId: FormationId;
  assignments: SlotAssignment[];
  allPlayers: TacticalPlayer[];
  onOpenEntity: (refKey: string, name: string) => void;
}

const GRADE_LABEL_VI: Record<SynergyGrade, string> = {
  elite: "Xuất sắc",
  good: "Ổn định",
  warning: "Cần lưu ý",
  critical: "Báo động",
};

const SEVERITY_LABEL_VI: Record<SynergyRecommendation["severity"], string> = {
  high: "Ưu tiên cao",
  medium: "Cần tối ưu",
  low: "Gợi ý",
};

function getGradeBadgeClass(grade: SynergyGrade, dark: boolean): string {
  switch (grade) {
    case "elite":
      return dark
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "good":
      return dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/15 text-sky-700";
    case "warning":
      return dark
        ? "bg-amber-500/20 text-amber-300"
        : "bg-amber-500/15 text-amber-800";
    case "critical":
      return dark
        ? "bg-rose-500/20 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
  }
}

function getGradeBarClass(grade: SynergyGrade): string {
  switch (grade) {
    case "elite":
      return "bg-emerald-500";
    case "good":
      return "bg-sky-500";
    case "warning":
      return "bg-amber-500";
    case "critical":
      return "bg-rose-500";
  }
}

function getGradeStrokeColor(grade: SynergyGrade): string {
  switch (grade) {
    case "elite":
      return "#10b981";
    case "good":
      return "#38bdf8";
    case "warning":
      return "#f59e0b";
    case "critical":
      return "#f43f5e";
  }
}

function getSeverityBadgeClass(
  severity: SynergyRecommendation["severity"],
  dark: boolean
): string {
  switch (severity) {
    case "high":
      return dark
        ? "bg-rose-500/22 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
    case "medium":
      return dark
        ? "bg-amber-500/20 text-amber-300"
        : "bg-amber-500/15 text-amber-800";
    case "low":
      return dark
        ? "bg-sky-500/20 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
  }
}

function getAxisIcon(id: SynergyAxisId): React.ReactNode {
  switch (id) {
    case "cb_pairing":
      return <Shield className="w-4 h-4 shrink-0" />;
    case "flank_spacing":
      return <Compass className="w-4 h-4 shrink-0" />;
    case "midfield_balance":
      return <Activity className="w-4 h-4 shrink-0" />;
    case "creator_finisher":
      return <Target className="w-4 h-4 shrink-0" />;
    case "language_chemistry":
      return <Languages className="w-4 h-4 shrink-0" />;
    case "age_leadership":
      return <Crown className="w-4 h-4 shrink-0" />;
  }
}

// ============================================================================
// Pure Inline SVG Overall Score Ring
// ============================================================================

interface ScoreRingProps {
  score: number;
  grade: SynergyGrade;
  dark: boolean;
}

const ScoreRing: React.FC<ScoreRingProps> = ({ score, grade, dark }) => {
  const size = 92;
  const strokeWidth = 7.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const dashOffset = circumference * (1 - clamped / 100);
  const strokeColor = getGradeStrokeColor(grade);

  return (
    <div className="relative w-[92px] h-[92px] shrink-0 flex items-center justify-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-label={`Điểm ăn ý tổng ${clamped}/100`}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)"}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-all duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[24px] leading-none font-extrabold tabular-nums ink-primary">
          {clamped}
        </span>
        <span className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted mt-0.5">
          / 100
        </span>
      </div>
    </div>
  );
};

// ============================================================================
// Pure Inline SVG 6-Axis Hexagonal Radar Chart
// ============================================================================

interface HexRadarProps {
  axes: SynergyAxisScore[];
  dark: boolean;
  selectedAxisId: SynergyAxisId | null;
  onSelectAxis: (id: SynergyAxisId) => void;
}

const SynergyHexRadar: React.FC<HexRadarProps> = ({
  axes,
  dark,
  selectedAxisId,
  onSelectAxis,
}) => {
  const cx = 180;
  const cy = 132;
  const maxR = 82;
  const rings = [0.25, 0.5, 0.75, 1];

  const angleFor = (idx: number) => -Math.PI / 2 + (idx * Math.PI * 2) / 6;

  const pointAt = (idx: number, ratio: number) => {
    const a = angleFor(idx);
    return {
      x: cx + Math.cos(a) * maxR * ratio,
      y: cy + Math.sin(a) * maxR * ratio,
    };
  };

  const ringPoints = (ratio: number) =>
    Array.from({ length: 6 }, (_, i) => {
      const p = pointAt(i, ratio);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(" ");

  const dataCoords = axes.map((axis, idx) => {
    const ratio = Math.max(0.08, Math.min(1, axis.score / 100));
    return { axis, ...pointAt(idx, ratio) };
  });

  const dataPolygonPoints = dataCoords
    .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");

  const gridStroke = dark
    ? "rgba(255, 255, 255, 0.09)"
    : "rgba(15, 23, 42, 0.1)";
  const spokeStroke = dark
    ? "rgba(255, 255, 255, 0.07)"
    : "rgba(15, 23, 42, 0.08)";
  const labelColor = dark ? "#cbd5e1" : "#334155";
  const subLabelColor = dark ? "#94a3b8" : "#64748b";

  return (
    <div className="surface-well rounded-2xl p-2 flex flex-col items-center justify-center">
      <svg
        viewBox="0 0 360 264"
        className="w-full max-w-[360px] h-auto select-none"
        role="img"
        aria-label="Biểu đồ Radar 6 trục Ăn ý Chiến thuật"
      >
        {/* Concentric Hex Grid */}
        {rings.map((ratio, idx) => (
          <polygon
            key={ratio}
            points={ringPoints(ratio)}
            fill={
              idx === rings.length - 1
                ? dark
                  ? "rgba(255,255,255,0.02)"
                  : "rgba(15,23,42,0.02)"
                : "none"
            }
            stroke={gridStroke}
            strokeWidth={idx === rings.length - 1 ? 1.2 : 0.9}
          />
        ))}

        {/* Spoke Lines */}
        {axes.map((axis, idx) => {
          const outer = pointAt(idx, 1);
          return (
            <line
              key={`spoke_${axis.id}`}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke={spokeStroke}
              strokeWidth={1}
            />
          );
        })}

        {/* Data Area Polygon */}
        <polygon
          points={dataPolygonPoints}
          fill="rgba(var(--accent-rgb), 0.22)"
          stroke="var(--accent)"
          strokeWidth={2.2}
          strokeLinejoin="round"
        />

        {/* Vertex Dots & Axis Labels */}
        {dataCoords.map(({ axis, x, y }, idx) => {
          const labelRadius = 1.22;
          const lp = pointAt(idx, labelRadius);
          const isTop = idx === 0;
          const isBottom = idx === 3;
          const isRight = idx === 1 || idx === 2;
          const textAnchor: "middle" | "start" | "end" =
            isTop || isBottom ? "middle" : isRight ? "start" : "end";
          const dyBase = isTop ? -4 : isBottom ? 12 : 2;
          const dxBase = isTop || isBottom ? 0 : isRight ? 4 : -4;
          const dotColor = getGradeStrokeColor(axis.grade);
          const isSelected = selectedAxisId === axis.id;

          return (
            <g
              key={axis.id}
              className="cursor-pointer"
              onClick={() => onSelectAxis(axis.id)}
            >
              <title>{`${axis.label}: ${axis.score}/100 (${GRADE_LABEL_VI[axis.grade]})`}</title>
              {isSelected && (
                <circle
                  cx={x}
                  cy={y}
                  r={8.5}
                  fill={dotColor}
                  fillOpacity={0.25}
                />
              )}
              <circle
                cx={x}
                cy={y}
                r={isSelected ? 5 : 4}
                fill={dotColor}
                stroke={dark ? "#0f1218" : "#ffffff"}
                strokeWidth={1.6}
              />
              <text
                x={lp.x + dxBase}
                y={lp.y + dyBase}
                textAnchor={textAnchor}
                fontSize={10.5}
                fontWeight={isSelected ? 700 : 600}
                fill={isSelected ? "var(--accent)" : labelColor}
              >
                {axis.shortLabel}
              </text>
              <text
                x={lp.x + dxBase}
                y={lp.y + dyBase + 13}
                textAnchor={textAnchor}
                fontSize={10}
                fontWeight={700}
                fill={dotColor || subLabelColor}
              >
                {axis.score}đ
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

// ============================================================================
// Main Panel Component
// ============================================================================

export const TacticalSynergyPanel: React.FC<TacticalSynergyPanelProps> = ({
  dark,
  connected,
  formationId,
  assignments,
  allPlayers,
  onOpenEntity,
}) => {
  const [languagesByRefKey, setLanguagesByRefKey] = useState<
    Record<string, string[]>
  >({});
  const [languagesByUid, setLanguagesByUid] = useState<
    Record<number, string[]>
  >({});
  const [langLoading, setLangLoading] = useState(false);
  const [langScannedCount, setLangScannedCount] = useState(0);
  const [langError, setLangError] = useState<string | null>(null);
  const [selectedAxisId, setSelectedAxisId] = useState<SynergyAxisId | null>(
    null
  );

  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchSeqRef.current += 1;
    };
  }, []);

  const starterPlayers = useMemo(
    () =>
      assignments
        .map((a) => a.starter?.player)
        .filter((p): p is TacticalPlayer => Boolean(p)),
    [assignments]
  );

  const starterRefKeys = useMemo(
    () =>
      Array.from(
        new Set(
          starterPlayers
            .map((p) => (p.refKey || "").trim())
            .filter(Boolean)
        )
      ),
    [starterPlayers]
  );

  const starterKeysSignature = useMemo(
    () => [...starterRefKeys].sort().join("|"),
    [starterRefKeys]
  );

  const fetchRamLanguages = useCallback(
    async (refKeys: string[]) => {
      if (!connected || refKeys.length === 0) return;

      const seq = ++fetchSeqRef.current;
      setLangLoading(true);
      setLangError(null);

      try {
        const res = await bridgeApi.getRamPersonLanguages({ refKeys });
        if (!mountedRef.current || fetchSeqRef.current !== seq) return;

        if (!res || (!res.ok && (!Array.isArray(res.items) || res.items.length === 0))) {
          setLangError(
            res?.error || "Không thể đọc dữ liệu ngôn ngữ từ RAM FM27."
          );
          return;
        }

        const maps = buildLanguageMapsFromRamItems(res.items);
        setLanguagesByRefKey(maps.languagesByRefKey);
        setLanguagesByUid(maps.languagesByUid);
        setLangScannedCount(res.items.length);
      } catch (err) {
        if (!mountedRef.current || fetchSeqRef.current !== seq) return;
        setLangError(
          err instanceof Error
            ? err.message
            : "Lỗi kết nối khi quét ngôn ngữ RAM."
        );
      } finally {
        if (mountedRef.current && fetchSeqRef.current === seq) {
          setLangLoading(false);
        }
      }
    },
    [connected]
  );

  // Auto-fetch live RAM spoken languages whenever connected and XI changes
  useEffect(() => {
    if (!connected || !starterKeysSignature) return;
    const keys = starterKeysSignature.split("|").filter(Boolean);
    if (keys.length === 0) return;
    void fetchRamLanguages(keys);
  }, [connected, starterKeysSignature, fetchRamLanguages]);

  const report = useMemo(
    () =>
      computeTacticalSynergy({
        formationId,
        assignments,
        allPlayers,
        languagesByRefKey,
        languagesByUid,
      }),
    [formationId, assignments, allPlayers, languagesByRefKey, languagesByUid]
  );

  const formationDef = FORMATIONS[formationId];
  const axisShortLabelById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of report.axes) {
      map[a.id] = a.shortLabel;
    }
    return map;
  }, [report.axes]);

  const passingAxesCount = useMemo(
    () => report.axes.filter((a) => a.score >= 68).length,
    [report.axes]
  );
  const highRecCount = useMemo(
    () => report.recommendations.filter((r) => r.severity === "high").length,
    [report.recommendations]
  );
  const mediumRecCount = useMemo(
    () => report.recommendations.filter((r) => r.severity === "medium").length,
    [report.recommendations]
  );

  const hasStarters = starterPlayers.length > 0;

  if (!hasStarters) {
    return (
      <div className="surface-card rounded-2xl p-8 text-center space-y-2 animate-enter">
        <div className="w-11 h-11 rounded-2xl bg-accent-soft text-accent flex items-center justify-center mx-auto">
          <Sparkles className="w-5 h-5" />
        </div>
        <h3 className="text-[14px] font-bold ink-primary">
          Xưởng Ăn ý &amp; Cân bằng Tuyến
        </h3>
        <p className="text-[12px] ink-secondary max-w-md mx-auto">
          Chưa có đội hình xuất phát nào được phân bổ. Hãy chọn sơ đồ hoặc quét
          dữ liệu đội hình FM27 ở tab Chiến thuật để phân tích 6 trục ăn ý.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3.5 animate-enter">
      {/* ==================== Hero Strip + 6-Axis Radar ==================== */}
      <section className="surface-hero rounded-2xl p-4 sm:p-5">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-center">
          {/* Left: Overall Score, Badges & KPIs */}
          <div className="xl:col-span-7 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent-soft text-accent text-[11px] font-bold">
                    <Sparkles className="w-3.5 h-3.5" />
                    Xưởng Ăn ý &amp; Cân bằng Tuyến
                  </span>
                  {formationDef && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full surface-elevated text-[11px] font-semibold ink-primary">
                      <Layers className="w-3 h-3 text-accent" />
                      {formationDef.name}
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${
                      report.dominantLanguage
                        ? dark
                          ? "bg-emerald-500/18 text-emerald-300"
                          : "bg-emerald-500/14 text-emerald-700"
                        : "surface-well ink-muted"
                    }`}
                  >
                    <Globe className="w-3 h-3" />
                    {langLoading
                      ? "Đang quét RAM..."
                      : report.dominantLanguage
                      ? `RAM Ngôn ngữ: ${langScannedCount}/${starterPlayers.length}`
                      : connected
                      ? "Chưa có dữ liệu ngôn ngữ"
                      : "Chế độ Ngoại tuyến"}
                  </span>
                </div>
                <h2 className="text-[16px] sm:text-[18px] font-extrabold tracking-tight ink-primary">
                  Kiểm toán Độ Ăn ý Chiến thuật 6 Trục
                </h2>
              </div>

              <button
                type="button"
                disabled={!connected || langLoading || starterRefKeys.length === 0}
                onClick={() => void fetchRamLanguages(starterRefKeys)}
                title={
                  connected
                    ? "Đọc lại danh sách ngôn ngữ của 11 cầu thủ đá chính trực tiếp từ RAM FM27"
                    : "Cần kết nối FM27 Bridge để quét ngôn ngữ RAM"
                }
                className="btn-tonal h-8 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
              >
                {langLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-accent" />
                )}
                <span>Quét lại Ngôn ngữ RAM</span>
              </button>
            </div>

            {/* Overall Score Ring + Verdict */}
            <div className="surface-well rounded-2xl p-3.5 flex flex-wrap sm:flex-nowrap items-center gap-4">
              <ScoreRing
                score={report.overallScore}
                grade={report.overallGrade}
                dark={dark}
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[16px] font-extrabold ink-primary tracking-tight">
                    {report.overallLabel}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${getGradeBadgeClass(
                      report.overallGrade,
                      dark
                    )}`}
                  >
                    {GRADE_LABEL_VI[report.overallGrade]}
                  </span>
                </div>
                <p className="text-[12px] ink-secondary leading-relaxed">
                  Tổng hợp trọng số từ cặp trung vệ, tách làn hai cánh, tam giác
                  tuyến giữa, cầu nối kiến tạo → dứt điểm, ngôn ngữ giao tiếp
                  RAM và cơ cấu độ tuổi / thủ lĩnh của {starterPlayers.length}{" "}
                  cầu thủ đá chính.
                </p>
                {langError && (
                  <div
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                      dark
                        ? "bg-amber-500/18 text-amber-300"
                        : "bg-amber-500/14 text-amber-800"
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{langError}</span>
                  </div>
                )}
              </div>
            </div>

            {/* 3 Quick KPI Tiles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="surface-well rounded-xl p-3 space-y-1">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                  Trục đạt chuẩn (≥68đ)
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[18px] font-extrabold tabular-nums ink-primary">
                    {passingAxesCount}/6
                  </span>
                  <span className="text-[11px] font-semibold ink-secondary">
                    {passingAxesCount === 6
                      ? "Đồng đều"
                      : `${6 - passingAxesCount} trục cần xử lý`}
                  </span>
                </div>
              </div>

              <div className="surface-well rounded-xl p-3 space-y-1">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                  Ngôn ngữ chung XI
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[15px] font-extrabold ink-primary truncate">
                    {report.dominantLanguage ?? "Chờ quét RAM"}
                  </span>
                  {report.dominantLanguage && (
                    <span className="text-[12px] font-bold tabular-nums text-accent shrink-0">
                      {report.sharedLanguageCoveragePct}%
                    </span>
                  )}
                </div>
              </div>

              <div className="surface-well rounded-xl p-3 space-y-1">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                  Khuyến nghị xử lý
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[18px] font-extrabold tabular-nums ink-primary">
                    {report.recommendations.length}
                  </span>
                  <span className="text-[11px] font-semibold ink-secondary tabular-nums">
                    {highRecCount > 0
                      ? `${highRecCount} ưu tiên cao`
                      : mediumRecCount > 0
                      ? `${mediumRecCount} cần tối ưu`
                      : "An toàn"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: 6-Axis Hexagonal Radar */}
          <div className="xl:col-span-5">
            <SynergyHexRadar
              axes={report.axes}
              dark={dark}
              selectedAxisId={selectedAxisId}
              onSelectAxis={(id) =>
                setSelectedAxisId((prev) => (prev === id ? null : id))
              }
            />
          </div>
        </div>
      </section>

      {/* ==================== Isolated Language Warning Strip ==================== */}
      {report.isolatedPlayers.length > 0 && (
        <section className="surface-card rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  dark
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-amber-500/15 text-amber-800"
                }`}
              >
                <Languages className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[13px] font-bold ink-primary">
                    Cảnh báo Cô lập Ngôn ngữ ({report.isolatedPlayers.length}{" "}
                    cầu thủ)
                  </h3>
                  {report.dominantLanguage && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                        dark
                          ? "bg-amber-500/18 text-amber-300"
                          : "bg-amber-500/14 text-amber-800"
                      }`}
                    >
                      Chưa nói được {report.dominantLanguage}
                    </span>
                  )}
                </div>
                <p className="text-[11.5px] ink-secondary mt-0.5">
                  Nhấp vào từng cầu thủ để mở Hồ sơ Chỉnh sửa (Entity Editor)
                  kiểm tra hoặc bổ sung ngôn ngữ giao tiếp chung.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {report.isolatedPlayers.map((p) => (
              <button
                key={p.refKey}
                type="button"
                onClick={() => onOpenEntity(p.refKey, p.name)}
                className="surface-elevated hover:bg-accent-soft hover:text-accent rounded-xl px-2.5 py-1.5 text-left transition-colors cursor-pointer inline-flex items-center gap-2 group"
              >
                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold surface-well ink-secondary">
                  {p.position}
                </span>
                <span className="text-[12px] font-bold ink-primary group-hover:text-accent">
                  {p.name}
                </span>
                <span className="text-[10.5px] ink-muted">
                  {p.languages.length > 0
                    ? p.languages.slice(0, 2).join(", ")
                    : "Chưa rõ ngôn ngữ"}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 ink-muted group-hover:text-accent shrink-0" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ==================== 6-Axis Breakdown Grid (2 Columns Desktop) ==================== */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {report.axes.map((axis) => {
          const isSelected = selectedAxisId === axis.id;
          return (
            <div
              key={axis.id}
              onClick={() =>
                setSelectedAxisId((prev) => (prev === axis.id ? null : axis.id))
              }
              className={`surface-card rounded-2xl p-4 space-y-2.5 transition-all cursor-pointer ${
                isSelected ? "ring-2 ring-[var(--accent)]/45" : ""
              }`}
            >
              {/* Card Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${getGradeBadgeClass(
                      axis.grade,
                      dark
                    )}`}
                  >
                    {getAxisIcon(axis.id)}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[13px] font-bold ink-primary truncate">
                      {axis.label}
                    </h3>
                    <span
                      className={`inline-block mt-0.5 px-2 py-0.2 rounded-full text-[10px] font-bold ${getGradeBadgeClass(
                        axis.grade,
                        dark
                      )}`}
                    >
                      {GRADE_LABEL_VI[axis.grade]}
                    </span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-[18px] font-extrabold tabular-nums ink-primary leading-none">
                    {axis.score}
                  </div>
                  <div className="text-[10px] ink-muted tabular-nums mt-0.5">
                    / 100
                  </div>
                </div>
              </div>

              {/* Score Bar */}
              <div className="h-2 w-full rounded-full surface-well overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${getGradeBarClass(
                    axis.grade
                  )}`}
                  style={{ width: `${Math.max(4, Math.min(100, axis.score))}%` }}
                />
              </div>

              {/* Summary Verdict */}
              <p className="text-[12px] ink-secondary leading-relaxed">
                {axis.summary}
              </p>

              {/* Highlights & Warnings */}
              {(axis.highlights.length > 0 || axis.warnings.length > 0) && (
                <div className="space-y-1.5 pt-0.5">
                  {axis.highlights.map((h, i) => (
                    <div
                      key={`hl_${axis.id}_${i}`}
                      className="surface-well rounded-xl px-2.5 py-1.5 flex items-start gap-2 text-[11.5px] ink-secondary"
                    >
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                          dark ? "text-emerald-400" : "text-emerald-600"
                        }`}
                      />
                      <span className="leading-snug">{h}</span>
                    </div>
                  ))}
                  {axis.warnings.map((w, i) => (
                    <div
                      key={`wn_${axis.id}_${i}`}
                      className={`rounded-xl px-2.5 py-1.5 flex items-start gap-2 text-[11.5px] ${
                        dark
                          ? "bg-amber-500/14 text-amber-200"
                          : "bg-amber-500/12 text-amber-900"
                      }`}
                    >
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                          dark ? "text-amber-300" : "text-amber-700"
                        }`}
                      />
                      <span className="leading-snug">{w}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* ==================== Actionable Recommendations List ==================== */}
      <section className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-[13.5px] font-bold ink-primary">
                Khuyến nghị Tối ưu Ăn ý &amp; Nhân sự
              </h3>
              <p className="text-[11px] ink-muted">
                Sắp xếp theo mức độ ưu tiên từ cao xuống thấp để xử lý lỗ hổng
                chiến thuật hiệu quả nhất.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-semibold">
            {highRecCount > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full tabular-nums ${getSeverityBadgeClass(
                  "high",
                  dark
                )}`}
              >
                {highRecCount} Ưu tiên cao
              </span>
            )}
            {mediumRecCount > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full tabular-nums ${getSeverityBadgeClass(
                  "medium",
                  dark
                )}`}
              >
                {mediumRecCount} Cần tối ưu
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full surface-well ink-secondary tabular-nums">
              Tổng {report.recommendations.length}
            </span>
          </div>
        </div>

        {report.recommendations.length === 0 ? (
          <div className="surface-well rounded-xl py-7 px-4 text-center space-y-1.5">
            <CheckCircle2
              className={`w-6 h-6 mx-auto ${
                dark ? "text-emerald-400" : "text-emerald-600"
              }`}
            />
            <div className="text-[13px] font-bold ink-primary">
              Đội hình đang đạt độ ăn ý tối ưu!
            </div>
            <div className="text-[11.5px] ink-muted">
              Không phát hiện lỗ hổng nghiêm trọng nào trên cả 6 trục chiến thuật
              và giao tiếp.
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {report.recommendations.map((rec) => (
              <div
                key={rec.id}
                className="surface-well rounded-xl p-3 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${getSeverityBadgeClass(
                        rec.severity,
                        dark
                      )}`}
                    >
                      {SEVERITY_LABEL_VI[rec.severity]}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold surface-elevated ink-secondary shrink-0">
                      {axisShortLabelById[rec.axisId] ?? rec.axisId}
                    </span>
                    <span className="text-[12.5px] font-bold ink-primary">
                      {rec.title}
                    </span>
                  </div>
                </div>

                <p className="text-[11.5px] ink-secondary leading-relaxed">
                  {rec.detail}
                </p>

                {rec.affectedPlayers && rec.affectedPlayers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold ink-muted mr-0.5">
                      <Users className="w-3 h-3" />
                      Liên quan:
                    </span>
                    {rec.affectedPlayers.map((p) => (
                      <button
                        key={`${rec.id}_${p.refKey}`}
                        type="button"
                        onClick={() => onOpenEntity(p.refKey, p.name)}
                        className="surface-elevated hover:bg-accent-soft hover:text-accent rounded-lg px-2 py-1 text-[11px] font-semibold ink-primary transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <span>{p.name}</span>
                        <ArrowUpRight className="w-3 h-3 opacity-75" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {allPlayers.length > starterPlayers.length && (
          <div className="flex items-center gap-1.5 text-[11px] ink-muted pt-1 px-0.5">
            <Info className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>
              Đang đánh giá {starterPlayers.length} đá chính từ tổng{" "}
              {allPlayers.length} cầu thủ trong đội hình hiện tại.
            </span>
          </div>
        )}
      </section>
    </div>
  );
};
