import type {
  ActionLogEntry,
  ActionResponse,
  AppSettings,
  BatchSetFieldResultItem,
  BatchSetFieldsResponse,
  EntityResponse,
  ExportJsonResult,
  FieldMetaResponse,
  FreezeRule,
  GlobalSearchResponse,
  MovePersonRequest,
  MovePersonResponse,
  NationsResponse,
  PresetItem,
  RawEntityResponse,
  ScanEntityType,
  ScanItem,
  SetFieldResponse,
  SquadPlayer,
  StaffResponse,
  StatusResponse,
  TeamsResponse,
  ThemeAccent,
  VaultRecord,
  ViewedEntity,
} from "./types";
import { enrichEntity } from "./utils/fieldMeta";

export { extractCurrencySymbol, formatMoney } from "./utils/text";

const BASE = "http://127.0.0.1:27027";
const BRIDGE_TIMEOUT_MS = 35_000;

const STORAGE_KEYS = {
  presets: "fm27_presets",
  vault: "fm27_vault",
  actionLog: "fm27_action_log",
  freezes: "fm27_freezes",
  settings: "fm27_settings",
} as const;

const VALID_ACCENTS = new Set<ThemeAccent>([
  "emerald",
  "sapphire",
  "gold",
  "crimson",
]);

export const DEFAULT_SETTINGS: AppSettings = {
  dark: true,
  accent: "emerald",
  instantMode: false,
  freezeAutoEnabled: false,
  freezeIntervalSec: 30,
};

function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function parseBridgeText<T>(text: string): T {
  const trimmed = text.trim();
  if (trimmed.includes("Visit /status or /spy-log")) {
    throw new Error(
      "FM27 đang chạy plugin PoC cũ trong RAM — hãy thoát hẳn game FM27 rồi mở lại để nạp FM27StudioBridge.dll mới."
    );
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(
      `Phản hồi không phải JSON từ FM27 Bridge: ${trimmed.slice(0, 120)}`
    );
  }
}

