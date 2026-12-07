import React, { useId, useMemo, useState } from "react";
import { Crosshair, ShieldAlert, Sparkles, Users } from "lucide-react";
import {
  classifyPersonality,
  detectToxicInfluences,
  getHierarchyWeight,
  type DynamicsPlayer,
  type PersonalityArchetype,
} from "../../utils/dynamicsOptimizer";

export interface PersonalityScatterChartProps {
  players: DynamicsPlayer[];
  dark: boolean;
  onOpenPlayer?: (refKey: string, name: string) => void;
}

type ScatterModeId = "pro_amb" | "pre_det" | "pro_con";
type HealthCategory = "mentor" | "solid" | "mixed" | "toxic";
type InfluenceLevel = "leader" | "high" | "influential" | "other";

interface AxisPreset {
  id: ScatterModeId;
  label: string;
  shortLabel: string;
  xKey: "professionalism" | "pressure";
  yKey: "ambition" | "determination" | "controversy";
  xLabel: string;
  yLabel: string;
  xShort: string;
  yShort: string;
  invertY: boolean;
  quadLabels: {
    topLeft: string;
    topRight: string;
    bottomLeft: string;
    bottomRight: string;
  };
  description: string;
}

const AXIS_PRESETS: AxisPreset[] = [
  {
    id: "pro_amb",
    label: "Chuyên nghiệp × Tham vọng",
    shortLabel: "PRO × AMB",
    xKey: "professionalism",
    yKey: "ambition",
    xLabel: "Chuyên nghiệp (PRO)",
    yLabel: "Tham vọng (AMB)",
    xShort: "PRO",
    yShort: "AMB",
    invertY: false,
    quadLabels: {
      topRight: "Mentor Vàng",
      topLeft: "Tham vọng • Kỷ luật thấp",
      bottomRight: "Kỷ luật • Ít tham vọng",
      bottomLeft: "Cảnh báo Độc hại",
    },
    description: "Động cơ phát triển PA dài hạn và thái độ tập luyện của toàn đội.",
  },
  {
    id: "pre_det",
    label: "Bản lĩnh × Quyết tâm",
    shortLabel: "PRE × DET",
    xKey: "pressure",
    yKey: "determination",
    xLabel: "Bản lĩnh chịu áp lực (PRE)",
    yLabel: "Quyết tâm (DET)",
    xShort: "PRE",
    yShort: "DET",
    invertY: false,
    quadLabels: {
      topRight: "Mentor Vàng",
      topLeft: "Quyết tâm • Dễ khớp tâm lý",
      bottomRight: "Bản lĩnh • Thiếu bùng nổ",
      bottomLeft: "Cảnh báo Độc hại",
    },
    description: "Khả năng chịu nhiệt trận cầu lớn và tinh thần lội ngược dòng.",
  },
  {
    id: "pro_con",
    label: "Chuyên nghiệp × Gây rối",
    shortLabel: "PRO × CON",
    xKey: "professionalism",
    yKey: "controversy",
    xLabel: "Chuyên nghiệp (PRO)",
    yLabel: "Gây rối / Tranh cãi (CON)",
    xShort: "PRO",
    yShort: "CON",
    invertY: true,
    quadLabels: {
      topLeft: "Cảnh báo Độc hại",
      topRight: "Kỷ luật • Dễ tranh cãi",
      bottomRight: "Mentor Vàng",
      bottomLeft: "Hời hợt • Ít va chạm",
    },
    description: "Vùng nguy hiểm đảo ngược ở góc trên-trái: kỷ luật kém kèm tranh cãi cao.",
  },
];

const HEALTH_META: Record<
  HealthCategory,
  { label: string; color: string; pillDark: string; pillLight: string }
> = {
  mentor: {
    label: "Hình mẫu / Mentor",
    color: "#22d36b",
    pillDark: "bg-emerald-500/18 text-emerald-300",
    pillLight: "bg-emerald-500/14 text-emerald-700",
  },
  solid: {
    label: "Ổn định",
    color: "#38bdf8",
    pillDark: "bg-sky-500/18 text-sky-300",
    pillLight: "bg-sky-500/14 text-sky-700",
  },
  mixed: {
    label: "Trung tính",
    color: "#f4b731",
    pillDark: "bg-amber-500/18 text-amber-300",
    pillLight: "bg-amber-500/14 text-amber-700",
  },
  toxic: {
    label: "Cảnh báo / Độc hại",
    color: "#fb7185",
    pillDark: "bg-rose-500/20 text-rose-300",
    pillLight: "bg-rose-500/14 text-rose-700",
  },
};

const INFLUENCE_META: Record<
  InfluenceLevel,
  { label: string; radius: number; hasHalo: boolean }
> = {
  leader: { label: "Thủ lĩnh đội", radius: 9.2, hasHalo: true },
  high: { label: "Ảnh hưởng lớn", radius: 7.4, hasHalo: false },
  influential: { label: "Có tiếng nói", radius: 5.9, hasHalo: false },
  other: { label: "Thành viên", radius: 4.5, hasHalo: false },
};

