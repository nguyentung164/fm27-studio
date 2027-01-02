export type GameImageKind =
  | "person"
  | "club"
  | "competition"
  | "nation"
  | "kit"
  | "kit_away"
  | "kit_third";

export interface ImageStatusResponse {
  ok: boolean;
  detected?: boolean;
  graphicsPackDetected: boolean;
  addrDataRoot?: string;
  graphicsRoot: string;
  customAddrDataRoot?: string;
  customGraphicsRoot?: string;
  generation?: number;
  indexedClubs?: number;
  indexedCompetitions?: number;
  indexedPlayers?: number;
  indexedFaces: number;
  indexedLogos: number;
  indexedKits: number;
  customFaces?: number;
  customLogos?: number;
  customKits?: number;
  cachedImages: number;
}

interface RawAssetStatus {
  ok?: boolean;
  detected?: boolean;
  graphicsPackDetected?: boolean;
  addrDataRoot?: string;
  graphicsRoot?: string;
  customAddrDataRoot?: string;
  customGraphicsRoot?: string;
  generation?: number;
  indexedClubs?: number;
  indexedCompetitions?: number;
  indexedPlayers?: number;
  indexedFaces?: number;
  indexedLogos?: number;
  indexedKits?: number;
  customFaces?: number;
  customLogos?: number;
  customKits?: number;
  cachedImages?: number;
}

export interface AvatarPalette {
  bgFrom: string;
  bgTo: string;
  fg: string;
  accent: string;
  sheen: string;
}

const BRIDGE_BASE_URL = "http://127.0.0.1:27027";
const LOCAL_ASSET_BASE_URL = "http://127.0.0.1:27028";
const MAX_MISS_CACHE_SIZE = 10_000;

const failedImageKeys = new Set<string>();
let assetGeneration = 0;
const assetGenerationListeners = new Set<() => void>();

function isTauriDesktop(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

export function isDesktopAssetPickerAvailable(): boolean {
  return isTauriDesktop();
}

function getAssetBaseUrl(): string {
  if (isTauriDesktop()) {
    const isWin =
      typeof navigator !== "undefined" &&
      /win/i.test(`${navigator.platform || ""} ${navigator.userAgent || ""}`);
    return isWin ? "http://fmimg.localhost" : "fmimg://localhost";
  }
  return LOCAL_ASSET_BASE_URL;
}

export function getKitTemplateImageUrl(
  part: "shirt" | "shorts" | "socks",
  styleId: number,
  effect = false
): string {
  const base = getAssetBaseUrl();
  const kind =
    part === "shirt"
      ? "kit_tpl_shirt"
      : part === "shorts"
      ? "kit_tpl_shorts"
      : "kit_tpl_socks";
  const safeId = Number.isFinite(styleId) ? Math.max(0, Math.trunc(styleId)) : 1;
  const params = new URLSearchParams();
  params.set("kind", kind);
  params.set("uid", String(safeId));
  if (effect) params.set("name", "effect");
  if (assetGeneration > 0) params.set("v", String(assetGeneration));
  return `${base}/api/image?${params.toString()}`;
}

export function getBridgeBaseUrl(): string {
  return BRIDGE_BASE_URL;
}

export function getAssetGeneration(): number {
  return assetGeneration;
}

export function subscribeAssetGeneration(listener: () => void): () => void {
  assetGenerationListeners.add(listener);
  return () => {
    assetGenerationListeners.delete(listener);
  };
}

export function bumpAssetGeneration(nextGen?: number): number {
  failedImageKeys.clear();
  const safeNext =
    typeof nextGen === "number" && Number.isFinite(nextGen)
      ? Math.trunc(nextGen)
      : undefined;
  assetGeneration =
    safeNext !== undefined && safeNext > assetGeneration
      ? safeNext
      : assetGeneration + 1;
  for (const listener of Array.from(assetGenerationListeners)) {
    try {
      listener();
    } catch {
      // Isolate listener exceptions so every mounted avatar still updates
    }
  }
  return assetGeneration;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === "string" && err.trim().length > 0) {
    return err.trim();
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  if (err && typeof err === "object" && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim().length > 0) {
      return msg.trim();
    }
  }
  return fallback;
}

