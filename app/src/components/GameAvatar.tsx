import React, {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Image as ImageIcon, Sparkles } from "lucide-react";
import {
  fetchImageStatus,
  getAssetGeneration,
  getClubCrestPalette,
  getEntityMonogram,
  getGameImageUrl,
  getPersonAvatarPalette,
  isImageKnownMissing,
  markImageFailed,
  subscribeAssetGeneration,
  type GameImageKind,
  type ImageStatusResponse,
} from "../utils/gameImages";

export type GameAvatarSize = "xs" | "sm" | "md" | "lg" | "xl" | "2xl";

export interface GameAvatarProps {
  uid?: number | null;
  refKey?: string;
  name: string;
  kind: GameImageKind;
  size?: GameAvatarSize;
  dark?: boolean;
  className?: string;
  enabled?: boolean;
}

export type ClubCrestProps = Omit<GameAvatarProps, "kind"> & {
  kind?: GameImageKind;
};

export interface ImagePackStatusBadgeProps {
  status?: ImageStatusResponse | null;
  dark?: boolean;
  className?: string;
  autoFetch?: boolean;
  onClick?: () => void;
}

const SIZE_PX: Record<GameAvatarSize, number> = {
  xs: 22,
  sm: 28,
  md: 36,
  lg: 48,
  xl: 64,
  "2xl": 84,
};

const FONT_PX: Record<GameAvatarSize, number> = {
  xs: 9,
  sm: 10.5,
  md: 12.5,
  lg: 15.5,
  xl: 20,
  "2xl": 26,
};

const PERSON_RADIUS_CLASS: Record<GameAvatarSize, string> = {
  xs: "rounded-full",
  sm: "rounded-full",
  md: "rounded-full",
  lg: "rounded-xl",
  xl: "rounded-2xl",
  "2xl": "rounded-2xl",
};

const NATION_RADIUS_CLASS: Record<GameAvatarSize, string> = {
  xs: "rounded",
  sm: "rounded-md",
  md: "rounded-md",
  lg: "rounded-lg",
  xl: "rounded-xl",
  "2xl": "rounded-2xl",
};