function normalizeReadbackValue(val: string | undefined): string {
  if (val === undefined || val === null) return "";
  const trimmed = String(val).trim();
  if (/^true$/i.test(trimmed)) return "true";
  if (/^false$/i.test(trimmed)) return "false";
  return val;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? init.body : undefined;
    const text = await invoke<string>("bridge_request", { method, path, body });
    return parseBridgeText<T>(text);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BRIDGE_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return parseBridgeText<T>(text);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(
        `Hết thời gian chờ phản hồi từ FM27 Bridge (${BRIDGE_TIMEOUT_MS / 1000}s).`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const bridgeApi = {
  getStatus: async (): Promise<StatusResponse> => {
    const res = await fetchJson<StatusResponse>("/api/status");
    if (res.error) throw new Error(res.error);
    return res;
  },

  getSquad: async (params?: {
    teamIndex?: number;
    scope?: "first" | "loaned" | "youth";
  }): Promise<SquadPlayer[]> => {
    const qs = new URLSearchParams();
    if (params?.teamIndex !== undefined && Number.isFinite(params.teamIndex)) {
      qs.set("teamIndex", String(params.teamIndex));
    }
    if (params?.scope) {
      qs.set("scope", params.scope);
    }
    const path = qs.toString() ? `/api/squad?${qs.toString()}` : "/api/squad";
    const res = await fetchJson<{ players?: SquadPlayer[]; error?: string }>(
      path
    );
    if (res.error) throw new Error(res.error);
    return res.players ?? [];
  },

  getTeams: async (): Promise<TeamsResponse> => {
    const res = await fetchJson<TeamsResponse>("/api/teams");
    return {
      ...res,
      ok: res.ok ?? !res.error,
      teams: Array.isArray(res.teams) ? res.teams : [],
    };
  },

  getStaff: async (): Promise<StaffResponse> => {
    const res = await fetchJson<StaffResponse>("/api/staff");
    const staff = Array.isArray(res.staff) ? res.staff : [];
    return {
      ...res,
      ok: res.ok ?? !res.error,
      count: res.count ?? staff.length,
      staff,
    };
  },

  getNations: async (): Promise<NationsResponse> => {
    const res = await fetchJson<NationsResponse>("/api/nations");
    const nations = Array.isArray(res.nations) ? res.nations : [];
    return {
      ...res,
      ok: res.ok ?? !res.error,
      count: res.count ?? nations.length,
      nations,
    };
  },

  globalSearch: async (
    query: string,
    limit?: number
  ): Promise<GlobalSearchResponse> => {
    const qs = new URLSearchParams({ q: query });
    if (limit !== undefined && Number.isFinite(limit)) {
      qs.set("limit", String(limit));
    }
    const res = await fetchJson<GlobalSearchResponse>(
      `/api/search?${qs.toString()}`
    );
    const results = Array.isArray(res.results) ? res.results : [];
    return {
      ...res,
      ok: res.ok ?? !res.error,
      query: res.query ?? query,
      count: res.count ?? results.length,
      results,
    };
  },

  getFieldMeta: async (id: string): Promise<FieldMetaResponse> => {
    const qs = new URLSearchParams({ id });
    const res = await fetchJson<FieldMetaResponse>(
      `/api/field/meta?${qs.toString()}`
    );
    return {
      ...res,
      ok: res.ok ?? !res.error,
      id: res.id ?? id,
      code: res.code,
      options: Array.isArray(res.options) ? res.options : [],
    };
  },

  setFieldOptional: async (
    id: string,
    ticked: boolean
  ): Promise<{ ok: boolean; code?: string; error?: string }> => {
    return fetchJson<{ ok: boolean; code?: string; error?: string }>(
      "/api/field/optional",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ticked }),
      }
    );
  },

  getViewed: async (): Promise<ViewedEntity> => {
    const res = await fetchJson<ViewedEntity>("/api/viewed");
    if (res.error) throw new Error(res.error);
    return res;
  },

  loadEntity: async (params: {
    target?: string;
    refKey?: string;
    sections?: string;
  }): Promise<EntityResponse> => {
    const qs = new URLSearchParams();
    if (params.target) qs.set("target", params.target);
    if (params.refKey) qs.set("refKey", params.refKey);
    // Default to "details" (Sections) — avoids Bridge v1.0.0's duplicate walks & dropped GK attrs and doubles speed
    qs.set("sections", params.sections ?? "details");

    const raw = await fetchJson<RawEntityResponse>(
      `/api/entity?${qs.toString()}`
    );
    if (raw.error) throw new Error(raw.error);
    return enrichEntity(raw);
  },

  getEntity: async (params: {
    target?: string;
    refKey?: string;
    sections?: string;
  }): Promise<EntityResponse> => {
    return bridgeApi.loadEntity(params);
  },

  scanDatabase: async (params: {
    type: ScanEntityType;
    start: number;
    count: number;
    query?: string;
    minCa?: number;
    maxCa?: number;
    minPa?: number;
    maxPa?: number;
    minAge?: number;
    maxAge?: number;
    freeAgent?: boolean;
    role?: "player" | "staff" | "gk";
    position?: string;
  }): Promise<{ start: number; count: number; items: ScanItem[] }> => {
    const qs = new URLSearchParams({
      type: params.type,
      start: String(params.start),
      count: String(params.count),
      query: params.query ?? "",
    });
    if (params.minCa !== undefined && Number.isFinite(params.minCa)) {
      qs.set("minCa", String(params.minCa));
    }
    if (params.maxCa !== undefined && Number.isFinite(params.maxCa)) {
      qs.set("maxCa", String(params.maxCa));
    }
    if (params.minPa !== undefined && Number.isFinite(params.minPa)) {
      qs.set("minPa", String(params.minPa));
    }
    if (params.maxPa !== undefined && Number.isFinite(params.maxPa)) {
      qs.set("maxPa", String(params.maxPa));
    }
    if (params.minAge !== undefined && Number.isFinite(params.minAge)) {
      qs.set("minAge", String(params.minAge));
    }
    if (params.maxAge !== undefined && Number.isFinite(params.maxAge)) {
      qs.set("maxAge", String(params.maxAge));
    }
    if (params.freeAgent) {
      qs.set("freeAgent", "true");
    }
    if (params.role) {
      qs.set("role", params.role);
    }
    if (params.position) {
      qs.set("position", params.position);
    }
    const res = await fetchJson<{
      start?: number;
      count?: number;
      items?: ScanItem[];
      error?: string;
    }>(`/api/scan?${qs.toString()}`);
    if (res.error) throw new Error(res.error);
    return {
      start: res.start ?? params.start,
      count: res.count ?? params.count,
      items: res.items ?? [],
    };
  },

  setField: async (
    id: string,
    value: string | number | boolean
  ): Promise<SetFieldResponse> => {
    const res = await fetchJson<SetFieldResponse>("/api/field/set", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, value: String(value) }),
    });
    return {
      ...res,
      code: res.code,
      value:
        res.value !== undefined
          ? normalizeReadbackValue(res.value)
          : undefined,
      displayValue:
        res.displayValue !== undefined ? String(res.displayValue) : undefined,
    };
  },

  batchSetFields: async (
    edits: Array<{ id: string; value: string | number | boolean }>
  ): Promise<BatchSetFieldsResponse> => {
    const res = await fetchJson<{
      ok?: boolean;
      code?: string;
      applied?: number;
      total?: number;
      results?: BatchSetFieldResultItem[];
      error?: string;
    }>("/api/fields/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        edits: edits.map((e) => ({ id: e.id, value: String(e.value) })),
      }),
    });
    if (res.error && !Array.isArray(res.results) && !res.code) {
      throw new Error(res.error);
    }
    const results: BatchSetFieldResultItem[] = (res.results ?? []).map((r) => ({
      ...r,
      code: r.code,
      value: normalizeReadbackValue(r.value),
      displayValue:
        r.displayValue !== undefined ? String(r.displayValue) : undefined,
    }));
    return {
      ok: Boolean(res.ok),
      code: res.code,
      applied: res.applied ?? results.filter((r) => r.ok).length,
      total: res.total ?? edits.length,
      results,
      error: res.error,
    };
  },

  runAction: async (
    action: string,
    target: string,
    refKey?: string
  ): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, target, refKey: refKey ?? "" }),
    });
  },

  runEvent: async (
    event: string,
    target: string,
    refKey?: string,
    payload?: string,
    payloadType?: "string" | "int" | "bool"
  ): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event,
        target,
        refKey: refKey ?? "",
        ...(payload !== undefined ? { payload } : {}),
        ...(payloadType !== undefined ? { payloadType } : {}),
      }),
    });
  },

  movePerson: async (req: MovePersonRequest): Promise<MovePersonResponse> => {
    return fetchJson<MovePersonResponse>("/api/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    });
  },
};