async function invokeTauriCommand<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

function normalizeAssetStatus(
  data: RawAssetStatus | null | undefined
): ImageStatusResponse | null {
  if (!data || data.ok !== true) return null;
  const players =
    typeof data.indexedPlayers === "number" ? data.indexedPlayers : 0;
  const clubs = typeof data.indexedClubs === "number" ? data.indexedClubs : 0;
  const comps =
    typeof data.indexedCompetitions === "number" ? data.indexedCompetitions : 0;
  const kits = typeof data.indexedKits === "number" ? data.indexedKits : 0;
  const customFaces =
    typeof data.customFaces === "number" ? data.customFaces : 0;
  const customLogos =
    typeof data.customLogos === "number" ? data.customLogos : 0;
  const customKits = typeof data.customKits === "number" ? data.customKits : 0;
  const generation =
    typeof data.generation === "number" &&
    Number.isFinite(data.generation) &&
    data.generation >= 0
      ? Math.trunc(data.generation)
      : 0;

  return {
    ok: true,
    detected: Boolean(data.detected),
    graphicsPackDetected: Boolean(data.graphicsPackDetected),
    addrDataRoot:
      typeof data.addrDataRoot === "string" ? data.addrDataRoot : "",
    graphicsRoot:
      typeof data.graphicsRoot === "string" ? data.graphicsRoot : "",
    customAddrDataRoot:
      typeof data.customAddrDataRoot === "string"
        ? data.customAddrDataRoot
        : "",
    customGraphicsRoot:
      typeof data.customGraphicsRoot === "string"
        ? data.customGraphicsRoot
        : "",
    generation,
    indexedClubs: clubs,
    indexedCompetitions: comps,
    indexedPlayers: players,
    indexedFaces: players + customFaces,
    indexedLogos: clubs + comps + customLogos,
    indexedKits: kits + customKits,
    customFaces,
    customLogos,
    customKits,
    cachedImages: typeof data.cachedImages === "number" ? data.cachedImages : 0,
  };
}

function makeImageMissKey(
  uid: number,
  kind: GameImageKind,
  name?: string
): string {
  const safeUid = Number.isFinite(uid) && uid > 0 ? Math.trunc(uid) : 0;
  const normName = (name ?? "").trim().toLowerCase();
  return `${kind}:${safeUid}:${normName}`;
}

export function getGameImageUrl(
  uid: number,
  kind: GameImageKind,
  refKey?: string,
  name?: string
): string {
  const safeUid = Number.isFinite(uid) && uid > 0 ? Math.trunc(uid) : 0;
  const params = new URLSearchParams();
  if (safeUid > 0) params.set("uid", String(safeUid));
  params.set("kind", kind);
  const trimmedName = name?.trim();
  if (trimmedName) {
    params.set("name", trimmedName);
  }
  const trimmedRef = refKey?.trim();
  if (trimmedRef) {
    params.set("refKey", trimmedRef);
  }
  if (assetGeneration > 0) {
    params.set("v", String(assetGeneration));
  }
  return `${getAssetBaseUrl()}/image?${params.toString()}`;
}

export function markImageFailed(
  uid: number,
  kind: GameImageKind,
  name?: string
): void {
  const safeUid = Number.isFinite(uid) && uid > 0 ? Math.trunc(uid) : 0;
  const trimmedName = (name ?? "").trim();
  if (safeUid <= 0 && trimmedName.length < 2) return;
  if (failedImageKeys.size >= MAX_MISS_CACHE_SIZE) {
    failedImageKeys.clear();
  }
  failedImageKeys.add(makeImageMissKey(safeUid, kind, trimmedName));
}

