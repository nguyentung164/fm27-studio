import React, { useEffect, useRef, useState } from "react";
import {
  recolourFm27KitMask,
  type ClubKitBackStyleMode,
  type ClubKitPreviewColors,
} from "../../utils/clubKits";
import { getKitTemplateImageUrl } from "../../utils/gameImages";

interface CachedMaskData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const maskDataCache = new Map<string, CachedMaskData>();
const maskInFlight = new Map<string, Promise<CachedMaskData | null>>();

function loadMaskImageData(
  url: string,
  targetSize?: number
): Promise<CachedMaskData | null> {
  const key = targetSize ? `${url}@${targetSize}` : url;
  const cached = maskDataCache.get(key);
  if (cached) return Promise.resolve(cached);
  const existing = maskInFlight.get(key);
  if (existing) return existing;

  const promise = new Promise<CachedMaskData | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const w = targetSize ?? img.naturalWidth;
        const h = targetSize ?? img.naturalHeight;
        if (w <= 0 || h <= 0) {
          resolve(null);
          return;
        }
        const off = document.createElement("canvas");
        off.width = w;
        off.height = h;
        const ctx = off.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const entry: CachedMaskData = {
          width: w,
          height: h,
          data: imgData.data,
        };
        maskDataCache.set(key, entry);
        resolve(entry);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  }).finally(() => {
    maskInFlight.delete(key);
  });

  maskInFlight.set(key, promise);
  return promise;
}

interface RecolouredTextureCanvasProps {
  maskUrl: string;
  effectUrl?: string;
  bgHex: string;
  fgHex: string;
  outlineHex: string;
  width: number;
  height: number;
  renderSize?: number;
  backOverlay?: {
    numberText: string;
    numberHex: string;
    boxBgHex?: string;
  };
  title?: string;
  className?: string;
  fallback?: React.ReactNode;
}

