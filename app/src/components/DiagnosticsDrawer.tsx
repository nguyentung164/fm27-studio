import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import licenseEnglish from "../../../LICENSE?raw";
import licenseVietnamese from "../../../LICENSE.vi.md?raw";
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  Database,
  Download,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import {
  bridgeApi,
  desktopApi,
  getClientBridgeTelemetry,
} from "../api";
import {
  BRIDGE_DEPLOY_COMMAND,
  evaluateBridgeVersionDrift,
  EXPECTED_BRIDGE_VERSION,
} from "../utils/bridgeVersionCheck";
import type {
  BridgeLogResponse,
  BridgeSyncStatus,
  ClientBridgeTelemetryEntry,
  RamDiagnosticsResponse,
  RustBridgeTelemetryResponse,
  StatusResponse,
  StorageHealthResponse,
} from "../types";
import type { ImageStatusResponse } from "../utils/gameImages";

export interface DiagnosticsDrawerProps {
  open: boolean;
  dark: boolean;
  accent?: string;
  status: StatusResponse | null;
  connected: boolean;
  onClose: () => void;
  onToast?: (
    title: string,
    desc?: string,
    tone?: "success" | "error" | "warning" | "info"
  ) => void;
  onRefreshStatus?: () => Promise<void> | void;
  readOnlyMode?: boolean;
  ramWritesDisabled?: boolean;
  onToggleReadOnly?: (next: boolean) => Promise<void> | void;
  onToggleRamWritesDisabled?: (next: boolean) => Promise<void> | void;
  bridgeSync?: {
    supported: boolean;
    status: BridgeSyncStatus | null;
    busy: boolean;
    installingBepInEx?: boolean;
    bepinexProgressLabel?: string;
    canSaveAndQuit: boolean;
    onRefresh: () => void;
    onSyncNow: () => void;
    onInstallBepInEx?: () => void;
    onSaveAndCloseThenSync?: () => void;
    onPickGameFolder: () => void;
  };
}

// Local structural interfaces so DiagnosticsDrawer compiles cleanly regardless
// of parallel updates to api.ts / types.ts.
interface RamDiagSnapshot {
  ok?: boolean;
  ready?: boolean;
  peopleCount?: number;
  resolutionMs?: number;
  writes?: number;
  fallbacks?: number;
  lastFallback?: string;
  error?: string;
  circuitOpen?: boolean;
  circuitReason?: string;
  consecutiveFailures?: number;
  quarantineCount?: number;
  quarantinedFields?: string[];
  raw?: Record<string, unknown>;
}

interface BridgeLogsSnapshot {
  ok?: boolean;
  lines: string[];
  totalLines?: number;
  logPath?: string;
  error?: string;
}

interface ClientTelemetryItem {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  elapsedMs: number;
  ok: boolean;
  ramTurbo: boolean;
  error?: string;
}

interface RustBridgeTelemetrySnapshot {
  available: boolean;
  totalRequests: number;
  reusedConnections: number;
  newConnections: number;
  reuseRatePct: number;
  avgLatencyMs: number;
  errors: number;
  retries: number;
  keepAliveEnabled: boolean;
  raw?: Record<string, unknown>;
}

interface StorageStoreHealthItem {
  key: string;
  label: string;
  filename: string;
  exists: boolean;
  sizeBytes: number;
  backupCount: number;
  validJson?: boolean;
  lastModified?: string;
}

interface StorageHealthSnapshot {
  available: boolean;
  mode: "desktop" | "browser";
  storageDir?: string;
  stores: StorageStoreHealthItem[];
  totalBytes: number;
  error?: string;
}

const KNOWN_STORES: Array<{ key: string; label: string; filename: string }> = [
  { key: "vault", label: "Kho gốc (Vault)", filename: "vault.json" },
  { key: "freezes", label: "Đóng băng", filename: "freezes.json" },
  { key: "presets", label: "Mẫu thiết lập", filename: "presets.json" },
  { key: "action_log", label: "Nhật ký lệnh", filename: "action_log.json" },
  {
    key: "dev_snapshots",
    label: "Phát triển cầu thủ",
    filename: "dev_snapshots.json",
  },
  { key: "settings", label: "Cài đặt", filename: "settings.json" },
];

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function readNum(obj: Record<string, unknown> | null, ...keys: string[]): number | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return undefined;
}

function readBool(obj: Record<string, unknown> | null, ...keys: string[]): boolean | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "boolean") return v;
  }
  return undefined;
}

function readStr(obj: Record<string, unknown> | null, ...keys: string[]): string | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim().length > 0) return v.trim();
  }
  return undefined;
}

function normalizeQuarantinedFields(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === "string") return item.trim();
        const rec = asRecord(item);
        if (rec) {
          return (
            readStr(rec, "field", "key", "canonicalKey", "name") ?? ""
          );
        }
        return "";
      })
      .filter(Boolean);
  }
  const rec = asRecord(raw);
  if (rec) {
    return Object.keys(rec).filter((k) => Boolean(k.trim()));
  }
  return [];
}

function normalizeRamDiag(
  raw: unknown,
  fallbackStatus: StatusResponse | null
): RamDiagSnapshot | null {
  const rec = asRecord(raw);
  const nested = asRecord(rec?.ramTurbo) ?? asRecord(rec?.ram) ?? null;
  const src = rec ?? nested;
  const statusRam = fallbackStatus?.ramTurbo;

  if (!src && !statusRam) return null;

  const quarantinedFields = normalizeQuarantinedFields(
    src?.quarantinedFields ??
      src?.quarantined_fields ??
      nested?.quarantinedFields
  );
  const quarantineCount =
    readNum(src, "quarantineCount", "quarantine_count") ??
    readNum(nested, "quarantineCount", "quarantine_count") ??
    quarantinedFields.length;

  return {
    ok: readBool(src, "ok"),
    ready:
      readBool(src, "ready") ??
      readBool(nested, "ready") ??
      statusRam?.ready ??
      false,
    peopleCount:
      readNum(src, "peopleCount", "people_count") ??
      readNum(nested, "peopleCount", "people_count") ??
      statusRam?.peopleCount ??
      0,
    resolutionMs:
      readNum(src, "resolutionMs", "resolution_ms") ??
      readNum(nested, "resolutionMs", "resolution_ms") ??
      statusRam?.resolutionMs,
    writes:
      readNum(src, "writes", "ramWrites", "ram_writes") ??
      readNum(nested, "writes") ??
      statusRam?.writes ??
      0,
    fallbacks:
      readNum(src, "fallbacks", "ramFallbacks", "ram_fallbacks") ??
      readNum(nested, "fallbacks") ??
      statusRam?.fallbacks ??
      0,
    lastFallback:
      readStr(src, "lastFallback", "last_fallback") ??
      readStr(nested, "lastFallback", "last_fallback") ??
      statusRam?.lastFallback,
    error:
      readStr(src, "error") ??
      readStr(nested, "error") ??
      statusRam?.error,
    circuitOpen:
      readBool(src, "circuitOpen", "circuit_open", "circuitBreakerOpen") ??
      readBool(nested, "circuitOpen", "circuit_open") ??
      false,
    circuitReason:
      readStr(src, "circuitReason", "circuit_reason", "circuitOpenReason") ??
      readStr(nested, "circuitReason", "circuit_reason"),
    consecutiveFailures:
      readNum(src, "consecutiveFailures", "consecutive_failures") ??
      readNum(nested, "consecutiveFailures", "consecutive_failures") ??
      0,
    quarantineCount,
    quarantinedFields,
    raw: rec ?? undefined,
  };
}