// ---------------------------------------------------------------------------
// JSON persistence helpers (Tauri invoke with localStorage fallback)
// ---------------------------------------------------------------------------

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, data: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

async function loadJsonArray<T>(command: string, storageKey: string): Promise<T[]> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const raw = await invoke<string>(command);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  }
  const local = readLocalJson<unknown>(storageKey, []);
  return Array.isArray(local) ? (local as T[]) : [];
}

async function saveJsonStore(
  command: string,
  storageKey: string,
  data: unknown
): Promise<void> {
  const json = JSON.stringify(data);
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke<void>(command, { json });
    return;
  }
  writeLocalJson(storageKey, data);
}

const VALID_FREEZE_INTERVALS = [30, 60, 120, 300] as const;

function snapFreezeInterval(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return DEFAULT_SETTINGS.freezeIntervalSec;
  }
  let best: number = VALID_FREEZE_INTERVALS[0];
  let bestDiff = Math.abs(raw - best);
  for (const candidate of VALID_FREEZE_INTERVALS) {
    const diff = Math.abs(raw - candidate);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}

function sanitizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SETTINGS };
  const obj = raw as Partial<AppSettings>;
  return {
    dark: typeof obj.dark === "boolean" ? obj.dark : DEFAULT_SETTINGS.dark,
    accent:
      typeof obj.accent === "string" && VALID_ACCENTS.has(obj.accent as ThemeAccent)
        ? (obj.accent as ThemeAccent)
        : DEFAULT_SETTINGS.accent,
    instantMode:
      typeof obj.instantMode === "boolean"
        ? obj.instantMode
        : DEFAULT_SETTINGS.instantMode,
    freezeAutoEnabled:
      typeof obj.freezeAutoEnabled === "boolean"
        ? obj.freezeAutoEnabled
        : DEFAULT_SETTINGS.freezeAutoEnabled,
    freezeIntervalSec: snapFreezeInterval(obj.freezeIntervalSec),
  };
}

function detectBrowserPlatform(): string {
  if (typeof navigator === "undefined") return "windows";
  const ua = `${navigator.platform || ""} ${navigator.userAgent || ""}`.toLowerCase();
  if (ua.includes("mac")) return "macos";
  if (ua.includes("linux")) return "linux";
  return "windows";
}

// ---------------------------------------------------------------------------
// Safe Tauri 2 desktop wrappers (work seamlessly in Desktop & Browser preview)
// ---------------------------------------------------------------------------