const RecolouredTextureCanvas: React.FC<RecolouredTextureCanvasProps> = ({
  maskUrl,
  effectUrl,
  bgHex,
  fgHex,
  outlineHex,
  width,
  height,
  renderSize = 160,
  backOverlay,
  title,
  className,
  fallback,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadedMask, setLoadedMask] = useState<CachedMaskData | null>(null);
  const [loadedEffect, setLoadedEffect] = useState<CachedMaskData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    Promise.all([
      loadMaskImageData(maskUrl, renderSize),
      effectUrl ? loadMaskImageData(effectUrl, renderSize) : Promise.resolve(null),
    ]).then(([mask, effect]) => {
      if (cancelled) return;
      if (!mask) {
        setFailed(true);
        setLoadedMask(null);
        setLoadedEffect(null);
        return;
      }
      setLoadedMask(mask);
      setLoadedEffect(effect);
    });
    return () => {
      cancelled = true;
    };
  }, [maskUrl, effectUrl, renderSize]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedMask) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const recoloured = recolourFm27KitMask(
      loadedMask.data,
      bgHex,
      fgHex,
      outlineHex,
      loadedEffect?.data
    );
    const outImg = new ImageData(
      new Uint8ClampedArray(recoloured),
      loadedMask.width,
      loadedMask.height
    );
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.putImageData(outImg, 0, 0);

    if (backOverlay) {
      const w = loadedMask.width;
      const h = loadedMask.height;

      if (backOverlay.boxBgHex) {
        // Draw solid back number panel clipped inside shirt alpha silhouette
        ctx.save();
        ctx.globalCompositeOperation = "source-atop";
        ctx.fillStyle = backOverlay.boxBgHex;
        ctx.fillRect(w * 0.27, h * 0.24, w * 0.46, h * 0.50);
        ctx.restore();
      }

      ctx.save();
      ctx.font = `800 ${Math.round(h * 0.30)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(2, Math.round(h * 0.02));
      ctx.strokeStyle = "rgba(0,0,0,0.32)";
      ctx.strokeText(backOverlay.numberText, w * 0.5, h * 0.50);
      ctx.fillStyle = backOverlay.numberHex;
      ctx.fillText(backOverlay.numberText, w * 0.5, h * 0.50);
      ctx.restore();
    }
  }, [loadedMask, loadedEffect, bgHex, fgHex, outlineHex, backOverlay]);

  if (failed && fallback) {
    return <>{fallback}</>;
  }

  return (
    <canvas
      ref={canvasRef}
      width={renderSize}
      height={renderSize}
      style={{ width, height }}
      title={title}
      className={className}
    />
  );
};

export interface Fm27KitPreviewStripProps {
  colors: ClubKitPreviewColors;
  styleOverride?: number;
  backStyleOverride?: ClubKitBackStyleMode;
  dark: boolean;
  layout?: "strip" | "dock";
}

export const Fm27KitPreviewStrip: React.FC<Fm27KitPreviewStripProps> = ({
  colors,
  styleOverride,
  backStyleOverride,
  dark,
  layout = "strip",
}) => {
  const effectiveStyleId = styleOverride ?? colors.shirtStyleId;
  const effectiveBackMode = backStyleOverride ?? colors.backStyleMode;

  const frontMaskUrl = getKitTemplateImageUrl("shirt", effectiveStyleId);
  const backMaskId =
    effectiveBackMode === "plain_bg" || effectiveBackMode === "plain_fg"
      ? 1
      : effectiveStyleId;
  const backMaskUrl = getKitTemplateImageUrl("shirt", backMaskId);
  const backBg =
    effectiveBackMode === "plain_fg" ? colors.shirtForeground : colors.shirtMain;
  const backFg =
    effectiveBackMode === "plain_bg"
      ? colors.shirtMain
      : effectiveBackMode === "plain_fg"
      ? colors.shirtForeground
      : colors.shirtForeground;

  const shortsMaskUrl = getKitTemplateImageUrl("shorts", 10);
  const shortsEffectUrl = getKitTemplateImageUrl("shorts", 0, true);
  const socksMaskUrl = getKitTemplateImageUrl("socks", colors.sockStyleId);
  const socksEffectUrl = getKitTemplateImageUrl("socks", 0, true);

  const badgeBorder = dark
    ? "rgba(255,255,255,0.22)"
    : "rgba(15,23,42,0.22)";

  if (layout === "dock") {
    return (
      <div className="space-y-2.5">
        {/* Front + Back Shirt Hero Pair */}
        <div className="surface-well rounded-xl p-2.5 grid grid-cols-2 gap-1.5 place-items-center">
          <div className="flex flex-col items-center">
            <RecolouredTextureCanvas
              maskUrl={frontMaskUrl}
              bgHex={colors.shirtMain}
              fgHex={colors.shirtForeground}
              outlineHex={colors.shirtOutline}
              width={106}
              height={106}
              renderSize={192}
              title={`Áo mặt trước · Phong cách ${effectiveStyleId}/56 (texture gốc FM27)`}
              className="drop-shadow-sm"
            />
            <span className="text-[10px] font-semibold ink-muted leading-none mt-1">
              Mặt trước
            </span>
          </div>

          <div className="flex flex-col items-center">
            <RecolouredTextureCanvas
              maskUrl={backMaskUrl}
              bgHex={backBg}
              fgHex={backFg}
              outlineHex={colors.shirtOutline}
              width={106}
              height={106}
              renderSize={192}
              backOverlay={{
                numberText: "88",
                numberHex: colors.shirtNumber,
                boxBgHex:
                  effectiveBackMode === "box" ? colors.shirtMain : undefined,
              }}
              title={`Áo mặt sau · Số áo ${colors.shirtNumber}`}
              className="drop-shadow-sm"
            />
            <span className="text-[10px] font-semibold ink-muted leading-none mt-1">
              Mặt sau
            </span>
          </div>
        </div>

        {/* Shorts + Socks + Text/Icon Row */}
        <div className="surface-well rounded-xl p-2 flex items-center justify-around gap-1.5">
          <div className="flex flex-col items-center">
            <RecolouredTextureCanvas
              maskUrl={shortsMaskUrl}
              effectUrl={shortsEffectUrl}
              bgHex={colors.shortsMain}
              fgHex={colors.shortsForeground}
              outlineHex={colors.shortsOutline}
              width={66}
              height={66}
              renderSize={128}
              title={`Quần thi đấu · Nền ${colors.shortsMain}`}
              className="drop-shadow-xs"
            />
            <span className="text-[9.5px] font-semibold ink-muted leading-none mt-0.5">
              Quần
            </span>
          </div>

          <div className="flex flex-col items-center">
            <RecolouredTextureCanvas
              maskUrl={socksMaskUrl}
              effectUrl={socksEffectUrl}
              bgHex={colors.socksMain}
              fgHex={colors.socksForeground}
              outlineHex={colors.socksOutline}
              width={66}
              height={66}
              renderSize={128}
              title={`Tất thi đấu · Nền ${colors.socksMain}`}
              className="drop-shadow-xs"
            />
            <span className="text-[9.5px] font-semibold ink-muted leading-none mt-0.5">
              Tất
            </span>
          </div>

          {(colors.hasTextPart || colors.hasIconPart) && (
            <div className="flex flex-col items-center gap-1.5 pl-1 border-l" style={{ borderColor: badgeBorder }}>
              {colors.hasTextPart && (
                <div
                  className="w-10 h-7 rounded-md flex items-center justify-center text-[13px] font-extrabold tracking-tight select-none"
                  title={`Chữ: Nền ${colors.textBg} · Chữ ${colors.textFg} · Viền ${colors.textOutline}`}
                  style={{
                    backgroundColor: colors.textBg,
                    color: colors.textFg,
                    border: `1.5px solid ${colors.textOutline}`,
                  }}
                >
                  Aa
                </div>
              )}
              {colors.hasIconPart && (
                <div
                  className="w-10 h-7 rounded-full flex items-center justify-center text-[12px] font-extrabold tabular-nums select-none"
                  title={`Biểu tượng: Nền ${colors.iconBg} · Viền ${colors.iconOutline} · Số ${colors.iconNumber}`}
                  style={{
                    backgroundColor: colors.iconBg,
                    color: colors.iconNumber,
                    border: `2px solid ${colors.iconOutline}`,
                  }}
                >
                  88
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="surface-well rounded-xl px-3 py-2 flex flex-wrap items-center gap-3 shrink-0">
      {/* Front & Back Official FM27 2D Shirt */}
      <div className="flex items-center gap-1.5">
        <div className="flex flex-col items-center">
          <RecolouredTextureCanvas
            maskUrl={frontMaskUrl}
            bgHex={colors.shirtMain}
            fgHex={colors.shirtForeground}
            outlineHex={colors.shirtOutline}
            width={74}
            height={74}
            renderSize={160}
            title={`Áo mặt trước · Phong cách ${effectiveStyleId}/56 (texture gốc FM27)`}
            className="drop-shadow-sm"
          />
          <span className="text-[9.5px] font-semibold ink-muted leading-none mt-0.5">
            Mặt trước
          </span>
        </div>

        <div className="flex flex-col items-center">
          <RecolouredTextureCanvas
            maskUrl={backMaskUrl}
            bgHex={backBg}
            fgHex={backFg}
            outlineHex={colors.shirtOutline}
            width={74}
            height={74}
            renderSize={160}
            backOverlay={{
              numberText: "88",
              numberHex: colors.shirtNumber,
              boxBgHex:
                effectiveBackMode === "box" ? colors.shirtMain : undefined,
            }}
            title={`Áo mặt sau · Số áo ${colors.shirtNumber}`}
            className="drop-shadow-sm"
          />
          <span className="text-[9.5px] font-semibold ink-muted leading-none mt-0.5">
            Mặt sau
          </span>
        </div>
      </div>

      <div
        className="w-px h-14 hidden sm:block"
        style={{ backgroundColor: badgeBorder }}
        aria-hidden="true"
      />

      {/* Shorts & Socks Official FM27 2D Templates */}
      <div className="flex items-center gap-2">
        <div className="flex flex-col items-center">
          <RecolouredTextureCanvas
            maskUrl={shortsMaskUrl}
            effectUrl={shortsEffectUrl}
            bgHex={colors.shortsMain}
            fgHex={colors.shortsForeground}
            outlineHex={colors.shortsOutline}
            width={56}
            height={56}
            renderSize={128}
            title={`Quần thi đấu · Nền ${colors.shortsMain}`}
            className="drop-shadow-xs"
          />
          <span className="text-[9.5px] font-semibold ink-muted leading-none mt-0.5">
            Quần
          </span>
        </div>

        <div className="flex flex-col items-center">
          <RecolouredTextureCanvas
            maskUrl={socksMaskUrl}
            effectUrl={socksEffectUrl}
            bgHex={colors.socksMain}
            fgHex={colors.socksForeground}
            outlineHex={colors.socksOutline}
            width={56}
            height={56}
            renderSize={128}
            title={`Tất thi đấu · Nền ${colors.socksMain}`}
            className="drop-shadow-xs"
          />
          <span className="text-[9.5px] font-semibold ink-muted leading-none mt-0.5">
            Tất
          </span>
        </div>
      </div>

      {/* Text (Aa) & Icon (88) Badges matching FM27 In-Game Editor */}
      {(colors.hasTextPart || colors.hasIconPart) && (
        <>
          <div
            className="w-px h-14 hidden sm:block"
            style={{ backgroundColor: badgeBorder }}
            aria-hidden="true"
          />
          <div className="flex flex-col items-center gap-1.5">
            {colors.hasTextPart && (
              <div
                className="w-9 h-7 rounded-md flex items-center justify-center text-[13px] font-extrabold tracking-tight select-none"
                title={`Chữ: Nền ${colors.textBg} · Chữ ${colors.textFg} · Viền ${colors.textOutline}`}
                style={{
                  backgroundColor: colors.textBg,
                  color: colors.textFg,
                  border: `1.5px solid ${colors.textOutline}`,
                }}
              >
                Aa
              </div>
            )}
            {colors.hasIconPart && (
              <div
                className="w-9 h-7 rounded-full flex items-center justify-center text-[12px] font-extrabold tabular-nums select-none"
                title={`Biểu tượng: Nền ${colors.iconBg} · Viền ${colors.iconOutline} · Số ${colors.iconNumber}`}
                style={{
                  backgroundColor: colors.iconBg,
                  color: colors.iconNumber,
                  border: `2px solid ${colors.iconOutline}`,
                }}
              >
                88
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