export function isImageKnownMissing(
  uid: number,
  kind: GameImageKind,
  name?: string
): boolean {
  const safeUid = Number.isFinite(uid) && uid > 0 ? Math.trunc(uid) : 0;
  const trimmedName = (name ?? "").trim();
  if (safeUid <= 0 && trimmedName.length < 2) return true;
  return failedImageKeys.has(makeImageMissKey(safeUid, kind, trimmedName));
}

export function clearImageMissCache(): void {
  failedImageKeys.clear();
}

export async function fetchImageStatus(
  signal?: AbortSignal
): Promise<ImageStatusResponse | null> {
  if (signal?.aborted) return null;

  if (isTauriDesktop()) {
    try {
      const raw = await invokeTauriCommand<RawAssetStatus>("get_asset_status");
      if (signal?.aborted) return null;
      const normalized = normalizeAssetStatus(raw);
      if (normalized) return normalized;
    } catch {
      // Fall back to HTTP status endpoint below
    }
  }

  if (signal?.aborted) return null;

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 3500);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const res = await fetch(`${getAssetBaseUrl()}/status`, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as RawAssetStatus | null;
    return normalizeAssetStatus(data);
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function saveAssetPaths(
  addrDataRoot: string,
  graphicsRoot: string
): Promise<ImageStatusResponse> {
  const payload = {
    addrDataRoot: addrDataRoot.trim(),
    graphicsRoot: graphicsRoot.trim(),
  };

  if (isTauriDesktop()) {
    try {
      const raw = await invokeTauriCommand<RawAssetStatus>(
        "set_asset_paths",
        payload
      );
      const normalized = normalizeAssetStatus(raw);
      if (!normalized) {
        throw new Error("Không nhận được trạng thái kho ảnh hợp lệ sau khi lưu.");
      }
      clearImageMissCache();
      bumpAssetGeneration(normalized.generation);
      return normalized;
    } catch (err) {
      throw new Error(
        extractErrorMessage(err, "Không thể lưu cấu hình thư mục ảnh FM27.")
      );
    }
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${LOCAL_ASSET_BASE_URL}/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = "";
      try {
        const errBody = (await res.json()) as
          | { error?: string; message?: string }
          | null;
        detail = errBody?.error || errBody?.message || "";
      } catch {
        // Ignore non-JSON body
      }
      throw new Error(
        detail ||
          "Cấu hình thư mục ảnh tùy chỉnh chỉ khả dụng khi ứng dụng Desktop hoặc máy chủ ảnh đang chạy."
      );
    }
    const raw = (await res.json()) as RawAssetStatus | null;
    const normalized = normalizeAssetStatus(raw);
    if (!normalized) {
      throw new Error("Không nhận được trạng thái kho ảnh hợp lệ sau khi lưu.");
    }
    clearImageMissCache();
    bumpAssetGeneration(normalized.generation);
    return normalized;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Hết thời gian chờ khi lưu cấu hình kho ảnh FM27.");
    }
    throw new Error(
      extractErrorMessage(
        err,
        "Cấu hình thư mục ảnh tùy chỉnh chỉ khả dụng trên ứng dụng Desktop FM27 Studio."
      )
    );
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function rescanGameAssets(): Promise<ImageStatusResponse> {
  if (isTauriDesktop()) {
    try {
      const raw = await invokeTauriCommand<RawAssetStatus>("rescan_game_assets");
      const normalized = normalizeAssetStatus(raw);
      if (!normalized) {
        throw new Error(
          "Không nhận được trạng thái kho ảnh hợp lệ sau khi quét lại."
        );
      }
      clearImageMissCache();
      bumpAssetGeneration(normalized.generation);
      return normalized;
    } catch (err) {
      throw new Error(
        extractErrorMessage(err, "Không thể quét lại kho ảnh FM27.")
      );
    }
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${LOCAL_ASSET_BASE_URL}/rescan`, {
      method: "POST",
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = "";
      try {
        const errBody = (await res.json()) as
          | { error?: string; message?: string }
          | null;
        detail = errBody?.error || errBody?.message || "";
      } catch {
        // Ignore non-JSON error body
      }
      throw new Error(detail || `Máy chủ ảnh trả về lỗi HTTP ${res.status}.`);
    }
    const raw = (await res.json()) as RawAssetStatus | null;
    const normalized = normalizeAssetStatus(raw);
    if (!normalized) {
      throw new Error("Phản hồi quét lại kho ảnh không hợp lệ.");
    }
    clearImageMissCache();
    bumpAssetGeneration(normalized.generation);
    return normalized;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Hết thời gian chờ khi quét lại kho ảnh FM27.");
    }
    throw new Error(
      extractErrorMessage(
        err,
        "Không thể kết nối máy chủ ảnh cục bộ (127.0.0.1:27028) để quét lại."
      )
    );
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function pickAssetFolder(
  title: string,
  initialDir?: string
): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  try {
    const picked = await invokeTauriCommand<string | null>(
      "pick_folder_dialog",
      {
        title,
        initialDir: initialDir?.trim() ? initialDir.trim() : null,
      }
    );
    return typeof picked === "string" && picked.trim().length > 0
      ? picked.trim()
      : null;
  } catch {
    return null;
  }
}

const CLUB_NOISE_TOKENS = new Set([
  "fc",
  "cf",
  "sc",
  "ac",
  "as",
  "afc",
  "cfc",
  "ssc",
  "fk",
  "sk",
  "bk",
  "if",
  "sv",
  "cd",
  "ud",
  "sd",
  "rc",
  "ca",
  "ec",
  "club",
  "de",
  "del",
  "la",
  "el",
  "the",
  "of",
]);

function extractInitialChar(token: string): string {
  const match = token.match(/[\p{L}\p{N}]/u);
  return match ? match[0].toUpperCase() : "";
}

function extractFirstLetters(token: string, count: number): string {
  const matches = token.match(/[\p{L}\p{N}]/gu);
  if (!matches || matches.length === 0) return "";
  return matches.slice(0, count).join("").toUpperCase();
}

export function getEntityMonogram(
  name: string,
  kind: GameImageKind = "person"
): string {
  const cleaned = (name || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/['"`]/g, "")
    .trim();

  if (!cleaned) return "?";

  const rawTokens = cleaned
    .split(/[\s\-_/.,]+/)
    .map((t) => t.trim())
    .filter((t) => extractInitialChar(t).length > 0);

  if (rawTokens.length === 0) return "?";

  if (kind === "nation") {
    if (rawTokens.length === 1) {
      return extractFirstLetters(rawTokens[0], 3) || "?";
    }
    return (
      (extractInitialChar(rawTokens[0]) + extractInitialChar(rawTokens[1])) || "?"
    );
  }

  if (kind === "club" || kind === "kit") {
    const meaningful = rawTokens.filter(
      (t) => !CLUB_NOISE_TOKENS.has(t.toLowerCase())
    );
    const pool = meaningful.length > 0 ? meaningful : rawTokens;
    if (pool.length === 1) {
      return extractFirstLetters(pool[0], 2) || "?";
    }
    return (extractInitialChar(pool[0]) + extractInitialChar(pool[1])) || "?";
  }

  // Person: first name initial + surname initial
  if (rawTokens.length === 1) {
    return extractFirstLetters(rawTokens[0], 2) || "?";
  }
  const first = extractInitialChar(rawTokens[0]);
  const last = extractInitialChar(rawTokens[rawTokens.length - 1]);
  return (first + last) || "?";
}