function normalizeBridgeLogs(raw: unknown): BridgeLogsSnapshot {
  const rec = asRecord(raw);
  if (!rec) {
    if (Array.isArray(raw)) {
      return {
        ok: true,
        lines: raw.map((x) => String(x)),
      };
    }
    return { ok: false, lines: [] };
  }
  let lines: string[] = [];
  if (Array.isArray(rec.lines)) {
    lines = rec.lines.map((l) => String(l));
  } else if (typeof rec.log === "string" && rec.log.trim()) {
    lines = rec.log.split(/\r?\n/);
  } else if (typeof rec.content === "string" && rec.content.trim()) {
    lines = rec.content.split(/\r?\n/);
  }
  return {
    ok: readBool(rec, "ok") ?? lines.length > 0,
    lines,
    totalLines: readNum(rec, "totalLines", "total_lines", "count") ?? lines.length,
    logPath: readStr(rec, "logPath", "log_path", "path"),
    error: readStr(rec, "error"),
  };
}

function normalizeClientTelemetry(raw: unknown): ClientTelemetryItem[] {
  const arr = Array.isArray(raw)
    ? raw
    : Array.isArray(asRecord(raw)?.entries)
    ? (asRecord(raw)!.entries as unknown[])
    : [];

  return arr
    .map((item, idx): ClientTelemetryItem | null => {
      const rec = asRecord(item);
      if (!rec) return null;
      const method = (readStr(rec, "method") ?? "GET").toUpperCase();
      const path = readStr(rec, "path", "endpoint", "url") ?? "/";
      const elapsedMs = Math.max(
        0,
        Math.round(readNum(rec, "elapsedMs", "durationMs", "latencyMs", "ms") ?? 0)
      );
      const ok = readBool(rec, "ok", "success") ?? true;
      const ramTurbo =
        readBool(rec, "ramTurbo", "usedRam", "isRam", "ram") ??
        path.startsWith("/api/ram/");
      const rawTs = rec.timestamp ?? rec.at ?? rec.ts;
      const timestamp =
        typeof rawTs === "number"
          ? new Date(rawTs).toISOString()
          : typeof rawTs === "string"
          ? rawTs
          : "";
      const id =
        readStr(rec, "id") ??
        (typeof rec.id === "number" ? String(rec.id) : `${idx}-${path}-${elapsedMs}`);
      return {
        id,
        timestamp,
        method,
        path,
        elapsedMs,
        ok,
        ramTurbo,
        error: readStr(rec, "error"),
      };
    })
    .filter((item): item is ClientTelemetryItem => item !== null)
    .reverse();
}

function normalizeRustTelemetry(raw: unknown): RustBridgeTelemetrySnapshot | null {
  const rec = asRecord(raw);
  if (!rec) return null;

  const totalRequests =
    readNum(rec, "totalRequests", "total_requests", "requests") ?? 0;
  const reusedConnections =
    readNum(rec, "reusedConnections", "reused_connections", "poolHits", "pool_hits") ?? 0;
  const newConnections =
    readNum(
      rec,
      "newConnections",
      "new_connections",
      "connectionsOpened",
      "connections_opened",
      "poolMisses",
      "pool_misses"
    ) ?? Math.max(0, totalRequests - reusedConnections);

  const rawRate = readNum(rec, "reuseRatePct", "reuse_rate_pct", "reuseRate", "reuse_rate");
  let reuseRatePct = 0;
  if (rawRate !== undefined) {
    reuseRatePct = rawRate <= 1 && rawRate > 0 ? Math.round(rawRate * 100) : Math.round(rawRate);
  } else if (totalRequests > 0) {
    reuseRatePct = Math.round((reusedConnections / totalRequests) * 100);
  }

  const avgLatencyMs = Math.round(
    readNum(rec, "avgElapsedMs", "avg_elapsed_ms", "avgLatencyMs", "avg_latency_ms", "averageLatencyMs") ?? 0
  );
  const recentErrs = Array.isArray(rec.recent)
    ? (rec.recent as unknown[]).filter((e) => readBool(asRecord(e), "ok") === false).length
    : 0;
  const errors =
    readNum(rec, "errors", "errorCount", "error_count") ?? recentErrs;
  const retries = readNum(rec, "retries", "retryCount", "retry_count") ?? 0;
  const keepAliveEnabled =
    readBool(rec, "keepAliveEnabled", "keep_alive_enabled", "keepAlive") ?? true;

  return {
    available: readBool(rec, "available") ?? readBool(rec, "ok") ?? true,
    totalRequests,
    reusedConnections,
    newConnections,
    reuseRatePct: Math.min(100, Math.max(0, reuseRatePct)),
    avgLatencyMs,
    errors,
    retries,
    keepAliveEnabled,
    raw: rec,
  };
}

function normalizeStorageHealth(raw: unknown): StorageHealthSnapshot {
  const isTauri =
    typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

  const rec = asRecord(raw);
  const rawList = Array.isArray(raw)
    ? raw
    : Array.isArray(rec?.stores)
    ? (rec!.stores as unknown[])
    : Array.isArray(rec?.files)
    ? (rec!.files as unknown[])
    : null;

  if (rawList) {
    const byKey = new Map<string, StorageStoreHealthItem>();
    for (const item of rawList) {
      const sRec = asRecord(item);
      if (!sRec) continue;
      const rawKey = (
        readStr(sRec, "key", "store", "name", "id") ??
        readStr(sRec, "filename", "file") ??
        ""
      )
        .toLowerCase()
        .replace(/\.json$/i, "");
      if (!rawKey) continue;
      const known = KNOWN_STORES.find(
        (k) => k.key === rawKey || k.filename.replace(/\.json$/, "") === rawKey
      );
      const backupArr = Array.isArray(sRec.backups) ? sRec.backups.length : undefined;
      const backupCount =
        readNum(sRec, "backupCount", "backup_count", "rollingBackups", "rolling_backups") ??
        backupArr ??
        0;
      const sizeBytes = readNum(sRec, "sizeBytes", "size_bytes", "bytes", "size") ?? 0;
      const exists = readBool(sRec, "exists") ?? sizeBytes > 0;
      byKey.set(known?.key ?? rawKey, {
        key: known?.key ?? rawKey,
        label: known?.label ?? rawKey,
        filename: readStr(sRec, "filename", "file") ?? known?.filename ?? `${rawKey}.json`,
        exists,
        sizeBytes,
        backupCount,
        validJson: readBool(sRec, "validJson", "valid_json", "healthy", "ok"),
        lastModified: readStr(sRec, "lastModified", "last_modified", "updatedAt"),
      });
    }

    const stores: StorageStoreHealthItem[] = KNOWN_STORES.map((known) => {
      return (
        byKey.get(known.key) ?? {
          key: known.key,
          label: known.label,
          filename: known.filename,
          exists: false,
          sizeBytes: 0,
          backupCount: 0,
        }
      );
    });
    for (const [k, v] of byKey.entries()) {
      if (!KNOWN_STORES.some((known) => known.key === k)) {
        stores.push(v);
      }
    }
    const totalBytes =
      readNum(rec, "totalBytes", "total_bytes") ??
      stores.reduce((acc, s) => acc + s.sizeBytes, 0);

    return {
      available: true,
      mode: isTauri ? "desktop" : "browser",
      storageDir: readStr(rec, "storageDir", "storage_dir", "dir", "dataDir"),
      stores,
      totalBytes,
      error: readStr(rec, "error"),
    };
  }

  // Fallback: inspect browser localStorage sizes cleanly
  const localKeyMap: Record<string, string> = {
    vault: "fm27_vault",
    freezes: "fm27_freezes",
    presets: "fm27_presets",
    action_log: "fm27_action_log",
    dev_snapshots: "fm27_dev_snapshots",
    settings: "fm27_settings",
  };
  const stores: StorageStoreHealthItem[] = KNOWN_STORES.map((known) => {
    let sizeBytes = 0;
    let exists = false;
    let validJson: boolean | undefined;
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        const val = window.localStorage.getItem(localKeyMap[known.key]);
        if (val !== null) {
          exists = true;
          sizeBytes = new Blob([val]).size;
          try {
            JSON.parse(val);
            validJson = true;
          } catch {
            validJson = false;
          }
        }
      } catch {
        // Ignore storage read issues
      }
    }
    return {
      key: known.key,
      label: known.label,
      filename: known.filename,
      exists,
      sizeBytes,
      backupCount: 0,
      validJson,
    };
  });

  return {
    available: false,
    mode: isTauri ? "desktop" : "browser",
    stores,
    totalBytes: stores.reduce((acc, s) => acc + s.sizeBytes, 0),
  };
}