export const GameAvatar: React.FC<GameAvatarProps> = ({
  uid,
  refKey,
  name,
  kind,
  size = "md",
  dark = true,
  className = "",
  enabled = true,
}) => {
  const reactId = useId();
  const safeUid =
    typeof uid === "number" && Number.isFinite(uid) && uid > 0
      ? Math.trunc(uid)
      : null;
  const trimmedName = (name || "").trim();

  const imgRef = useRef<HTMLImageElement | null>(null);
  const assetGen = useSyncExternalStore(
    subscribeAssetGeneration,
    getAssetGeneration,
    getAssetGeneration
  );
  const identityKey = `${assetGen}:${safeUid ?? 0}:${kind}:${refKey ?? ""}:${trimmedName}`;
  const [loaded, setLoaded] = useState(false);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const failed = failedKey === identityKey;

  const shouldTryImage = useMemo(
    () =>
      enabled &&
      (safeUid !== null || trimmedName.length >= 2) &&
      !failed &&
      !isImageKnownMissing(safeUid ?? 0, kind, trimmedName),
    [enabled, safeUid, trimmedName, failed, kind, assetGen]
  );

  const imageUrl = useMemo(() => {
    if (!shouldTryImage) return null;
    return getGameImageUrl(safeUid ?? 0, kind, refKey, trimmedName);
  }, [shouldTryImage, safeUid, kind, refKey, trimmedName, assetGen]);

  useEffect(() => {
    const el = imgRef.current;
    if (imageUrl && el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [safeUid, kind, refKey, trimmedName, imageUrl, assetGen]);

  const monogram = useMemo(() => getEntityMonogram(name, kind), [name, kind]);

  const palette = useMemo(() => {
    if (kind === "person") {
      return getPersonAvatarPalette(name, safeUid, dark);
    }
    return getClubCrestPalette(name, safeUid, dark);
  }, [kind, name, safeUid, dark]);

  const px = SIZE_PX[size];
  const fontPx = FONT_PX[size];
  const gradId = `ga-grad-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const containerRadius =
    kind === "person"
      ? PERSON_RADIUS_CLASS[size]
      : kind === "nation"
      ? NATION_RADIUS_CLASS[size]
      : "rounded-lg";

  const handleLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    if (e.currentTarget.naturalWidth > 0) {
      setLoaded(true);
    } else {
      markImageFailed(safeUid ?? 0, kind, trimmedName);
      setLoaded(false);
      setFailedKey(identityKey);
    }
  };

  const handleError = () => {
    markImageFailed(safeUid ?? 0, kind, trimmedName);
    setLoaded(false);
    setFailedKey(identityKey);
  };

  const fallbackOpacityClass = loaded ? "opacity-0" : "opacity-100";

  return (
    <span
      title={name}
      aria-label={name}
      style={{ width: px, height: px }}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden select-none align-middle ${containerRadius} ${
        !dark && kind === "competition" && loaded ? "bg-slate-900/85" : ""
      } ${className}`}
    >
      {/* Crisp immediate fallback (fades cleanly once real PNG loads) */}
      <span
        aria-hidden={loaded}
        className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ease-out ${fallbackOpacityClass}`}
      >
        {kind === "club" || kind === "competition" ? (
          <svg
            width={px}
            height={px}
            viewBox="0 0 40 44"
            fill="none"
            className="block w-full h-full"
          >
            <defs>
              <linearGradient id={gradId} x1="4" y1="2" x2="36" y2="42" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor={palette.bgFrom} />
                <stop offset="100%" stopColor={palette.bgTo} />
              </linearGradient>
            </defs>
            <path
              d="M20 2.2L35.4 7.2V20.6C35.4 30.8 28.6 38.4 20 41.8C11.4 38.4 4.6 30.8 4.6 20.6V7.2L20 2.2Z"
              fill={`url(#${gradId})`}
            />
            <path
              d="M20 2.2L35.4 7.2V20.6C35.4 24.4 34.4 28 32.8 31.1L12.6 4.6L20 2.2Z"
              fill={palette.sheen}
            />
            <path
              d="M9.5 11.4H30.5V13.4H9.5V11.4Z"
              fill={palette.accent}
              fillOpacity={0.78}
            />
            <text
              x="20"
              y="27.2"
              textAnchor="middle"
              dominantBaseline="middle"
              fill={palette.fg}
              fontSize="13.5"
              fontWeight="800"
              letterSpacing="-0.03em"
              fontFamily="var(--font-sans)"
            >
              {monogram}
            </text>
          </svg>
        ) : kind === "kit" || kind === "kit_away" || kind === "kit_third" ? (
          <svg
            width={px}
            height={px}
            viewBox="0 0 40 40"
            fill="none"
            className="block w-full h-full"
          >
            <defs>
              <linearGradient id={gradId} x1="4" y1="4" x2="36" y2="38" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor={palette.bgFrom} />
                <stop offset="100%" stopColor={palette.bgTo} />
              </linearGradient>
            </defs>
            <path
              d="M14.2 6.2L9.2 8.2L3.5 15.2L8.4 19.6L11.5 16.5V34.2H28.5V16.5L31.6 19.6L36.5 15.2L30.8 8.2L25.8 6.2C24.5 8.6 22.4 9.9 20 9.9C17.6 9.9 15.5 8.6 14.2 6.2Z"
              fill={`url(#${gradId})`}
            />
            <rect
              x="17.8"
              y="9.7"
              width="4.4"
              height="24.5"
              fill={palette.accent}
              fillOpacity={0.42}
            />
            <path
              d="M14.2 6.2C15.5 8.6 17.6 9.9 20 9.9C22.4 9.9 24.5 8.6 25.8 6.2"
              stroke={palette.accent}
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <text
              x="20"
              y="24.4"
              textAnchor="middle"
              dominantBaseline="middle"
              fill={palette.fg}
              fontSize="10"
              fontWeight="800"
              letterSpacing="-0.02em"
              fontFamily="var(--font-sans)"
            >
              {monogram}
            </text>
          </svg>
        ) : kind === "nation" ? (
          <span
            style={{
              background: `linear-gradient(135deg, ${palette.bgFrom} 0%, ${palette.bgTo} 100%)`,
              color: palette.fg,
              fontSize: Math.max(8, fontPx - 1),
            }}
            className="relative flex w-full h-full items-center justify-center font-extrabold tracking-tight leading-none"
          >
            <span
              style={{ backgroundColor: palette.accent, opacity: 0.35 }}
              className="absolute inset-x-0 top-0 h-[28%]"
            />
            <span className="relative z-10">{monogram}</span>
          </span>
        ) : (
          <span
            style={{
              background: `linear-gradient(145deg, ${palette.bgFrom} 0%, ${palette.bgTo} 100%)`,
              color: palette.fg,
              fontSize: fontPx,
            }}
            className="relative flex w-full h-full items-center justify-center font-bold tracking-tight leading-none"
          >
            <span
              style={{
                background: `radial-gradient(circle at 26% 20%, ${palette.sheen}, transparent 68%)`,
              }}
              className="absolute inset-0"
            />
            <span className="relative z-10">{monogram}</span>
          </span>
        )}
      </span>

      {/* Real in-game / facepack PNG image — revealed smoothly on load */}
      {imageUrl && (
        <img
          ref={imgRef}
          src={imageUrl}
          alt={name}
          width={px}
          height={px}
          decoding="async"
          draggable={false}
          onLoad={handleLoad}
          onError={handleError}
          className={`relative z-10 block w-full h-full transition-opacity duration-200 ease-out ${
            loaded ? "opacity-100" : "opacity-0"
          } ${
            kind === "person"
              ? "object-cover object-top"
              : "object-contain p-[2px]"
          }`}
        />
      )}
    </span>
  );
};

