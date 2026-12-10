import type { SeasonArchiveRecord, TrophyEntry } from "../types";
import { formatMoney } from "./text";

export interface PlayerShareCardParams {
  name: string;
  clubName?: string;
  position: string;
  age?: number;
  nationality?: string;
  ca: number;
  pa: number;
  metaScore?: number;
  peakCa?: number;
  wageText?: string;
  valueText?: string;
  isNewgen?: boolean;
  topAttrs?: Array<{ label: string; value: number }>;
  accentColor?: string;
}

const FONT_STACK =
  '"Plus Jakarta Sans", "Inter", "Segoe UI", system-ui, -apple-system, sans-serif';
const MONO_STACK = '"JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace';

const TROPHY_TIER_COLORS: Record<TrophyEntry["tier"], { color: string; label: string }> = {
  continental: { color: "#f4b731", label: "Châu lục" },
  domestic_league: { color: "#22d36b", label: "VĐQG" },
  domestic_cup: { color: "#38bdf8", label: "Cúp QG" },
  super_cup: { color: "#fb923c", label: "Siêu Cúp" },
  international: { color: "#c084fc", label: "ĐTQG" },
  other: { color: "#94a3b8", label: "Danh hiệu" },
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(34, 211, 107, ${alpha})`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fillStyle: string | CanvasGradient
): void {
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

function strokeRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  strokeStyle: string | CanvasGradient,
  lineWidth = 1.5
): void {
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  const safe = (text ?? "").trim();
  if (!safe) return "";
  if (ctx.measureText(safe).width <= maxWidth) return safe;
  let cut = safe;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

function drawAbilityRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  value: number,
  maxValue: number,
  label: string,
  color: string
): void {
  const safeVal = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const pct = clamp(safeVal / Math.max(1, maxValue), 0, 1);

  // Track ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 10;
  ctx.stroke();

  // Inner dark fill
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 8, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(10, 14, 22, 0.72)";
  ctx.fill();

  // Progress arc
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + Math.PI * 2 * pct;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, endAngle);
  ctx.strokeStyle = color;
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.shadowColor = hexToRgba(color, 0.55);
  ctx.shadowBlur = 14;
  ctx.stroke();
  ctx.restore();

  // Center numeric value
  ctx.fillStyle = "#f8fafc";
  ctx.font = `800 30px ${MONO_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(safeVal), cx, cy - 5);

  // Label below value
  ctx.fillStyle = "rgba(148, 163, 184, 0.9)";
  ctx.font = `700 11px ${FONT_STACK}`;
  ctx.fillText(label.toUpperCase(), cx, cy + 20);
}

function drawPitchWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  accent: string
): void {
  ctx.save();
  ctx.strokeStyle = hexToRgba(accent, 0.06);
  ctx.lineWidth = 1.5;

  // Decorative concentric tactical arcs at right edge
  ctx.beginPath();
  ctx.arc(width - 90, height * 0.5, 210, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(width - 90, height * 0.5, 130, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle horizontal rule lines
  ctx.strokeStyle = "rgba(255, 255, 255, 0.025)";
  for (let y = 72; y < height - 48; y += 64) {
    ctx.beginPath();
    ctx.moveTo(32, y);
    ctx.lineTo(width - 32, y);
    ctx.stroke();
  }
  ctx.restore();
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Không thể tạo dữ liệu ảnh PNG từ Canvas."));
      }
    }, "image/png");
  });
}