function formatKb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0.0 KB";
  if (bytes < 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestampTag(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }
  if (typeof document !== "undefined") {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export const DiagnosticsDrawer: React.FC<DiagnosticsDrawerProps> = ({
  open,
  dark,
  accent,
  status,
  connected,
  onClose,
  onToast,
  onRefreshStatus,
  readOnlyMode,
  ramWritesDisabled,
  onToggleReadOnly,
  onToggleRamWritesDisabled,
  bridgeSync,
}) => {
  const [loading, setLoading] = useState(false);
  const [resettingCircuit, setResettingCircuit] = useState(false);
  const [togglingReadOnly, setTogglingReadOnly] = useState(false);
  const [togglingRamWrites, setTogglingRamWrites] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedDeployCmd, setCopiedDeployCmd] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>("");

  const [ramDiag, setRamDiag] = useState<RamDiagSnapshot | null>(null);
  const [bridgeLogs, setBridgeLogs] = useState<BridgeLogsSnapshot>({
    ok: false,
    lines: [],
  });
  const [clientTelemetry, setClientTelemetry] = useState<ClientTelemetryItem[]>(
    []
  );
  const [rustTelemetry, setRustTelemetry] =
    useState<RustBridgeTelemetrySnapshot | null>(null);
  const [storageHealth, setStorageHealth] = useState<StorageHealthSnapshot>(() =>
    normalizeStorageHealth(null)
  );
  const [bridgeImageStatus, setBridgeImageStatus] =
    useState<ImageStatusResponse | null>(null);

  const openRef = useRef(open);
  openRef.current = open;
  const copyTimerRef = useRef<number | null>(null);
  const copyDeployTimerRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  busyRef.current =
    resettingCircuit || exporting || togglingReadOnly || togglingRamWrites;

  const clearCopyTimer = () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (copyDeployTimerRef.current !== null) {
      window.clearTimeout(copyDeployTimerRef.current);
      copyDeployTimerRef.current = null;
    }
  };

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);

    // 3. Client request telemetry (synchronous)
    try {
      const clientRaw: ClientBridgeTelemetryEntry[] = getClientBridgeTelemetry();
      if (openRef.current) {
        setClientTelemetry(normalizeClientTelemetry(clientRaw));
      }
    } catch {
      if (openRef.current) setClientTelemetry([]);
    }

    // Run async diagnostic sources in parallel with resilient settlement
    const [ramRes, logsRes, rustRes, storageRes, imageRes] = await Promise.allSettled([
      connected
        ? bridgeApi.getRamDiagnostics()
        : Promise.resolve<RamDiagnosticsResponse | null>(null),
      connected
        ? bridgeApi.getBridgeLogs(60)
        : Promise.resolve<BridgeLogResponse | null>(null),
      desktopApi.getBridgeTelemetry() as Promise<RustBridgeTelemetryResponse | null>,
      desktopApi.getStorageHealth() as Promise<StorageHealthResponse | null>,
      connected
        ? bridgeApi.getImageStatus()
        : Promise.resolve<ImageStatusResponse | null>(null),
    ]);

    if (!openRef.current) return;

    setRamDiag(
      normalizeRamDiag(
        ramRes.status === "fulfilled" ? ramRes.value : null,
        status
      )
    );

    if (logsRes.status === "fulfilled" && logsRes.value !== null) {
      setBridgeLogs(normalizeBridgeLogs(logsRes.value));
    } else if (!connected) {
      setBridgeLogs({ ok: false, lines: [] });
    }

    setRustTelemetry(
      rustRes.status === "fulfilled"
        ? normalizeRustTelemetry(rustRes.value)
        : null
    );

    setStorageHealth(
      normalizeStorageHealth(
        storageRes.status === "fulfilled" ? storageRes.value : null
      )
    );

    setBridgeImageStatus(
      imageRes.status === "fulfilled" ? imageRes.value : null
    );

    // Refresh client telemetry again after our own /api/ram/diag & /api/logs calls
    try {
      setClientTelemetry(normalizeClientTelemetry(getClientBridgeTelemetry()));
    } catch {
      // Ignore
    }

    const now = new Date();
    setLastUpdatedAt(
      now.toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    );
    setLoading(false);
  }, [connected, status]);

  useEffect(() => {
    if (!open) {
      clearCopyTimer();
      setCopiedSummary(false);
      setCopiedDeployCmd(false);
      return;
    }
    void loadDiagnostics();
  }, [open, loadDiagnostics]);

  useEffect(() => {
    return () => clearCopyTimer();
  }, []);

  // Escape closes drawer safely when not busy
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        if (!busyRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  const effectiveRam = useMemo(
    () => ramDiag ?? normalizeRamDiag(null, status),
    [ramDiag, status]
  );

  const appVersion =
    typeof __APP_VERSION__ === "string" && __APP_VERSION__.trim()
      ? __APP_VERSION__.trim()
      : EXPECTED_BRIDGE_VERSION;

  const versionDrift = useMemo(
    () =>
      evaluateBridgeVersionDrift({
        bridgeVersion: status?.version,
        expectedVersion: appVersion,
        capabilities: status?.capabilities,
        connected: connected || Boolean(status?.connected),
      }),
    [status?.version, status?.capabilities, status?.connected, appVersion, connected]
  );

  const handleCopyDeployCommand = async () => {
    const ok = await copyTextToClipboard(BRIDGE_DEPLOY_COMMAND);
    if (ok) {
      if (copyDeployTimerRef.current !== null) {
        window.clearTimeout(copyDeployTimerRef.current);
      }
      setCopiedDeployCmd(true);
      copyDeployTimerRef.current = window.setTimeout(() => {
        copyDeployTimerRef.current = null;
        setCopiedDeployCmd(false);
      }, 2000);
      onToast?.(
        "Đã sao chép lệnh Deploy Bridge",
        BRIDGE_DEPLOY_COMMAND,
        "success"
      );
    } else {
      onToast?.(
        "Không thể sao chép lệnh Deploy",
        BRIDGE_DEPLOY_COMMAND,
        "warning"
      );
    }
  };

  const effectiveReadOnly = Boolean(readOnlyMode);
  const effectiveRamWritesDisabled =
    typeof ramWritesDisabled === "boolean"
      ? ramWritesDisabled
      : Boolean(
          readBool(
            effectiveRam?.raw ?? null,
            "ramWritesDisabled",
            "ram_writes_disabled",
            "writesDisabled"
          )
        );

  const handleToggleReadOnly = async () => {
    if (!onToggleReadOnly || togglingReadOnly) return;
    setTogglingReadOnly(true);
    try {
      await onToggleReadOnly(!effectiveReadOnly);
    } catch (err) {
      onToast?.(
        "Không thể đổi Chế độ Chỉ Đọc",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      if (openRef.current) setTogglingReadOnly(false);
    }
  };

  const handleToggleRamWritesDisabled = async () => {
    if (!onToggleRamWritesDisabled || togglingRamWrites) return;
    setTogglingRamWrites(true);
    try {
      await onToggleRamWritesDisabled(!effectiveRamWritesDisabled);
      await loadDiagnostics();
    } catch (err) {
      onToast?.(
        "Không thể đổi Công tắc ghi trực tiếp",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      if (openRef.current) setTogglingRamWrites(false);
    }
  };

  const clientStats = useMemo(() => {
    if (clientTelemetry.length === 0) {
      return { count: 0, avgMs: 0, errCount: 0, ramCount: 0 };
    }
    let sum = 0;
    let errCount = 0;
    let ramCount = 0;
    for (const item of clientTelemetry) {
      sum += item.elapsedMs;
      if (!item.ok) errCount += 1;
      if (item.ramTurbo) ramCount += 1;
    }
    return {
      count: clientTelemetry.length,
      avgMs: Math.round(sum / clientTelemetry.length),
      errCount,
      ramCount,
    };
  }, [clientTelemetry]);

  const handleRefreshAll = async () => {
    if (loading) return;
    try {
      await onRefreshStatus?.();
    } catch {
      // Non-fatal
    }
    await loadDiagnostics();
  };

  const handleResetCircuit = async () => {
    if (resettingCircuit) return;
    setResettingCircuit(true);
    try {
      const res = await bridgeApi.resetRamCircuit();
      if (!res || res.ok === false) {
        throw new Error(res?.error || "Không thể đặt lại Ngắt an toàn.");
      }
      onToast?.(
        "Đã đặt lại Circuit & Quarantine",
        "Chế độ ghi trực tiếp đã sẵn sàng kiểm tra lại.",
        "success"
      );
      await onRefreshStatus?.();
      await loadDiagnostics();
    } catch (err) {
      onToast?.(
        "Đặt lại Circuit thất bại",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      if (openRef.current) setResettingCircuit(false);
    }
  };

  const buildDiagnosticBundle = () => ({
    app: "FM27 Studio",
    appVersion,
    schema: "fm27-diagnostics-v7.3.0",
    exportedAt: new Date().toISOString(),
    connected,
    readOnlyMode: effectiveReadOnly,
    ramWritesDisabled: effectiveRamWritesDisabled,
    fortressSafety: {
      readOnlyMode: effectiveReadOnly,
      ramWritesDisabled: effectiveRamWritesDisabled,
    },
    bridgeVersion: status?.version ?? null,
    versionDrift,
    saveGuid: status?.saveGuid ?? null,
    gameDate: status?.gameDate ?? null,
    capabilities: status?.capabilities ?? [],
    status,
    ramDiagnostics: effectiveRam,
    httpPerformance: {
      rustKeepAlive: rustTelemetry,
      clientSummary: clientStats,
      recentRequests: clientTelemetry,
    },
    storageHealth,
    bridgeImageStatus,
    bridgeLogs,
  });

  const buildSummaryText = (): string => {
    const ramState = !connected
      ? "Offline"
      : effectiveRam?.circuitOpen
      ? "Circuit Breaker Mở"
      : effectiveRam?.ready
      ? "Ready"
      : "Chờ / Fallback";
    const lines: string[] = [
      "=== FM27 Studio — Tóm tắt Chẩn đoán ===",
      `Thời điểm: ${new Date().toISOString()}`,
      `Phiên bản: App v${appVersion} | Live Bridge ${
        versionDrift.bridgeVersion ? `v${versionDrift.bridgeVersion}` : "—"
      } (${versionDrift.status})`,
      `Kết nối FM27: ${connected ? "Đã kết nối" : "Ngoại tuyến"}${
        status?.version ? ` · Bridge v${status.version}` : ""
      }`,
      `Fortress Safety: Read-Only=${
        effectiveReadOnly ? "BẬT" : "TẮT"
      } | RAM Write Kill-Switch=${
        effectiveRamWritesDisabled ? "BẬT (Native-only)" : "TẮT"
      }`,
      `Hybrid RAM Engine: ${ramState} | People=${
        effectiveRam?.peopleCount ?? 0
      } | Dò=${effectiveRam?.resolutionMs ?? "—"}ms | Ghi=${
        effectiveRam?.writes ?? 0
      } | Fallback=${effectiveRam?.fallbacks ?? 0} | Quarantine=${
        effectiveRam?.quarantineCount ?? 0
      }`,
    ];
    if (effectiveRam?.lastFallback) {
      lines.push(`Last Fallback: ${effectiveRam.lastFallback}`);
    }
    if (effectiveRam?.quarantinedFields && effectiveRam.quarantinedFields.length > 0) {
      lines.push(`Quarantined: ${effectiveRam.quarantinedFields.join(", ")}`);
    }
    if (rustTelemetry?.available) {
      lines.push(
        `HTTP Keep-Alive (Rust): Tái sử dụng ${rustTelemetry.reuseRatePct}% (${rustTelemetry.reusedConnections}/${rustTelemetry.totalRequests}) | TB ${rustTelemetry.avgLatencyMs}ms | Lỗi ${rustTelemetry.errors}`
      );
    }
    lines.push(
      `Client Telemetry: ${clientStats.count} yêu cầu gần nhất | TB ${clientStats.avgMs}ms | Lỗi ${clientStats.errCount}`
    );
    lines.push(
      `Kho lưu cục bộ (${storageHealth.mode}): ${formatKb(
        storageHealth.totalBytes
      )} (${storageHealth.stores
        .map((s) => `${s.key}:${formatKb(s.sizeBytes)}/${s.backupCount}bak`)
        .join(", ")})`
    );
    if (bridgeImageStatus?.ok) {
      lines.push(
        `Bridge Image Status: ${
          bridgeImageStatus.graphicsPackDetected ? "Pack Detected" : "No Pack"
        } | Faces=${bridgeImageStatus.indexedFaces} | Logos=${
          bridgeImageStatus.indexedLogos
        } | Kits=${bridgeImageStatus.indexedKits} | Cache=${
          bridgeImageStatus.cachedImages
        }`
      );
    }
    lines.push(`Nhật ký Bridge: ${bridgeLogs.lines.length} dòng gần nhất`);
    return lines.join("\n");
  };

  const handleCopySummary = async () => {
    const ok = await copyTextToClipboard(buildSummaryText());
    if (ok) {
      clearCopyTimer();
      setCopiedSummary(true);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedSummary(false);
      }, 2000);
      onToast?.(
        "Đã sao chép tóm tắt chẩn đoán",
        "Bạn có thể dán nhanh vào báo cáo lỗi hoặc trao đổi kỹ thuật.",
        "success"
      );
    } else {
      onToast?.(
        "Không thể sao chép vào clipboard",
        "Hãy dùng nút Xuất gói chẩn đoán (.json).",
        "error"
      );
    }
  };

  const handleExportBundle = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const filename = `fm27-diagnostics-${formatTimestampTag()}.json`;
      const bundle = buildDiagnosticBundle();
      const res = await desktopApi.exportJsonFile(
        filename,
        JSON.stringify(bundle, null, 2)
      );
      onToast?.(
        "Đã xuất gói chẩn đoán (.json)",
        res.method === "native" && res.path
          ? `Đã lưu tại: ${res.path}`
          : filename,
        "success"
      );
    } catch (err) {
      onToast?.(
        "Xuất gói chẩn đoán thất bại",
        err instanceof Error ? err.message : "Không thể tạo file JSON.",
        "error"
      );
    } finally {
      if (openRef.current) setExporting(false);
    }
  };

  if (!open || typeof document === "undefined") return null;

  const positivePill = dark
    ? "bg-emerald-500/18 text-emerald-300"
    : "bg-emerald-500/14 text-emerald-700";
  const warningPill = dark
    ? "bg-amber-500/18 text-amber-300"
    : "bg-amber-500/14 text-amber-700";
  const dangerPill = dark
    ? "bg-rose-500/18 text-rose-300"
    : "bg-rose-500/14 text-rose-700";
  const neutralPill = "surface-well ink-muted";

  const ramCircuitOpen = Boolean(effectiveRam?.circuitOpen);
  const ramQuarantineList = effectiveRam?.quarantinedFields ?? [];
  const ramQuarantineCount = Math.max(
    effectiveRam?.quarantineCount ?? 0,
    ramQuarantineList.length
  );
  const showResetCircuit =
    connected && (ramCircuitOpen || ramQuarantineCount > 0);

  const ramStatusBadge = !connected
    ? { label: "Offline", cls: neutralPill }
    : ramCircuitOpen
    ? { label: "Ngắt an toàn đang bật", cls: dangerPill }
    : effectiveRam?.ready
    ? { label: "Ready", cls: positivePill }
    : { label: "Chờ / IGE Fallback", cls: warningPill };

  const displayAvgLatency =
    rustTelemetry?.available && rustTelemetry.avgLatencyMs > 0
      ? rustTelemetry.avgLatencyMs
      : clientStats.avgMs;

  return createPortal(
    <div
      data-accent={accent}
      className="fixed inset-0 z-[72] bg-black/58 backdrop-blur-sm flex justify-end p-2.5 sm:p-4 animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busyRef.current) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chẩn đoán hệ thống & Thống kê"
        className="surface-modal rounded-[22px] w-full max-w-[680px] h-full flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-accent">
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span>Chẩn đoán &amp; Thống kê</span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold normal-case tracking-normal ${
                  connected ? positivePill : neutralPill
                }`}
              >
                {connected ? (
                  <Wifi className="w-2.5 h-2.5 shrink-0" />
                ) : (
                  <WifiOff className="w-2.5 h-2.5 shrink-0" />
                )}
                <span>{connected ? "FM27 Trực tuyến" : "Ngoại tuyến"}</span>
              </span>
              {status?.version && (
                <span className="px-1.5 py-0.5 rounded-md surface-well ink-secondary font-mono-code text-[9.5px] font-semibold normal-case tracking-normal">
                  Bridge v{status.version}
                </span>
              )}
            </div>

            <h3 className="text-[16.5px] font-bold tracking-[-0.02em] ink-primary mt-1 leading-snug">
              Sức khỏe Hệ thống FM27 Studio
            </h3>
            <p className="text-[11.5px] ink-muted mt-0.5 leading-relaxed">
              Giám sát chế độ ghi trực tiếp, kết nối tới game, kho sao lưu xoay
              vòng cục bộ và nhật ký Bridge trực tiếp.
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleRefreshAll()}
              className="btn-tonal h-8 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${loading ? "animate-spin" : ""}`}
              />
              <span>Làm mới</span>
            </button>

            <button
              type="button"
              disabled={busyRef.current}
              onClick={onClose}
              aria-label="Đóng bảng chẩn đoán"
              className="btn-ghost w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Tonal Body */}
        <div className="px-5 pb-4 overflow-y-auto space-y-4 flex-1 min-h-0">
          {/* SECTION: App / Bridge Version Sync */}
          <section className="surface-elevated rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <RefreshCw className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-[13px] font-bold ink-primary leading-tight">
                    Đồng bộ phiên bản App / Bridge
                  </h4>
                  <p className="text-[10.5px] ink-muted leading-tight mt-0.5">
                    Kiểm tra lệch phiên bản FM27StudioBridge.dll và năng lực v7.3.0 trực tiếp
                  </p>
                </div>
              </div>

              <span
                className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 ${
                  versionDrift.status === "ok" || versionDrift.status === "ahead"
                    ? positivePill
                    : versionDrift.status === "outdated" ||
                      versionDrift.status === "unknown"
                    ? warningPill
                    : neutralPill
                }`}
              >
                {versionDrift.status === "ok" ? (
                  <>
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                    <span>Đã đồng bộ</span>
                  </>
                ) : versionDrift.status === "outdated" ? (
                  <>
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>Bridge cũ hơn App</span>
                  </>
                ) : versionDrift.status === "ahead" ? (
                  <>
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                    <span>Bridge mới hơn App</span>
                  </>
                ) : versionDrift.status === "unknown" ? (
                  <>
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>Không xác định</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3 h-3 shrink-0" />
                    <span>Chưa kết nối</span>
                  </>
                )}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 tabular-nums">
              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold ink-muted uppercase tracking-wide">
                  Phiên bản App
                </div>
                <div className="text-[15px] font-extrabold ink-primary font-mono-code mt-0.5">
                  v{appVersion}
                </div>
              </div>

              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold ink-muted uppercase tracking-wide">
                  Live Bridge DLL
                </div>
                <div
                  className={`text-[15px] font-extrabold font-mono-code mt-0.5 ${
                    versionDrift.isOutdated
                      ? dark
                        ? "text-amber-300"
                        : "text-amber-700"
                      : versionDrift.status === "ok"
                      ? dark
                        ? "text-emerald-300"
                        : "text-emerald-700"
                      : "ink-primary"
                  }`}
                >
                  {versionDrift.bridgeVersion
                    ? `v${versionDrift.bridgeVersion}`
                    : connected || status?.connected
                    ? "Không rõ"
                    : "Ngoại tuyến"}
                </div>
              </div>
            </div>

            <details className="surface-well rounded-xl px-3 py-2 text-[12px] ink-secondary">
              <summary className="cursor-pointer font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">
                <span className="text-accent">Giấy phép sử dụng cá nhân</span>
                <span className="inline-block ml-2">© 2026 Tung Nguyen</span>
              </summary>
              <p lang="vi" className="mt-3 whitespace-pre-wrap break-words select-text leading-relaxed">
                {licenseVietnamese}
              </p>
              <details className="mt-3">
                <summary lang="en" className="cursor-pointer text-accent font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">
                  Original license in English
                </summary>
                <p lang="en" className="mt-3 whitespace-pre-wrap break-words select-text leading-relaxed">
                  {licenseEnglish}
                </p>
              </details>
            </details>

            {versionDrift.isOutdated && (
              <div
                className={`rounded-xl px-3 py-2 text-[11px] leading-relaxed flex items-start gap-2 ${warningPill}`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="min-w-0">{versionDrift.message}</span>
              </div>
            )}

            {versionDrift.missingCapabilities.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-semibold ink-secondary">
                  Năng lực v7.3.0 còn thiếu ({versionDrift.missingCapabilities.length}):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {versionDrift.missingCapabilities.map((cap) => (
                    <span
                      key={cap}
                      className={`px-2 py-0.5 rounded-md font-mono-code text-[10.5px] font-semibold ${warningPill}`}
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {bridgeSync?.supported && bridgeSync.status && (
              <div className="surface-well rounded-xl px-3 py-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold ink-primary">
                      Tự động đồng bộ FM27StudioBridge.dll
                    </div>
                    <p className="text-[10.5px] ink-secondary leading-snug mt-0.5">
                      {bridgeSync.status.message}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 ${
                      bridgeSync.status.state === "synced" ||
                      bridgeSync.status.state === "ahead"
                        ? positivePill
                        : bridgeSync.status.state === "no_bundled_dll"
                        ? neutralPill
                        : warningPill
                    }`}
                  >
                    {bridgeSync.status.state === "synced"
                      ? `Đã khớp v${bridgeSync.status.bundledVersion}`
                      : bridgeSync.status.state === "waiting_for_game_close"
                      ? "Chờ đóng FM27"
                      : bridgeSync.status.state === "ready_to_sync"
                      ? "Sẵn sàng cập nhật"
                      : bridgeSync.status.state === "needs_game_dir"
                      ? "Thiếu thư mục FM27"
                      : bridgeSync.status.state === "needs_bepinex"
                      ? "Chưa cài BepInEx"
                      : bridgeSync.status.state === "ahead"
                      ? `Bản mới hơn (v${bridgeSync.status.installedVersion})`
                      : "Không có DLL đi kèm"}
                  </span>
                </div>

                {bridgeSync.status.targetDllPath && (
                  <div className="font-mono-code text-[10px] ink-muted break-all">
                    {bridgeSync.status.targetDllPath}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  {bridgeSync.status.state === "ready_to_sync" && (
                    <button
                      type="button"
                      disabled={bridgeSync.busy}
                      onClick={bridgeSync.onSyncNow}
                      className="btn-primary h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3 h-3 shrink-0 ${bridgeSync.busy ? "animate-spin" : ""}`} />
                      <span>{bridgeSync.busy ? "Đang cập nhật…" : "Cập nhật Bridge ngay"}</span>
                    </button>
                  )}
                  {bridgeSync.status.state === "waiting_for_game_close" && bridgeSync.onSaveAndCloseThenSync && (
                    <button
                      type="button"
                      disabled={bridgeSync.busy}
                      onClick={bridgeSync.onSaveAndCloseThenSync}
                      className="btn-primary h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3 h-3 shrink-0 ${bridgeSync.busy ? "animate-spin" : ""}`} />
                      <span>
                        {bridgeSync.busy
                          ? "Đang cập nhật…"
                          : bridgeSync.canSaveAndQuit
                          ? "Lưu & thoát FM27 để cập nhật"
                          : "Đóng FM27 & cập nhật"}
                      </span>
                    </button>
                  )}
                  {bridgeSync.status.state === "needs_bepinex" && bridgeSync.onInstallBepInEx && (
                    <button
                      type="button"
                      disabled={bridgeSync.busy}
                      onClick={bridgeSync.onInstallBepInEx}
                      className="btn-primary h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {bridgeSync.installingBepInEx ? (
                        <Loader2 className="w-3 h-3 shrink-0 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3 shrink-0" />
                      )}
                      <span>
                        {bridgeSync.installingBepInEx
                          ? bridgeSync.bepinexProgressLabel || "Đang cài BepInEx 6…"
                          : "Cài BepInEx 6 & Bridge (tự động)"}
                      </span>
                    </button>
                  )}
                  {(bridgeSync.status.state === "needs_game_dir" ||
                    bridgeSync.status.state === "needs_bepinex") && (
                    <button
                      type="button"
                      disabled={bridgeSync.busy}
                      onClick={bridgeSync.onPickGameFolder}
                      className={`${
                        bridgeSync.status.state === "needs_game_dir"
                          ? "btn-primary"
                          : "btn-tonal"
                      } h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60`}
                    >
                      <FolderOpen className="w-3 h-3 shrink-0" />
                      <span>Chọn thư mục FM27</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={bridgeSync.busy}
                    onClick={bridgeSync.onRefresh}
                    className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className="w-3 h-3 shrink-0" />
                    <span>Kiểm tra lại</span>
                  </button>
                </div>
              </div>
            )}

            {(!bridgeSync || bridgeSync.onInstallBepInEx) && (
              <div className="surface-well rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <code className="font-mono-code text-[10.5px] ink-secondary break-all min-w-0 flex-1">
                  {BRIDGE_DEPLOY_COMMAND}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyDeployCommand()}
                  className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  {copiedDeployCmd ? (
                    <>
                      <Check className="w-3 h-3 text-accent shrink-0" />
                      <span className="text-accent">Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 ink-secondary shrink-0" />
                      <span>Copy lệnh Deploy</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </section>

          {/* SECTION 0: Fortress Safety 1-Click Controls */}
          <section className="surface-elevated rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <Shield className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-[13px] font-bold ink-primary leading-tight">
                    Công tắc An toàn (Fortress Safety)
                  </h4>
                  <p className="text-[10.5px] ink-muted leading-tight mt-0.5">
                    Khóa ghi toàn ứng dụng hoặc chuyển mọi chỉnh sửa sang
                    lệnh gốc của game chỉ với 1 click
                  </p>
                </div>
              </div>

              {(effectiveReadOnly || effectiveRamWritesDisabled) && (
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 shrink-0 ${warningPill}`}
                >
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  <span>Đang bảo vệ</span>
                </span>
              )}
            </div>

            <div className="space-y-2">
              {/* Toggle Card 1: Read-Only Lock */}
              <div className="surface-well rounded-xl p-3 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      effectiveReadOnly ? warningPill : "surface-elevated ink-secondary"
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12px] font-bold ink-primary leading-snug">
                        Chế độ Chỉ Đọc toàn app
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md surface-elevated font-mono-code text-[9.5px] font-semibold ink-muted">
                        Read-Only Lock
                      </span>
                    </div>
                    <p className="text-[11px] ink-muted leading-relaxed mt-0.5">
                      Khóa toàn bộ thao tác ghi trên UI &amp; Bridge — 0% nguy
                      cơ sửa nhầm save khi đang soi cầu thủ, phân tích đội hình
                      hoặc đối chiếu chỉ số.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  aria-pressed={effectiveReadOnly}
                  aria-label="Chế độ Chỉ Đọc toàn app (Read-Only Lock)"
                  disabled={!onToggleReadOnly || togglingReadOnly}
                  onClick={() => void handleToggleReadOnly()}
                  className={`h-8 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-2 shrink-0 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    effectiveReadOnly
                      ? warningPill
                      : "surface-elevated ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {togglingReadOnly ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <span
                      className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors shrink-0 ${
                        effectiveReadOnly
                          ? dark
                            ? "bg-amber-400"
                            : "bg-amber-600"
                          : dark
                          ? "bg-white/15"
                          : "bg-slate-400/40"
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                          effectiveReadOnly
                            ? "translate-x-[14px]"
                            : "translate-x-[2px]"
                        }`}
                      />
                    </span>
                  )}
                  <span className="whitespace-nowrap">
                    {effectiveReadOnly ? "Đang bật" : "Đang tắt"}
                  </span>
                </button>
              </div>

              {/* Toggle Card 2: RAM Write Kill-Switch */}
              <div className="surface-well rounded-xl p-3 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      effectiveRamWritesDisabled
                        ? warningPill
                        : "surface-elevated ink-secondary"
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12px] font-bold ink-primary leading-snug">
                        Tắt ghi trực tiếp vào game
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md surface-elevated font-mono-code text-[9.5px] font-semibold ink-muted">
                        Công tắc khóa ghi trực tiếp
                      </span>
                    </div>
                    <p className="text-[11px] ink-muted leading-relaxed mt-0.5">
                      Chuyển mọi lệnh chỉnh sửa sang lệnh gốc của game (an toàn
                      hơn), vẫn giữ nguyên tốc độ đọc nhanh cho toàn bộ cầu thủ
                      trong game.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  aria-pressed={effectiveRamWritesDisabled}
                  aria-label="Tắt ghi trực tiếp vào game (Công tắc khóa ghi trực tiếp)"
                  disabled={!onToggleRamWritesDisabled || togglingRamWrites}
                  onClick={() => void handleToggleRamWritesDisabled()}
                  className={`h-8 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-2 shrink-0 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    effectiveRamWritesDisabled
                      ? warningPill
                      : "surface-elevated ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {togglingRamWrites ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <span
                      className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors shrink-0 ${
                        effectiveRamWritesDisabled
                          ? dark
                            ? "bg-amber-400"
                            : "bg-amber-600"
                          : dark
                          ? "bg-white/15"
                          : "bg-slate-400/40"
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                          effectiveRamWritesDisabled
                            ? "translate-x-[14px]"
                            : "translate-x-[2px]"
                        }`}
                      />
                    </span>
                  )}
                  <span className="whitespace-nowrap">
                    {effectiveRamWritesDisabled ? "Chỉ lệnh gốc" : "Ghi trực tiếp"}
                  </span>
                </button>
              </div>
            </div>
          </section>

          {/* SECTION 1: Hybrid RAM Engine Health */}
          <section className="surface-elevated rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <Cpu className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-[13px] font-bold ink-primary leading-tight">
                    Tình trạng ghi trực tiếp
                  </h4>
                  <p className="text-[10.5px] ink-muted leading-tight mt-0.5">
                    Ghi trực tiếp dữ liệu cầu thủ kèm cơ chế Ngắt an toàn &amp;
                    Cách ly
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {effectiveReadOnly && (
                  <span
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 ${warningPill}`}
                    title="Chế độ Chỉ Đọc toàn app đang bật — mọi thao tác ghi đã được khóa"
                  >
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>Read-Only</span>
                  </span>
                )}
                {effectiveRamWritesDisabled && (
                  <span
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 ${warningPill}`}
                    title="Đang khóa ghi trực tiếp — mọi lệnh ghi đi qua lệnh gốc của game"
                  >
                    <Shield className="w-3 h-3 shrink-0" />
                    <span>Ghi trực tiếp: Tắt</span>
                  </span>
                )}
                <span
                  className={`px-2 py-1 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1.5 shrink-0 ${ramStatusBadge.cls}`}
                >
                  {ramCircuitOpen ? (
                    <ShieldAlert className="w-3 h-3 shrink-0" />
                  ) : effectiveRam?.ready && connected ? (
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                  )}
                  <span>{ramStatusBadge.label}</span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold ink-muted uppercase tracking-wide">
                  Nhân sự đã đọc
                </div>
                <div className="text-[16px] font-extrabold ink-primary font-mono-code mt-0.5">
                  {(effectiveRam?.peopleCount ?? 0).toLocaleString("en-US")}
                </div>
              </div>

              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold ink-muted uppercase tracking-wide">
                  Thời gian dò
                </div>
                <div className="text-[16px] font-extrabold ink-primary font-mono-code mt-0.5">
                  {effectiveRam?.resolutionMs !== undefined
                    ? `${effectiveRam.resolutionMs}ms`
                    : "—"}
                </div>
              </div>

              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold ink-muted uppercase tracking-wide">
                  Lượt ghi
                </div>
                <div className="text-[16px] font-extrabold text-accent font-mono-code mt-0.5">
                  {(effectiveRam?.writes ?? 0).toLocaleString("en-US")}
                </div>
              </div>

              <div className="surface-well rounded-xl px-3 py-2">
                <div className="text-[10px] font-semibold ink-muted uppercase tracking-wide">
                  Fallbacks
                </div>
                <div
                  className={`text-[16px] font-extrabold font-mono-code mt-0.5 ${
                    (effectiveRam?.fallbacks ?? 0) > 0
                      ? dark
                        ? "text-amber-300"
                        : "text-amber-700"
                      : "ink-primary"
                  }`}
                >
                  {(effectiveRam?.fallbacks ?? 0).toLocaleString("en-US")}
                </div>
              </div>
            </div>

            {(effectiveRam?.lastFallback ||
              effectiveRam?.circuitReason ||
              effectiveRam?.error) && (
              <div
                className={`rounded-xl px-3 py-2 text-[11px] leading-relaxed flex items-start gap-2 ${
                  ramCircuitOpen || effectiveRam?.error ? dangerPill : warningPill
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5 break-words">
                  {effectiveRam?.circuitReason && (
                    <div>
                      <strong>Lý do Circuit:</strong> {effectiveRam.circuitReason}
                    </div>
                  )}
                  {effectiveRam?.lastFallback && (
                    <div>
                      <strong>Fallback gần nhất:</strong>{" "}
                      <span className="font-mono-code">
                        {effectiveRam.lastFallback}
                      </span>
                    </div>
                  )}
                  {effectiveRam?.error && (
                    <div>
                      <strong>Lỗi đọc/ghi game:</strong> {effectiveRam.error}
                    </div>
                  )}
                </div>
              </div>
            )}

            {ramQuarantineList.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-semibold ink-secondary">
                  Trường đang bị cách ly (Quarantine · {ramQuarantineCount}):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ramQuarantineList.map((field) => (
                    <span
                      key={field}
                      className={`px-2 py-0.5 rounded-md font-mono-code text-[10.5px] font-semibold ${warningPill}`}
                    >
                      {field}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {showResetCircuit && (
              <div className="pt-0.5 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] ink-muted">
                  Đặt lại bộ ngắt mạch và danh sách cách ly để kích hoạt lại ghi
                  trực tiếp vào game.
                </span>
                <button
                  type="button"
                  disabled={resettingCircuit}
                  onClick={() => void handleResetCircuit()}
                  className="btn-primary h-8 px-3 rounded-xl text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  {resettingCircuit ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Đặt lại Circuit / Quarantine</span>
                </button>
              </div>
            )}
          </section>

          {/* SECTION 2: HTTP & Endpoint Performance */}
          <section className="surface-elevated rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <Zap className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-[13px] font-bold ink-primary leading-tight">
                    Hiệu năng HTTP &amp; Endpoint
                  </h4>
                  <p className="text-[10.5px] ink-muted leading-tight mt-0.5">
                    Tái sử dụng kết nối Keep-Alive và độ trễ các yêu cầu gần đây
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 tabular-nums shrink-0">
                {rustTelemetry?.available && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold font-mono-code ${positivePill}`}
                    title={`Tái sử dụng ${rustTelemetry.reusedConnections}/${rustTelemetry.totalRequests} kết nối TCP Keep-Alive`}
                  >
                    Keep-Alive {rustTelemetry.reuseRatePct}%
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-md surface-well ink-secondary text-[10.5px] font-semibold font-mono-code">
                  TB {displayAvgLatency}ms
                </span>
              </div>
            </div>

            {rustTelemetry?.available && (
              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="surface-well rounded-xl px-3 py-2">
                  <div className="text-[10px] font-semibold ink-muted uppercase tracking-wide">
                    Tái sử dụng pool
                  </div>
                  <div className="text-[14px] font-bold ink-primary font-mono-code mt-0.5">
                    {rustTelemetry.reuseRatePct}%{" "}
                    <span className="text-[10.5px] font-normal ink-muted">
                      ({rustTelemetry.reusedConnections}/{rustTelemetry.totalRequests})
                    </span>
                  </div>
                </div>

                <div className="surface-well rounded-xl px-3 py-2">
                  <div className="text-[10px] font-semibold ink-muted uppercase tracking-wide">
                    Độ trễ trung bình
                  </div>
                  <div className="text-[14px] font-bold ink-primary font-mono-code mt-0.5">
                    {rustTelemetry.avgLatencyMs}ms
                  </div>
                </div>

                <div className="surface-well rounded-xl px-3 py-2">
                  <div className="text-[10px] font-semibold ink-muted uppercase tracking-wide">
                    Lỗi / Thử lại
                  </div>
                  <div className="text-[14px] font-bold ink-primary font-mono-code mt-0.5">
                    {rustTelemetry.errors}{" "}
                    <span className="text-[10.5px] font-normal ink-muted">
                      / {rustTelemetry.retries}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="surface-well rounded-xl overflow-hidden">
              {clientTelemetry.length === 0 ? (
                <div className="px-3 py-4 text-center text-[11.5px] ink-muted">
                  Chưa có yêu cầu API nào được ghi nhận trong phiên này.
                </div>
              ) : (
                <div className="max-h-[184px] overflow-y-auto py-1">
                  {clientTelemetry.slice(0, 40).map((entry) => (
                    <div
                      key={entry.id}
                      className="row-zebra px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] tabular-nums"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono-code text-[9.5px] font-bold shrink-0 ${
                            entry.method === "POST"
                              ? "bg-accent-soft text-accent"
                              : "surface-elevated ink-secondary"
                          }`}
                        >
                          {entry.method}
                        </span>
                        <span
                          className="font-mono-code ink-primary truncate"
                          title={entry.error ? `${entry.path} — ${entry.error}` : entry.path}
                        >
                          {entry.path}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {entry.ramTurbo && (
                          <span className="px-1.5 py-0.5 rounded bg-accent-soft text-accent font-mono-code text-[9.5px] font-bold">
                            Nhanh
                          </span>
                        )}
                        <span className="font-mono-code text-[10.5px] ink-secondary w-[48px] text-right">
                          {entry.elapsedMs}ms
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono-code text-[9.5px] font-bold w-[34px] text-center ${
                            entry.ok ? positivePill : dangerPill
                          }`}
                        >
                          {entry.ok ? "OK" : "ERR"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* SECTION 3: Local JSON Storage & Rolling Backups */}
          <section className="surface-elevated rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <HardDrive className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-[13px] font-bold ink-primary leading-tight">
                    Kho lưu cục bộ &amp; Backup xoay vòng (
                    <span className="font-mono-code text-[12px]">.bak.1..3</span>)
                  </h4>
                  <p
                    className="text-[10.5px] ink-muted leading-tight mt-0.5 truncate"
                    title={storageHealth.storageDir}
                  >
                    {storageHealth.storageDir
                      ? storageHealth.storageDir
                      : storageHealth.mode === "desktop"
                      ? "Tệp JSON nguyên tử kèm bản sao lưu xoay vòng an toàn"
                      : "Chế độ trình duyệt (localStorage — chưa có bản .bak đĩa)"}
                  </p>
                </div>
              </div>

              <span className="px-2 py-0.5 rounded-md surface-well ink-secondary font-mono-code text-[10.5px] font-semibold tabular-nums shrink-0">
                Tổng {formatKb(storageHealth.totalBytes)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 tabular-nums">
              {storageHealth.stores.map((store) => {
                const hasBackups = store.backupCount > 0;
                const invalid = store.validJson === false;
                return (
                  <div
                    key={store.key}
                    className="surface-well rounded-xl px-3 py-2 flex flex-col justify-between gap-1.5"
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-bold ink-primary truncate">
                          {store.label}
                        </div>
                        <div className="font-mono-code text-[10px] ink-muted truncate">
                          {store.filename}
                        </div>
                      </div>
                      <Database className="w-3.5 h-3.5 ink-muted shrink-0 mt-0.5 opacity-70" />
                    </div>

                    <div className="flex items-center justify-between gap-1.5 pt-0.5">
                      <span className="font-mono-code text-[11px] font-semibold ink-secondary">
                        {store.exists ? formatKb(store.sizeBytes) : "Chưa tạo"}
                      </span>

                      <span
                        className={`px-1.5 py-0.5 rounded-md font-mono-code text-[9.5px] font-bold shrink-0 ${
                          invalid
                            ? dangerPill
                            : hasBackups
                            ? positivePill
                            : "surface-elevated ink-muted"
                        }`}
                      >
                        {invalid
                          ? "JSON lỗi"
                          : hasBackups
                          ? `${store.backupCount} .bak`
                          : "0 .bak"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* SECTION 3.5: Bridge Image Status Summary Row */}
          <section className="surface-elevated rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <ImageIcon className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-[13px] font-bold ink-primary leading-tight">
                    Trạng thái Ảnh FM27 Bridge
                  </h4>
                  <p className="text-[10.5px] ink-muted leading-tight mt-0.5 font-mono-code">
                    GET /api/image/status
                  </p>
                </div>
              </div>

              <span
                className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 ${
                  !connected || !bridgeImageStatus || !bridgeImageStatus.ok
                    ? neutralPill
                    : bridgeImageStatus.graphicsPackDetected
                    ? positivePill
                    : warningPill
                }`}
              >
                {!connected
                  ? "Ngoại tuyến"
                  : loading && !bridgeImageStatus
                  ? "Đang kiểm tra..."
                  : !bridgeImageStatus || !bridgeImageStatus.ok
                  ? "Không khả dụng"
                  : bridgeImageStatus.graphicsPackDetected
                  ? "Đã nhận Graphics Pack"
                  : "Chưa có Graphics Pack"}
              </span>
            </div>

            {bridgeImageStatus?.ok ? (
              <div className="surface-well rounded-xl px-3 py-2 flex flex-col gap-1.5 tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="ink-muted">
                      Faces:{" "}
                      <strong className="font-mono-code ink-primary">
                        {bridgeImageStatus.indexedFaces.toLocaleString("en-US")}
                      </strong>
                    </span>
                    <span className="ink-muted">
                      Logos:{" "}
                      <strong className="font-mono-code ink-primary">
                        {bridgeImageStatus.indexedLogos.toLocaleString("en-US")}
                      </strong>
                    </span>
                    <span className="ink-muted">
                      Kits:{" "}
                      <strong className="font-mono-code ink-primary">
                        {bridgeImageStatus.indexedKits.toLocaleString("en-US")}
                      </strong>
                    </span>
                  </div>
                  <span className="ink-muted">
                    Cache:{" "}
                    <strong className="font-mono-code text-accent">
                      {bridgeImageStatus.cachedImages.toLocaleString("en-US")} ảnh
                    </strong>
                  </span>
                </div>

                {bridgeImageStatus.graphicsRoot && (
                  <div
                    className="font-mono-code text-[10px] ink-muted truncate"
                    title={bridgeImageStatus.graphicsRoot}
                  >
                    {bridgeImageStatus.graphicsRoot}
                  </div>
                )}
              </div>
            ) : (
              <div className="surface-well rounded-xl px-3 py-2 text-[11px] ink-muted">
                {!connected
                  ? "Chưa kết nối tới FM27 Bridge — mở FM27 để xem chỉ số ảnh trực tiếp."
                  : loading
                  ? "Đang đọc trạng thái ảnh từ FM27 Bridge..."
                  : "FM27 Bridge hiện chưa phản hồi dữ liệu /api/image/status."}
              </div>
            )}
          </section>

          {/* SECTION 4: Bridge Logs (Last 60 Lines) */}
          <section className="surface-elevated rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <Terminal className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-[13px] font-bold ink-primary leading-tight">
                    Nhật ký Bridge (60 dòng cuối)
                  </h4>
                  {bridgeLogs.logPath && (
                    <p
                      className="text-[10px] font-mono-code ink-muted truncate mt-0.5"
                      title={bridgeLogs.logPath}
                    >
                      {bridgeLogs.logPath}
                    </p>
                  )}
                </div>
              </div>

              <span className="px-2 py-0.5 rounded-md surface-well ink-secondary font-mono-code text-[10.5px] font-semibold tabular-nums shrink-0">
                {bridgeLogs.lines.length} dòng
              </span>
            </div>

            <div className="surface-well rounded-xl p-3 font-mono-code text-[10.5px] leading-relaxed max-h-[220px] overflow-y-auto overflow-x-auto">
              {!connected ? (
                <div className="ink-muted py-3 text-center font-sans text-[11.5px]">
                  Chưa kết nối tới FM27 Bridge — hãy mở FM27 để xem nhật ký trực
                  tiếp.
                </div>
              ) : bridgeLogs.lines.length === 0 ? (
                <div className="ink-muted py-3 text-center font-sans text-[11.5px]">
                  {bridgeLogs.error
                    ? `Không thể đọc nhật ký: ${bridgeLogs.error}`
                    : loading
                    ? "Đang tải nhật ký Bridge..."
                    : "Chưa có dòng nhật ký nào từ FM27 Bridge."}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {bridgeLogs.lines.map((line, idx) => {
                    const isErr = /\b(error|exception|fail|crash|fatal)\b/i.test(
                      line
                    );
                    const isWarn =
                      !isErr &&
                      /\b(warn|fallback|quarantine|circuit|timeout)\b/i.test(
                        line
                      );
                    return (
                      <div
                        key={idx}
                        className={`whitespace-pre-wrap break-all ${
                          isErr
                            ? dark
                              ? "text-rose-300"
                              : "text-rose-700"
                            : isWarn
                            ? dark
                              ? "text-amber-300"
                              : "text-amber-700"
                            : "ink-secondary"
                        }`}
                      >
                        {line}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 surface-well shrink-0 rounded-b-[22px] flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-[11px] ink-muted tabular-nums">
            {lastUpdatedAt
              ? `Cập nhật lúc ${lastUpdatedAt}`
              : loading
              ? "Đang thu thập dữ liệu..."
              : "Nhấn Esc để đóng"}
          </span>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="btn-tonal h-9 px-3.5 rounded-xl text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {copiedSummary ? (
                <>
                  <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="text-accent">Đã sao chép</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 ink-secondary shrink-0" />
                  <span>Sao chép tóm tắt</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportBundle()}
              className="btn-primary outline-none h-9 px-4 rounded-xl text-[12px] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>Xuất gói chẩn đoán (.json)</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default DiagnosticsDrawer;