interface PlottedPlayer {
  player: DynamicsPlayer;
  archetype: PersonalityArchetype;
  health: HealthCategory;
  influence: InfluenceLevel;
  influenceLabel: string;
  radius: number;
  hasHalo: boolean;
  rawX: number;
  rawY: number;
  plotX: number;
  plotY: number;
  svgX: number;
  svgY: number;
  inMentorZone: boolean;
  inToxicZone: boolean;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicJitter(idKey: string): { dx: number; dy: number } {
  const h1 = hashSeed(`${idKey}::jx`);
  const h2 = hashSeed(`${idKey}::jy`);
  const nx = (h1 % 10001) / 10000;
  const ny = (h2 % 10001) / 10000;
  return {
    dx: (nx * 2 - 1) * 0.18,
    dy: (ny * 2 - 1) * 0.18,
  };
}

function resolveInfluenceLevel(p: DynamicsPlayer): InfluenceLevel {
  const raw = (p.hierarchyTier || p.squadInfluence || "").toLowerCase();
  if (
    raw.includes("team leader") ||
    raw.includes("thủ lĩnh") ||
    raw.includes("captain") ||
    raw.includes("đội trưởng")
  ) {
    return "leader";
  }
  if (raw.includes("highly influential") || raw.includes("ảnh hưởng lớn")) {
    return "high";
  }
  if (raw.includes("influential") || raw.includes("có tiếng nói")) {
    return "influential";
  }
  if (raw.includes("other") || raw.includes("trẻ") || raw.includes("mới") || raw.includes("fringe")) {
    return "other";
  }
  const weight = getHierarchyWeight(raw, p.age, p.leadership);
  if (weight >= 0.94) return "leader";
  if (weight >= 0.78) return "high";
  if (weight >= 0.58) return "influential";
  return "other";
}

function shortSurname(fullName: string): string {
  const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const last = parts[parts.length - 1];
  return last.length > 12 ? `${last.slice(0, 11)}…` : last;
}

function getStatBarColor(val: number, invert = false): string {
  if (val <= 0) return "var(--ink-muted)";
  if (invert) {
    if (val >= 15) return "#fb7185";
    if (val >= 11) return "#f4b731";
    return "#22d36b";
  }
  if (val >= 16) return "#22d36b";
  if (val >= 13) return "#38bdf8";
  if (val >= 9) return "#f4b731";
  return "#fb7185";
}

// SVG Coordinate Geometry
const VB_W = 760;
const VB_H = 384;
const PAD = { left: 52, right: 22, top: 20, bottom: 44 };
const PLOT_W = VB_W - PAD.left - PAD.right;
const PLOT_H = VB_H - PAD.top - PAD.bottom;
const DOMAIN_MIN = 0.5;
const DOMAIN_MAX = 20.5;
const DOMAIN_SPAN = DOMAIN_MAX - DOMAIN_MIN;
const SPLIT_VAL = 10.5;
const TICKS = [1, 5, 10, 15, 20] as const;

function valToSvgX(val: number): number {
  return PAD.left + ((val - DOMAIN_MIN) / DOMAIN_SPAN) * PLOT_W;
}

interface LabelRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PlacedLeaderLabel {
  refKey: string;
  text: string;
  x: number;
  y: number;
  textAnchor: "start" | "end" | "middle";
  health: HealthCategory;
}

function rectsOverlap(a: LabelRect, b: LabelRect, pad = 2.5): boolean {
  return !(
    a.right + pad <= b.left ||
    a.left - pad >= b.right ||
    a.bottom + pad <= b.top ||
    a.top - pad >= b.bottom
  );
}

function makeTextRect(
  x: number,
  y: number,
  anchor: "start" | "end" | "middle",
  text: string,
  fontSize = 9.2
): LabelRect {
  const w = Math.max(24, text.length * fontSize * 0.62 + 6);
  const h = fontSize + 3.5;
  const left = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
  return {
    left,
    right: left + w,
    top: y - fontSize * 0.85,
    bottom: y - fontSize * 0.85 + h,
  };
}

export function solveLeaderLabelPlacements(
  leaders: Array<{
    refKey: string;
    name: string;
    svgX: number;
    svgY: number;
    radius: number;
    health: HealthCategory;
  }>,
  bounds: { left: number; right: number; top: number; bottom: number },
  allDots: Array<{ refKey: string; svgX: number; svgY: number; radius: number }> = []
): PlacedLeaderLabel[] {
  const placed: PlacedLeaderLabel[] = [];
  const occupied: LabelRect[] = [];
  const obstacles = allDots.length > 0 ? allDots : leaders;

  for (const item of leaders) {
    const text = shortSurname(item.name);
    if (!text) continue;

    const r = item.radius;
    const candidates: Array<{ x: number; y: number; anchor: "start" | "end" | "middle" }> = [
      { x: item.svgX + r + 7, y: item.svgY + 3.2, anchor: "start" },
      { x: item.svgX - r - 7, y: item.svgY + 3.2, anchor: "end" },
      { x: item.svgX, y: item.svgY - r - 7.5, anchor: "middle" },
      { x: item.svgX, y: item.svgY + r + 14.5, anchor: "middle" },
      { x: item.svgX + r + 5, y: item.svgY - r - 5, anchor: "start" },
      { x: item.svgX - r - 5, y: item.svgY - r - 5, anchor: "end" },
      { x: item.svgX + r + 5, y: item.svgY + r + 13.5, anchor: "start" },
      { x: item.svgX - r - 5, y: item.svgY + r + 13.5, anchor: "end" },
    ];

    let best: { x: number; y: number; anchor: "start" | "end" | "middle"; rect: LabelRect; penalty: number } | null = null;

    for (let idx = 0; idx < candidates.length; idx++) {
      const c = candidates[idx];
      const rect = makeTextRect(c.x, c.y, c.anchor, text, 9.2);
      const outOfBounds =
        rect.left < bounds.left ||
        rect.right > bounds.right ||
        rect.top < bounds.top ||
        rect.bottom > bounds.bottom;

      let penalty = outOfBounds ? 1000 : idx * 0.5;
      for (const occ of occupied) {
        if (rectsOverlap(rect, occ, 3)) penalty += 500;
      }
      for (const other of obstacles) {
        if (other.refKey === item.refKey) continue;
        const dotRect: LabelRect = {
          left: other.svgX - other.radius - 3,
          right: other.svgX + other.radius + 3,
          top: other.svgY - other.radius - 3,
          bottom: other.svgY + other.radius + 3,
        };
        if (rectsOverlap(rect, dotRect, 2)) penalty += 140;
      }

      if (!best || penalty < best.penalty) {
        best = { ...c, rect, penalty };
      }
      if (penalty < 10) break;
    }

    if (best && best.penalty < 500) {
      occupied.push(best.rect);
      placed.push({
        refKey: item.refKey,
        text,
        x: best.x,
        y: best.y,
        textAnchor: best.anchor,
        health: item.health,
      });
    }
  }

  return placed;
}

function valToSvgY(val: number): number {
  return PAD.top + ((DOMAIN_MAX - val) / DOMAIN_SPAN) * PLOT_H;
}

export const PersonalityScatterChart: React.FC<PersonalityScatterChartProps> = React.memo(({
  players,
  dark,
  onOpenPlayer,
}) => {
  const uid = useId().replace(/:/g, "");
  const [modeId, setModeId] = useState<ScatterModeId>("pro_amb");
  const [healthFilter, setHealthFilter] = useState<HealthCategory | "all">("all");
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const preset = useMemo(
    () => AXIS_PRESETS.find((p) => p.id === modeId) ?? AXIS_PRESETS[0],
    [modeId]
  );

  const toxicRefSet = useMemo(() => {
    const warnings = detectToxicInfluences(players);
    return new Set(
      warnings
        .filter((w) => w.severity === "critical" || w.severity === "high" || w.archetype.tier === "risk")
        .map((w) => w.player.refKey)
    );
  }, [players]);

  const { plotted, hasAxisData, counts, mentorZoneCount, toxicZoneCount } = useMemo(() => {
    const list: PlottedPlayer[] = [];
    const healthCounts: Record<HealthCategory, number> = {
      mentor: 0,
      solid: 0,
      mixed: 0,
      toxic: 0,
    };
    let axisPopulated = false;
    let mZone = 0;
    let tZone = 0;

    for (const p of players) {
      const rawX = Number(p[preset.xKey] ?? 0);
      const rawY = Number(p[preset.yKey] ?? 0);
      if (rawX > 0 || rawY > 0) {
        axisPopulated = true;
      }
      if (rawX <= 0 && rawY <= 0) continue;

      const xBase = Math.max(1, Math.min(20, rawX > 0 ? rawX : 10));
      const yBase = Math.max(1, Math.min(20, rawY > 0 ? rawY : 10));
      const jitter = deterministicJitter(`${p.uid || 0}:${p.refKey || p.name}`);
      const plotX = Math.max(0.8, Math.min(20.2, xBase + jitter.dx));
      const plotY = Math.max(0.8, Math.min(20.2, yBase + jitter.dy));

      const archetype = classifyPersonality(p);
      const isToxic = toxicRefSet.has(p.refKey) || archetype.tier === "risk" || p.isUnhappy;
      let health: HealthCategory;
      if (isToxic) {
        health = "toxic";
      } else if (archetype.tier === "elite") {
        health = "mentor";
      } else if (archetype.tier === "good") {
        health = "solid";
      } else {
        health = "mixed";
      }
      healthCounts[health]++;

      const influence = resolveInfluenceLevel(p);
      const infMeta = INFLUENCE_META[influence];

      const inMentorZone = preset.invertY
        ? xBase >= 11 && yBase <= 10
        : xBase >= 11 && yBase >= 11;
      const inToxicZone = preset.invertY
        ? xBase <= 10 && yBase >= 11
        : xBase <= 10 && yBase <= 10;

      if (inMentorZone) mZone++;
      if (inToxicZone) tZone++;

      list.push({
        player: p,
        archetype,
        health,
        influence,
        influenceLabel: p.hierarchyTier?.trim() || infMeta.label,
        radius: infMeta.radius,
        hasHalo: infMeta.hasHalo,
        rawX: xBase,
        rawY: yBase,
        plotX,
        plotY,
        svgX: valToSvgX(plotX),
        svgY: valToSvgY(plotY),
        inMentorZone,
        inToxicZone,
      });
    }

    // Draw larger dots first so smaller overlapping dots remain hoverable on top
    list.sort((a, b) => b.radius - a.radius || b.player.ca - a.player.ca);

    return {
      plotted: list,
      hasAxisData: axisPopulated,
      counts: healthCounts,
      mentorZoneCount: mZone,
      toxicZoneCount: tZone,
    };
  }, [players, preset, toxicRefSet]);

  const hoveredItem = useMemo(() => {
    if (!hoveredKey) return null;
    return plotted.find((item) => item.player.refKey === hoveredKey) ?? null;
  }, [hoveredKey, plotted]);

  const placedLeaderLabels = useMemo(() => {
    const leaders = plotted
      .filter((item) => item.influence === "leader")
      .slice(0, 5)
      .map((item) => ({
        refKey: item.player.refKey,
        name: item.player.name,
        svgX: item.svgX,
        svgY: item.svgY,
        radius: item.radius,
        health: item.health,
      }));
    const allDots = plotted.map((item) => ({
      refKey: item.player.refKey,
      svgX: item.svgX,
      svgY: item.svgY,
      radius: item.radius,
    }));
    return solveLeaderLabelPlacements(
      leaders,
      {
        left: PAD.left + 4,
        right: PAD.left + PLOT_W - 4,
        top: PAD.top + 6,
        bottom: PAD.top + PLOT_H - 4,
      },
      allDots
    );
  }, [plotted]);

  const midX = valToSvgX(SPLIT_VAL);
  const midY = valToSvgY(SPLIT_VAL);

  // Place each quadrant watermark in its classic corner unless a player dot sits right on top of it
  const quadWatermarkPos = useMemo(() => {
    const pickClearSlot = (
      text: string,
      slots: Array<{ x: number; y: number; anchor: "start" | "end" }>
    ) => {
      let best = slots[0];
      let bestHits = Infinity;
      for (const slot of slots) {
        const box = makeTextRect(slot.x, slot.y, slot.anchor, text, 10);
        let hits = 0;
        for (const item of plotted) {
          const dotRect: LabelRect = {
            left: item.svgX - item.radius - 3,
            right: item.svgX + item.radius + 3,
            top: item.svgY - item.radius - 3,
            bottom: item.svgY + item.radius + 3,
          };
          if (rectsOverlap(box, dotRect, 2)) hits++;
        }
        if (hits < bestHits) {
          bestHits = hits;
          best = slot;
        }
        if (hits === 0) break;
      }
      return { ...best, overlapped: bestHits > 0 };
    };

    return {
      topLeft: pickClearSlot(preset.quadLabels.topLeft, [
        { x: PAD.left + 12, y: PAD.top + 19, anchor: "start" },
        { x: midX - 10, y: PAD.top + 19, anchor: "end" },
        { x: PAD.left + 12, y: midY - 10, anchor: "start" },
      ]),
      topRight: pickClearSlot(preset.quadLabels.topRight, [
        { x: PAD.left + PLOT_W - 12, y: PAD.top + 19, anchor: "end" },
        { x: midX + 10, y: PAD.top + 19, anchor: "start" },
        { x: PAD.left + PLOT_W - 12, y: midY - 10, anchor: "end" },
      ]),
      bottomLeft: pickClearSlot(preset.quadLabels.bottomLeft, [
        { x: PAD.left + 12, y: PAD.top + PLOT_H - 11, anchor: "start" },
        { x: midX - 10, y: PAD.top + PLOT_H - 11, anchor: "end" },
        { x: PAD.left + 12, y: midY + 17, anchor: "start" },
      ]),
      bottomRight: pickClearSlot(preset.quadLabels.bottomRight, [
        { x: PAD.left + PLOT_W - 12, y: PAD.top + PLOT_H - 11, anchor: "end" },
        { x: midX + 10, y: PAD.top + PLOT_H - 11, anchor: "start" },
        { x: PAD.left + PLOT_W - 12, y: midY + 17, anchor: "end" },
      ]),
    };
  }, [plotted, preset.quadLabels, midX, midY]);
  const clipPlotId = `psc-plot-${uid}`;
  const mentorGradId = `psc-mentor-${uid}`;
  const toxicGradId = `psc-toxic-${uid}`;

  const mentorRect = preset.invertY
    ? { x: midX, y: midY, w: PAD.left + PLOT_W - midX, h: PAD.top + PLOT_H - midY }
    : { x: midX, y: PAD.top, w: PAD.left + PLOT_W - midX, h: midY - PAD.top };

  const toxicRect = preset.invertY
    ? { x: PAD.left, y: PAD.top, w: midX - PAD.left, h: midY - PAD.top }
    : { x: PAD.left, y: midY, w: midX - PAD.left, h: PAD.top + PLOT_H - midY };

  // Compute smart floating tooltip anchor in percentages of SVG box
  const tooltipPos = useMemo(() => {
    if (!hoveredItem) return null;
    const xPct = (hoveredItem.svgX / VB_W) * 100;
    const yPct = (hoveredItem.svgY / VB_H) * 100;
    const flipLeft = xPct > 58;
    const flipUp = yPct > 56;
    return { xPct, yPct, flipLeft, flipUp };
  }, [hoveredItem]);

  return (
    <section className="surface-card rounded-2xl p-5 flex flex-col gap-4">
      {/* Header + 3-Mode Preset Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-accent-soft flex items-center justify-center text-accent">
            <Crosshair className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold ink-primary tracking-tight">
                Bản đồ Tính cách Ẩn &amp; Phòng thay đồ
              </h2>
              {hasAxisData && (
                <span className="rounded-full surface-well px-2 py-0.5 text-[10px] font-bold tabular-nums ink-secondary">
                  {plotted.length} cầu thủ
                </span>
              )}
            </div>
            <p className="text-xs ink-secondary mt-0.5">{preset.description}</p>
          </div>
        </div>

        {/* 3-Mode Axis Preset Switcher */}
        <div className="surface-well rounded-xl p-1 inline-flex flex-wrap gap-1">
          {AXIS_PRESETS.map((opt) => {
            const active = opt.id === modeId;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setModeId(opt.id);
                  setHoveredKey(null);
                }}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-all cursor-pointer ${
                  active ? "bg-accent" : "btn-ghost"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Health Filter Chips + Quadrant Summary */}
      {hasAxisData && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setHealthFilter("all")}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer tabular-nums ${
                healthFilter === "all"
                  ? "surface-elevated ink-primary"
                  : "btn-ghost text-[11px]"
              }`}
            >
              Tất cả ({plotted.length})
            </button>
            {(["mentor", "solid", "mixed", "toxic"] as HealthCategory[]).map((cat) => {
              const meta = HEALTH_META[cat];
              const isSelected = healthFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setHealthFilter((prev) => (prev === cat ? "all" : cat))}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer tabular-nums ${
                    isSelected
                      ? dark
                        ? meta.pillDark
                        : meta.pillLight
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span>{meta.label}</span>
                  <span className="opacity-80">{counts[cat]}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                dark ? "bg-emerald-500/16 text-emerald-300" : "bg-emerald-500/12 text-emerald-700"
              }`}
            >
              <Sparkles className="h-3 w-3" />
              Vùng Mentor Vàng: {mentorZoneCount}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                toxicZoneCount > 0
                  ? dark
                    ? "bg-rose-500/18 text-rose-300"
                    : "bg-rose-500/14 text-rose-700"
                  : "surface-well ink-muted"
              }`}
            >
              <ShieldAlert className="h-3 w-3" />
              Vùng Độc hại: {toxicZoneCount}
            </span>
          </div>
        </div>
      )}

      {/* Scatter Plot Canvas */}
      {!hasAxisData ? (
        <div className="surface-well rounded-2xl p-8 flex flex-col items-center justify-center text-center gap-2.5">
          <div className="h-11 w-11 rounded-2xl surface-elevated flex items-center justify-center text-accent">
            <Users className="h-5 w-5" />
          </div>
          <div className="text-sm font-bold ink-primary">
            Chưa có dữ liệu chỉ số ẩn 1–20 cho bản đồ tính cách
          </div>
          <p className="text-xs ink-secondary max-w-lg leading-relaxed">
            Bản đồ phân vùng <strong className="ink-primary">Mentor Vàng</strong> và{" "}
            <strong className="ink-primary">Cảnh báo Độc hại</strong> theo cặp trục{" "}
            <span className="font-semibold ink-primary">{preset.label}</span> sẽ tự động hiển thị
            khi Bridge v6.0 đọc trực tiếp chỉ số ẩn phòng thay đồ từ FM27.
          </p>
        </div>
      ) : (
        <div
          className="relative w-full select-none"
          onMouseLeave={() => setHoveredKey(null)}
        >
          <svg
            viewBox={`0 0 ${VB_W} ${VB_H}`}
            className="w-full h-auto block overflow-visible"
            role="img"
            aria-label={`Biểu đồ phân tán ${preset.label}`}
          >
            <defs>
              <clipPath id={clipPlotId}>
                <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} rx={14} />
              </clipPath>

              <linearGradient
                id={mentorGradId}
                x1={preset.invertY ? "0%" : "0%"}
                y1={preset.invertY ? "0%" : "100%"}
                x2="100%"
                y2={preset.invertY ? "100%" : "0%"}
              >
                <stop
                  offset="0%"
                  stopColor="#22d36b"
                  stopOpacity={dark ? 0.03 : 0.03}
                />
                <stop
                  offset="100%"
                  stopColor="#22d36b"
                  stopOpacity={dark ? 0.16 : 0.13}
                />
              </linearGradient>

              <linearGradient
                id={toxicGradId}
                x1="100%"
                y1={preset.invertY ? "100%" : "0%"}
                x2="0%"
                y2={preset.invertY ? "0%" : "100%"}
              >
                <stop
                  offset="0%"
                  stopColor="#fb7185"
                  stopOpacity={dark ? 0.03 : 0.03}
                />
                <stop
                  offset="100%"
                  stopColor="#fb7185"
                  stopOpacity={dark ? 0.17 : 0.13}
                />
              </linearGradient>
            </defs>

            {/* Base Tonal Plot Well */}
            <rect
              x={PAD.left}
              y={PAD.top}
              width={PLOT_W}
              height={PLOT_H}
              rx={14}
              fill="var(--bg-well)"
            />

            {/* Clipped Quadrant Tints & Gridlines */}
            <g clipPath={`url(#${clipPlotId})`}>
              {/* Mentor Vàng Quadrant Highlight */}
              <rect
                x={mentorRect.x}
                y={mentorRect.y}
                width={mentorRect.w}
                height={mentorRect.h}
                fill={`url(#${mentorGradId})`}
              />

              {/* Cảnh báo Độc hại Quadrant Highlight */}
              <rect
                x={toxicRect.x}
                y={toxicRect.y}
                width={toxicRect.w}
                height={toxicRect.h}
                fill={`url(#${toxicGradId})`}
              />

              {/* Subtle Scale Gridlines (1, 5, 10, 15, 20) */}
              {TICKS.map((t) => {
                const gx = valToSvgX(t);
                const gy = valToSvgY(t);
                return (
                  <g key={`grid-${t}`}>
                    <line
                      x1={gx}
                      y1={PAD.top}
                      x2={gx}
                      y2={PAD.top + PLOT_H}
                      stroke="var(--ink-muted)"
                      strokeOpacity={dark ? 0.14 : 0.16}
                      strokeWidth={1}
                    />
                    <line
                      x1={PAD.left}
                      y1={gy}
                      x2={PAD.left + PLOT_W}
                      y2={gy}
                      stroke="var(--ink-muted)"
                      strokeOpacity={dark ? 0.14 : 0.16}
                      strokeWidth={1}
                    />
                  </g>
                );
              })}

              {/* Quadrant Mid-Split Crosshairs (10.5) */}
              <line
                x1={midX}
                y1={PAD.top}
                x2={midX}
                y2={PAD.top + PLOT_H}
                stroke="var(--ink-secondary)"
                strokeOpacity={dark ? 0.28 : 0.26}
                strokeWidth={1.1}
                strokeDasharray="4 4"
              />
              <line
                x1={PAD.left}
                y1={midY}
                x2={PAD.left + PLOT_W}
                y2={midY}
                stroke="var(--ink-secondary)"
                strokeOpacity={dark ? 0.28 : 0.26}
                strokeWidth={1.1}
                strokeDasharray="4 4"
              />

              {/* Corner Quadrant Watermark Labels (Auto-dodging occupied corners) */}
              {/* Top-Left */}
              <text
                x={quadWatermarkPos.topLeft.x}
                y={quadWatermarkPos.topLeft.y}
                textAnchor={quadWatermarkPos.topLeft.anchor}
                fontSize={10}
                fontWeight={preset.invertY ? 800 : 600}
                fill={preset.invertY ? (dark ? "#fda4af" : "#be123c") : "var(--ink-muted)"}
                fillOpacity={
                  quadWatermarkPos.topLeft.overlapped
                    ? 0.42
                    : preset.invertY
                    ? 0.92
                    : 0.72
                }
              >
                {preset.quadLabels.topLeft}
              </text>

              {/* Top-Right */}
              <text
                x={quadWatermarkPos.topRight.x}
                y={quadWatermarkPos.topRight.y}
                textAnchor={quadWatermarkPos.topRight.anchor}
                fontSize={10}
                fontWeight={!preset.invertY ? 800 : 600}
                fill={!preset.invertY ? (dark ? "#6ee7b7" : "#047857") : "var(--ink-muted)"}
                fillOpacity={
                  quadWatermarkPos.topRight.overlapped
                    ? 0.42
                    : !preset.invertY
                    ? 0.94
                    : 0.72
                }
              >
                {preset.quadLabels.topRight}
              </text>

              {/* Bottom-Left */}
              <text
                x={quadWatermarkPos.bottomLeft.x}
                y={quadWatermarkPos.bottomLeft.y}
                textAnchor={quadWatermarkPos.bottomLeft.anchor}
                fontSize={10}
                fontWeight={!preset.invertY ? 800 : 600}
                fill={!preset.invertY ? (dark ? "#fda4af" : "#be123c") : "var(--ink-muted)"}
                fillOpacity={
                  quadWatermarkPos.bottomLeft.overlapped
                    ? 0.42
                    : !preset.invertY
                    ? 0.92
                    : 0.72
                }
              >
                {preset.quadLabels.bottomLeft}
              </text>

              {/* Bottom-Right */}
              <text
                x={quadWatermarkPos.bottomRight.x}
                y={quadWatermarkPos.bottomRight.y}
                textAnchor={quadWatermarkPos.bottomRight.anchor}
                fontSize={10}
                fontWeight={preset.invertY ? 800 : 600}
                fill={preset.invertY ? (dark ? "#6ee7b7" : "#047857") : "var(--ink-muted)"}
                fillOpacity={
                  quadWatermarkPos.bottomRight.overlapped
                    ? 0.42
                    : preset.invertY
                    ? 0.94
                    : 0.72
                }
              >
                {preset.quadLabels.bottomRight}
              </text>

              {/* Hovered Crosshair Guide */}
              {hoveredItem && (
                <g pointerEvents="none">
                  <line
                    x1={hoveredItem.svgX}
                    y1={PAD.top}
                    x2={hoveredItem.svgX}
                    y2={PAD.top + PLOT_H}
                    stroke={HEALTH_META[hoveredItem.health].color}
                    strokeOpacity={0.35}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={PAD.left}
                    y1={hoveredItem.svgY}
                    x2={PAD.left + PLOT_W}
                    y2={hoveredItem.svgY}
                    stroke={HEALTH_META[hoveredItem.health].color}
                    strokeOpacity={0.35}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                </g>
              )}
            </g>

            {/* Axis Tick Labels */}
            {TICKS.map((t) => (
              <g key={`ticks-${t}`}>
                <text
                  x={valToSvgX(t)}
                  y={PAD.top + PLOT_H + 16}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={600}
                  fill="var(--ink-muted)"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {t}
                </text>
                <text
                  x={PAD.left - 10}
                  y={valToSvgY(t) + 3.5}
                  textAnchor="end"
                  fontSize={10}
                  fontWeight={600}
                  fill="var(--ink-muted)"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {t}
                </text>
              </g>
            ))}

            {/* X-Axis Title */}
            <text
              x={PAD.left + PLOT_W / 2}
              y={VB_H - 7}
              textAnchor="middle"
              fontSize={10.5}
              fontWeight={700}
              fill="var(--ink-secondary)"
            >
              {preset.xLabel} →
            </text>

            {/* Y-Axis Title */}
            <text
              x={15}
              y={PAD.top + PLOT_H / 2}
              textAnchor="middle"
              fontSize={10.5}
              fontWeight={700}
              fill="var(--ink-secondary)"
              transform={`rotate(-90, 15, ${PAD.top + PLOT_H / 2})`}
            >
              {preset.yLabel} →
            </text>

            {/* Subtle Team Leader Surname Tags (2D Collision-Solved, Non-blocking) */}
            {placedLeaderLabels.map((lbl) => {
              const dimmed =
                (healthFilter !== "all" && lbl.health !== healthFilter) ||
                (hoveredKey !== null && hoveredKey !== lbl.refKey);
              return (
                <text
                  key={`lbl-${lbl.refKey}`}
                  x={lbl.x}
                  y={lbl.y}
                  textAnchor={lbl.textAnchor}
                  fontSize={9.2}
                  fontWeight={700}
                  fill="var(--ink-secondary)"
                  fillOpacity={dimmed ? 0.2 : 0.88}
                  stroke="var(--bg-well)"
                  strokeWidth={3}
                  paintOrder="stroke"
                  pointerEvents="none"
                >
                  {lbl.text}
                </text>
              );
            })}

            {/* Player Dots */}
            {plotted.map((item) => {
              const color = HEALTH_META[item.health].color;
              const isHovered = hoveredKey === item.player.refKey;
              const matchesFilter = healthFilter === "all" || item.health === healthFilter;
              const isDimmed = !matchesFilter || (hoveredKey !== null && !isHovered);
              const dotR = isHovered ? item.radius + 2.2 : item.radius;

              return (
                <g
                  key={item.player.refKey}
                  transform={`translate(${item.svgX.toFixed(2)}, ${item.svgY.toFixed(2)})`}
                  className={onOpenPlayer ? "cursor-pointer" : "cursor-default"}
                  tabIndex={0}
                  role="button"
                  aria-label={`${item.player.name} — ${preset.xShort} ${item.rawX}, ${preset.yShort} ${item.rawY}`}
                  onMouseEnter={() => setHoveredKey(item.player.refKey)}
                  onFocus={() => setHoveredKey(item.player.refKey)}
                  onBlur={() => setHoveredKey((prev) => (prev === item.player.refKey ? null : prev))}
                  onClick={() => onOpenPlayer?.(item.player.refKey, item.player.name)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenPlayer?.(item.player.refKey, item.player.name);
                    }
                  }}
                  style={{ outline: "none" }}
                >
                  {/* Generous invisible hit area for effortless hovering */}
                  <circle r={Math.max(13, item.radius + 5)} fill="transparent" />

                  {/* Team Leader Subtle Halo Ring */}
                  {item.hasHalo && (
                    <circle
                      r={isHovered ? item.radius + 6.5 : item.radius + 4.4}
                      fill={color}
                      fillOpacity={isDimmed ? 0.04 : isHovered ? 0.22 : 0.14}
                      stroke={color}
                      strokeOpacity={isDimmed ? 0.12 : 0.45}
                      strokeWidth={1.2}
                      style={{ transition: "all 0.16s ease" }}
                    />
                  )}

                  {/* Active Hover Pulse Ring */}
                  {isHovered && !item.hasHalo && (
                    <circle
                      r={dotR + 4.5}
                      fill={color}
                      fillOpacity={0.2}
                      stroke={color}
                      strokeOpacity={0.6}
                      strokeWidth={1.2}
                    />
                  )}

                  {/* Main Player Dot */}
                  <circle
                    r={dotR}
                    fill={color}
                    fillOpacity={isDimmed ? 0.22 : 0.94}
                    stroke="var(--bg-card)"
                    strokeWidth={isHovered ? 2.2 : 1.5}
                    strokeOpacity={isDimmed ? 0.35 : 0.92}
                    style={{ transition: "all 0.15s cubic-bezier(0.22, 1, 0.36, 1)" }}
                  />
                </g>
              );
            })}

            {/* Foreground Focus Highlight Overlay (Always Above Overlapping Dots) */}
            {hoveredItem && (
              <g
                transform={`translate(${hoveredItem.svgX.toFixed(2)}, ${hoveredItem.svgY.toFixed(2)})`}
                pointerEvents="none"
              >
                <circle
                  r={hoveredItem.radius + 7}
                  fill={HEALTH_META[hoveredItem.health].color}
                  fillOpacity={0.22}
                  stroke={HEALTH_META[hoveredItem.health].color}
                  strokeOpacity={0.7}
                  strokeWidth={1.3}
                />
                <circle
                  r={hoveredItem.radius + 2.2}
                  fill={HEALTH_META[hoveredItem.health].color}
                  stroke="var(--bg-card)"
                  strokeWidth={2.2}
                />
              </g>
            )}
          </svg>

          {/* Floating Interactive Tooltip */}
          {hoveredItem && tooltipPos && (
            <div
              className="pointer-events-none absolute z-30 w-[264px] surface-modal rounded-2xl p-3.5 flex flex-col gap-2.5"
              style={{
                left: `${tooltipPos.xPct}%`,
                top: `${tooltipPos.yPct}%`,
                transform: `translate(${tooltipPos.flipLeft ? "calc(-100% - 14px)" : "14px"}, ${
                  tooltipPos.flipUp
                    ? "calc(-100% - 10px)"
                    : tooltipPos.yPct < 22
                    ? "8px"
                    : "-14px"
                })`,
              }}
            >
              {/* Player Identity */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold ink-primary truncate">
                    {hoveredItem.player.name}
                  </div>
                  <div className="text-[10px] ink-muted tabular-nums mt-0.5 flex flex-wrap items-center gap-1">
                    <span>{hoveredItem.player.position || "—"}</span>
                    <span>•</span>
                    <span>{hoveredItem.player.age > 0 ? `${hoveredItem.player.age} tuổi` : "—"}</span>
                    {hoveredItem.player.ca > 0 && (
                      <>
                        <span>•</span>
                        <span>CA {hoveredItem.player.ca}</span>
                      </>
                    )}
                  </div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold shrink-0 ${
                    dark
                      ? HEALTH_META[hoveredItem.health].pillDark
                      : HEALTH_META[hoveredItem.health].pillLight
                  }`}
                >
                  {hoveredItem.archetype.viLabel}
                </span>
              </div>

              {/* Influence Tier & Raw Personality */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="surface-elevated rounded-md px-2 py-0.5 text-[10px] font-semibold ink-secondary">
                  {hoveredItem.influenceLabel}
                </span>
                {hoveredItem.player.personality && (
                  <span className="surface-well rounded-md px-2 py-0.5 text-[10px] ink-muted">
                    {hoveredItem.player.personality}
                  </span>
                )}
                {hoveredItem.player.isUnhappy && (
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/15 text-rose-700"
                    }`}
                  >
                    Đang bất mãn
                  </span>
                )}
              </div>

              {/* Compact 7-Trait Hidden Attribute Bars */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 surface-well rounded-xl p-2.5">
                {(
                  [
                    { code: "PRO", label: "Chuyên nghiệp", val: hoveredItem.player.professionalism, invert: false },
                    { code: "AMB", label: "Tham vọng", val: hoveredItem.player.ambition, invert: false },
                    { code: "DET", label: "Quyết tâm", val: hoveredItem.player.determination, invert: false },
                    { code: "PRE", label: "Bản lĩnh", val: hoveredItem.player.pressure, invert: false },
                    { code: "CON", label: "Gây rối", val: hoveredItem.player.controversy, invert: true },
                    { code: "TEM", label: "Tính khí", val: hoveredItem.player.temperament, invert: false },
                    { code: "LOY", label: "Trung thành", val: hoveredItem.player.loyalty, invert: false },
                  ] as const
                ).map((trait) => {
                  const isActiveAxis = trait.code === preset.xShort || trait.code === preset.yShort;
                  const pct = trait.val > 0 ? Math.max(6, Math.min(100, (trait.val / 20) * 100)) : 0;
                  const barColor = getStatBarColor(trait.val, trait.invert);
                  return (
                    <div key={trait.code} className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[10px] tabular-nums">
                        <span
                          className={
                            isActiveAxis
                              ? "font-extrabold text-accent"
                              : "font-semibold ink-secondary"
                          }
                          title={trait.label}
                        >
                          {trait.code}
                        </span>
                        <span className="font-bold ink-primary">
                          {trait.val > 0 ? trait.val : "—"}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full surface-elevated overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: barColor }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {onOpenPlayer && (
                <div className="text-[10px] ink-muted text-center">
                  Nhấn vào điểm cầu thủ để mở Trình chỉnh sửa
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Footer Influence Size Legend */}
      {hasAxisData && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] ink-muted">
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="font-semibold ink-secondary">Kích thước = Tầm ảnh hưởng:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="relative inline-flex items-center justify-center h-4 w-4">
                <span className="absolute inset-0 rounded-full bg-emerald-500/20" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              </span>
              <span>Thủ lĩnh đội</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
              <span>Ảnh hưởng lớn</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              <span>Có tiếng nói</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
              <span>Thành viên</span>
            </span>
          </div>
          <span className="text-[10px] ink-muted">
            Điểm trùng được tách nhẹ (±0.18) để không che khuất nhau
          </span>
        </div>
      )}
    </section>
  );
});

PersonalityScatterChart.displayName = "PersonalityScatterChart";

export default PersonalityScatterChart;