function createHighDpiCanvas(
  logicalWidth: number,
  logicalHeight: number,
  scale = 2
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  if (typeof document === "undefined") {
    throw new Error("Canvas chỉ khả dụng trong môi trường trình duyệt.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(logicalWidth * scale);
  canvas.height = Math.round(logicalHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Không khởi tạo được 2D Canvas Context.");
  }
  ctx.scale(scale, scale);
  return { canvas, ctx };
}

function getStatBarColor(value: number, maxVal = 20): string {
  const ratio = value / Math.max(1, maxVal);
  if (ratio >= 0.8) return "#22d36b";
  if (ratio >= 0.65) return "#38bdf8";
  if (ratio >= 0.45) return "#f4b731";
  return "#fb7185";
}

function deriveFallbackStats(params: PlayerShareCardParams): Array<{
  label: string;
  value: number;
  maxValue: number;
  displayValue: string;
}> {
  const ca = Math.max(0, Math.round(params.ca || 0));
  const pa = Math.max(ca, Math.round(params.pa || 0));
  const headroom = Math.max(0, pa - ca);
  const caPct = Math.round((ca / 200) * 100);
  const paPct = Math.round((pa / 200) * 100);
  const peak = Math.max(ca, Math.round(params.peakCa ?? Math.min(pa, ca + Math.round(headroom * 0.72))));
  const age = params.age ?? 23;
  const youthIndex = clamp(Math.round(((35 - age) / 19) * 100), 15, 100);
  const readiness = pa > 0 ? clamp(Math.round((ca / pa) * 100), 0, 100) : 0;

  return [
    { label: "Năng lực hiện tại (CA)", value: ca, maxValue: 200, displayValue: `${ca}/200` },
    { label: "Trần tiềm năng (PA)", value: pa, maxValue: 200, displayValue: `${pa}/200` },
    { label: "Dư địa phát triển", value: headroom, maxValue: 60, displayValue: `+${headroom}` },
    { label: "Độ hoàn thiện CA/PA", value: readiness, maxValue: 100, displayValue: `${readiness}%` },
    { label: "Dự phóng đỉnh cao", value: peak, maxValue: 200, displayValue: `${peak} CA` },
    { label: "Chỉ số độ tuổi & phát triển", value: Math.max(caPct, Math.min(paPct, youthIndex)), maxValue: 100, displayValue: `${age} tuổi` },
  ];
}

/**
 * Render a crisp 2x Retina dark obsidian Player Share Card PNG.
 */
export async function renderPlayerShareCardPng(
  params: PlayerShareCardParams
): Promise<Blob> {
  const W = 920;
  const H = 560;
  const accent = params.accentColor?.trim() || "#22d36b";
  const goldAccent = "#f4b731";
  const { canvas, ctx } = createHighDpiCanvas(W, H, 2);

  // Base obsidian gradient background
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, "#090c12");
  bgGrad.addColorStop(0.5, "#111724");
  bgGrad.addColorStop(1, "#0a0e16");
  fillRoundedRect(ctx, 0, 0, W, H, 28, bgGrad);

  // Ambient glow orbs
  const orbTop = ctx.createRadialGradient(W * 0.86, 60, 10, W * 0.86, 60, 320);
  orbTop.addColorStop(0, hexToRgba(accent, 0.24));
  orbTop.addColorStop(1, "rgba(0, 0, 0, 0)");
  fillRoundedRect(ctx, 0, 0, W, H, 28, orbTop);

  const orbBottom = ctx.createRadialGradient(130, H - 50, 10, 130, H - 50, 290);
  orbBottom.addColorStop(0, hexToRgba(goldAccent, 0.16));
  orbBottom.addColorStop(1, "rgba(0, 0, 0, 0)");
  fillRoundedRect(ctx, 0, 0, W, H, 28, orbBottom);

  drawPitchWatermark(ctx, W, H, accent);

  // Glowing outer frame
  const borderGrad = ctx.createLinearGradient(0, 0, W, H);
  borderGrad.addColorStop(0, hexToRgba(accent, 0.85));
  borderGrad.addColorStop(0.5, hexToRgba(goldAccent, 0.55));
  borderGrad.addColorStop(1, hexToRgba(accent, 0.75));
  ctx.save();
  ctx.shadowColor = hexToRgba(accent, 0.35);
  ctx.shadowBlur = 18;
  strokeRoundedRect(ctx, 14, 14, W - 28, H - 28, 22, borderGrad, 2);
  ctx.restore();

  // Top highlight shimmer bar
  const topBarGrad = ctx.createLinearGradient(44, 14, W - 44, 14);
  topBarGrad.addColorStop(0, "rgba(255,255,255,0)");
  topBarGrad.addColorStop(0.35, accent);
  topBarGrad.addColorStop(0.65, goldAccent);
  topBarGrad.addColorStop(1, "rgba(255,255,255,0)");
  fillRoundedRect(ctx, 44, 14, W - 88, 3, 2, topBarGrad);

  // Header Pills: Position + Newgen
  let pillX = 44;
  const pillY = 44;
  const posText = (params.position || "PLAYER").toUpperCase();
  ctx.font = `800 13px ${FONT_STACK}`;
  const posW = Math.max(58, ctx.measureText(posText).width + 26);
  fillRoundedRect(ctx, pillX, pillY, posW, 28, 9, hexToRgba(accent, 0.2));
  strokeRoundedRect(ctx, pillX, pillY, posW, 28, 9, hexToRgba(accent, 0.55), 1);
  ctx.fillStyle = accent;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(posText, pillX + posW / 2, pillY + 14.5);
  pillX += posW + 10;

  if (params.isNewgen) {
    const ngText = "★ NEWGEN";
    const ngW = ctx.measureText(ngText).width + 24;
    fillRoundedRect(ctx, pillX, pillY, ngW, 28, 9, hexToRgba(goldAccent, 0.2));
    strokeRoundedRect(ctx, pillX, pillY, ngW, 28, 9, hexToRgba(goldAccent, 0.55), 1);
    ctx.fillStyle = goldAccent;
    ctx.fillText(ngText, pillX + ngW / 2, pillY + 14.5);
    pillX += ngW + 10;
  }

  // Player Name
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#f8fafc";
  ctx.font = `800 36px ${FONT_STACK}`;
  const displayName = truncateText(ctx, params.name || "Unknown Player", 560);
  ctx.fillText(displayName, 44, 84);

  // Subtitle: Club • Age • Nationality
  const subtitleParts: string[] = [];
  if (params.clubName?.trim()) subtitleParts.push(params.clubName.trim());
  if (typeof params.age === "number" && params.age > 0) {
    subtitleParts.push(`${Math.trunc(params.age)} tuổi`);
  }
  if (params.nationality?.trim()) subtitleParts.push(params.nationality.trim());
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 15px ${FONT_STACK}`;
  ctx.fillText(
    truncateText(ctx, subtitleParts.join("  •  ") || "FM27 Player Profile", 560),
    44,
    132
  );

  // Top-right Meta Score or Headroom Badge
  const badgeW = 196;
  const badgeH = 92;
  const badgeX = W - 44 - badgeW;
  const badgeY = 44;
  const badgeGrad = ctx.createLinearGradient(badgeX, badgeY, badgeX + badgeW, badgeY + badgeH);
  badgeGrad.addColorStop(0, "rgba(255, 255, 255, 0.06)");
  badgeGrad.addColorStop(1, hexToRgba(accent, 0.14));
  fillRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 18, badgeGrad);
  strokeRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 18, hexToRgba(accent, 0.4), 1.2);

  const hasMeta = typeof params.metaScore === "number" && Number.isFinite(params.metaScore);
  const headroom = Math.max(0, Math.round((params.pa || 0) - (params.ca || 0)));
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 11px ${FONT_STACK}`;
  ctx.fillText(
    hasMeta ? "META SCORE" : "TIỀM NĂNG CÒN LẠI",
    badgeX + badgeW / 2,
    badgeY + 16
  );

  ctx.fillStyle = hasMeta ? goldAccent : accent;
  ctx.font = `800 34px ${MONO_STACK}`;
  ctx.fillText(
    hasMeta ? `${params.metaScore!.toFixed(1)}` : `+${headroom}`,
    badgeX + badgeW / 2,
    badgeY + 38
  );

  // Left Card: CA & PA Rings + Value/Wage tiles
  const leftX = 44;
  const leftY = 178;
  const leftW = 368;
  const leftH = 304;
  fillRoundedRect(ctx, leftX, leftY, leftW, leftH, 20, "rgba(255, 255, 255, 0.035)");
  strokeRoundedRect(ctx, leftX, leftY, leftW, leftH, 20, "rgba(255, 255, 255, 0.08)", 1);

  drawAbilityRing(ctx, leftX + 102, leftY + 96, 56, params.ca, 200, "CA", accent);
  drawAbilityRing(ctx, leftX + 266, leftY + 96, 56, params.pa, 200, "PA", goldAccent);

  // Peak CA pill if provided
  if (typeof params.peakCa === "number" && Number.isFinite(params.peakCa) && params.peakCa > 0) {
    const peakText = `Dự phóng Peak CA: ${Math.round(params.peakCa)}`;
    fillRoundedRect(ctx, leftX + 84, leftY + 168, 200, 26, 999, hexToRgba(goldAccent, 0.14));
    ctx.fillStyle = goldAccent;
    ctx.font = `700 12px ${FONT_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(peakText, leftX + leftW / 2, leftY + 181);
  }

  // Value & Wage mini tiles
  const tileY = leftY + 210;
  const tileW = 160;
  const tileH = 74;

  // Value tile
  fillRoundedRect(ctx, leftX + 18, tileY, tileW, tileH, 14, "rgba(10, 14, 22, 0.65)");
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#64748b";
  ctx.font = `700 11px ${FONT_STACK}`;
  ctx.fillText("GIÁ TRỊ THỊ TRƯỜNG", leftX + 30, tileY + 14);
  ctx.fillStyle = "#f1f5f9";
  ctx.font = `700 16px ${MONO_STACK}`;
  ctx.fillText(
    truncateText(ctx, params.valueText?.trim() || "—", tileW - 24),
    leftX + 30,
    tileY + 38
  );

  // Wage tile
  fillRoundedRect(ctx, leftX + 190, tileY, tileW, tileH, 14, "rgba(10, 14, 22, 0.65)");
  ctx.fillStyle = "#64748b";
  ctx.font = `700 11px ${FONT_STACK}`;
  ctx.fillText("MỨC LƯƠNG", leftX + 202, tileY + 14);
  ctx.fillStyle = "#f1f5f9";
  ctx.font = `700 16px ${MONO_STACK}`;
  ctx.fillText(
    truncateText(ctx, params.wageText?.trim() || "—", tileW - 24),
    leftX + 202,
    tileY + 38
  );

  // Right Card: 6 Key Stat Bars
  const rightX = 432;
  const rightY = 178;
  const rightW = W - 44 - rightX;
  const rightH = 304;
  fillRoundedRect(ctx, rightX, rightY, rightW, rightH, 20, "rgba(255, 255, 255, 0.035)");
  strokeRoundedRect(ctx, rightX, rightY, rightW, rightH, 20, "rgba(255, 255, 255, 0.08)", 1);

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 12px ${FONT_STACK}`;
  ctx.fillText(
    params.topAttrs && params.topAttrs.length > 0
      ? "CHỈ SỐ NỔI BẬT (KEY ATTRIBUTES)"
      : "CHỈ SỐ TỔNG QUAN HỒ SƠ",
    rightX + 22,
    rightY + 18
  );

  const hasCustomAttrs = Array.isArray(params.topAttrs) && params.topAttrs.length > 0;
  const bars = hasCustomAttrs
    ? params.topAttrs!.slice(0, 6).map((a) => ({
        label: a.label,
        value: clamp(Math.round(a.value), 0, 20),
        maxValue: 20,
        displayValue: String(clamp(Math.round(a.value), 0, 20)),
      }))
    : deriveFallbackStats(params);

  const barStartY = rightY + 50;
  const rowStep = 40;
  const barW = rightW - 44;

  bars.forEach((item, i) => {
    const y = barStartY + i * rowStep;
    const ratio = clamp(item.value / Math.max(1, item.maxValue), 0, 1);
    const barColor = getStatBarColor(item.value, item.maxValue);

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#e2e8f0";
    ctx.font = `600 13px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, item.label, barW - 80), rightX + 22, y);

    ctx.textAlign = "right";
    ctx.fillStyle = barColor;
    ctx.font = `700 13px ${MONO_STACK}`;
    ctx.fillText(item.displayValue, rightX + rightW - 22, y);

    // Track
    const trackY = y + 21;
    fillRoundedRect(ctx, rightX + 22, trackY, barW, 8, 4, "rgba(255, 255, 255, 0.08)");
    if (ratio > 0) {
      fillRoundedRect(
        ctx,
        rightX + 22,
        trackY,
        Math.max(8, barW * ratio),
        8,
        4,
        barColor
      );
    }
  });

  // Footer Watermark
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = hexToRgba(accent, 0.9);
  ctx.font = `800 13px ${FONT_STACK}`;
  ctx.fillText("FM27 STUDIO", 44, H - 40);

  ctx.fillStyle = "#64748b";
  ctx.font = `600 12px ${FONT_STACK}`;
  ctx.fillText("•  PRO SCOUT & CHRONICLE CARD", 142, H - 40);

  ctx.textAlign = "right";
  ctx.fillStyle = "#64748b";
  ctx.font = `600 11px ${MONO_STACK}`;
  ctx.fillText(new Date().toISOString().slice(0, 10), W - 44, H - 40);

  return canvasToPngBlob(canvas);
}

/**
 * Render a crisp 2x Retina Season Recap Poster PNG showing club, season label, manager,
 * trophies won, Avg CA/PA/Age, Club Balance, and Top 5 Squad Stars.
 */
export async function renderSeasonShareCardPng(
  season: SeasonArchiveRecord,
  trophies: TrophyEntry[],
  currencySymbol = "£"
): Promise<Blob> {
  const W = 1080;
  const H = 680;
  const emerald = "#22d36b";
  const gold = "#f4b731";
  const { canvas, ctx } = createHighDpiCanvas(W, H, 2);

  // Obsidian championship backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, "#080b11");
  bgGrad.addColorStop(0.55, "#111726");
  bgGrad.addColorStop(1, "#0a0e17");
  fillRoundedRect(ctx, 0, 0, W, H, 30, bgGrad);

  // Gold & Emerald stadium spotlights
  const glowGold = ctx.createRadialGradient(W * 0.16, 40, 10, W * 0.16, 40, 380);
  glowGold.addColorStop(0, "rgba(244, 183, 49, 0.2)");
  glowGold.addColorStop(1, "rgba(0, 0, 0, 0)");
  fillRoundedRect(ctx, 0, 0, W, H, 30, glowGold);

  const glowEmerald = ctx.createRadialGradient(W * 0.88, H - 60, 10, W * 0.88, H - 60, 380);
  glowEmerald.addColorStop(0, "rgba(34, 211, 107, 0.18)");
  glowEmerald.addColorStop(1, "rgba(0, 0, 0, 0)");
  fillRoundedRect(ctx, 0, 0, W, H, 30, glowEmerald);

  drawPitchWatermark(ctx, W, H, gold);

  // Outer glowing border
  const frameGrad = ctx.createLinearGradient(0, 0, W, H);
  frameGrad.addColorStop(0, "rgba(244, 183, 49, 0.8)");
  frameGrad.addColorStop(0.5, "rgba(34, 211, 107, 0.55)");
  frameGrad.addColorStop(1, "rgba(244, 183, 49, 0.7)");
  ctx.save();
  ctx.shadowColor = "rgba(244, 183, 49, 0.25)";
  ctx.shadowBlur = 18;
  strokeRoundedRect(ctx, 16, 16, W - 32, H - 32, 24, frameGrad, 2);
  ctx.restore();

  // Header: Season Pill + League Position Pill
  let pillX = 48;
  const pillY = 46;
  const seasonBadge = `MÙA GIẢI ${season.seasonLabel}`;
  ctx.font = `800 13px ${FONT_STACK}`;
  const sbW = ctx.measureText(seasonBadge).width + 28;
  fillRoundedRect(ctx, pillX, pillY, sbW, 30, 10, "rgba(244, 183, 49, 0.2)");
  strokeRoundedRect(ctx, pillX, pillY, sbW, 30, 10, "rgba(244, 183, 49, 0.55)", 1);
  ctx.fillStyle = gold;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(seasonBadge, pillX + sbW / 2, pillY + 15.5);
  pillX += sbW + 12;

  if (season.leaguePosition?.trim()) {
    const posBadge = season.leaguePosition.trim();
    const pbW = ctx.measureText(posBadge).width + 28;
    fillRoundedRect(ctx, pillX, pillY, pbW, 30, 10, "rgba(34, 211, 107, 0.18)");
    strokeRoundedRect(ctx, pillX, pillY, pbW, 30, 10, "rgba(34, 211, 107, 0.55)", 1);
    ctx.fillStyle = emerald;
    ctx.fillText(posBadge, pillX + pbW / 2, pillY + 15.5);
  }

  // Club Name & Manager
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#f8fafc";
  ctx.font = `800 40px ${FONT_STACK}`;
  ctx.fillText(truncateText(ctx, season.clubName, 700), 48, 88);

  const metaParts: string[] = [];
  if (season.managerName?.trim()) metaParts.push(`HLV: ${season.managerName.trim()}`);
  metaParts.push(`Đội hình: ${season.squadCount} cầu thủ`);
  if (season.capturedDate?.trim()) metaParts.push(`Chụp ngày ${season.capturedDate.trim()}`);
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 15px ${FONT_STACK}`;
  ctx.fillText(truncateText(ctx, metaParts.join("  •  "), 720), 48, 140);

  // Top-right Trophy Count Stamp
  const seasonTrophies = Array.isArray(trophies) ? trophies : [];
  const stampW = 196;
  const stampH = 92;
  const stampX = W - 48 - stampW;
  const stampY = 48;
  fillRoundedRect(ctx, stampX, stampY, stampW, stampH, 18, "rgba(244, 183, 49, 0.11)");
  strokeRoundedRect(ctx, stampX, stampY, stampW, stampH, 18, "rgba(244, 183, 49, 0.45)", 1.2);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `700 11px ${FONT_STACK}`;
  ctx.fillText("DANH HIỆU MÙA NÀY", stampX + stampW / 2, stampY + 16);
  ctx.fillStyle = gold;
  ctx.font = `800 34px ${MONO_STACK}`;
  ctx.fillText(`🏆 ${seasonTrophies.length}`, stampX + stampW / 2, stampY + 38);

  // KPI Strip (4 Glass Cards)
  const kpiY = 182;
  const kpiGap = 16;
  const kpiW = (W - 96 - kpiGap * 3) / 4;
  const kpiH = 96;

  const kpis = [
    {
      label: "AVG CA ĐỘI HÌNH",
      value: season.avgCa > 0 ? season.avgCa.toFixed(1) : "—",
      sub: "Chỉ số hiện tại trung bình",
      color: emerald,
    },
    {
      label: "AVG PA ĐỘI HÌNH",
      value: season.avgPa > 0 ? season.avgPa.toFixed(1) : "—",
      sub: "Trần tiềm năng trung bình",
      color: gold,
    },
    {
      label: "TUỔI TRUNG BÌNH",
      value: season.avgAge > 0 ? `${season.avgAge.toFixed(1)}` : "—",
      sub: "Độ trẻ hóa lực lượng",
      color: "#38bdf8",
    },
    {
      label: "SỐ DƯ TÀI CHÍNH CLB",
      value:
        typeof season.clubBalance === "number"
          ? formatMoney(season.clubBalance, currencySymbol)
          : "—",
      sub:
        typeof season.totalWeeklyWage === "number" && season.totalWeeklyWage > 0
          ? `Quỹ lương: ${formatMoney(season.totalWeeklyWage, currencySymbol)}/w`
          : "Tình hình tài chính cuối mùa",
      color:
        typeof season.clubBalance === "number" && season.clubBalance < 0
          ? "#fb7185"
          : "#a78bfa",
    },
  ];

  kpis.forEach((k, idx) => {
    const x = 48 + idx * (kpiW + kpiGap);
    fillRoundedRect(ctx, x, kpiY, kpiW, kpiH, 18, "rgba(255, 255, 255, 0.04)");
    strokeRoundedRect(ctx, x, kpiY, kpiW, kpiH, 18, "rgba(255, 255, 255, 0.08)", 1);
    fillRoundedRect(ctx, x + 16, kpiY + 14, 4, 24, 2, k.color);

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#94a3b8";
    ctx.font = `700 11px ${FONT_STACK}`;
    ctx.fillText(k.label, x + 28, kpiY + 14);

    ctx.fillStyle = "#f8fafc";
    ctx.font = `800 26px ${MONO_STACK}`;
    ctx.fillText(truncateText(ctx, k.value, kpiW - 34), x + 28, kpiY + 34);

    ctx.fillStyle = "#64748b";
    ctx.font = `500 11px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, k.sub, kpiW - 34), x + 28, kpiY + 70);
  });

  // Main Two-Column Content
  const bodyY = 298;
  const bodyH = 310;
  const leftW = 548;
  const rightX = 48 + leftW + 20;
  const rightW = W - 48 - rightX;

  // Left Column: Top 5 Squad Stars
  fillRoundedRect(ctx, 48, bodyY, leftW, bodyH, 22, "rgba(255, 255, 255, 0.035)");
  strokeRoundedRect(ctx, 48, bodyY, leftW, bodyH, 22, "rgba(255, 255, 255, 0.08)", 1);

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 12px ${FONT_STACK}`;
  ctx.fillText("TOP 5 NGÔI SAO ĐỘI HÌNH", 70, bodyY + 20);

  const stars = (season.topPlayers ?? []).slice(0, 5);
  if (stars.length === 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = `500 14px ${FONT_STACK}`;
    ctx.fillText("Chưa có dữ liệu cầu thủ trong bản chụp mùa này.", 70, bodyY + 64);
  } else {
    stars.forEach((p, idx) => {
      const rowY = bodyY + 50 + idx * 49;
      fillRoundedRect(
        ctx,
        66,
        rowY,
        leftW - 36,
        41,
        12,
        idx === 0 ? "rgba(244, 183, 49, 0.1)" : "rgba(10, 14, 22, 0.55)"
      );

      // Rank badge
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = idx === 0 ? gold : "#94a3b8";
      ctx.font = `800 13px ${MONO_STACK}`;
      ctx.fillText(`#${idx + 1}`, 86, rowY + 21);

      // Position pill
      const posTxt = (p.position || "—").toUpperCase();
      fillRoundedRect(ctx, 108, rowY + 9, 54, 23, 7, "rgba(34, 211, 107, 0.15)");
      ctx.fillStyle = emerald;
      ctx.font = `700 11px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, posTxt, 46), 135, rowY + 21);

      // Name + Age
      ctx.textAlign = "left";
      ctx.fillStyle = "#f8fafc";
      ctx.font = `700 14px ${FONT_STACK}`;
      const nameLabel = p.age ? `${p.name} (${p.age})` : p.name;
      ctx.fillText(truncateText(ctx, nameLabel, 240), 174, rowY + 21);

      // CA / PA pills
      ctx.textAlign = "right";
      ctx.fillStyle = emerald;
      ctx.font = `800 13px ${MONO_STACK}`;
      ctx.fillText(`CA ${p.ca}`, 48 + leftW - 94, rowY + 21);

      ctx.fillStyle = gold;
      ctx.font = `700 13px ${MONO_STACK}`;
      ctx.fillText(`PA ${p.pa}`, 48 + leftW - 30, rowY + 21);
    });
  }

  // Right Column: Trophies Won + Notes
  fillRoundedRect(ctx, rightX, bodyY, rightW, bodyH, 22, "rgba(255, 255, 255, 0.035)");
  strokeRoundedRect(ctx, rightX, bodyY, rightW, bodyH, 22, "rgba(255, 255, 255, 0.08)", 1);

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 12px ${FONT_STACK}`;
  ctx.fillText("PHÒNG TRUYỀN THỐNG MÙA GIẢI", rightX + 22, bodyY + 20);

  if (seasonTrophies.length === 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = `500 13px ${FONT_STACK}`;
    ctx.fillText("Chưa ghi nhận danh hiệu nào cho mùa giải này.", rightX + 22, bodyY + 56);
  } else {
    const visibleTrophies = seasonTrophies.slice(0, season.notes ? 4 : 6);
    visibleTrophies.forEach((t, idx) => {
      const ty = bodyY + 50 + idx * 42;
      const tierInfo = TROPHY_TIER_COLORS[t.tier] ?? TROPHY_TIER_COLORS.other;
      fillRoundedRect(ctx, rightX + 18, ty, rightW - 36, 35, 10, "rgba(10, 14, 22, 0.58)");

      // Tier dot
      ctx.beginPath();
      ctx.arc(rightX + 34, ty + 17.5, 5, 0, Math.PI * 2);
      ctx.fillStyle = tierInfo.color;
      ctx.fill();

      // Competition name
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#f1f5f9";
      ctx.font = `700 13px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, t.competitionName, rightW - 145), rightX + 48, ty + 18);

      // Tier tag
      ctx.textAlign = "right";
      ctx.fillStyle = tierInfo.color;
      ctx.font = `700 11px ${FONT_STACK}`;
      ctx.fillText(tierInfo.label, rightX + rightW - 30, ty + 18);
    });
  }

  // Optional Season Notes box at bottom of right panel
  if (season.notes?.trim()) {
    const noteY = bodyY + bodyH - 76;
    fillRoundedRect(ctx, rightX + 18, noteY, rightW - 36, 58, 12, "rgba(244, 183, 49, 0.08)");
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = gold;
    ctx.font = `700 10px ${FONT_STACK}`;
    ctx.fillText("GHI CHÚ MÙA GIẢI", rightX + 30, noteY + 10);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = `500 12px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, season.notes.trim(), rightW - 60), rightX + 30, noteY + 29);
  }

  // Footer Watermark
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = gold;
  ctx.font = `800 13px ${FONT_STACK}`;
  ctx.fillText("FM27 STUDIO", 48, H - 40);

  ctx.fillStyle = "#64748b";
  ctx.font = `600 12px ${FONT_STACK}`;
  ctx.fillText("•  CAREER CHRONICLE & SEASON RECAP", 146, H - 40);

  ctx.textAlign = "right";
  ctx.fillStyle = "#64748b";
  ctx.font = `600 11px ${MONO_STACK}`;
  ctx.fillText(`Season ${season.seasonLabel}`, W - 48, H - 40);

  return canvasToPngBlob(canvas);
}

/**
 * Trigger a clean browser / WebView PNG file download with safe filename sanitization
 * and automatic ObjectURL cleanup.
 */
export function downloadPngBlob(blob: Blob, filename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return;
  }
  const safeBase = (filename || "fm27-card")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, "_");
  const finalName = safeBase.toLowerCase().endsWith(".png")
    ? safeBase
    : `${safeBase}.png`;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = finalName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}