export const desktopApi = {
  async minimize(): Promise<void> {
    if (!isTauriEnv()) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().minimize();
  },

  async toggleMaximize(): Promise<void> {
    if (!isTauriEnv()) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().toggleMaximize();
  },

  async isMaximized(): Promise<boolean> {
    if (!isTauriEnv()) return false;
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      return await getCurrentWindow().isMaximized();
    } catch {
      return false;
    }
  },

  async onResized(cb: () => void): Promise<() => void> {
    if (isTauriEnv()) {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const unlisten = await getCurrentWindow().onResized(() => cb());
        return unlisten;
      } catch {
        // Fall through to browser resize listener
      }
    }
    if (typeof window === "undefined") return () => {};
    const handler = () => cb();
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  },

  async close(): Promise<void> {
    if (!isTauriEnv()) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  },

  async setAlwaysOnTop(flag: boolean): Promise<void> {
    if (!isTauriEnv()) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setAlwaysOnTop(flag);
  },

  async getPlatform(): Promise<string> {
    if (isTauriEnv()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        return await invoke<string>("get_platform");
      } catch {
        return detectBrowserPlatform();
      }
    }
    return detectBrowserPlatform();
  },

  async setWindowTheme(dark: boolean): Promise<void> {
    if (!isTauriEnv()) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<void>("set_window_theme", { dark });
    } catch {
      // Ignore if running on older native shell
    }
  },

  // ---- Presets ----
  async loadPresets(): Promise<PresetItem[]> {
    if (isTauriEnv()) {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<PresetItem[]>("load_presets");
    }
    return readLocalJson<PresetItem[]>(STORAGE_KEYS.presets, []);
  },

  async savePreset(preset: PresetItem): Promise<PresetItem[]> {
    const safePreset: PresetItem = {
      ...preset,
      values: preset.values ?? {},
    };
    if (isTauriEnv()) {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<PresetItem[]>("save_preset", {
        preset: safePreset,
      });
    }
    const existing = await this.loadPresets();
    const next = [safePreset, ...existing.filter((p) => p.id !== safePreset.id)];
    writeLocalJson(STORAGE_KEYS.presets, next);
    return next;
  },

  async deletePreset(id: string): Promise<PresetItem[]> {
    if (isTauriEnv()) {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<PresetItem[]>("delete_preset", { id });
    }
    const existing = await this.loadPresets();
    const next = existing.filter((p) => p.id !== id);
    writeLocalJson(STORAGE_KEYS.presets, next);
    return next;
  },

  // ---- File Export ----
  async exportJsonFile(
    filename: string,
    content: string
  ): Promise<ExportJsonResult> {
    if (isTauriEnv()) {
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<string | { path?: string }>("export_json_file", {
        filename,
        content,
      });
      const path =
        typeof res === "string"
          ? res
          : res && typeof res === "object" && typeof res.path === "string"
          ? res.path
          : undefined;
      return { path, method: "native" };
    }
    const blob = new Blob([content], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { method: "browser" };
  },

  // ---- Change Vault ----
  async loadVault(): Promise<VaultRecord[]> {
    return loadJsonArray<VaultRecord>("load_vault", STORAGE_KEYS.vault);
  },

  async saveVault(records: VaultRecord[]): Promise<void> {
    await saveJsonStore("save_vault", STORAGE_KEYS.vault, records);
  },

  // ---- Action Log ----
  async loadActionLog(): Promise<ActionLogEntry[]> {
    return loadJsonArray<ActionLogEntry>(
      "load_action_log",
      STORAGE_KEYS.actionLog
    );
  },

  async saveActionLog(entries: ActionLogEntry[]): Promise<void> {
    await saveJsonStore("save_action_log", STORAGE_KEYS.actionLog, entries);
  },

  // ---- Freeze Rules ----
  async loadFreezes(): Promise<FreezeRule[]> {
    return loadJsonArray<FreezeRule>("load_freezes", STORAGE_KEYS.freezes);
  },

  async saveFreezes(rules: FreezeRule[]): Promise<void> {
    await saveJsonStore("save_freezes", STORAGE_KEYS.freezes, rules);
  },

  // ---- Settings ----
  async loadSettings(): Promise<AppSettings> {
    if (isTauriEnv()) {
      const { invoke } = await import("@tauri-apps/api/core");
      const raw = await invoke<string>("load_settings");
      return sanitizeSettings(JSON.parse(raw));
    }
    return sanitizeSettings(
      readLocalJson<Partial<AppSettings>>(STORAGE_KEYS.settings, {})
    );
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    await saveJsonStore("save_settings", STORAGE_KEYS.settings, settings);
  },
};