export const ClubCrest: React.FC<ClubCrestProps> = ({
  kind = "club",
  ...rest
}) => {
  return <GameAvatar {...rest} kind={kind} />;
};

export const ImagePackStatusBadge: React.FC<ImagePackStatusBadgeProps> = ({
  status: externalStatus,
  dark = true,
  className = "",
  autoFetch = true,
  onClick,
}) => {
  const [fetchedStatus, setFetchedStatus] = useState<ImageStatusResponse | null>(null);
  const assetGen = useSyncExternalStore(
    subscribeAssetGeneration,
    getAssetGeneration,
    getAssetGeneration
  );

  useEffect(() => {
    if (externalStatus !== undefined || !autoFetch) return;
    const controller = new AbortController();
    let active = true;
    void fetchImageStatus(controller.signal).then((res) => {
      if (active) setFetchedStatus(res);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [externalStatus, autoFetch, assetGen]);

  const status = externalStatus !== undefined ? externalStatus : fetchedStatus;

  const hasAssets = Boolean(
    status?.ok &&
      (status.detected ||
        status.graphicsPackDetected ||
        status.indexedFaces > 0 ||
        status.indexedLogos > 0)
  );
  const hasInGameCache = Boolean(status?.ok && !hasAssets && status.cachedImages > 0);

  const label = useMemo(() => {
    if (hasAssets && status) {
      const parts: string[] = [];
      if (status.indexedFaces > 0) {
        parts.push(`${status.indexedFaces.toLocaleString("en-US")} cầu thủ`);
      }
      if (status.indexedLogos > 0) {
        parts.push(`${status.indexedLogos.toLocaleString("en-US")} CLB/Giải`);
      }
      if (status.indexedKits > 0) {
        parts.push(`${status.indexedKits.toLocaleString("en-US")} áo đấu`);
      }
      const summary = parts.length > 0 ? parts.join(" · ") : "Gốc FM27";
      return `Ảnh thật FM27 · ${summary}`;
    }
    if (hasInGameCache && status) {
      return `Ảnh thật FM27 · ${status.cachedImages.toLocaleString("en-US")} ảnh`;
    }
    return "Đang dùng chữ lồng (Hỗ trợ Facepack FM27)";
  }, [hasAssets, hasInGameCache, status]);

  const defaultTooltip = status?.addrDataRoot
    ? `Kho ảnh gốc FM27: ${status.addrDataRoot}`
    : status?.graphicsRoot
    ? `Thư mục graphics: ${status.graphicsRoot}`
    : "Đặt facepack / logopack FM27 vào Documents\\Sports Interactive\\Football Manager 27\\graphics";

  const tooltip = onClick
    ? "Cài đặt thư mục ảnh FM27 & Facepack"
    : defaultTooltip;

  const activeVisual = hasAssets || hasInGameCache;
  const badgeClasses = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium leading-none select-none tabular-nums ${
    activeVisual
      ? "bg-accent-soft text-accent"
      : "surface-elevated ink-secondary"
  } ${
    onClick
      ? "cursor-pointer outline-none transition-[filter,transform,opacity] duration-150 hover:brightness-110 active:scale-[0.98]"
      : ""
  } ${className}`;

  const badgeStyle = activeVisual
    ? undefined
    : {
        backgroundColor: dark
          ? "rgba(255, 255, 255, 0.05)"
          : "rgba(15, 23, 42, 0.055)",
      };

  const content = (
    <>
      {activeVisual ? (
        <Sparkles className="w-3 h-3 shrink-0" />
      ) : (
        <ImageIcon className="w-3 h-3 shrink-0 opacity-75" />
      )}
      <span className="truncate">{label}</span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={tooltip}
        aria-label="Cài đặt thư mục ảnh FM27 & Facepack"
        className={badgeClasses}
        style={badgeStyle}
      >
        {content}
      </button>
    );
  }

  return (
    <span title={tooltip} className={badgeClasses} style={badgeStyle}>
      {content}
    </span>
  );
};