function fnv1aHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function resolveSeedIndex(
  name: string,
  uid: number | null | undefined,
  length: number
): number {
  const seed =
    typeof uid === "number" && Number.isFinite(uid) && uid > 0
      ? `uid:${Math.trunc(uid)}`
      : `name:${(name || "").trim().toLowerCase()}`;
  return fnv1aHash(seed) % length;
}

// Curated Football Manager heritage club swatches (refined, subtle tonal gradients)
const CLUB_CREST_DARK: readonly AvatarPalette[] = [
  { bgFrom: "#1b4332", bgTo: "#0f291e", fg: "#d8f5e5", accent: "#34d399", sheen: "rgba(255,255,255,0.10)" },
  { bgFrom: "#1d3557", bgTo: "#112036", fg: "#dbeafe", accent: "#60a5fa", sheen: "rgba(255,255,255,0.11)" },
  { bgFrom: "#5b1f29", bgTo: "#361118", fg: "#ffe4e6", accent: "#fb7185", sheen: "rgba(255,255,255,0.10)" },
  { bgFrom: "#533b14", bgTo: "#33230a", fg: "#fef3c7", accent: "#fbbf24", sheen: "rgba(255,255,255,0.11)" },
  { bgFrom: "#282c58", bgTo: "#181a38", fg: "#e0e7ff", accent: "#818cf8", sheen: "rgba(255,255,255,0.10)" },
  { bgFrom: "#15424b", bgTo: "#0c282e", fg: "#cffafe", accent: "#22d3ee", sheen: "rgba(255,255,255,0.10)" },
  { bgFrom: "#4a2545", bgTo: "#2d152a", fg: "#f5d0fe", accent: "#e879f9", sheen: "rgba(255,255,255,0.10)" },
  { bgFrom: "#572d18", bgTo: "#341a0d", fg: "#ffedd5", accent: "#fb923c", sheen: "rgba(255,255,255,0.10)" },
  { bgFrom: "#233c36", bgTo: "#142420", fg: "#ccfbf1", accent: "#2dd4bf", sheen: "rgba(255,255,255,0.10)" },
  { bgFrom: "#363c4f", bgTo: "#202431", fg: "#e2e8f0", accent: "#94a3b8", sheen: "rgba(255,255,255,0.10)" },
  { bgFrom: "#3b3f18", bgTo: "#23260d", fg: "#ecfccb", accent: "#a3e635", sheen: "rgba(255,255,255,0.10)" },
  { bgFrom: "#1e3a5f", bgTo: "#12233b", fg: "#e0f2fe", accent: "#38bdf8", sheen: "rgba(255,255,255,0.11)" },
];

const CLUB_CREST_LIGHT: readonly AvatarPalette[] = [
  { bgFrom: "#1f6f4a", bgTo: "#154f34", fg: "#f0fdf4", accent: "#86efac", sheen: "rgba(255,255,255,0.16)" },
  { bgFrom: "#26538d", bgTo: "#1b3b66", fg: "#eff6ff", accent: "#93c5fd", sheen: "rgba(255,255,255,0.16)" },
  { bgFrom: "#8b2c3b", bgTo: "#631d28", fg: "#fff1f2", accent: "#fda4af", sheen: "rgba(255,255,255,0.15)" },
  { bgFrom: "#8c6118", bgTo: "#65440e", fg: "#fffbeb", accent: "#fcd34d", sheen: "rgba(255,255,255,0.16)" },
  { bgFrom: "#3d4282", bgTo: "#2b2f60", fg: "#eef2ff", accent: "#a5b4fc", sheen: "rgba(255,255,255,0.15)" },
  { bgFrom: "#1c6473", bgTo: "#124652", fg: "#ecfeff", accent: "#67e8f9", sheen: "rgba(255,255,255,0.15)" },
  { bgFrom: "#6d3666", bgTo: "#4d2448", fg: "#fdf4ff", accent: "#f0abfc", sheen: "rgba(255,255,255,0.15)" },
  { bgFrom: "#8c4521", bgTo: "#663115", fg: "#fff7ed", accent: "#fdba74", sheen: "rgba(255,255,255,0.15)" },
  { bgFrom: "#24665a", bgTo: "#184940", fg: "#f0fdfa", accent: "#5eead4", sheen: "rgba(255,255,255,0.15)" },
  { bgFrom: "#475269", bgTo: "#323b4d", fg: "#f8fafc", accent: "#cbd5e1", sheen: "rgba(255,255,255,0.15)" },
  { bgFrom: "#566320", bgTo: "#3c4614", fg: "#f7fee7", accent: "#bef264", sheen: "rgba(255,255,255,0.15)" },
  { bgFrom: "#1f5f8b", bgTo: "#154363", fg: "#f0f9ff", accent: "#7dd3fc", sheen: "rgba(255,255,255,0.16)" },
];

// Subtle editorial tonal portrait swatches matching Obsidian Dark & Porcelain Light
const PERSON_AVATAR_DARK: readonly AvatarPalette[] = [
  { bgFrom: "#273347", bgTo: "#1b2433", fg: "#dbeafe", accent: "#60a5fa", sheen: "rgba(255,255,255,0.08)" },
  { bgFrom: "#223934", bgTo: "#172824", fg: "#d1fae5", accent: "#34d399", sheen: "rgba(255,255,255,0.08)" },
  { bgFrom: "#382b45", bgTo: "#261d30", fg: "#ede9fe", accent: "#a78bfa", sheen: "rgba(255,255,255,0.08)" },
  { bgFrom: "#3f3223", bgTo: "#2b2217", fg: "#fef3c7", accent: "#fbbf24", sheen: "rgba(255,255,255,0.08)" },
  { bgFrom: "#3f2730", bgTo: "#2b1a20", fg: "#ffe4e6", accent: "#fb7185", sheen: "rgba(255,255,255,0.08)" },
  { bgFrom: "#223642", bgTo: "#16252e", fg: "#e0f2fe", accent: "#38bdf8", sheen: "rgba(255,255,255,0.08)" },
  { bgFrom: "#2f3545", bgTo: "#202531", fg: "#e2e8f0", accent: "#94a3b8", sheen: "rgba(255,255,255,0.08)" },
  { bgFrom: "#2a3829", bgTo: "#1d271c", fg: "#dcfce7", accent: "#4ade80", sheen: "rgba(255,255,255,0.08)" },
];

const PERSON_AVATAR_LIGHT: readonly AvatarPalette[] = [
  { bgFrom: "#dce7f7", bgTo: "#cad9f2", fg: "#1e3a5f", accent: "#2563eb", sheen: "rgba(255,255,255,0.45)" },
  { bgFrom: "#d7f0e4", bgTo: "#c2e6d5", fg: "#14532d", accent: "#059669", sheen: "rgba(255,255,255,0.45)" },
  { bgFrom: "#e6dff7", bgTo: "#d7ccf2", fg: "#4c1d95", accent: "#7c3aed", sheen: "rgba(255,255,255,0.45)" },
  { bgFrom: "#f5e8ce", bgTo: "#edd9b4", fg: "#78350f", accent: "#d97706", sheen: "rgba(255,255,255,0.45)" },
  { bgFrom: "#f6dce2", bgTo: "#eecad3", fg: "#881337", accent: "#e11d48", sheen: "rgba(255,255,255,0.45)" },
  { bgFrom: "#d8ecf7", bgTo: "#c3e1f2", fg: "#0c4a6e", accent: "#0284c7", sheen: "rgba(255,255,255,0.45)" },
  { bgFrom: "#dfe4ee", bgTo: "#cfd6e4", fg: "#1e293b", accent: "#475569", sheen: "rgba(255,255,255,0.45)" },
  { bgFrom: "#ddeed9", bgTo: "#cae4c4", fg: "#14532d", accent: "#16a34a", sheen: "rgba(255,255,255,0.45)" },
];

export function getClubCrestPalette(
  name: string,
  uid?: number | null,
  dark = true
): AvatarPalette {
  const list = dark ? CLUB_CREST_DARK : CLUB_CREST_LIGHT;
  return list[resolveSeedIndex(name, uid, list.length)];
}

export function getPersonAvatarPalette(
  name: string,
  uid?: number | null,
  dark = true
): AvatarPalette {
  const list = dark ? PERSON_AVATAR_DARK : PERSON_AVATAR_LIGHT;
  return list[resolveSeedIndex(name, uid, list.length)];
}
