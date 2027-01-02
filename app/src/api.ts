import type {
  ActionInspectResponse,
  ActionLogEntry,
  ActionResponse,
  PartnershipItem,
  TacticsGridResponse,
  AppSettings,
  BatchSetFieldResultItem,
  BatchSetFieldsResponse,
  BridgeLogResponse,
  BulkAddLanguageRequest,
  BulkAddLanguageResponse,
  ClientBridgeTelemetryEntry,
  ClubAuditPlayer,
  ClubAuditResponse,
  ClubExtrasResponse,
  DbSearchResponse,
  DevSnapshot,
  EditorTableDetail,
  EditorTableRow,
  EntityResponse,
  ExportJsonResult,
  ExtendedRamBatchItem,
  ExtendedRamBatchResponse,
  ExtendedRamEntityKind,
  ExtendedRamMode,
  FieldMetaResponse,
  FieldOption,
  ForcedResultsResponse,
  FreezeRule,
  GlobalSearchResponse,
  InteractionActionOp,
  MovePersonRequest,
  MovePersonResponse,
  NativeActionBatchResponse,
  NationsResponse,
  OppositionPlayer,
  OppositionScoutResponse,
  PersonSeasonStats,
  PresetItem,
  RamClubTeamActionOp,
  RamClubTeamActionResponse,
  RamClubTeamsResponse,
  RamClubFinancesResponse,
  RamDiagnosticsResponse,
  RamDirectBatchEdit,
  RamDirectBatchItemResult,
  RamDirectBatchMode,
  RamDirectBatchResponse,
  RamEntitySearchResponse,
  RamInjuriesResponse,
  RamLanguagesResponse,
  RamNationClubsResponse,
  RamPersonIntelResponse,
  RamPersonLanguagesItem,
  RamPersonLanguagesResponse,
  RamReleaseClausesResponse,
  RamStadiumDetailResponse,
  RamStadiumStandsWriteRequest,
  RamStadiumStandsWriteResponse,
  RamTablesStatusResponse,
  RawEditorTableDetail,
  RawEntityResponse,
  RawFieldItem,
  RustBridgeTelemetryResponse,
  SafetySettingsResponse,
  ScanEntityType,
  ScanItem,
  ScoutingActionOp,
  SetFieldResponse,
  ShortlistResponse,
  SimilarPlayerMatch,
  SimilarPlayersResponse,
  SmartScoutResponse,
  SquadPlayer,
  StaffResponse,
  StaffMember,
  CoachingAssignmentsResponse,
  StatusResponse,
  StorageHealthResponse,
  StoreItemsResponse,
  StudioStoreName,
  SwapPlayersRequest,
  SwapPlayersResponse,
  TableRowMutationRequest,
  TableRowMutationResult,
  TeamsResponse,
  ThemeAccent,
  TransferActionOp,
  VaultRecord,
  ViewedEntity,
  AutoSimConfig,
  AutoSimLineupStrategy,
  AutoSimStateResponse,
  CloseGameResult,
  GameLaunchStatus,
  BepInExInstallProgress,
  BridgeSyncResult,
  BridgeSyncStatus,
  InstallBepInExResult,
  LaunchGameResult,
  SimActionResult,
  WorldActionOp,
  YouthBoostResponse,
  YouthIntakeInfo,
} from "./types";
import { applySquadRamOverlay, buildSquadRamReadEdits } from "./utils/squadRamOverlay";
import { enrichEntity, enrichField } from "./utils/fieldMeta";
import { validateSafeMoneyValue } from "./utils/appHelpers";
import {
  applyRamReadOverlay,
  assembleRamFastPlayerEntity,
  buildRamPlayerReadRequests,
  isRamFastFieldId,
} from "./utils/ramEntityHydrator";
import {
  isTransientSearchUnavailableError,
  SEARCH_RETRY_DELAYS_MS,
} from "./utils/quickSearch";
import type { BargainMode, BargainsResponse } from "./utils/bargains";
import type { TacticsResponse, TacticsTeamOption } from "./utils/tacticalFit";
import type { DataHubResponse } from "./utils/dataHub";
import type { LiveMatchResponse } from "./utils/liveMatch";
import type { FinanceRadarResponse } from "./utils/financeRadar";
import type { DynamicsResponse } from "./utils/dynamicsOptimizer";
import type { FixturesResponse } from "./utils/fixturePlanner";
import type { ImageStatusResponse } from "./utils/gameImages";
import type { MatchAnalyticsMapsResponse, MatchMapsSideRequest } from "./utils/matchMaps";
import type { TransferIntelResponse } from "./utils/transferIntel";
import type { TrainingProResponse } from "./utils/trainingPro";
import type {
  FixtureConditionsResponse,
  SecretIntelActionResponse,
  SecretIntelRadarResponse,
  WorkPermitIntelResponse,
} from "./utils/secretIntel";
import type { ClubGovernanceResponse, SetPieceSyncOp } from "./utils/clubGovernance";
import type { MatchDugoutResponse, TouchlineActionOp } from "./utils/touchlineConsole";
import type { PortalInboxResponse } from "./utils/portalInbox";

export { extractCurrencySymbol, formatMoney } from "./utils/text";

const BASE = "http://127.0.0.1:27027";
const BRIDGE_TIMEOUT_MS = 35_000;

interface FieldNameTemplateEntry {
  name: string;
  kind: string;
}

const FIELD_SCHEMA_STORAGE_KEY = "fm27_field_schema_v2";
// FM27 C++ IGE requires ~4.0s between EventFmxRefreshIgeProperties invocations (measured from request start!)
const LIVE_ENTITY_COOLDOWN_FROM_START_MS = 4150;
const entityFieldTemplateCache = new Map<string, FieldNameTemplateEntry[]>();
let fieldSchemaLoadedFromStorage = false;
let lastEntityFetchStartedAt = 0;
let lastEntityFetchFinishedAt = 0;
let lastEntityFetchDurationMs = 0;
let entityFetchChain: Promise<void> = Promise.resolve();

export class EntityLoadAbortedError extends Error {
  constructor() {
    super("Entity load superseded");
    this.name = "EntityLoadAbortedError";
  }
}

export function isEntityLoadAbortedError(err: unknown): boolean {
  return err instanceof EntityLoadAbortedError || (err instanceof Error && err.name === "EntityLoadAbortedError");
}

async function waitCooldownCancellable(
  waitMs: number,
  shouldAbort?: () => boolean
): Promise<boolean> {
  if (waitMs <= 0) return !(shouldAbort?.() ?? false);
  const deadline = Date.now() + waitMs;
  while (true) {
    if (shouldAbort?.()) return false;
    const rem = deadline - Date.now();
    if (rem <= 0) return true;
    await new Promise((resolve) => setTimeout(resolve, Math.min(80, rem)));
  }
}

// [v6.0.5] Bridge multi-write capability tracking & legacy v6.0.4 automatic handle refresh
let cachedBridgeCapabilities = new Set<string>();
let cachedBridgeVersion = "";
interface BridgeFieldMeta {
  refKey: string;
  uid: number;
  stableKey: string;
  sections: string;
  group: string;
  path: string;
  name: string;
  kind: string;
}
const fieldMetaByBridgeId = new Map<string, BridgeFieldMeta>();
const liveFieldIdRemap = new Map<string, string>();
const writtenRefKeysSinceLoad = new Set<string>();
const BATCH_WAVE_SIZE = 5;
const BATCH_TURBO_WAVE_SIZE = 50;
export const RAM_DIRECT_BATCH_CHUNK_SIZE = 150;

// [v6.3.1] Fortress Safety client-side state & write guards
const READ_ONLY_BLOCK_ERROR =
  "Chế độ Chỉ Đọc đang bật — mọi thao tác ghi đã bị khóa an toàn.";
let activeExpectedSaveGuid = 0;
let clientReadOnlyMode = false;

export function setActiveExpectedSaveGuid(guid: number): void {
  activeExpectedSaveGuid =
    typeof guid === "number" && Number.isFinite(guid) && guid > 0
      ? Math.trunc(guid)
      : 0;
}

export function getActiveExpectedSaveGuid(): number {
  return activeExpectedSaveGuid;
}

export function setClientReadOnlyMode(enabled: boolean): void {
  clientReadOnlyMode = Boolean(enabled);
}

export function getClientReadOnlyMode(): boolean {
  return clientReadOnlyMode;
}

function withExpectedSaveGuid<T extends object>(
  payload: T
): T & { expectedSaveGuid?: number } {
  if (activeExpectedSaveGuid > 0) {
    return { ...payload, expectedSaveGuid: activeExpectedSaveGuid };
  }
  return payload;
}

// [v6.3.0] Client-side rolling telemetry ring buffer & read-only GET deduplication
const CLIENT_BRIDGE_TELEMETRY_LIMIT = 40;
let clientBridgeTelemetrySeq = 0;
const clientBridgeTelemetryBuffer: ClientBridgeTelemetryEntry[] = [];

const DEDUP_GET_ENDPOINTS = new Set<string>([
  "/api/status",
  "/api/squad",
  "/api/staff",
  "/api/teams",
  "/api/nations",
  "/api/club/audit",
  "/api/tactics",
  "/api/dynamics",
  "/api/finances",
  "/api/datahub",
  "/api/fixtures",
  "/api/db-tables",
  "/api/image/status",
  "/api/ram/languages",
  "/api/ram/injuries",
  "/api/ram/club/finances",
  "/api/ram/person/languages",
  "/api/search",
  "/api/analytics/match-maps",
  "/api/transfers/intel",
  "/api/training/pro",
  "/api/intel/radar",
  "/api/intel/work-permit",
  "/api/intel/fixture-conditions",
  "/api/club/governance",
  "/api/match/dugout",
  "/api/inbox/messages",
]);
const inFlightGetMap = new Map<string, Promise<unknown>>();

function isDeduplicatableGetPath(path: string): boolean {
  const qIdx = path.indexOf("?");
  const basePath = qIdx >= 0 ? path.slice(0, qIdx) : path;
  return DEDUP_GET_ENDPOINTS.has(basePath);
}

function recordClientBridgeTelemetry(
  entry: Omit<ClientBridgeTelemetryEntry, "id">
): void {
  clientBridgeTelemetrySeq += 1;
  clientBridgeTelemetryBuffer.push({
    id: clientBridgeTelemetrySeq,
    ...entry,
  });
  if (clientBridgeTelemetryBuffer.length > CLIENT_BRIDGE_TELEMETRY_LIMIT) {
    clientBridgeTelemetryBuffer.splice(
      0,
      clientBridgeTelemetryBuffer.length - CLIENT_BRIDGE_TELEMETRY_LIMIT
    );
  }
}

export function getClientBridgeTelemetry(): ClientBridgeTelemetryEntry[] {
  return clientBridgeTelemetryBuffer.slice();
}

export function clearClientBridgeTelemetry(): void {
  clientBridgeTelemetryBuffer.length = 0;
  clientBridgeTelemetrySeq = 0;
}

export function isSessionEvictedError(code?: string, error?: string): boolean {
  if ((code ?? "").trim().toLowerCase() === "session_evicted") return true;
  return /session.*(evict|expir)|reload.*entity/i.test(error || "");
}

export function normalizeRamSectionGroupForMeta(meta: {
  refKey?: string;
  group?: string;
  path?: string;
}): string {
  const group = (meta.group ?? "").trim();
  if (/^staffdetailssections$/i.test(group)) return "StaffDetailsSections";
  if (/^playerattributesections$/i.test(group)) return "PlayerAttributeSections";

  const refKey = (meta.refKey ?? "").trim();
  if (refKey && !/^p_/i.test(refKey)) {
    return group;
  }

  const normPath = normalizeBucketPath(meta.path ?? "");
  const isDetailsPath =
    normPath === "chi tiet" ||
    normPath === "details" ||
    normPath === "general" ||
    /(?:^|>|\s)(chi tiet|details)(?:$|>|\s)/i.test(normPath);

  if ((!group || /^sections$/i.test(group)) && !isDetailsPath) {
    return "PlayerAttributeSections";
  }
  return group;
}

function inferPersonUidFromRefKey(refKey?: string, fallbackUid = 0): number {
  if (Number.isFinite(fallbackUid) && fallbackUid > 0) {
    return Math.trunc(fallbackUid);
  }
  const m = (refKey ?? "").trim().match(/^p_(\d+)(?:_.*)?$/i);
  return m ? Number(m[1]) : 0;
}

export function sanitizeFieldMetaOptions(
  rawOptions: FieldOption[] | undefined | null
): FieldOption[] {
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) return [];
  const out: FieldOption[] = [];
  const seen = new Set<string>();
  for (const item of rawOptions) {
    if (!item || typeof item !== "object") continue;
    const value = typeof item.value === "string" ? item.value.trim() : String(item.value ?? "").trim();
    const label = typeof item.label === "string" ? item.label.trim() : String(item.label ?? "").trim();
    if (!value && !label) continue;
    const effValue = value || label;
    const effLabel = label || value;
    const dedupeKey = `${effValue}::${effLabel}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push({ value: effValue, label: effLabel });
  }
  return out;
}

export function chunkBatchEdits<T>(items: T[], size = BATCH_WAVE_SIZE): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const step = Math.max(1, Math.trunc(size));
  const waves: T[][] = [];
  for (let i = 0; i < items.length; i += step) {
    waves.push(items.slice(i, i + step));
  }
  return waves;
}

function resolveLiveBridgeFieldId(id: string): string {
  let cur = id;
  for (let hop = 0; hop < 8; hop += 1) {
    const next = liveFieldIdRemap.get(cur);
    if (!next || next === cur) break;
    cur = next;
  }
  return cur;
}

function registerLoadedEntityFieldMap(
  entity: EntityResponse,
  sections: string
): void {
  const newIdByStable = new Map<string, string>();
  for (const f of entity.fields) {
    fieldMetaByBridgeId.set(f.id, {
      refKey: entity.refKey,
      uid:
        typeof entity.uid === "number" && Number.isFinite(entity.uid)
          ? Math.trunc(entity.uid)
          : 0,
      stableKey: f.stableKey,
      sections,
      group: f.group ?? "",
      path: f.path ?? "",
      name: f.name ?? "",
      kind: f.kind ?? "unknown",
    });
    if (!newIdByStable.has(f.stableKey)) {
      newIdByStable.set(f.stableKey, f.id);
    }
  }
  // Remap any previous IDs for the same entity refKey to the latest fresh IDs
  for (const [oldId, meta] of fieldMetaByBridgeId.entries()) {
    if (meta.refKey !== entity.refKey) continue;
    const freshId = newIdByStable.get(meta.stableKey);
    if (freshId && freshId !== oldId) {
      liveFieldIdRemap.set(oldId, freshId);
    }
  }
  // Bound cache size cleanly
  if (fieldMetaByBridgeId.size > 6000) {
    const excess = fieldMetaByBridgeId.size - 4000;
    let removed = 0;
    for (const k of fieldMetaByBridgeId.keys()) {
      fieldMetaByBridgeId.delete(k);
      liveFieldIdRemap.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
  writtenRefKeysSinceLoad.delete(entity.refKey);
}

function bridgeHasMultiWriteRefresh(): boolean {
  return cachedBridgeCapabilities.has("multi_write_refresh");
}

export function resolveBatchWaveSize(
  capabilities: ReadonlySet<string> = cachedBridgeCapabilities
): number {
  return capabilities.has("hybrid_ram_turbo")
    ? BATCH_TURBO_WAVE_SIZE
    : BATCH_WAVE_SIZE;
}

export function bridgeHasRamDirectBatch(
  capabilities: ReadonlySet<string> = cachedBridgeCapabilities
): boolean {
  return capabilities.has("ram_direct_batch");
}

export function bridgeHasRamEnforceExact(
  capabilities: ReadonlySet<string> = cachedBridgeCapabilities
): boolean {
  return capabilities.has("ram_enforce_exact");
}

export function resolveFreezeRamBatchMode(
  rule: Pick<FreezeRule, "fieldName" | "allowIncreaseOnly" | "targetValue"> & {
    fieldSemanticType?: string;
  },
  isInverse: boolean,
  supportsEnforceExact = false
): RamDirectBatchMode {
  const exactMode: RamDirectBatchMode = supportsEnforceExact
    ? "enforce_exact"
    : "set";
  if (!rule.allowIncreaseOnly) {
    return exactMode;
  }
  if (isInverse) {
    return "enforce_max";
  }
  const targetNum = Number(String(rule.targetValue ?? "").trim());
  const isNegativeDynamicPa =
    Number.isFinite(targetNum) &&
    targetNum < 0 &&
    (rule.fieldSemanticType === "ability200" ||
      /(potential|tiềm năng|tiem nang|\bpa\b)/i.test(rule.fieldName || ""));
  if (isNegativeDynamicPa) {
    return exactMode;
  }
  return "enforce_min";
}

export interface RamBatchPartition<T> {
  succeeded: Array<{ item: T; result: RamDirectBatchItemResult }>;
  written: Array<{ item: T; result: RamDirectBatchItemResult }>;
  skipped: Array<{ item: T; result: RamDirectBatchItemResult }>;
  fallback: Array<{ item: T; result?: RamDirectBatchItemResult }>;
  rejected: Array<{ item: T; result: RamDirectBatchItemResult }>;
}

export function partitionRamBatchResults<T>(
  items: readonly T[],
  getKey: (item: T) => string,
  response: Pick<RamDirectBatchResponse, "results">
): RamBatchPartition<T> {
  const byKey = new Map<string, RamDirectBatchItemResult>();
  if (Array.isArray(response?.results)) {
    for (const res of response.results) {
      if (res && typeof res.key === "string" && res.key !== "") {
        byKey.set(res.key, res);
      }
    }
  }

  const succeeded: Array<{ item: T; result: RamDirectBatchItemResult }> = [];
  const written: Array<{ item: T; result: RamDirectBatchItemResult }> = [];
  const skipped: Array<{ item: T; result: RamDirectBatchItemResult }> = [];
  const fallback: Array<{ item: T; result?: RamDirectBatchItemResult }> = [];
  const rejected: Array<{ item: T; result: RamDirectBatchItemResult }> = [];

  for (const item of items) {
    const res = byKey.get(getKey(item));
    if (!res) {
      fallback.push({ item });
      continue;
    }
    if (res.ok && (res.written || res.skipped)) {
      succeeded.push({ item, result: res });
      if (res.written) {
        written.push({ item, result: res });
      } else {
        skipped.push({ item, result: res });
      }
    } else if (res.ok) {
      // Read mode or compliant result where ok=true without explicit written/skipped
      succeeded.push({ item, result: res });
      skipped.push({ item, result: res });
    } else if (res.fallbackNeeded) {
      fallback.push({ item, result: res });
    } else {
      rejected.push({ item, result: res });
    }
  }

  return { succeeded, written, skipped, fallback, rejected };
}

function runSerializedEntityFetch<T>(task: () => Promise<T>): Promise<T> {
  const next = entityFetchChain.then(task, task);
  entityFetchChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function ensureFieldSchemaCacheLoaded(): void {
  if (fieldSchemaLoadedFromStorage) return;
  fieldSchemaLoadedFromStorage = true;
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(FIELD_SCHEMA_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(val) || val.length === 0) continue;
      const entries: FieldNameTemplateEntry[] = [];
      let valid = true;
      for (const item of val) {
        if (
          item &&
          typeof item === "object" &&
          typeof (item as FieldNameTemplateEntry).name === "string" &&
          (item as FieldNameTemplateEntry).name.trim()
        ) {
          entries.push({
            name: (item as FieldNameTemplateEntry).name.trim(),
            kind:
              typeof (item as FieldNameTemplateEntry).kind === "string"
                ? (item as FieldNameTemplateEntry).kind
                : "unknown",
          });
        } else {
          valid = false;
          break;
        }
      }
      if (valid && entries.length > 0) {
        entityFieldTemplateCache.set(key, entries);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistFieldSchemaCache(): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const out: Record<string, FieldNameTemplateEntry[]> = {};
    let count = 0;
    for (const [k, v] of entityFieldTemplateCache.entries()) {
      if (count >= 240) break;
      out[k] = v;
      count += 1;
    }
    window.localStorage.setItem(FIELD_SCHEMA_STORAGE_KEY, JSON.stringify(out));
  } catch {
    // Ignore quota/storage errors
  }
}

function normalizeBucketPath(path: string): string {
  return path
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

/**
 * FM27 dynamically reorders certain Person sections per entity (e.g. placing a player's
 * natural positions at the top of "Chỉ số > Vị trí", or varying field order in "Chi tiết",
 * "Thể lực", "Đặc điểm cầu thủ", and "Quốc gia/Khu vực"). Never apply positional
 * cross-entity name hydration to dynamic-order sections so fields can never be mislabeled.
 */
function isDynamicOrderBucket(kind: RawEntityResponse["kind"], path: string): boolean {
  if (kind !== "person") return false;
  const norm = normalizeBucketPath(path);
  return (
    norm === "chi tiet" ||
    norm === "details" ||
    /(vi tri|position|the luc|fitness|condition|dac diem|trait|preferred move|quoc gia|khu vuc|nation|region)/i.test(
      norm
    )
  );
}

function getEntitySchemaPrefix(raw: RawEntityResponse): string {
  if (raw.kind === "person") {
    return `person::${raw.isPlayer ? "player" : "nonplayer"}`;
  }
  return `${raw.kind}::entity`;
}

function areTemplateKindsCompatible(a: string, b: string): boolean {
  if (a === b) return true;
  if (a === "null" || b === "null" || a === "unknown" || b === "unknown") {
    return true;
  }
  const numericLike = new Set(["number", "cash", "enum"]);
  if (numericLike.has(a) && numericLike.has(b)) return true;
  const refLike = new Set(["ref", "dbrecord", "string", "date", "color"]);
  if (refLike.has(a) && refLike.has(b)) return true;
  return false;
}

function hydrateUnnamedEntityFields(raw: RawEntityResponse): {
  raw: RawEntityResponse;
  unnamedRemaining: number;
} {
  ensureFieldSchemaCacheLoaded();
  if (!raw || !Array.isArray(raw.fields) || raw.fields.length === 0) {
    return { raw, unnamedRemaining: 0 };
  }

  const prefix = getEntitySchemaPrefix(raw);
  const buckets = new Map<
    string,
    { wildcardKey: string; path: string; indices: number[] }
  >();

  for (let i = 0; i < raw.fields.length; i += 1) {
    const f = raw.fields[i];
    const grp = (f.group ?? "").trim();
    const pth = (f.path ?? "").trim();
    const exactKey = `${prefix}::${grp}::${pth}`;
    const wildcardKey = `${prefix}::*::${pth}`;
    let entry = buckets.get(exactKey);
    if (!entry) {
      entry = { wildcardKey, path: pth, indices: [] };
      buckets.set(exactKey, entry);
    }
    entry.indices.push(i);
  }

  // Pass 1: Learn templates ONLY from cleanly-named, invariant-order section buckets
  let learnedNewTemplate = false;
  for (const [exactKey, { wildcardKey, path: bucketPath, indices }] of buckets) {
    if (isDynamicOrderBucket(raw.kind, bucketPath)) continue;
    let namedInBucket = 0;
    for (const idx of indices) {
      if ((raw.fields[idx].name ?? "").trim()) namedInBucket += 1;
    }
    if (namedInBucket === indices.length && indices.length > 0) {
      const tpl: FieldNameTemplateEntry[] = indices.map((idx) => ({
        name: (raw.fields![idx].name ?? "").trim(),
        kind: raw.fields![idx].kind ?? "unknown",
      }));
      const prev = entityFieldTemplateCache.get(exactKey);
      if (
        !prev ||
        prev.length !== tpl.length ||
        prev.some((p, i) => p.name !== tpl[i].name || p.kind !== tpl[i].kind)
      ) {
        learnedNewTemplate = true;
      }
      entityFieldTemplateCache.set(exactKey, tpl);
      entityFieldTemplateCache.set(wildcardKey, tpl);
    }
  }
  if (learnedNewTemplate) {
    persistFieldSchemaCache();
  }

  // Pass 2: Hydrate unnamed fields ONLY on invariant-order sections
  let nextFields: RawFieldItem[] | null = null;
  let unnamedRemaining = 0;

  for (const [exactKey, { wildcardKey, path: bucketPath, indices }] of buckets) {
    let bucketUnnamed = 0;
    for (const idx of indices) {
      if (!(raw.fields[idx].name ?? "").trim()) bucketUnnamed += 1;
    }
    if (bucketUnnamed === 0) continue;

    if (isDynamicOrderBucket(raw.kind, bucketPath)) {
      unnamedRemaining += bucketUnnamed;
      continue;
    }

    const tpl =
      entityFieldTemplateCache.get(exactKey) ??
      entityFieldTemplateCache.get(wildcardKey);

    let canApply = Boolean(tpl && tpl.length === indices.length);
    if (canApply && tpl) {
      for (let k = 0; k < indices.length; k += 1) {
        const f = raw.fields[indices[k]];
        const curName = (f.name ?? "").trim();
        if (curName && curName !== tpl[k].name) {
          canApply = false;
          break;
        }
        if (!areTemplateKindsCompatible(f.kind ?? "unknown", tpl[k].kind)) {
          canApply = false;
          break;
        }
      }
    }

    if (canApply && tpl) {
      if (!nextFields) nextFields = [...raw.fields];
      for (let k = 0; k < indices.length; k += 1) {
        const idx = indices[k];
        if (!(nextFields[idx].name ?? "").trim()) {
          nextFields[idx] = { ...nextFields[idx], name: tpl[k].name };
        }
      }
    } else {
      unnamedRemaining += bucketUnnamed;
    }
  }

  return {
    raw: nextFields ? { ...raw, fields: nextFields } : raw,
    unnamedRemaining,
  };
}

const STORAGE_KEYS = {
  presets: "fm27_presets",
  vault: "fm27_vault",
  actionLog: "fm27_action_log",
  freezes: "fm27_freezes",
  settings: "fm27_settings",
  devSnapshots: "fm27_dev_snapshots",
} as const;

const VALID_ACCENTS = new Set<ThemeAccent>([
  "emerald",
  "sapphire",
  "gold",
  "crimson",
]);

const VALID_WAGE_PERIODS = new Set<NonNullable<AppSettings["wagePeriod"]>>([
  "weekly",
  "monthly",
  "yearly",
]);

const VALID_HEIGHT_UNITS = new Set<NonNullable<AppSettings["heightUnit"]>>([
  "cm",
  "ft",
]);

const VALID_WEIGHT_UNITS = new Set<NonNullable<AppSettings["weightUnit"]>>([
  "kg",
  "lbs",
]);

export const DEFAULT_SETTINGS: AppSettings = {
  dark: true,
  accent: "emerald",
  instantMode: false,
  freezeAutoEnabled: true,
  freezeIntervalSec: 30,
  readOnlyMode: false,
  ramWritesDisabled: false,
  wagePeriod: "weekly",
  heightUnit: "cm",
  weightUnit: "kg",
  autoSnapshotEnabled: true,
  onboardingCompleted: false,
};

function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function parseBridgeText<T>(text: string): T {
  const trimmed = text.trim();
  if (trimmed.includes("Visit /status or /spy-log")) {
    throw new Error(
      "FM27 đang chạy plugin PoC cũ — hãy thoát hẳn game FM27 rồi mở lại để nạp FM27StudioBridge.dll mới."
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

function extractTelemetryOutcome(
  path: string,
  parsed: unknown
): { ok: boolean; ramTurbo?: boolean; error?: string } {
  if (!parsed || typeof parsed !== "object") {
    return { ok: true };
  }
  const obj = parsed as Record<string, unknown>;
  const errStr =
    typeof obj.error === "string" && obj.error.trim()
      ? obj.error.trim()
      : undefined;
  const ok =
    typeof obj.ok === "boolean" ? obj.ok : !errStr;
  let ramTurbo: boolean | undefined;
  if (typeof obj.ramTurbo === "boolean") {
    ramTurbo = obj.ramTurbo;
  } else if (
    (path.startsWith("/api/ram/batch") ||
      path.startsWith("/api/ram/entity/batch") ||
      path.startsWith("/api/ram/person/extended")) &&
    ok
  ) {
    ramTurbo = true;
  }
  return {
    ok,
    ...(ramTurbo !== undefined ? { ramTurbo } : {}),
    ...(errStr ? { error: errStr } : {}),
  };
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const canDedup =
    method === "GET" && !init?.signal && isDeduplicatableGetPath(path);

  if (canDedup) {
    const existing = inFlightGetMap.get(path);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const runRequest = async (): Promise<T> => {
    const startedAt = Date.now();
    const t0 =
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : startedAt;
    const calcElapsedMs = () => {
      const now =
        typeof performance !== "undefined" &&
        typeof performance.now === "function"
          ? performance.now()
          : Date.now();
      return Math.max(0, Math.round(now - t0));
    };

    try {
      let parsed: T;
      if (isTauriEnv()) {
        const { invoke } = await import("@tauri-apps/api/core");
        const body = typeof init?.body === "string" ? init.body : undefined;
        const text = await invoke<string>("bridge_request", {
          method,
          path,
          body,
        });
        parsed = parseBridgeText<T>(text);
      } else {
        const controller = new AbortController();
        const externalSignal = init?.signal;
        const onExternalAbort = () => controller.abort();
        if (externalSignal) {
          if (externalSignal.aborted) {
            controller.abort();
          } else {
            externalSignal.addEventListener("abort", onExternalAbort, {
              once: true,
            });
          }
        }
        const timer = setTimeout(() => controller.abort(), BRIDGE_TIMEOUT_MS);
        try {
          const res = await fetch(`${BASE}${path}`, {
            ...init,
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const text = await res.text();
          parsed = parseBridgeText<T>(text);
        } catch (err) {
          if (externalSignal?.aborted) {
            throw err;
          }
          if (err instanceof DOMException && err.name === "AbortError") {
            throw new Error(
              `Hết thời gian chờ phản hồi từ FM27 Bridge (${BRIDGE_TIMEOUT_MS / 1000}s).`
            );
          }
          throw err;
        } finally {
          clearTimeout(timer);
          if (externalSignal) {
            externalSignal.removeEventListener("abort", onExternalAbort);
          }
        }
      }

      const outcome = extractTelemetryOutcome(path, parsed);
      recordClientBridgeTelemetry({
        method,
        path,
        ok: outcome.ok,
        elapsedMs: calcElapsedMs(),
        ...(outcome.ramTurbo !== undefined
          ? { ramTurbo: outcome.ramTurbo }
          : {}),
        ...(outcome.error ? { error: outcome.error } : {}),
        at: startedAt,
      });
      return parsed;
    } catch (err) {
      recordClientBridgeTelemetry({
        method,
        path,
        ok: false,
        elapsedMs: calcElapsedMs(),
        error: err instanceof Error ? err.message : String(err),
        at: startedAt,
      });
      throw err;
    }
  };

  if (!canDedup) {
    return runRequest();
  }

  const sharedPromise = runRequest();
  inFlightGetMap.set(path, sharedPromise);
  try {
    return await sharedPromise;
  } finally {
    if (inFlightGetMap.get(path) === sharedPromise) {
      inFlightGetMap.delete(path);
    }
  }
}

export const bridgeApi = {
  getStatus: async (): Promise<StatusResponse> => {
    const res = await fetchJson<StatusResponse>("/api/status");
    if (res.error) throw new Error(res.error);
    cachedBridgeCapabilities = new Set(
      Array.isArray(res.capabilities) ? res.capabilities : []
    );
    cachedBridgeVersion = res.version ?? "";
    if (
      res.ready &&
      typeof res.saveGuid === "number" &&
      Number.isFinite(res.saveGuid) &&
      res.saveGuid > 0
    ) {
      activeExpectedSaveGuid = Math.trunc(res.saveGuid);
    } else if (!res.ready) {
      activeExpectedSaveGuid = 0;
    }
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
    const players = res.players ?? [];
    // FM27 UI bindings stay stale after direct RAM writes; overlay live RAM values.
    if (players.length === 0 || !bridgeHasRamDirectBatch()) return players;
    try {
      const ram = await bridgeApi.ramDirectBatch(buildSquadRamReadEdits(players));
      return applySquadRamOverlay(players, ram.results ?? []);
    } catch {
      return players;
    }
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

  /** First-team players of any club or national team (no RAM overlay; for browsing). */
  getClubSquad: async (clubRefKey: string): Promise<SquadPlayer[]> => {
    const res = await fetchJson<{ players?: SquadPlayer[]; error?: string }>(
      `/api/squad?clubRefKey=${encodeURIComponent(clubRefKey)}`
    );
    if (res.error) throw new Error(res.error);
    return res.players ?? [];
  },

  /** Staff of any club or national team. */
  getClubStaff: async (clubRefKey: string): Promise<StaffMember[]> => {
    const res = await fetchJson<StaffResponse>(
      `/api/staff?clubRefKey=${encodeURIComponent(clubRefKey)}`
    );
    if (res.error) throw new Error(res.error);
    return Array.isArray(res.staff) ? res.staff : [];
  },

  getCoachingAssignments: (clubUid: number) =>
    fetchJson<CoachingAssignmentsResponse>(`/api/training/coaches?clubUid=${clubUid}`),

  /** Assigns or unassigns one coach for one FM27 training category (catg 0–8). */
  setCoachAssignment: async (coachRefKey: string, catg: number, assign: boolean) => {
    if (clientReadOnlyMode) return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    return fetchJson<{ ok: boolean; error?: string }>("/api/training/coach-assign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ coachRefKey, catg: String(catg), assign: assign ? "true" : "false" }),
    });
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
    limit?: number,
    shouldAbort?: () => boolean
  ): Promise<GlobalSearchResponse> => {
    if (shouldAbort?.()) {
      throw new EntityLoadAbortedError();
    }
    const qs = new URLSearchParams({ q: query });
    if (limit !== undefined && Number.isFinite(limit)) {
      qs.set("limit", String(limit));
    }
    const url = `/api/search?${qs.toString()}`;
    let res = await fetchJson<GlobalSearchResponse>(url);
    for (const delayMs of SEARCH_RETRY_DELAYS_MS) {
      if (shouldAbort?.()) {
        throw new EntityLoadAbortedError();
      }
      const ok = res.ok ?? !res.error;
      if (ok || !isTransientSearchUnavailableError(res.error)) {
        break;
      }
      const stillAlive = await waitCooldownCancellable(delayMs, shouldAbort);
      if (!stillAlive) {
        throw new EntityLoadAbortedError();
      }
      res = await fetchJson<GlobalSearchResponse>(url);
    }
    if (shouldAbort?.()) {
      throw new EntityLoadAbortedError();
    }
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
    const liveId = resolveLiveBridgeFieldId(id);
    const fetchMetaOnce = async (targetId: string) => {
      const qs = new URLSearchParams({ id: targetId });
      return fetchJson<FieldMetaResponse>(`/api/field/meta?${qs.toString()}`);
    };

    let res = await fetchMetaOnce(liveId);
    const ok = res.ok ?? !res.error;
    // Retry once on cold-open empty options (FM27 unfocused frame latency)
    if (ok && (!Array.isArray(res.options) || res.options.length === 0)) {
      await new Promise((resolve) => setTimeout(resolve, 220));
      const retry = await fetchMetaOnce(liveId);
      if ((retry.ok ?? !retry.error) && Array.isArray(retry.options) && retry.options.length > 0) {
        res = retry;
      }
    }

    const rawOptions = Array.isArray(res.options) ? res.options : [];
    const cleanOptions = sanitizeFieldMetaOptions(rawOptions);

    if ((res.ok ?? !res.error) && rawOptions.length > 0 && cleanOptions.length === 0) {
      const verLabel = cachedBridgeVersion ? `v${cachedBridgeVersion}` : "cũ";
      return {
        ...res,
        ok: false,
        id: res.id ?? id,
        code: res.code,
        options: [],
        error: `FM27 đang nạp Bridge ${verLabel} chưa đọc được nhãn danh sách (${rawOptions.length} mục trống). Hãy đóng FM27, chạy deploy Bridge v6.0.5 rồi mở lại game — hoặc tạm dùng nút − / +.`,
      };
    }

    return {
      ...res,
      ok: res.ok ?? !res.error,
      id: res.id ?? id,
      code: res.code,
      options: cleanOptions,
    };
  },

  setFieldOptional: async (
    id: string,
    ticked: boolean
  ): Promise<{ ok: boolean; code?: string; error?: string }> => {
    if (clientReadOnlyMode) {
      return {
        ok: false,
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
      };
    }
    const liveId = resolveLiveBridgeFieldId(id);
    return fetchJson<{ ok: boolean; code?: string; error?: string }>(
      "/api/field/optional",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(withExpectedSaveGuid({ id: liveId, ticked })),
      }
    );
  },

  getViewed: async (): Promise<ViewedEntity> => {
    const res = await fetchJson<ViewedEntity>("/api/viewed");
    if (res.error) throw new Error(res.error);
    return res;
  },

  loadRamFastPlayer: async (params: {
    uid: number;
    refKey: string;
    name: string;
  }): Promise<EntityResponse | null> => {
    if (!bridgeHasRamDirectBatch() || !Number.isFinite(params.uid) || params.uid <= 0) {
      return null;
    }
    try {
      const requests = buildRamPlayerReadRequests(params.uid, params.refKey);
      const res = await bridgeApi.ramDirectBatch(requests);
      const entity = assembleRamFastPlayerEntity({
        uid: params.uid,
        refKey: params.refKey,
        name: params.name,
        results: res.results,
      });
      if (!entity) return null;
      registerLoadedEntityFieldMap(entity, "details");
      return entity;
    } catch {
      return null;
    }
  },

  syncEntityRamFields: async (
    entity: EntityResponse
  ): Promise<EntityResponse> => {
    if (
      !bridgeHasRamDirectBatch() ||
      entity.kind !== "person" ||
      !Number.isFinite(entity.uid) ||
      entity.uid <= 0 ||
      !Array.isArray(entity.fields) ||
      entity.fields.length === 0
    ) {
      return entity;
    }
    const readEdits: RamDirectBatchEdit[] = [];
    for (const f of entity.fields) {
      if (f.kind !== "number" || !f.name) continue;
      readEdits.push({
        key: f.id,
        refKey: entity.refKey,
        uid: Math.trunc(entity.uid),
        sectionGroup: normalizeRamSectionGroupForMeta({
          refKey: entity.refKey,
          group: f.group,
          path: f.path,
        }),
        path: f.path ?? "",
        name: f.name,
        value: "",
        mode: "read",
      });
    }
    if (readEdits.length === 0) return entity;
    try {
      const res = await bridgeApi.ramDirectBatch(readEdits);
      return applyRamReadOverlay(entity, res.results);
    } catch {
      return entity;
    }
  },

  loadEntity: async (params: {
    target?: string;
    refKey?: string;
    sections?: string;
    keepTeam?: boolean;
    skipCooldown?: boolean;
    skipUnnamedRetry?: boolean;
    shouldAbort?: () => boolean;
  }): Promise<EntityResponse> => {
    return runSerializedEntityFetch(async () => {
      if (params.shouldAbort?.()) {
        throw new EntityLoadAbortedError();
      }
      const usedSections = params.sections ?? "details";
      const qs = new URLSearchParams();
      if (params.target) qs.set("target", params.target);
      if (params.refKey) qs.set("refKey", params.refKey);
      if (params.keepTeam) qs.set("keepTeam", "1");
      // Default to "details" (Sections) — avoids Bridge v1.0.0's duplicate walks & dropped GK attrs and doubles speed
      qs.set("sections", usedSections);

      // FM27 C++ IGE teardown guard: consecutive EventFmxRefreshIgeProperties calls within ~4.0s
      // from the start of the previous IGE load return blank field names or null EditorReference.
      // Measure from start time (not finish!) and poll shouldAbort every 80ms so switching players
      // cancels queued waits in <80ms without ever holding the queue hostage.
      if (
        !params.skipCooldown &&
        lastEntityFetchStartedAt > 0 &&
        lastEntityFetchDurationMs >= 100
      ) {
        const elapsedSinceStart = Date.now() - lastEntityFetchStartedAt;
        if (elapsedSinceStart < LIVE_ENTITY_COOLDOWN_FROM_START_MS) {
          const okToContinue = await waitCooldownCancellable(
            LIVE_ENTITY_COOLDOWN_FROM_START_MS - elapsedSinceStart,
            params.shouldAbort
          );
          if (!okToContinue) {
            throw new EntityLoadAbortedError();
          }
        }
      }

      if (params.shouldAbort?.()) {
        throw new EntityLoadAbortedError();
      }

      const fetchStart = Date.now();
      lastEntityFetchStartedAt = fetchStart;
      const raw = await fetchJson<RawEntityResponse>(
        `/api/entity?${qs.toString()}`
      );
      lastEntityFetchFinishedAt = Date.now();
      lastEntityFetchDurationMs = lastEntityFetchFinishedAt - fetchStart;
      if (raw.error) throw new Error(raw.error);

      let hydrated = hydrateUnnamedEntityFields(raw);
      const retryDelays = params.skipUnnamedRetry ? [] : [4200, 5200];
      for (const delayMs of retryDelays) {
        const totalFields = Array.isArray(hydrated.raw.fields)
          ? hydrated.raw.fields.length
          : 0;
        if (
          hydrated.unnamedRemaining <= 0 ||
          totalFields < 4 ||
          hydrated.unnamedRemaining < Math.ceil(totalFields * 0.35)
        ) {
          break;
        }
        const okToRetry = await waitCooldownCancellable(delayMs, params.shouldAbort);
        if (!okToRetry) {
          throw new EntityLoadAbortedError();
        }
        const retryStart = Date.now();
        lastEntityFetchStartedAt = retryStart;
        const retryRaw = await fetchJson<RawEntityResponse>(
          `/api/entity?${qs.toString()}`
        );
        lastEntityFetchFinishedAt = Date.now();
        lastEntityFetchDurationMs = lastEntityFetchFinishedAt - retryStart;
        if (!retryRaw.error && Array.isArray(retryRaw.fields)) {
          const retryHydrated = hydrateUnnamedEntityFields(retryRaw);
          if (retryHydrated.unnamedRemaining <= hydrated.unnamedRemaining) {
            hydrated = retryHydrated;
          }
        }
      }
      const enriched = enrichEntity(hydrated.raw);
      registerLoadedEntityFieldMap(enriched, usedSections);
      return enriched;
    });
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
    minGap?: number;
    maxWage?: number;
    contractExpiringMonths?: number;
    nationality?: string;
    gender?: string;
    newgen?: "only" | "exclude" | "";
    freeAgent?: boolean;
    role?: "player" | "staff" | "gk";
    position?: string;
    minConsistency?: number;
    minImportantMatches?: number;
    minProfessionalism?: number;
    maxInjuryProneness?: number;
    attrs?: string;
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
    if (params.minGap !== undefined && Number.isFinite(params.minGap)) {
      qs.set("minGap", String(params.minGap));
    }
    if (params.maxWage !== undefined && Number.isFinite(params.maxWage)) {
      qs.set("maxWage", String(params.maxWage));
    }
    if (
      params.contractExpiringMonths !== undefined &&
      Number.isFinite(params.contractExpiringMonths)
    ) {
      qs.set("contractExpiringMonths", String(params.contractExpiringMonths));
    }
    if (params.nationality && params.nationality.trim()) {
      qs.set("nationality", params.nationality.trim());
    }
    if (
      params.gender &&
      params.gender.trim() &&
      params.gender.trim().toLowerCase() !== "all"
    ) {
      qs.set("gender", params.gender.trim().toLowerCase());
    }
    if (params.newgen && params.newgen.trim()) {
      qs.set("newgen", params.newgen.trim().toLowerCase());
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
    if (
      params.minConsistency !== undefined &&
      Number.isFinite(params.minConsistency)
    ) {
      qs.set("minConsistency", String(params.minConsistency));
    }
    if (
      params.minImportantMatches !== undefined &&
      Number.isFinite(params.minImportantMatches)
    ) {
      qs.set("minImportantMatches", String(params.minImportantMatches));
    }
    if (
      params.minProfessionalism !== undefined &&
      Number.isFinite(params.minProfessionalism)
    ) {
      qs.set("minProfessionalism", String(params.minProfessionalism));
    }
    if (
      params.maxInjuryProneness !== undefined &&
      Number.isFinite(params.maxInjuryProneness)
    ) {
      qs.set("maxInjuryProneness", String(params.maxInjuryProneness));
    }
    if (params.attrs && params.attrs.trim()) {
      qs.set("attrs", params.attrs.trim());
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

  scoutSmart: async (params: {
    query?: string;
    minCa?: number;
    maxCa?: number;
    minPa?: number;
    maxPa?: number;
    minAge?: number;
    maxAge?: number;
    minGap?: number;
    maxWage?: number;
    contractExpiringMonths?: number;
    nationality?: string;
    gender?: string;
    newgen?: "only" | "exclude" | "";
    freeAgent?: boolean;
    role?: "player" | "staff" | "gk";
    position?: string;
    minConsistency?: number;
    minImportantMatches?: number;
    minProfessionalism?: number;
    maxInjuryProneness?: number;
    attrs?: string;
    limit?: number;
  }): Promise<SmartScoutResponse> => {
    const qs = new URLSearchParams();
    if (params.query && params.query.trim()) {
      qs.set("query", params.query.trim());
    }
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
    if (params.minGap !== undefined && Number.isFinite(params.minGap)) {
      qs.set("minGap", String(params.minGap));
    }
    if (params.maxWage !== undefined && Number.isFinite(params.maxWage)) {
      qs.set("maxWage", String(params.maxWage));
    }
    if (
      params.contractExpiringMonths !== undefined &&
      Number.isFinite(params.contractExpiringMonths)
    ) {
      qs.set("contractExpiringMonths", String(params.contractExpiringMonths));
    }
    if (params.nationality && params.nationality.trim()) {
      qs.set("nationality", params.nationality.trim());
    }
    if (
      params.gender &&
      params.gender.trim() &&
      params.gender.trim().toLowerCase() !== "all"
    ) {
      qs.set("gender", params.gender.trim().toLowerCase());
    }
    if (params.newgen && params.newgen.trim()) {
      qs.set("newgen", params.newgen.trim().toLowerCase());
    }
    if (params.freeAgent) {
      qs.set("freeAgent", "true");
    }
    if (params.role) {
      qs.set("role", params.role);
    }
    if (params.position && params.position.trim()) {
      qs.set("position", params.position.trim());
    }
    if (
      params.minConsistency !== undefined &&
      Number.isFinite(params.minConsistency)
    ) {
      qs.set("minConsistency", String(params.minConsistency));
    }
    if (
      params.minImportantMatches !== undefined &&
      Number.isFinite(params.minImportantMatches)
    ) {
      qs.set("minImportantMatches", String(params.minImportantMatches));
    }
    if (
      params.minProfessionalism !== undefined &&
      Number.isFinite(params.minProfessionalism)
    ) {
      qs.set("minProfessionalism", String(params.minProfessionalism));
    }
    if (
      params.maxInjuryProneness !== undefined &&
      Number.isFinite(params.maxInjuryProneness)
    ) {
      qs.set("maxInjuryProneness", String(params.maxInjuryProneness));
    }
    if (params.attrs && params.attrs.trim()) {
      qs.set("attrs", params.attrs.trim());
    }
    if (params.limit !== undefined && Number.isFinite(params.limit)) {
      qs.set("limit", String(Math.max(1, Math.trunc(params.limit))));
    }
    const path = qs.toString() ? `/api/scout?${qs.toString()}` : "/api/scout";
    const res = await fetchJson<Partial<SmartScoutResponse>>(path);
    const items = Array.isArray(res.items) ? res.items : [];
    return {
      ok: res.ok ?? !res.error,
      error: res.error,
      type: res.type,
      smart: res.smart,
      ...(typeof res.ramTurbo === "boolean" ? { ramTurbo: res.ramTurbo } : {}),
      ...(typeof res.ramScanMs === "number" ? { ramScanMs: res.ramScanMs } : {}),
      ...(typeof res.elapsedMs === "number" ? { elapsedMs: res.elapsedMs } : {}),
      scanned: typeof res.scanned === "number" ? res.scanned : 0,
      eliteClubsScanned:
        typeof res.eliteClubsScanned === "number" ? res.eliteClubsScanned : 0,
      bandsScanned:
        typeof res.bandsScanned === "number" ? res.bandsScanned : 0,
      start: typeof res.start === "number" ? res.start : 0,
      count: typeof res.count === "number" ? res.count : items.length,
      items,
    };
  },

  setField: async (
    id: string,
    value: string | number | boolean
  ): Promise<SetFieldResponse> => {
    if (clientReadOnlyMode) {
      return {
        ok: false,
        id,
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
      };
    }

    let liveId = resolveLiveBridgeFieldId(id);
    const meta = fieldMetaByBridgeId.get(liveId) ?? fieldMetaByBridgeId.get(id);

    if (meta) {
      const moneyCheck = validateSafeMoneyValue(meta.kind, meta.name, value);
      if (!moneyCheck.ok) {
        return {
          ok: false,
          id,
          code: "money_overflow",
          error: moneyCheck.error,
        };
      }
    }

    // [v6.3.4] Instant RAM-Fast field direct write (1ms!) while background IGE sync is still running
    if (isRamFastFieldId(liveId) && meta) {
      const trimmedValue = String(value).trim();
      if (
        bridgeHasRamDirectBatch() &&
        meta.refKey?.startsWith("p_") &&
        meta.name &&
        /^[+-]?\d+$/.test(trimmedValue)
      ) {
        const ramRes = await bridgeApi.ramDirectBatch([
          {
            key: id,
            refKey: meta.refKey,
            uid: inferPersonUidFromRefKey(meta.refKey, meta.uid),
            sectionGroup: normalizeRamSectionGroupForMeta(meta),
            path: meta.path,
            name: meta.name,
            value: trimmedValue,
            mode: "set",
          },
        ]);
        const item =
          ramRes.results.find((r) => r.key === id) ?? ramRes.results[0];
        if (item?.ok && (item.written || item.skipped)) {
          writtenRefKeysSinceLoad.add(meta.refKey);
          return {
            ok: true,
            id,
            value: item.value || trimmedValue,
            displayValue: item.displayValue || item.value || trimmedValue,
          };
        }
        return {
          ok: false,
          id,
          code: item?.code || "ram_write_failed",
          error:
            item?.error ||
            "Không thể ghi nhanh — đợi đồng bộ xong Hồ sơ FM27 rồi thử lại.",
        };
      }
      return {
        ok: false,
        id,
        code: "syncing_details",
        error: "Đang hoàn tất đồng bộ hồ sơ từ FM27 — thử lại sau 1–2 giây.",
      };
    }

    // [v6.0.5] Legacy Bridge (< v6.0.5) guard: FM27 C++ invalidates EditorFieldReference
    // handles after the 1st write on an EntitySession. Automatically reload the entity
    // (skipCooldown: true — post-write reload returns fresh labels in ~800ms) and remap ID!
    if (
      !bridgeHasMultiWriteRefresh() &&
      meta &&
      writtenRefKeysSinceLoad.has(meta.refKey)
    ) {
      await new Promise((resolve) => setTimeout(resolve, 180));
      try {
        await bridgeApi.loadEntity({
          refKey: meta.refKey,
          sections: meta.sections,
          skipCooldown: true,
        });
        liveId = resolveLiveBridgeFieldId(id);
      } catch {
        // Proceed with existing ID; Bridge will surface any session error cleanly
      }
    }

    const res = await fetchJson<SetFieldResponse & { errorCode?: string }>("/api/field/set", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({ id: liveId, value: String(value) })
      ),
    });
    const resOk = Boolean(res.ok);
    const resCode =
      (typeof res.code === "string" && res.code.trim() ? res.code.trim() : undefined) ??
      (typeof res.errorCode === "string" && res.errorCode.trim()
        ? res.errorCode.trim()
        : undefined);
    const resError =
      typeof res.error === "string" && res.error.trim() ? res.error.trim() : undefined;

    // [v6.3.0] P1: Zero-Interrupt session_evicted Auto-Rehydrate
    if (!resOk && isSessionEvictedError(resCode, resError) && meta) {
      const trimmedValue = String(value).trim();

      // Attempt 1 (1ms fast path): direct RAM write when bridge supports ram_direct_batch
      if (
        bridgeHasRamDirectBatch() &&
        meta.refKey?.startsWith("p_") &&
        meta.name &&
        /^[+-]?\d+$/.test(trimmedValue)
      ) {
        try {
          const ramRes = await bridgeApi.ramDirectBatch([
            {
              key: id,
              refKey: meta.refKey,
              uid: inferPersonUidFromRefKey(meta.refKey, meta.uid),
              sectionGroup: normalizeRamSectionGroupForMeta(meta),
              path: meta.path,
              name: meta.name,
              value: trimmedValue,
              mode: "set",
            },
          ]);
          const item =
            ramRes.results.find((r) => r.key === id) ?? ramRes.results[0];
          if (item?.ok && (item.written || item.skipped)) {
            writtenRefKeysSinceLoad.add(meta.refKey);
            return {
              ok: true,
              id,
              value:
                item.value !== undefined
                  ? normalizeReadbackValue(item.value)
                  : trimmedValue,
              displayValue:
                item.displayValue !== undefined
                  ? String(item.displayValue)
                  : trimmedValue,
            };
          }
          if (
            item &&
            !item.ok &&
            !item.fallbackNeeded &&
            item.code === "write_rejected"
          ) {
            return {
              ok: false,
              id,
              code: item.code,
              error: item.error,
            };
          }
        } catch {
          // Fall through to Attempt 2 (transparent session reload)
        }
      }

      // Attempt 2 (transparent session reload): reload entity once, remap ID, retry /api/field/set ONCE
      try {
        await bridgeApi.loadEntity({
          refKey: meta.refKey,
          sections: meta.sections,
          skipCooldown: true,
        });
        const freshLiveId = resolveLiveBridgeFieldId(id);
        const retryRes = await fetchJson<SetFieldResponse & { errorCode?: string }>(
          "/api/field/set",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              withExpectedSaveGuid({ id: freshLiveId, value: String(value) })
            ),
          }
        );
        const retryOk = Boolean(retryRes.ok);
        const retryCode =
          (typeof retryRes.code === "string" && retryRes.code.trim()
            ? retryRes.code.trim()
            : undefined) ??
          (typeof retryRes.errorCode === "string" && retryRes.errorCode.trim()
            ? retryRes.errorCode.trim()
            : undefined);
        const retryError =
          typeof retryRes.error === "string" && retryRes.error.trim()
            ? retryRes.error.trim()
            : undefined;
        if (retryOk) {
          writtenRefKeysSinceLoad.add(meta.refKey);
        }
        return {
          ...retryRes,
          ok: retryOk,
          id,
          code: retryCode,
          error: retryError,
          value:
            retryRes.value !== undefined
              ? normalizeReadbackValue(retryRes.value)
              : undefined,
          displayValue:
            retryRes.displayValue !== undefined
              ? String(retryRes.displayValue)
              : undefined,
        };
      } catch {
        // Fall through and return original session_evicted response cleanly
      }
    }

    if (resOk && meta) {
      writtenRefKeysSinceLoad.add(meta.refKey);
    }
    return {
      ...res,
      ok: resOk,
      id,
      code: resCode,
      error: resError,
      value:
        res.value !== undefined
          ? normalizeReadbackValue(res.value)
          : undefined,
      displayValue:
        res.displayValue !== undefined ? String(res.displayValue) : undefined,
    };
  },

  batchSetFields: async (
    edits: Array<{ id: string; value: string | number | boolean }>,
    progress?: {
      onItemStart?: (id: string, index: number, total: number) => void;
      onItemResult?: (
        result: BatchSetFieldResultItem,
        index: number,
        total: number
      ) => void;
    }
  ): Promise<BatchSetFieldsResponse> => {
    if (!Array.isArray(edits) || edits.length === 0) {
      return { ok: true, applied: 0, total: 0, results: [] };
    }
    if (clientReadOnlyMode) {
      return {
        ok: false,
        code: "read_only_mode",
        applied: 0,
        total: edits.length,
        results: edits.map((e) => ({
          id: e.id,
          ok: false,
          code: "read_only_mode",
          value: "",
          error: READ_ONLY_BLOCK_ERROR,
        })),
        error: READ_ONLY_BLOCK_ERROR,
      };
    }

    const wantsPerItemProgress = Boolean(
      progress?.onItemStart || progress?.onItemResult
    );

    const orderedResults: Array<BatchSetFieldResultItem | undefined> = new Array(
      edits.length
    );
    let totalApplied = 0;
    let firstCode: string | undefined;
    let firstError: string | undefined;

    type RemainingEditItem = {
      origIdx: number;
      edit: { id: string; value: string | number | boolean };
      alreadyStarted: boolean;
    };

    let remainingEdits: RemainingEditItem[] = edits.map((edit, origIdx) => ({
      origIdx,
      edit,
      alreadyStarted: false,
    }));

    // [v6.3.0] P2: Single-Entity Direct RAM Batch Fast Path
    if (edits.length >= 2 && bridgeHasRamDirectBatch()) {
      const ramEligible: Array<{
        origIdx: number;
        edit: { id: string; value: string | number | boolean };
        meta: BridgeFieldMeta;
        trimmedValue: string;
        ramKey: string;
      }> = [];
      const nonRamEdits: RemainingEditItem[] = [];
      const usedRamKeys = new Set<string>();

      for (let origIdx = 0; origIdx < edits.length; origIdx += 1) {
        const edit = edits[origIdx];
        const liveId = resolveLiveBridgeFieldId(edit.id);
        const meta =
          fieldMetaByBridgeId.get(liveId) ?? fieldMetaByBridgeId.get(edit.id);
        const trimmedValue = String(edit.value).trim();
        if (
          meta &&
          meta.refKey?.startsWith("p_") &&
          meta.name &&
          /^[+-]?\d+$/.test(trimmedValue)
        ) {
          const ramKey = usedRamKeys.has(edit.id)
            ? `${origIdx}::${edit.id}`
            : edit.id;
          usedRamKeys.add(ramKey);
          ramEligible.push({ origIdx, edit, meta, trimmedValue, ramKey });
        } else {
          nonRamEdits.push({ origIdx, edit, alreadyStarted: false });
        }
      }

      if (ramEligible.length >= 2) {
        for (const item of ramEligible) {
          progress?.onItemStart?.(item.edit.id, item.origIdx, edits.length);
        }

        const ramPayload: RamDirectBatchEdit[] = ramEligible.map((item) => ({
          key: item.ramKey,
          refKey: item.meta.refKey,
          uid: inferPersonUidFromRefKey(item.meta.refKey, item.meta.uid),
          sectionGroup: normalizeRamSectionGroupForMeta(item.meta),
          path: item.meta.path,
          name: item.meta.name,
          value: item.trimmedValue,
          mode: "set",
        }));

        let ramByKey = new Map<string, RamDirectBatchItemResult>();
        try {
          const ramRes = await bridgeApi.ramDirectBatch(ramPayload);
          if (Array.isArray(ramRes.results)) {
            for (const r of ramRes.results) {
              if (r && typeof r.key === "string" && r.key !== "") {
                ramByKey.set(r.key, r);
              }
            }
          }
        } catch {
          ramByKey = new Map();
        }

        const fallbackFromRam: RemainingEditItem[] = [];
        for (const item of ramEligible) {
          const r = ramByKey.get(item.ramKey);
          if (r && r.ok && (r.written || r.skipped)) {
            const finalized: BatchSetFieldResultItem = {
              id: item.edit.id,
              ok: true,
              code: r.code,
              value: normalizeReadbackValue(r.value ?? item.trimmedValue),
              displayValue:
                r.displayValue !== undefined
                  ? String(r.displayValue)
                  : item.trimmedValue,
            };
            orderedResults[item.origIdx] = finalized;
            totalApplied += 1;
            if (!firstCode && finalized.code) firstCode = finalized.code;
            writtenRefKeysSinceLoad.add(item.meta.refKey);
            progress?.onItemResult?.(finalized, item.origIdx, edits.length);
          } else if (
            r &&
            !r.ok &&
            (r.code === "write_rejected" || !r.fallbackNeeded)
          ) {
            // Hard rejection (e.g. write_rejected) — finalize immediately, do NOT fallback
            const finalized: BatchSetFieldResultItem = {
              id: item.edit.id,
              ok: false,
              code: r.code,
              value: normalizeReadbackValue(r.value),
              displayValue:
                r.displayValue !== undefined ? String(r.displayValue) : undefined,
              error: r.error,
            };
            orderedResults[item.origIdx] = finalized;
            if (!firstCode && finalized.code) firstCode = finalized.code;
            if (!firstError && finalized.error) firstError = finalized.error;
            progress?.onItemResult?.(finalized, item.origIdx, edits.length);
          } else {
            fallbackFromRam.push({
              origIdx: item.origIdx,
              edit: item.edit,
              alreadyStarted: true,
            });
          }
        }

        remainingEdits = [...fallbackFromRam, ...nonRamEdits].sort(
          (a, b) => a.origIdx - b.origIdx
        );
      }
    }

    if (remainingEdits.length > 0) {
      // [v6.0.5] Sequential per-field path:
      // - Always used when caller wants real-time per-item progress callbacks (streams 1-by-1 with ~1ms localhost overhead)
      // - Also used on legacy Bridge (< v6.0.5) so setField() auto-refreshes handles between writes
      if (!bridgeHasMultiWriteRefresh() || wantsPerItemProgress) {
        for (const entry of remainingEdits) {
          const { origIdx, edit, alreadyStarted } = entry;
          if (!alreadyStarted) {
            progress?.onItemStart?.(edit.id, origIdx, edits.length);
          }

          let itemResult: BatchSetFieldResultItem;
          try {
            const single = await bridgeApi.setField(edit.id, edit.value);
            const itemOk = Boolean(single.ok);
            if (itemOk) totalApplied += 1;
            itemResult = {
              id: edit.id,
              ok: itemOk,
              code: single.code,
              value: normalizeReadbackValue(single.value),
              displayValue:
                single.displayValue !== undefined
                  ? String(single.displayValue)
                  : undefined,
              error: single.error ?? undefined,
            };
          } catch (err) {
            itemResult = {
              id: edit.id,
              ok: false,
              value: "",
              displayValue: "",
              error: err instanceof Error ? err.message : String(err),
            };
          }

          if (!firstCode && itemResult.code) firstCode = itemResult.code;
          if (!firstError && !itemResult.ok && itemResult.error) {
            firstError = itemResult.error;
          }
          orderedResults[origIdx] = itemResult;
          progress?.onItemResult?.(itemResult, origIdx, edits.length);

          // Stop early on session_evicted so caller can reload & auto-retry remaining fields immediately
          if (!itemResult.ok && itemResult.code === "session_evicted") {
            break;
          }
        }
      } else {
        // Bridge v6.0.5+ background bulk path (no per-item progress listener):
        // On Bridge v6.1.0+ Hybrid RAM Turbo, send up to 50 fields per wave (<5ms total);
        // on Native-only Bridge v6.0.5+, chunk into waves of 5 to stay well below HTTP timeout limits.
        const waves = chunkBatchEdits(remainingEdits, resolveBatchWaveSize());

        for (const wave of waves) {
          const origEntriesByLiveId = new Map<string, RemainingEditItem[]>();
          const payloadEdits = wave.map((entry) => {
            const liveId = resolveLiveBridgeFieldId(entry.edit.id);
            const bucket = origEntriesByLiveId.get(liveId);
            if (bucket) {
              bucket.push(entry);
            } else {
              origEntriesByLiveId.set(liveId, [entry]);
            }
            return { id: liveId, value: String(entry.edit.value) };
          });

          const res = await fetchJson<{
            ok?: boolean;
            code?: string;
            errorCode?: string;
            applied?: number;
            total?: number;
            results?: Array<BatchSetFieldResultItem & { errorCode?: string }>;
            error?: string;
          }>("/api/fields/batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(withExpectedSaveGuid({ edits: payloadEdits })),
          });

          const topCode =
            (typeof res.code === "string" && res.code.trim()
              ? res.code.trim()
              : undefined) ??
            (typeof res.errorCode === "string" && res.errorCode.trim()
              ? res.errorCode.trim()
              : undefined);
          const topError =
            typeof res.error === "string" && res.error.trim()
              ? res.error.trim()
              : undefined;

          if (topError && !Array.isArray(res.results) && !topCode) {
            throw new Error(topError);
          }
          if (!firstCode && topCode) firstCode = topCode;
          if (!firstError && topError) firstError = topError;

          const rawWaveResults = Array.isArray(res.results) ? res.results : [];
          let waveAppliedCount = 0;

          if (rawWaveResults.length > 0) {
            for (let wi = 0; wi < rawWaveResults.length; wi += 1) {
              const r = rawWaveResults[wi];
              const itemOk = Boolean(r.ok);
              if (itemOk) waveAppliedCount += 1;
              const itemCode =
                (typeof r.code === "string" && r.code.trim()
                  ? r.code.trim()
                  : undefined) ??
                (typeof r.errorCode === "string" && r.errorCode.trim()
                  ? r.errorCode.trim()
                  : undefined);
              const itemError =
                typeof r.error === "string" && r.error.trim()
                  ? r.error.trim()
                  : undefined;
              if (!firstCode && itemCode) firstCode = itemCode;
              if (!firstError && !itemOk && itemError) firstError = itemError;

              const bucket = origEntriesByLiveId.get(r.id);
              const matchedEntry =
                bucket && bucket.length > 0 ? bucket.shift() : wave[wi];
              const normalized: BatchSetFieldResultItem = {
                ...r,
                ok: itemOk,
                id: matchedEntry ? matchedEntry.edit.id : r.id,
                code: itemCode,
                error: itemError,
                value: normalizeReadbackValue(r.value),
                displayValue:
                  r.displayValue !== undefined
                    ? String(r.displayValue)
                    : undefined,
              };
              if (matchedEntry) {
                orderedResults[matchedEntry.origIdx] = normalized;
              }
            }
          } else if (!res.ok) {
            for (const entry of wave) {
              orderedResults[entry.origIdx] = {
                id: entry.edit.id,
                ok: false,
                code: topCode,
                value: "",
                displayValue: "",
                error: topError,
              };
            }
          }

          totalApplied += res.applied ?? waveAppliedCount;
        }
      }
    }

    const finalResults: BatchSetFieldResultItem[] = [];
    for (let i = 0; i < orderedResults.length; i += 1) {
      const item = orderedResults[i];
      if (item) finalResults.push(item);
    }

    return {
      ok: totalApplied > 0,
      code: firstCode,
      applied: totalApplied,
      total: edits.length,
      results: finalResults,
      error: firstError,
    };
  },

  ramDirectBatch: async (
    edits: RamDirectBatchEdit[]
  ): Promise<RamDirectBatchResponse> => {
    if (!Array.isArray(edits) || edits.length === 0) {
      return {
        ok: true,
        applied: 0,
        skipped: 0,
        fallbackNeeded: 0,
        total: 0,
        elapsedMs: 0,
        results: [],
      };
    }

    const hasMutatingEdit = edits.some((e) => (e.mode ?? "set") !== "read");
    if (clientReadOnlyMode && hasMutatingEdit) {
      return {
        ok: false,
        applied: 0,
        skipped: 0,
        fallbackNeeded: 0,
        total: edits.length,
        elapsedMs: 0,
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
        results: edits.map((e) => ({
          key: e.key,
          ok: false,
          written: false,
          skipped: false,
          fallbackNeeded: false,
          code: "read_only_mode",
          error: READ_ONLY_BLOCK_ERROR,
        })),
      };
    }

    const waves = chunkBatchEdits(edits, RAM_DIRECT_BATCH_CHUNK_SIZE);
    const allResults: RamDirectBatchItemResult[] = [];
    let totalApplied = 0;
    let totalSkipped = 0;
    let totalFallbackNeeded = 0;
    let totalElapsedMs = 0;
    let firstCode: string | undefined;
    let firstError: string | undefined;
    let anyWaveOk = false;

    const markRemainingFallback = (
      startWaveIdx: number,
      reasonError: string,
      reasonCode = "fallback_needed"
    ): RamDirectBatchResponse => {
      for (let wi = startWaveIdx; wi < waves.length; wi += 1) {
        for (const e of waves[wi]) {
          totalFallbackNeeded += 1;
          allResults.push({
            key: e.key,
            ok: false,
            written: false,
            skipped: false,
            fallbackNeeded: true,
            code: reasonCode,
            error: reasonError,
          });
        }
      }
      return {
        ok: anyWaveOk && totalApplied + totalSkipped > 0,
        applied: totalApplied,
        skipped: totalSkipped,
        fallbackNeeded: totalFallbackNeeded,
        total: edits.length,
        elapsedMs: totalElapsedMs,
        results: allResults,
        code: firstCode ?? reasonCode,
        error: firstError ?? reasonError,
      };
    };

    for (let wi = 0; wi < waves.length; wi += 1) {
      const wave = waves[wi];
      const payloadEdits = wave.map((e) => ({
        key: e.key,
        refKey: e.refKey ?? "",
        uid: Number.isFinite(e.uid) ? Math.trunc(e.uid) : 0,
        sectionGroup: e.sectionGroup ?? "",
        path: e.path ?? "",
        name: e.name ?? "",
        value: String(e.value ?? ""),
        mode: e.mode ?? "set",
        expectedPrev: e.expectedPrev ?? "",
      }));

      let rawRes: Partial<RamDirectBatchResponse> & { errorCode?: string };
      try {
        rawRes = await fetchJson<
          Partial<RamDirectBatchResponse> & { errorCode?: string }
        >("/api/ram/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            hasMutatingEdit
              ? withExpectedSaveGuid({ edits: payloadEdits })
              : { edits: payloadEdits }
          ),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/http\s*404|unknown endpoint|not found/i.test(msg)) {
          return markRemainingFallback(wi, msg, "unknown_endpoint");
        }
        throw err;
      }

      const topError =
        typeof rawRes?.error === "string" && rawRes.error.trim()
          ? rawRes.error.trim()
          : undefined;
      const topCode =
        (typeof rawRes?.code === "string" && rawRes.code.trim()
          ? rawRes.code.trim()
          : undefined) ??
        (typeof rawRes?.errorCode === "string" && rawRes.errorCode.trim()
          ? rawRes.errorCode.trim()
          : undefined);

      if (
        !rawRes ||
        (topError && /unknown endpoint/i.test(topError)) ||
        (!rawRes.ok &&
          !Array.isArray(rawRes.results) &&
          /unknown endpoint|not supported|ram.*not ready/i.test(topError ?? ""))
      ) {
        return markRemainingFallback(
          wi,
          topError || "Unknown endpoint",
          topCode || "unknown_endpoint"
        );
      }

      if (!firstCode && topCode) firstCode = topCode;
      if (!firstError && topError) firstError = topError;
      if (typeof rawRes.elapsedMs === "number" && Number.isFinite(rawRes.elapsedMs)) {
        totalElapsedMs += Math.max(0, rawRes.elapsedMs);
      }

      const rawItems = Array.isArray(rawRes.results) ? rawRes.results : [];
      const seenKeys = new Set<string>();
      const waveResults: RamDirectBatchItemResult[] = [];

      for (const item of rawItems) {
        if (!item || typeof item.key !== "string" || !item.key) continue;
        seenKeys.add(item.key);
        const itemOk = Boolean(item.ok);
        const itemWritten = Boolean(item.written);
        const itemSkipped = Boolean(item.skipped);
        const itemFallback = Boolean(item.fallbackNeeded);
        const itemCode =
          typeof item.code === "string" && item.code.trim()
            ? item.code.trim()
            : undefined;
        const itemError =
          typeof item.error === "string" && item.error.trim()
            ? item.error.trim()
            : undefined;

        if (!firstCode && itemCode) firstCode = itemCode;
        if (!firstError && !itemOk && itemError) firstError = itemError;

        if (itemOk && itemWritten) {
          totalApplied += 1;
        } else if (itemOk && itemSkipped) {
          totalSkipped += 1;
        } else if (itemFallback) {
          totalFallbackNeeded += 1;
        }

        waveResults.push({
          key: item.key,
          ok: itemOk,
          written: itemWritten,
          skipped: itemSkipped,
          fallbackNeeded: itemFallback,
          previousValue:
            item.previousValue !== undefined
              ? normalizeReadbackValue(item.previousValue)
              : undefined,
          value:
            item.value !== undefined
              ? normalizeReadbackValue(item.value)
              : undefined,
          displayValue:
            item.displayValue !== undefined
              ? String(item.displayValue)
              : undefined,
          engine: typeof item.engine === "string" ? item.engine : undefined,
          code: itemCode,
          error: itemError,
        });
      }

      // Guarantee every requested edit has a deterministic outcome
      for (const e of wave) {
        if (seenKeys.has(e.key)) continue;
        totalFallbackNeeded += 1;
        waveResults.push({
          key: e.key,
          ok: false,
          written: false,
          skipped: false,
          fallbackNeeded: true,
          code: topCode || "fallback_needed",
          error: topError || "missing_result",
        });
      }

      if (rawRes.ok !== false) {
        anyWaveOk = true;
      }
      allResults.push(...waveResults);
    }

    return {
      ok: anyWaveOk || totalApplied > 0 || totalSkipped > 0,
      applied: totalApplied,
      skipped: totalSkipped,
      fallbackNeeded: totalFallbackNeeded,
      total: edits.length,
      elapsedMs: totalElapsedMs,
      results: allResults,
      code: firstCode,
      error: firstError,
    };
  },

  runAction: async (
    action: string,
    target: string,
    refKey?: string,
    payload?: string | number | boolean | Record<string, unknown>,
    options?: { canonical?: boolean; choiceIndex?: number }
  ): Promise<ActionResponse> => {
    if (clientReadOnlyMode) {
      return {
        ok: false,
        action,
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
      };
    }
    const body: Record<string, unknown> = {
      action,
      target,
      refKey: refKey ?? "",
    };
    if (payload !== undefined) {
      if (typeof payload === "object" && payload !== null) {
        body.payload = JSON.stringify(payload);
      } else {
        body.payload = String(payload);
        body.value = String(payload);
      }
    }
    // [v6.0.7] Every FM27 ActionID requires canonical GameReference.Action -> EventFmxDoAction execution
    // (0/235 ActionID values overlap with InteropEventIDs). Default to canonical: true unless explicitly disabled.
    body.canonical =
      options?.canonical !== undefined ? Boolean(options.canonical) : true;
    if (
      options?.choiceIndex !== undefined &&
      Number.isFinite(options.choiceIndex)
    ) {
      body.choiceIndex = Math.trunc(options.choiceIndex);
    }
    return fetchJson<ActionResponse>("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(body)),
    });
  },

  inspectAction: async (
    action: string,
    target: string,
    refKey?: string
  ): Promise<ActionInspectResponse> => {
    const body: Record<string, unknown> = {
      action,
      target,
      refKey: refKey ?? "",
      canonical: true,
      inspect: true,
    };
    return fetchJson<ActionInspectResponse>("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(body)),
    });
  },

  runEvent: async (
    event: string,
    target: string,
    refKey?: string,
    payload?: string,
    payloadType?: "string" | "int" | "bool"
  ): Promise<ActionResponse> => {
    if (clientReadOnlyMode) {
      return {
        ok: false,
        event,
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
      };
    }
    return fetchJson<ActionResponse>("/api/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          event,
          target,
          refKey: refKey ?? "",
          ...(payload !== undefined ? { payload } : {}),
          ...(payloadType !== undefined ? { payloadType } : {}),
        })
      ),
    });
  },

  movePerson: async (req: MovePersonRequest): Promise<MovePersonResponse> => {
    if (clientReadOnlyMode) {
      return {
        ok: false,
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
      };
    }
    return fetchJson<MovePersonResponse>("/api/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(req)),
    });
  },

  // ---- v4.0 Live Tables, DBRecordPicker, Swap, Stats, Youth Intake, Shortlists ----

  getTable: async (id: string): Promise<EditorTableDetail> => {
    const qs = new URLSearchParams({ id });
    const raw = await fetchJson<RawEditorTableDetail>(
      `/api/table?${qs.toString()}`
    );
    const rows: EditorTableRow[] = Array.isArray(raw.rows)
      ? raw.rows.map((row, idx) => ({
          rowId: row.rowId ?? String(idx),
          index: typeof row.index === "number" ? row.index : idx,
          rowName: row.rowName ?? "",
          rowString: row.rowString ?? "",
          ...(row.rowRecordRefKey !== undefined
            ? { rowRecordRefKey: row.rowRecordRefKey }
            : {}),
          ...(row.rowRecordTableType !== undefined
            ? { rowRecordTableType: row.rowRecordTableType }
            : {}),
          isReadOnly: Boolean(row.isReadOnly),
          cells: Array.isArray(row.cells)
            ? row.cells.map((cell) => enrichField(cell))
            : [],
        }))
      : [];
    return {
      ok: raw.ok ?? !raw.error,
      id: raw.id ?? id,
      code: raw.code,
      name: raw.name ?? "",
      path: raw.path ?? "",
      dbTableType: typeof raw.dbTableType === "number" ? raw.dbTableType : -1,
      allowSort: Boolean(raw.allowSort),
      isReadOnly: Boolean(raw.isReadOnly),
      columns: Array.isArray(raw.columns) ? raw.columns : [],
      rows,
      error: raw.error,
    };
  },

  mutateTableRow: async (
    req: TableRowMutationRequest
  ): Promise<TableRowMutationResult> => {
    if (clientReadOnlyMode) {
      return {
        ok: false,
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
      };
    }
    return fetchJson<TableRowMutationResult>("/api/table/row", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(req)),
    });
  },

  searchDbRecords: async (
    tableType: number,
    query: string,
    limit?: number,
    shouldAbort?: () => boolean,
    contextMode?: "move_club" | "comp_team" | string
  ): Promise<DbSearchResponse> => {
    if (shouldAbort?.()) {
      throw new EntityLoadAbortedError();
    }
    const qs = new URLSearchParams({
      tableType: String(tableType),
      q: query ?? "",
    });
    if (limit !== undefined && Number.isFinite(limit)) {
      qs.set("limit", String(limit));
    }
    if (contextMode && contextMode.trim()) {
      qs.set("contextMode", contextMode.trim());
    }
    const url = `/api/db-search?${qs.toString()}`;
    let res = await fetchJson<DbSearchResponse>(url);
    for (const delayMs of SEARCH_RETRY_DELAYS_MS) {
      if (shouldAbort?.()) {
        throw new EntityLoadAbortedError();
      }
      const ok = res.ok ?? !res.error;
      if (ok || !isTransientSearchUnavailableError(res.error)) {
        break;
      }
      const stillAlive = await waitCooldownCancellable(delayMs, shouldAbort);
      if (!stillAlive) {
        throw new EntityLoadAbortedError();
      }
      res = await fetchJson<DbSearchResponse>(url);
    }
    if (shouldAbort?.()) {
      throw new EntityLoadAbortedError();
    }
    const results = Array.isArray(res.results) ? res.results : [];
    return {
      ...res,
      ok: res.ok ?? !res.error,
      tableType: typeof res.tableType === "number" ? res.tableType : tableType,
      query: res.query ?? query,
      count: res.count ?? results.length,
      results,
    };
  },

  setDbRecordField: async (
    id: string,
    params: {
      recordRefKey?: string;
      clear?: boolean;
      dbTableType?: number;
      dbIndex?: number;
    }
  ): Promise<SetFieldResponse> => {
    if (clientReadOnlyMode) {
      return {
        ok: false,
        id,
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
      };
    }
    const liveId = resolveLiveBridgeFieldId(id);
    const res = await fetchJson<SetFieldResponse>("/api/field/set-record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          id: liveId,
          ...(params.recordRefKey !== undefined
            ? { recordRefKey: params.recordRefKey }
            : {}),
          ...(params.clear !== undefined ? { clear: Boolean(params.clear) } : {}),
          ...(params.dbTableType !== undefined && Number.isFinite(params.dbTableType)
            ? { dbTableType: params.dbTableType }
            : {}),
          ...(params.dbIndex !== undefined && Number.isFinite(params.dbIndex)
            ? { dbIndex: params.dbIndex }
            : {}),
        })
      ),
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

  swapPlayers: async (
    req: SwapPlayersRequest
  ): Promise<SwapPlayersResponse> => {
    if (clientReadOnlyMode) {
      return {
        ok: false,
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
      };
    }
    return fetchJson<SwapPlayersResponse>("/api/swap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(req)),
    });
  },

  getPersonStats: async (refKey: string): Promise<PersonSeasonStats> => {
    const qs = new URLSearchParams({ refKey });
    const res = await fetchJson<Partial<PersonSeasonStats>>(
      `/api/person/stats?${qs.toString()}`
    );
    return {
      ok: res.ok ?? !res.error,
      uid: typeof res.uid === "number" ? res.uid : 0,
      name: res.name ?? "",
      isGoalkeeper: Boolean(res.isGoalkeeper),
      season: {
        apps: 0,
        starts: 0,
        subs: 0,
        minutes: 0,
        goals: 0,
        assists: 0,
        avgRating: 0,
        xg: 0,
        xa: 0,
        goalsPer90: 0,
        assistsPer90: 0,
        potm: 0,
        yellowCards: 0,
        redCards: 0,
        passPct: 0,
        shotOnTargetPct: 0,
        tacklePct: 0,
        headerPct: 0,
        keyPasses: 0,
        chancesCreated: 0,
        dribbles: 0,
        interceptions: 0,
        clearances: 0,
        cleanSheets: 0,
        conceded: 0,
        totalSaves: 0,
        savePct: 0,
        xgPrevented: 0,
        penaltiesScored: 0,
        penaltiesSaved: 0,
        ...(res.season ?? {}),
      },
      lastFive: {
        rating: 0,
        goals: 0,
        assists: 0,
        cleanSheets: 0,
        ...(res.lastFive ?? {}),
      },
      career: {
        apps: 0,
        goals: 0,
        intlCaps: 0,
        intlGoals: 0,
        seasonIntlApps: 0,
        seasonIntlGoals: 0,
        ...(res.career ?? {}),
      },
      error: res.error,
    };
  },

  getYouthIntake: async (refKey?: string): Promise<YouthIntakeInfo> => {
    const qs = new URLSearchParams();
    if (refKey && refKey.trim()) {
      qs.set("refKey", refKey.trim());
    }
    const path = qs.toString()
      ? `/api/youth-intake?${qs.toString()}`
      : "/api/youth-intake";
    const res = await fetchJson<Partial<YouthIntakeInfo>>(path);
    return {
      ok: res.ok ?? !res.error,
      clubName: res.clubName ?? "",
      daysUntilIntake:
        typeof res.daysUntilIntake === "number" ? res.daysUntilIntake : -1,
      intakeDate: res.intakeDate ?? "",
      feedback: res.feedback ?? "",
      level: typeof res.level === "number" ? res.level : 0,
      rating: typeof res.rating === "number" ? res.rating : 0,
      setupCategory: res.setupCategory ?? "",
      candidatesCount:
        typeof res.candidatesCount === "number" ? res.candidatesCount : 0,
      grade: res.grade ?? "",
      status: res.status ?? "",
      previewTitle: res.previewTitle ?? "",
      previewDescription: res.previewDescription ?? "",
      error: res.error,
    };
  },

  getShortlists: async (
    kind?: "player" | "staff",
    index?: number
  ): Promise<ShortlistResponse> => {
    const qs = new URLSearchParams();
    if (kind) qs.set("kind", kind);
    if (index !== undefined && Number.isFinite(index)) {
      qs.set("index", String(index));
    }
    const path = qs.toString()
      ? `/api/shortlists?${qs.toString()}`
      : "/api/shortlists";
    const res = await fetchJson<Partial<ShortlistResponse>>(path);
    const resKind: "player" | "staff" = res.kind ?? kind ?? "player";
    const shortlists = Array.isArray(res.shortlists) ? res.shortlists : [];
    const rawItems = Array.isArray(res.items) ? res.items : [];
    const items: ScanItem[] = rawItems.map((it) => {
      const normalizedKind: ScanItem["kind"] =
        it.kind ||
        (it.isPlayer
          ? "player"
          : resKind === "staff" || it.isNonPlayer
          ? "staff"
          : "player");
      return {
        ...it,
        kind: normalizedKind,
        index:
          typeof it.index === "number" && Number.isFinite(it.index)
            ? it.index
            : -1,
      };
    });
    return {
      ok: res.ok ?? !res.error,
      kind: resKind,
      shortlists,
      selectedIndex:
        typeof res.selectedIndex === "number" ? res.selectedIndex : index ?? 0,
      count: res.count ?? items.length,
      items,
      error: res.error,
    };
  },

  // ---- v5.0 Club Audit, Similar Player Finder, Opposition Scout ----

  getClubAudit: async (): Promise<ClubAuditResponse> => {
    const res = await fetchJson<Partial<ClubAuditResponse>>("/api/club/audit");
    const players: ClubAuditPlayer[] = Array.isArray(res.players)
      ? res.players
      : [];
    return {
      ok: res.ok ?? !res.error,
      clubName: res.clubName ?? "",
      gameDate: res.gameDate ?? "",
      count: typeof res.count === "number" ? res.count : players.length,
      players,
      error: res.error,
    };
  },

  findSimilarPlayers: async (
    refKey: string,
    opts?: {
      maxAge?: number;
      minPa?: number;
      freeAgent?: boolean;
      contractMonths?: number;
      limit?: number;
      scanLimit?: number;
      gender?: "same" | "all" | "male" | "female";
    }
  ): Promise<SimilarPlayersResponse> => {
    const qs = new URLSearchParams({ refKey });
    if (opts?.maxAge !== undefined && Number.isFinite(opts.maxAge)) {
      qs.set("maxAge", String(opts.maxAge));
    }
    if (opts?.minPa !== undefined && Number.isFinite(opts.minPa)) {
      qs.set("minPa", String(opts.minPa));
    }
    if (opts?.freeAgent) {
      qs.set("freeAgent", "true");
    }
    if (
      opts?.contractMonths !== undefined &&
      Number.isFinite(opts.contractMonths)
    ) {
      qs.set("contractMonths", String(opts.contractMonths));
    }
    if (opts?.gender) {
      qs.set("gender", opts.gender);
    }
    if (opts?.limit !== undefined && Number.isFinite(opts.limit)) {
      qs.set("limit", String(opts.limit));
    }
    if (opts?.scanLimit !== undefined && Number.isFinite(opts.scanLimit)) {
      qs.set("scanLimit", String(opts.scanLimit));
    }
    const res = await fetchJson<Partial<SimilarPlayersResponse>>(
      `/api/similar?${qs.toString()}`
    );
    const matches: SimilarPlayerMatch[] = Array.isArray(res.matches)
      ? res.matches.map((m) => ({
          ...m,
          topMatchingAttrs: Array.isArray(m.topMatchingAttrs)
            ? m.topMatchingAttrs
            : [],
        }))
      : [];
    return {
      ok: res.ok ?? !res.error,
      ...(typeof res.ramTurbo === "boolean" ? { ramTurbo: res.ramTurbo } : {}),
      ...(typeof res.ramScanMs === "number" ? { ramScanMs: res.ramScanMs } : {}),
      ...(typeof res.elapsedMs === "number" ? { elapsedMs: res.elapsedMs } : {}),
      source: res.source ?? {
        refKey,
        uid: 0,
        name: "",
        age: 0,
        position: "",
        isGoalkeeper: false,
        ca: 0,
        pa: 0,
      },
      scanned: typeof res.scanned === "number" ? res.scanned : 0,
      eliteClubsScanned:
        typeof res.eliteClubsScanned === "number"
          ? res.eliteClubsScanned
          : undefined,
      bandsScanned:
        typeof res.bandsScanned === "number" ? res.bandsScanned : undefined,
      count: typeof res.count === "number" ? res.count : matches.length,
      matches,
      error: res.error,
    };
  },

  getOppositionScout: async (
    clubRefKey: string
  ): Promise<OppositionScoutResponse> => {
    const qs = new URLSearchParams({ clubRefKey });
    let res = await fetchJson<Partial<OppositionScoutResponse>>(
      `/api/opposition?${qs.toString()}`
    );
    let players: OppositionPlayer[] = Array.isArray(res.players)
      ? res.players
      : [];
    // Guard against transient FM27 MainTeam.Players binding cold-miss on first scout
    if ((res.ok ?? !res.error) && players.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 650));
      const retry = await fetchJson<Partial<OppositionScoutResponse>>(
        `/api/opposition?${qs.toString()}`
      );
      if (Array.isArray(retry.players) && retry.players.length > 0) {
        res = retry;
        players = retry.players;
      }
    }
    return {
      ok: res.ok ?? !res.error,
      club: res.club ?? {
        refKey: clubRefKey,
        uid: 0,
        name: "",
        reputation: 0,
        managerName: "",
        managerCa: 0,
      },
      count: typeof res.count === "number" ? res.count : players.length,
      players,
      ramTurbo: res.ramTurbo,
      error: res.error,
    };
  },

  // ---- v6.0 Intelligence & Analytics Endpoints (graceful null on Bridge < 6.0) ----

  getBargains: async (params: {
    mode?: BargainMode;
    maxAge?: number;
    minPa?: number;
    maxFee?: number;
    contractMonths?: number;
    limit?: number;
    gender?: "all" | "male" | "female";
  }): Promise<BargainsResponse | null> => {
    try {
      const qs = new URLSearchParams();
      if (params.mode) qs.set("mode", params.mode);
      if (params.maxAge !== undefined) qs.set("maxAge", String(params.maxAge));
      if (params.minPa !== undefined) qs.set("minPa", String(params.minPa));
      if (params.maxFee !== undefined && params.maxFee > 0)
        qs.set("maxFee", String(params.maxFee));
      if (params.contractMonths !== undefined)
        qs.set("contractMonths", String(params.contractMonths));
      if (params.limit !== undefined) qs.set("limit", String(params.limit));
      if (params.gender && params.gender !== "all")
        qs.set("gender", params.gender);
      const res = await fetchJson<Partial<BargainsResponse>>(
        `/api/bargains?${qs.toString()}`
      );
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        mode: (res.mode as BargainMode) || params.mode || "all",
        gameDate: res.gameDate ?? "",
        ...(typeof res.ramTurbo === "boolean" ? { ramTurbo: res.ramTurbo } : {}),
        ...(typeof res.ramScanMs === "number" ? { ramScanMs: res.ramScanMs } : {}),
        ...(typeof res.elapsedMs === "number" ? { elapsedMs: res.elapsedMs } : {}),
        scanned: typeof res.scanned === "number" ? res.scanned : 0,
        count: typeof res.count === "number" ? res.count : (res.items?.length ?? 0),
        items: Array.isArray(res.items) ? res.items : [],
        error: res.error,
      };
    } catch {
      return null;
    }
  },

  getTactics: async (
    clubRefKey?: string,
    team?: { scope: "club" | "nation"; index: number }
  ): Promise<(TacticsResponse & { ramTurbo?: boolean; elapsedMs?: number }) | null> => {
    try {
      const qs = new URLSearchParams();
      if (clubRefKey?.trim()) qs.set("clubRefKey", clubRefKey.trim());
      if (team && (team.scope === "nation" || team.index > 0)) {
        qs.set("scope", team.scope);
        qs.set("teamIndex", String(team.index));
      }
      const url = qs.toString() ? `/api/tactics?${qs.toString()}` : "/api/tactics";
      const res = await fetchJson<
        Partial<TacticsResponse> & { ramTurbo?: boolean; elapsedMs?: number }
      >(url);
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        clubName: res.clubName ?? "",
        tacticName: res.tacticName ?? "",
        formation: res.formation ?? "",
        tacticalStyle: res.tacticalStyle ?? "",
        mentality: res.mentality ?? "",
        familiarity: typeof res.familiarity === "number" ? res.familiarity : 0,
        cohesion: typeof res.cohesion === "number" ? res.cohesion : null,
        teamName: res.teamName ?? "",
        players: Array.isArray(res.players) ? res.players : [],
        ...(typeof res.ramTurbo === "boolean" ? { ramTurbo: res.ramTurbo } : {}),
        ...(typeof res.elapsedMs === "number" ? { elapsedMs: res.elapsedMs } : {}),
        error: res.error,
      };
    } catch {
      return null;
    }
  },

  /** Teams whose tactics can be edited (club Đội 1/U21/U18 + managed national teams). */
  getTacticsGrid: async (phase: "ip" | "oop"): Promise<TacticsGridResponse> => {
    const res = await fetchJson<Partial<TacticsGridResponse>>(
      `/api/tactics/grid?phase=${phase}`
    );
    return {
      ok: Boolean(res.ok),
      phase: res.phase,
      tacticName: res.tacticName,
      cells: Array.isArray(res.cells) ? res.cells : [],
      error: res.error,
      code: res.code,
    };
  },

  getPartnerships: async (): Promise<{ ok: boolean; items: PartnershipItem[]; error?: string }> => {
    const res = await fetchJson<{ ok?: boolean; items?: PartnershipItem[]; error?: string }>(
      "/api/partnerships"
    );
    return {
      ok: Boolean(res.ok),
      items: Array.isArray(res.items) ? res.items : [],
      error: res.error,
    };
  },

  /** Overwrites fields (index -> value) of an existing partnership. Values must be 0..32767. */
  setPartnership: async (
    uid1: number,
    uid2: number,
    values: Partial<Record<number, number>>,
    recordIndex?: number
  ): Promise<{ ok: boolean; item?: PartnershipItem; error?: string }> => {
    if (clientReadOnlyMode) {
      return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    }
    const body: Record<string, string> = { uid1: String(uid1), uid2: String(uid2) };
    if (typeof recordIndex === "number" && Number.isInteger(recordIndex) && recordIndex >= 0) {
      body.index = String(recordIndex);
    }
    for (const [k, v] of Object.entries(values)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        body[`f${k}`] = String(Math.max(0, Math.min(32767, Math.round(v))));
      }
    }
    const res = await fetchJson<{ ok?: boolean; item?: PartnershipItem; error?: string }>(
      "/api/partnerships/set",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(withExpectedSaveGuid(body)),
      }
    );
    return { ok: Boolean(res.ok), item: res.item, error: res.error };
  },

  getTacticsTeams: async (): Promise<TacticsTeamOption[]> => {
    try {
      const res = await fetchJson<{ ok?: boolean; teams?: TacticsTeamOption[]; error?: string }>(
        "/api/tactics/teams"
      );
      return Array.isArray(res.teams) ? res.teams : [];
    } catch {
      return [];
    }
  },

  getDataHub: async (clubRefKey?: string): Promise<DataHubResponse | null> => {
    try {
      const qs = new URLSearchParams();
      if (clubRefKey?.trim()) qs.set("clubRefKey", clubRefKey.trim());
      const url = qs.toString() ? `/api/datahub?${qs.toString()}` : "/api/datahub";
      const res = await fetchJson<Partial<DataHubResponse>>(url);
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        clubName: res.clubName ?? "",
        competitionName: res.competitionName ?? "",
        gameDate: res.gameDate ?? "",
        preSeason: Boolean(res.preSeason),
        dataSource: res.dataSource ?? "live_v6",
        xgTable: Array.isArray(res.xgTable) ? res.xgTable : [],
        playerAnalytics: Array.isArray(res.playerAnalytics)
          ? res.playerAnalytics
          : [],
        shotMap: Array.isArray(res.shotMap) ? res.shotMap : [],
        heatZones: Array.isArray(res.heatZones) ? res.heatZones : [],
        passNodes: Array.isArray(res.passNodes) ? res.passNodes : [],
        passLinks: Array.isArray(res.passLinks) ? res.passLinks : [],
        error: res.error,
      };
    } catch {
      return null;
    }
  },

  getLiveMatch: async (): Promise<LiveMatchResponse | null> => {
    try {
      const res = await fetchJson<Partial<LiveMatchResponse>>("/api/match/live");
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        inMatch: Boolean(res.inMatch),
        status: res.status ?? (res.inMatch ? "live" : "standby"),
        gameDate: res.gameDate ?? "",
        competition: res.competition,
        competitionName: res.competitionName,
        competitionUid: res.competitionUid,
        homeTeamUid: res.homeTeamUid,
        awayTeamUid: res.awayTeamUid,
        homeTeamName: res.homeTeamName,
        awayTeamName: res.awayTeamName,
        homeScore: res.homeScore,
        awayScore: res.awayScore,
        minute: res.minute,
        period: res.period,
        isHomeManaged: res.isHomeManaged,
        homeXg: res.homeXg,
        awayXg: res.awayXg,
        homeShots: res.homeShots,
        awayShots: res.awayShots,
        homeShotsOnTarget: res.homeShotsOnTarget,
        awayShotsOnTarget: res.awayShotsOnTarget,
        homePossession: res.homePossession,
        awayPossession: res.awayPossession,
        homeCorners: res.homeCorners,
        awayCorners: res.awayCorners,
        homeFouls: res.homeFouls,
        awayFouls: res.awayFouls,
        momentum: Array.isArray(res.momentum) ? res.momentum : [],
        players: Array.isArray(res.players) ? res.players : [],
        events: Array.isArray(res.events) ? res.events : [],
        nextMatch: res.nextMatch ?? null,
        error: res.error,
      };
    } catch {
      return null;
    }
  },

  getFinances: async (clubRefKey?: string): Promise<FinanceRadarResponse | null> => {
    try {
      const qs = new URLSearchParams();
      if (clubRefKey?.trim()) qs.set("clubRefKey", clubRefKey.trim());
      const url = qs.toString() ? `/api/finances?${qs.toString()}` : "/api/finances";
      const res = await fetchJson<Partial<FinanceRadarResponse>>(url);
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        clubName: res.clubName ?? "",
        gameDate: res.gameDate ?? "",
        summary: res.summary ?? {
          balance: 0,
          transferBudget: 0,
          wageBudget: 0,
          weeklyWageBill: 0,
          annualWageBill: 0,
          wageBudgetRemaining: 0,
          transferRevenuePct: 0,
          netDebt: 0,
          ffpStatus: "",
          ffpMargin: 0,
          projectedBalance: 0,
        },
        sponsors: Array.isArray(res.sponsors) ? res.sponsors : [],
        clauses: Array.isArray(res.clauses) ? res.clauses : [],
        debts: Array.isArray(res.debts) ? res.debts : [],
        wageRoster: Array.isArray(res.wageRoster) ? res.wageRoster : [],
        error: res.error,
      };
    } catch {
      return null;
    }
  },

  getDynamics: async (
    clubRefKey?: string
  ): Promise<(DynamicsResponse & { ramTurbo?: boolean; elapsedMs?: number }) | null> => {
    try {
      const qs = new URLSearchParams();
      if (clubRefKey?.trim()) qs.set("clubRefKey", clubRefKey.trim());
      const url = qs.toString() ? `/api/dynamics?${qs.toString()}` : "/api/dynamics";
      const res = await fetchJson<
        Partial<DynamicsResponse> & { ramTurbo?: boolean; elapsedMs?: number }
      >(url);
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        clubName: res.clubName ?? "",
        gameDate: res.gameDate ?? "",
        metrics: res.metrics ?? {
          atmosphere: 0,
          cohesion: 0,
          managerSupport: 0,
          boardConfidence: 0,
          supporterConfidence: 0,
        },
        promises: Array.isArray(res.promises) ? res.promises : [],
        socialGroups: Array.isArray(res.socialGroups) ? res.socialGroups : [],
        mentoringGroups: Array.isArray(res.mentoringGroups)
          ? res.mentoringGroups
          : [],
        boardObjectives: Array.isArray(res.boardObjectives)
          ? res.boardObjectives
          : [],
        players: Array.isArray(res.players) ? res.players : [],
        ...(typeof res.ramTurbo === "boolean" ? { ramTurbo: res.ramTurbo } : {}),
        ...(typeof res.elapsedMs === "number" ? { elapsedMs: res.elapsedMs } : {}),
        error: res.error,
      };
    } catch {
      return null;
    }
  },

  getFixtures: async (
    clubRefKey?: string,
    limit = 15
  ): Promise<FixturesResponse | null> => {
    try {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (clubRefKey?.trim()) qs.set("clubRefKey", clubRefKey.trim());
      const res = await fetchJson<Partial<FixturesResponse>>(
        `/api/fixtures?${qs.toString()}`
      );
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        clubName: res.clubName ?? "",
        gameDate: res.gameDate ?? "",
        count: typeof res.count === "number" ? res.count : (res.fixtures?.length ?? 0),
        fixtures: Array.isArray(res.fixtures) ? res.fixtures : [],
        squadReadiness: Array.isArray(res.squadReadiness)
          ? res.squadReadiness
          : [],
        error: res.error,
      };
    } catch {
      return null;
    }
  },

  getImageStatus: async (): Promise<ImageStatusResponse | null> => {
    try {
      const res = await fetchJson<Partial<ImageStatusResponse> & { error?: string }>(
        "/api/image/status"
      );
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok),
        graphicsPackDetected: Boolean(res.graphicsPackDetected),
        graphicsRoot: res.graphicsRoot ?? "",
        indexedFaces: typeof res.indexedFaces === "number" ? res.indexedFaces : 0,
        indexedLogos: typeof res.indexedLogos === "number" ? res.indexedLogos : 0,
        indexedKits: typeof res.indexedKits === "number" ? res.indexedKits : 0,
        cachedImages: typeof res.cachedImages === "number" ? res.cachedImages : 0,
      };
    } catch {
      return null;
    }
  },

  // ---- v6.3.0 Request Cancellation & Diagnostics Endpoints ----

  cancelRequest: async (reqId: string): Promise<void> => {
    const trimmed = (reqId ?? "").trim();
    if (!trimmed) return;
    try {
      await fetchJson<{ ok?: boolean }>(
        `/api/cancel?id=${encodeURIComponent(trimmed)}`,
        { method: "POST" }
      );
    } catch {
      // Best-effort cancellation; swallow errors silently so legacy bridges never break
    }
  },

  getRamDiagnostics: async (): Promise<RamDiagnosticsResponse | null> => {
    try {
      const res = await fetchJson<Partial<RamDiagnosticsResponse>>(
        "/api/ram/diag"
      );
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok),
        ready: Boolean(res.ready),
        moduleBase: res.moduleBase ?? "",
        resolutionMs:
          typeof res.resolutionMs === "number" ? res.resolutionMs : 0,
        databaseRva: res.databaseRva ?? "",
        personTableOffset:
          typeof res.personTableOffset === "number"
            ? res.personTableOffset
            : 0,
        personTableVecOffset:
          typeof res.personTableVecOffset === "number"
            ? res.personTableVecOffset
            : 0,
        peopleCount: typeof res.peopleCount === "number" ? res.peopleCount : 0,
        writes: typeof res.writes === "number" ? res.writes : 0,
        fallbacks: typeof res.fallbacks === "number" ? res.fallbacks : 0,
        error: res.error ?? "",
        lastFallback: res.lastFallback ?? "",
        ...(typeof res.circuitOpen === "boolean"
          ? { circuitOpen: res.circuitOpen }
          : {}),
        ...(typeof res.circuitReason === "string"
          ? { circuitReason: res.circuitReason }
          : {}),
        ...(typeof res.quarantineCount === "number"
          ? { quarantineCount: res.quarantineCount }
          : {}),
        ...(Array.isArray(res.quarantinedFields)
          ? { quarantinedFields: res.quarantinedFields }
          : {}),
        ...(typeof res.ramWritesDisabled === "boolean"
          ? { ramWritesDisabled: res.ramWritesDisabled }
          : {}),
        ...(res.sessionAudit ? { sessionAudit: res.sessionAudit } : {}),
      };
    } catch {
      return null;
    }
  },

  resetRamCircuit: async (): Promise<{ ok: boolean; error?: string } | null> => {
    try {
      const res = await fetchJson<{ ok?: boolean; error?: string }>(
        "/api/ram/reset",
        { method: "POST" }
      );
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        ...(res.error ? { error: res.error } : {}),
      };
    } catch {
      return null;
    }
  },

  getBridgeLogs: async (tail = 50): Promise<BridgeLogResponse | null> => {
    try {
      const safeTail = Number.isFinite(tail)
        ? Math.max(1, Math.min(2000, Math.trunc(tail)))
        : 50;
      const res = await fetchJson<Partial<BridgeLogResponse>>(
        `/api/logs?tail=${safeTail}`
      );
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      const lines = Array.isArray(res.lines) ? res.lines.map(String) : [];
      return {
        ok: Boolean(res.ok ?? !res.error),
        count: typeof res.count === "number" ? res.count : lines.length,
        lines,
        ...(typeof res.logPath === "string" ? { logPath: res.logPath } : {}),
        ...(res.error ? { error: res.error } : {}),
      };
    } catch {
      return null;
    }
  },

  // ---- v6.3.1 Fortress Safety Controls (graceful null on legacy Bridge) ----

  getSafetySettings: async (): Promise<SafetySettingsResponse | null> => {
    try {
      const res = await fetchJson<Partial<SafetySettingsResponse>>("/api/safety");
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        readOnlyMode: Boolean(res.readOnlyMode),
        ramWritesDisabled: Boolean(res.ramWritesDisabled),
        ...(res.error ? { error: res.error } : {}),
      };
    } catch {
      return null;
    }
  },

  setSafetySettings: async (opts: {
    readOnlyMode?: boolean;
    ramWritesDisabled?: boolean;
  }): Promise<SafetySettingsResponse | null> => {
    if (opts.readOnlyMode !== undefined) {
      clientReadOnlyMode = Boolean(opts.readOnlyMode);
    }
    try {
      const payload: Record<string, boolean> = {};
      if (opts.readOnlyMode !== undefined) {
        payload.readOnlyMode = Boolean(opts.readOnlyMode);
      }
      if (opts.ramWritesDisabled !== undefined) {
        payload.ramWritesDisabled = Boolean(opts.ramWritesDisabled);
      }
      const res = await fetchJson<Partial<SafetySettingsResponse>>("/api/safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res || (!res.ok && /unknown endpoint/i.test(res.error ?? ""))) {
        return null;
      }
      if (typeof res.readOnlyMode === "boolean") {
        clientReadOnlyMode = res.readOnlyMode;
      }
      return {
        ok: Boolean(res.ok ?? !res.error),
        readOnlyMode: Boolean(res.readOnlyMode),
        ramWritesDisabled: Boolean(res.ramWritesDisabled),
        ...(res.error ? { error: res.error } : {}),
      };
    } catch {
      return null;
    }
  },

  getForcedResults: async (): Promise<ForcedResultsResponse> => {
    try {
      const res = await fetchJson<Partial<ForcedResultsResponse>>("/api/forced-results");
      return {
        ok: Boolean(res?.ok ?? !res?.error),
        available: Boolean(res?.available),
        maxIndex: res?.maxIndex ?? 0,
        items: Array.isArray(res?.items) ? res.items : [],
        ...(res?.error ? { error: res.error } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        available: false,
        items: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  mutateForcedResult: async (params: {
    op: "add" | "edit" | "remove" | "move_up" | "move_down";
    index?: number;
    refKey?: string;
    opponentRefKey?: string;
    homeScore?: number;
    awayScore?: number;
    date?: string;
    isHome?: boolean;
  }): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/forced-results/mutate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  },

  runToDate: async (targetDate: string): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/game/run-to-date", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetDate }),
    });
  },

  getStoreItems: async (): Promise<StoreItemsResponse> => {
    try {
      const res = await fetchJson<Partial<StoreItemsResponse>>("/api/store");
      return {
        ok: Boolean(res?.ok ?? !res?.error),
        items: Array.isArray(res?.items) ? res.items : [],
        ...(res?.error ? { error: res.error } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        items: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  unlockStore: async (params: {
    op:
      | "unlock_item"
      | "apply_item"
      | "reset_unlocks"
      | "unlock_all_achievements"
      | "clear_achievements";
    itemId?: number | string;
    refKey?: string;
  }): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/store/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  },

  manageShortlist: async (params: {
    op:
      | "create"
      | "rename"
      | "delete"
      | "clear"
      | "set_active"
      | "add_player"
      | "remove_player"
      | "add_dof_target"
      | "remove_dof_target";
    name?: string;
    index?: number;
    personRefKey?: string;
  }): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/shortlists/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  },

  manageLeagues: async (params: {
    op:
      | "add_league"
      | "confirm_leagues"
      | "undo_leagues"
      | "edit_manager_appearance"
      | "add_manager";
    nationRefKey?: string;
  }): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/leagues/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  },

  editTactics: async (params: {
    op:
      | "quick_pick_best_xi"
      | "quick_pick_rotated"
      | "quick_pick_rotated_more"
      | "quick_pick_rotated_full"
      | "quick_pick_youngsters"
      | "quick_pick_roles_ip"
      | "quick_pick_roles_oop"
      | "set_slot"
      | "set_primary_training_slot"
      | "set_preset"
      | "set_team_instruction"
      | "maximise_familiarity"
      | "improve_cohesion"
      | "set_piece_auto_takers"
      | "set_piece_auto_category";
    slot?: number;
    value?: string | number;
    /** Target team; omitted = managed first team. */
    scope?: "club" | "nation";
    teamIndex?: number;
  }): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/tactics/edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  },

  editDynamics: async (params: {
    op:
      | "add_mentoring_group"
      | "edit_mentoring_group"
      | "rename_mentoring_group"
      | "delete_mentoring_group"
      | "auto_mentoring"
      | "resolve_group_unhappiness"
      | "resolve_concerns"
      | "remove_all_unhappiness"
      | "max_morale";
    groupIndex?: number;
    name?: string;
  }): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/dynamics/edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  },

  getClubExtras: async (clubRefKey?: string): Promise<ClubExtrasResponse> => {
    try {
      const qs = clubRefKey ? `?clubRefKey=${encodeURIComponent(clubRefKey)}` : "";
      const res = await fetchJson<Partial<ClubExtrasResponse>>(`/api/club/extras${qs}`);
      return {
        ok: Boolean(res?.ok ?? !res?.error),
        clubName: res?.clubName ?? "",
        budgetAdjustment: res?.budgetAdjustment ?? null,
        boardObjectives: Array.isArray(res?.boardObjectives) ? res.boardObjectives : [],
        affiliates: Array.isArray(res?.affiliates) ? res.affiliates : [],
        ...(res?.error ? { error: res.error } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        budgetAdjustment: null,
        boardObjectives: [],
        affiliates: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  editFinances: async (params: {
    op:
      | "adjust_budget"
      | "set_club_finances"
      | "remove_board_objective"
      | "remove_supporter_objective"
      | "add_vision_objective"
      | "remove_vision_objective"
      | "regenerate_vision"
      | "cancel_affiliate";
    clubRefKey?: string;
    refKey?: string;
    index?: number;
    sliderValue?: number;
    balance?: number;
    transferBudget?: number;
    wageBudget?: number;
  }): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/finances/edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  },

  runTrainingAction: async (
    op:
      | "recommended_intensity"
      | "copy_week"
      | "paste_week"
      | "reset_week"
      | "set_all_available"
      | "set_all_unavailable"
      | "auto_training_focus"
  ): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/training/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op }),
    });
  },

  setSquadNumber: async (
    personRefKey: string,
    squadNumber: number
  ): Promise<ActionResponse> => {
    return fetchJson<ActionResponse>("/api/squad/number", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ personRefKey, squadNumber }),
    });
  },

  boostYouthIntake: async (params?: {
    clubRefKey?: string;
    targetPa?: number;
    minDetermination?: number;
    minProfessionalism?: number;
    minConsistency?: number;
    maxAge?: number;
  }): Promise<YouthBoostResponse> => {
    return fetchJson<YouthBoostResponse>("/api/youth/boost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(params ?? {})),
    });
  },

  // ---- v7.0 Extended Multi-Table RAM Turbo (Part B) ----
  getRamTablesStatus: async (): Promise<RamTablesStatusResponse> => {
    return fetchJson<RamTablesStatusResponse>("/api/ram/tables/status");
  },

  ramSearchEntities: async (
    kind: "stadium" | "competition",
    query: string,
    limit = 25
  ): Promise<RamEntitySearchResponse> => {
    const qs = new URLSearchParams({
      kind,
      q: query ?? "",
      limit: String(limit),
    });
    return fetchJson<RamEntitySearchResponse>(`/api/ram/entity/search?${qs.toString()}`);
  },

  ramEntityBatch: async (params: {
    entityKind: ExtendedRamEntityKind;
    items?: ExtendedRamBatchItem[];
    uid?: number;
    uids?: number[];
    field?: string;
    value?: string | number | boolean;
    mode?: ExtendedRamMode;
  }): Promise<ExtendedRamBatchResponse> => {
    const payload: Record<string, unknown> = {
      entityKind: params.entityKind,
    };
    if (params.items && params.items.length > 0) {
      payload.items = params.items.map((it) => ({
        ...it,
        value: it.value !== undefined ? String(it.value) : "",
      }));
    }
    if (params.uid !== undefined) payload.uid = params.uid;
    if (params.uids && params.uids.length > 0) payload.uids = params.uids;
    if (params.field !== undefined) payload.field = params.field;
    if (params.value !== undefined) payload.value = String(params.value);
    if (params.mode !== undefined) payload.mode = params.mode;
    return fetchJson<ExtendedRamBatchResponse>("/api/ram/entity/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(payload)),
    });
  },

  ramPersonExtended: async (params: {
    items?: ExtendedRamBatchItem[];
    uid?: number;
    uids?: number[];
    field?: string;
    value?: string | number | boolean;
    mode?: ExtendedRamMode;
  }): Promise<ExtendedRamBatchResponse> => {
    const payload: Record<string, unknown> = {};
    if (params.items && params.items.length > 0) {
      payload.items = params.items.map((it) => ({
        ...it,
        value: it.value !== undefined ? String(it.value) : "",
      }));
    }
    if (params.uid !== undefined) payload.uid = params.uid;
    if (params.uids && params.uids.length > 0) payload.uids = params.uids;
    if (params.field !== undefined) payload.field = params.field;
    if (params.value !== undefined) payload.value = String(params.value);
    if (params.mode !== undefined) payload.mode = params.mode;
    return fetchJson<ExtendedRamBatchResponse>("/api/ram/person/extended", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(payload)),
    });
  },

  ramStadiumDetail: async (
    uid: number,
    dbIndex?: number
  ): Promise<RamStadiumDetailResponse> => {
    const qs = new URLSearchParams({ uid: String(uid) });
    if (dbIndex !== undefined && dbIndex >= 0) {
      qs.set("dbIndex", String(dbIndex));
    }
    return fetchJson<RamStadiumDetailResponse>(
      `/api/ram/stadium/detail?${qs.toString()}`
    );
  },

  ramStadiumWriteStands: async (
    req: RamStadiumStandsWriteRequest
  ): Promise<RamStadiumStandsWriteResponse> => {
    return fetchJson<RamStadiumStandsWriteResponse>("/api/ram/stadium/stands", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(req)),
    });
  },

  ramClubTeams: async (params: {
    uid?: number;
    dbIndex?: number;
    clubRefKey?: string;
  }): Promise<RamClubTeamsResponse> => {
    const qs = new URLSearchParams();
    if (params.uid !== undefined && params.uid > 0) qs.set("uid", String(params.uid));
    if (params.dbIndex !== undefined && params.dbIndex >= 0) qs.set("dbIndex", String(params.dbIndex));
    if (params.clubRefKey) qs.set("clubRefKey", params.clubRefKey);
    return fetchJson<RamClubTeamsResponse>(`/api/ram/club/teams?${qs.toString()}`);
  },

  ramClubTeamAction: async (params: {
    clubUid?: number;
    clubDbIndex?: number;
    teamIndex?: number;
    teamDbIndex?: number;
    isWomenClub?: boolean;
    action: RamClubTeamActionOp;
  }): Promise<RamClubTeamActionResponse> => {
    return fetchJson<RamClubTeamActionResponse>("/api/ram/club/team/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(params)),
    });
  },

  getRamLanguages: async (): Promise<RamLanguagesResponse> => {
    const raw = await fetchJson<RamLanguagesResponse>("/api/ram/languages");
    return {
      ok: raw.ok ?? !raw.error,
      source: raw.source,
      count: typeof raw.count === "number" ? raw.count : (raw.languages?.length ?? 0),
      languages: Array.isArray(raw.languages) ? raw.languages : [],
      error: raw.error,
    };
  },

  getRamInjuries: async (): Promise<RamInjuriesResponse> => {
    const raw = await fetchJson<RamInjuriesResponse>("/api/ram/injuries");
    return {
      ok: raw.ok ?? !raw.error,
      source: raw.source,
      elapsedMs: raw.elapsedMs,
      count: typeof raw.count === "number" ? raw.count : (raw.injuries?.length ?? 0),
      injuries: Array.isArray(raw.injuries) ? raw.injuries : [],
      error: raw.error,
    };
  },

  getRamClubFinances: async (params: {
    uid?: number;
    dbIndex?: number;
    clubRefKey?: string;
  }): Promise<RamClubFinancesResponse> => {
    const qs = new URLSearchParams();
    if (params.uid !== undefined && params.uid > 0) qs.set("uid", String(params.uid));
    if (params.dbIndex !== undefined && params.dbIndex >= 0) qs.set("dbIndex", String(params.dbIndex));
    if (params.clubRefKey) qs.set("clubRefKey", params.clubRefKey);
    return fetchJson<RamClubFinancesResponse>(`/api/ram/club/finances?${qs.toString()}`);
  },

  getRamPersonIntel: async (params: {
    refKey?: string;
    uid?: number;
    dbIndex?: number;
  }): Promise<RamPersonIntelResponse> => {
    const qs = new URLSearchParams();
    if (params.refKey) qs.set("refKey", params.refKey);
    if (params.uid !== undefined && params.uid > 0) qs.set("uid", String(params.uid));
    if (params.dbIndex !== undefined && params.dbIndex >= 0) qs.set("dbIndex", String(params.dbIndex));
    return fetchJson<RamPersonIntelResponse>(`/api/ram/person/intel?${qs.toString()}`);
  },

  getRamReleaseClauses: async (params?: {
    maxFee?: number;
    minFee?: number;
    minCa?: number;
    minPa?: number;
    maxAge?: number;
    clauseType?: string;
    newgenOnly?: boolean;
    limit?: number;
  }): Promise<RamReleaseClausesResponse> => {
    const qs = new URLSearchParams();
    if (params?.maxFee !== undefined && Number.isFinite(params.maxFee) && params.maxFee > 0) {
      qs.set("maxFee", String(Math.trunc(params.maxFee)));
    }
    if (params?.minFee !== undefined && Number.isFinite(params.minFee) && params.minFee > 0) {
      qs.set("minFee", String(Math.trunc(params.minFee)));
    }
    if (params?.minCa !== undefined && Number.isFinite(params.minCa) && params.minCa > 0) {
      qs.set("minCa", String(Math.trunc(params.minCa)));
    }
    if (params?.minPa !== undefined && Number.isFinite(params.minPa) && params.minPa > 0) {
      qs.set("minPa", String(Math.trunc(params.minPa)));
    }
    if (params?.maxAge !== undefined && Number.isFinite(params.maxAge) && params.maxAge > 0) {
      qs.set("maxAge", String(Math.trunc(params.maxAge)));
    }
    if (params?.clauseType && params.clauseType !== "all") {
      qs.set("clauseType", params.clauseType);
    }
    if (params?.newgenOnly) {
      qs.set("newgenOnly", "1");
    }
    if (params?.limit !== undefined && Number.isFinite(params.limit) && params.limit > 0) {
      qs.set("limit", String(Math.trunc(params.limit)));
    }
    const suffix = qs.toString();
    return fetchJson<RamReleaseClausesResponse>(
      suffix ? `/api/ram/release-clauses?${suffix}` : "/api/ram/release-clauses"
    );
  },

  getRamNationClubs: async (params: {
    nationUid: number;
    gender?: "all" | "male" | "female";
    limit?: number;
  }): Promise<RamNationClubsResponse> => {
    const qs = new URLSearchParams();
    qs.set("nationUid", String(Math.trunc(params.nationUid)));
    if (params.gender && params.gender !== "all") {
      qs.set("gender", params.gender);
    }
    if (params.limit !== undefined && Number.isFinite(params.limit) && params.limit > 0) {
      qs.set("limit", String(Math.trunc(params.limit)));
    }
    return fetchJson<RamNationClubsResponse>(
      `/api/ram/nation/clubs?${qs.toString()}`
    );
  },

  getRamPersonLanguages: async (params: {
    refKeys?: string[];
    uids?: number[];
  }): Promise<RamPersonLanguagesResponse> => {
    const cleanRefKeys = Array.isArray(params.refKeys)
      ? Array.from(new Set(params.refKeys.map((k) => String(k || "").trim()).filter(Boolean)))
      : [];
    const cleanUids = Array.isArray(params.uids)
      ? Array.from(new Set(params.uids.filter((u) => Number.isFinite(u) && u > 0).map((u) => Math.trunc(u))))
      : [];
    if (cleanRefKeys.length === 0 && cleanUids.length === 0) {
      return { ok: true, source: "ram", count: 0, elapsedMs: 0, items: [] };
    }

    const CHUNK = 180;
    const allItems: RamPersonLanguagesItem[] = [];
    let totalElapsed = 0;
    let lastSource: string | undefined = "ram";
    let firstError: string | undefined;

    if (cleanRefKeys.length > 0) {
      for (let i = 0; i < cleanRefKeys.length; i += CHUNK) {
        const chunk = cleanRefKeys.slice(i, i + CHUNK);
        const qs = new URLSearchParams({ refKeys: chunk.join(",") });
        const res = await fetchJson<RamPersonLanguagesResponse>(
          `/api/ram/person/languages?${qs.toString()}`
        );
        if (res.source) lastSource = res.source;
        if (typeof res.elapsedMs === "number") totalElapsed += res.elapsedMs;
        if (Array.isArray(res.items)) allItems.push(...res.items);
        if (!res.ok && res.error && !firstError) firstError = res.error;
      }
    } else {
      for (let i = 0; i < cleanUids.length; i += CHUNK) {
        const chunk = cleanUids.slice(i, i + CHUNK);
        const qs = new URLSearchParams({ uids: chunk.join(",") });
        const res = await fetchJson<RamPersonLanguagesResponse>(
          `/api/ram/person/languages?${qs.toString()}`
        );
        if (res.source) lastSource = res.source;
        if (typeof res.elapsedMs === "number") totalElapsed += res.elapsedMs;
        if (Array.isArray(res.items)) allItems.push(...res.items);
        if (!res.ok && res.error && !firstError) firstError = res.error;
      }
    }

    return {
      ok: allItems.length > 0 || !firstError,
      source: lastSource,
      count: allItems.length,
      elapsedMs: totalElapsed,
      items: allItems,
      ...(firstError ? { error: firstError } : {}),
    };
  },

  bulkAddLanguage: async (
    req: BulkAddLanguageRequest
  ): Promise<BulkAddLanguageResponse> => {
    if (clientReadOnlyMode) {
      return {
        ok: false,
        total: req.refKeys.length,
        added: 0,
        skipped: 0,
        failed: req.refKeys.length,
        results: [],
        code: "read_only_mode",
        error: READ_ONLY_BLOCK_ERROR,
      };
    }
    const cleanRefKeys = Array.from(
      new Set(req.refKeys.map((k) => String(k || "").trim()).filter(Boolean))
    );
    if (cleanRefKeys.length === 0) {
      return {
        ok: false,
        total: 0,
        added: 0,
        skipped: 0,
        failed: 0,
        results: [],
        error: "Không có đối tượng nào được chọn.",
      };
    }

    // Bridge caps each request at 40 persons — chunk cleanly for larger squads/selections!
    const CHUNK = 40;
    const allResults: BulkAddLanguageResponse["results"] = [];
    let added = 0;
    let skipped = 0;
    let failed = 0;
    let elapsedMs = 0;
    let firstError: string | undefined;
    let anyOk = false;

    for (let i = 0; i < cleanRefKeys.length; i += CHUNK) {
      const chunk = cleanRefKeys.slice(i, i + CHUNK);
      const res = await fetchJson<BulkAddLanguageResponse>(
        "/api/bulk/add-language",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            withExpectedSaveGuid({
              refKeys: chunk,
              ...(req.languageRefKey ? { languageRefKey: req.languageRefKey } : {}),
              ...(req.languageDbIndex !== undefined
                ? { languageDbIndex: req.languageDbIndex }
                : {}),
              ...(req.proficiency !== undefined
                ? { proficiency: req.proficiency }
                : {}),
            })
          ),
        }
      );
      if (res.ok) anyOk = true;
      added += res.added ?? 0;
      skipped += res.skipped ?? 0;
      failed += res.failed ?? 0;
      elapsedMs += res.elapsedMs ?? 0;
      if (Array.isArray(res.results)) allResults.push(...res.results);
      if (!res.ok && res.error && !firstError) firstError = res.error;
    }

    return {
      ok: anyOk || (failed === 0 && (added > 0 || skipped > 0)),
      languageRefKey: req.languageRefKey,
      languageDbIndex: req.languageDbIndex,
      proficiency: req.proficiency,
      total: cleanRefKeys.length,
      added,
      skipped,
      failed,
      elapsedMs,
      results: allResults,
      ...(firstError ? { error: firstError } : {}),
    };
  },

  releaseOnFree: async (refKey: string): Promise<NativeActionBatchResponse> => {
    return fetchJson<NativeActionBatchResponse>("/api/transfers/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          op: "release_on_free",
          refKey,
        })
      ),
    });
  },

  // ---- v7.0 Native FM27 Actions (Part A: A.2, A.3, A.4, A.5) ----
  runTransferAction: async (params: {
    op: TransferActionOp;
    refKey?: string;
    refKeys?: string[];
    clubRefKey?: string;
  }): Promise<NativeActionBatchResponse> => {
    return fetchJson<NativeActionBatchResponse>("/api/transfers/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(params)),
    });
  },

  runInteractionAction: async (params: {
    op: InteractionActionOp;
    refKey?: string;
    refKeys?: string[];
    teamRefKey?: string;
    clubRefKey?: string;
    scope?: "squad" | "single";
    value?: string | number;
  }): Promise<NativeActionBatchResponse> => {
    return fetchJson<NativeActionBatchResponse>("/api/interactions/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(params)),
    });
  },

  runScoutingAction: async (params: {
    op: ScoutingActionOp;
    refKey?: string;
    refKeys?: string[];
    teamRefKey?: string;
    clubRefKey?: string;
    name?: string;
    value?: string | number;
  }): Promise<NativeActionBatchResponse> => {
    return fetchJson<NativeActionBatchResponse>("/api/scouting/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(params)),
    });
  },

  runWorldAction: async (params: {
    op: WorldActionOp;
    refKey?: string;
    teamRefKey?: string;
    value?: string | number;
  }): Promise<NativeActionBatchResponse> => {
    return fetchJson<NativeActionBatchResponse>("/api/world/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(params)),
    });
  },

  // ==================== Auto-Sim, Instant Result Pro & Go on Holiday Pro ====================
  getSimState: async (full = false): Promise<AutoSimStateResponse> => {
    const qs = full ? "?full=1" : "";
    return fetchJson<AutoSimStateResponse>(`/api/sim/state${qs}`, {
      method: "GET",
    });
  },

  simContinue: async (opts?: {
    force?: boolean;
    breakProcessing?: boolean;
  }): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult>("/api/sim/continue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          force: opts?.force ? "true" : "false",
          breakProcessing: opts?.breakProcessing ? "true" : "false",
        })
      ),
    });
  },

  simInstantResult: async (opts?: {
    lineupStrategy?: AutoSimLineupStrategy;
    matchPlanIndex?: number;
    applyOppInstructions?: boolean;
    handOverTeamTalk?: boolean;
    buffHealTeam?: boolean;
    buffMaxFitness?: boolean;
    buffRemoveBans?: boolean;
    buffMaxMorale?: boolean;
    force?: boolean;
  }): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult>("/api/sim/instant-result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          lineupStrategy: opts?.lineupStrategy ?? "fix_unavailable",
          matchPlanIndex: String(opts?.matchPlanIndex ?? -1),
          applyOppInstructions: String(opts?.applyOppInstructions ?? true),
          handOverTeamTalk: String(opts?.handOverTeamTalk ?? true),
          buffHealTeam: String(opts?.buffHealTeam ?? false),
          buffMaxFitness: String(opts?.buffMaxFitness ?? false),
          buffRemoveBans: String(opts?.buffRemoveBans ?? false),
          buffMaxMorale: String(opts?.buffMaxMorale ?? false),
          force: String(opts?.force ?? false),
        })
      ),
    });
  },

  simHoliday: async (opts: {
    returnType: string | number;
    returnDate?: string;
    returnDays?: number;
    useCurrentTactics?: boolean;
    useTeamSelection?: boolean;
    onlySellListed?: boolean;
    transferOffersType?: number;
    applyForJobs?: boolean;
    applyForJobsOption?: number;
  }): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult>("/api/sim/holiday", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          returnType: String(opts.returnType),
          returnDate: opts.returnDate ?? "",
          returnDays: String(opts.returnDays ?? 7),
          useCurrentTactics: String(opts.useCurrentTactics ?? true),
          useTeamSelection: String(opts.useTeamSelection ?? true),
          onlySellListed: String(opts.onlySellListed ?? false),
          transferOffersType: String(opts.transferOffersType ?? -1),
          applyForJobs: String(opts.applyForJobs ?? false),
          applyForJobsOption: String(opts.applyForJobsOption ?? 0),
        })
      ),
    });
  },

  simHolidayReturn: async (): Promise<SimActionResult> => {
    // Allowed even under Read-Only Lock so user can always exit Holiday safely
    return fetchJson<SimActionResult>("/api/sim/holiday/return", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid({})),
    });
  },

  simResolveTask: async (params: {
    kind: string;
    policy?: string;
    continueState?: string;
  }): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult>("/api/sim/resolve-task", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(params)),
    });
  },

  simNewsRespond: async (params: {
    buttonIndex?: number;
    responseId?: number;
    responseValue?: number;
    resumeAutoPilot?: boolean;
  }): Promise<SimActionResult & { resumed?: boolean }> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult & { resumed?: boolean }>("/api/sim/news-respond", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(params)),
    });
  },

  simDetailLevels: async (params: {
    mode?: "turbo" | "restore";
    clubLevel?: number;
    intlLevel?: number;
  }): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult>("/api/sim/detail-levels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          ...(params.mode ? { mode: params.mode } : {}),
          ...(params.clubLevel !== undefined ? { clubLevel: String(params.clubLevel) } : {}),
          ...(params.intlLevel !== undefined ? { intlLevel: String(params.intlLevel) } : {}),
        })
      ),
    });
  },

  simResponsibilities: async (
    op: "delegate_all" | "take_control_all" | "assign_training_staff"
  ): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult>("/api/sim/responsibilities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid({ op })),
    });
  },

  simLiveMatchAssist: async (
    op:
      | "turbo_commentary"
      | "skip_cutscene"
      | "skip_replay"
      | "hand_over_talk"
      | "dugout_confirm"
      | "dugout_dismiss"
      | "match_continue"
      | "pause_match"
  ): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult>("/api/sim/live-match-assist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid({ op })),
    });
  },

  simAutoPilotStart: async (config: AutoSimConfig): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    const flatPayload: Record<string, string> = {};
    for (const [k, v] of Object.entries(config)) {
      flatPayload[k] = String(v);
    }
    return fetchJson<SimActionResult>("/api/sim/autopilot/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid(flatPayload)),
    });
  },

  simAutoPilotPause: async (): Promise<SimActionResult> => {
    // Safe control: always allowed even under Read-Only Lock
    return fetchJson<SimActionResult>("/api/sim/autopilot/pause", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid({})),
    });
  },

  simAutoPilotResume: async (): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult>("/api/sim/autopilot/resume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid({})),
    });
  },

  simAutoPilotStop: async (breakProcessing = true): Promise<SimActionResult> => {
    // Safe emergency stop: always allowed even under Read-Only Lock
    return fetchJson<SimActionResult>("/api/sim/autopilot/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({ breakProcessing: breakProcessing ? "true" : "false" })
      ),
    });
  },

  simClearLogs: async (): Promise<SimActionResult> => {
    return fetchJson<SimActionResult>("/api/sim/logs/clear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  },

  simLoadLastSave: async (): Promise<SimActionResult> => {
    if (clientReadOnlyMode) {
      return { ok: false, code: "read_only_mode", error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SimActionResult>("/api/sim/load-last-save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  },

  simSaveGame: async (): Promise<SimActionResult> => {
    // Allowed even under Read-Only Lock because saving never edits game RAM/data
    return fetchJson<SimActionResult>("/api/sim/save-game", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid({})),
    });
  },

  simQuitGame: async (params?: {
    saveBeforeQuit?: boolean;
    mode?: "exit" | "start_screen";
  }): Promise<SimActionResult> => {
    // Allowed even under Read-Only Lock so user can cleanly save/exit FM27
    return fetchJson<SimActionResult>("/api/sim/quit-game", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          saveBeforeQuit: params?.saveBeforeQuit ? "true" : "false",
          mode: params?.mode ?? "exit",
        })
      ),
    });
  },

  // ---- 7 Pro Core Feature Suites (v7.3) ----
  getMatchAnalyticsMaps: async (
    side: MatchMapsSideRequest = "auto"
  ): Promise<MatchAnalyticsMapsResponse> => {
    const q = new URLSearchParams({ side });
    return fetchJson<MatchAnalyticsMapsResponse>(
      `/api/analytics/match-maps?${q.toString()}`
    );
  },

  getTransferIntel: async (personRefKey?: string): Promise<TransferIntelResponse> => {
    const q = new URLSearchParams();
    if (personRefKey?.trim()) q.set("refKey", personRefKey.trim());
    const qs = q.toString();
    return fetchJson<TransferIntelResponse>(
      `/api/transfers/intel${qs ? `?${qs}` : ""}`
    );
  },

  runTransferIntelAction: async (params: {
    op: string;
    refKey?: string;
    refKeys?: string[];
    clauseAction?: string;
  }): Promise<{ ok: boolean; error?: string; dispatched?: number }> => {
    if (clientReadOnlyMode) {
      return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<{ ok: boolean; error?: string; dispatched?: number }>(
      "/api/transfers/intel/action",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          withExpectedSaveGuid({
            op: params.op,
            ...(params.refKey ? { refKey: params.refKey } : {}),
            ...(params.refKeys && params.refKeys.length > 0
              ? { refKeys: params.refKeys.join(",") }
              : {}),
            ...(params.clauseAction ? { clauseAction: params.clauseAction } : {}),
          })
        ),
      }
    );
  },

  getTrainingPro: async (): Promise<TrainingProResponse> => {
    return fetchJson<TrainingProResponse>("/api/training/pro");
  },

  runTrainingProAction: async (params: {
    op: string;
    refKey?: string;
    refKeys?: string[];
  }): Promise<{
    ok: boolean;
    dispatched?: number;
    succeeded?: number;
    skipped?: number;
    failed?: number;
    results?: Array<{
      refKey: string;
      status: "ok" | "skipped" | "failed";
      line?: string;
      reply?: string;
      reason?: string;
    }>;
    error?: string;
  }> => {
    if (clientReadOnlyMode) {
      return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<{
      ok: boolean;
      dispatched?: number;
      succeeded?: number;
      skipped?: number;
      failed?: number;
      results?: Array<{
        refKey: string;
        status: "ok" | "skipped" | "failed";
        line?: string;
        reply?: string;
        reason?: string;
      }>;
      error?: string;
    }>(
      "/api/training/pro/action",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          withExpectedSaveGuid({
            op: params.op,
            ...(params.refKey ? { refKey: params.refKey } : {}),
            ...(params.refKeys && params.refKeys.length > 0
              ? { refKeys: params.refKeys.join(",") }
              : {}),
          })
        ),
      }
    );
  },

  getSecretIntelRadar: async (limit = 60): Promise<SecretIntelRadarResponse> => {
    return fetchJson<SecretIntelRadarResponse>(
      `/api/intel/radar?limit=${Math.max(10, Math.min(200, Math.trunc(limit)))}`
    );
  },

  getWorkPermitIntel: async (personRefKey: string): Promise<WorkPermitIntelResponse> => {
    const q = new URLSearchParams({ refKey: personRefKey.trim() });
    return fetchJson<WorkPermitIntelResponse>(
      `/api/intel/work-permit?${q.toString()}`
    );
  },

  getFixtureConditions: async (): Promise<FixtureConditionsResponse> => {
    return fetchJson<FixtureConditionsResponse>("/api/intel/fixture-conditions");
  },

  runSecretIntelAction: async (params: {
    op: string;
    refKey?: string;
  }): Promise<SecretIntelActionResponse> => {
    if (clientReadOnlyMode) {
      return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<SecretIntelActionResponse>("/api/intel/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          op: params.op,
          ...(params.refKey ? { refKey: params.refKey } : {}),
        })
      ),
    });
  },

  getClubGovernance: async (): Promise<ClubGovernanceResponse> => {
    return fetchJson<ClubGovernanceResponse>("/api/club/governance");
  },

  runClubGovernanceAction: async (
    op: string,
    refKey?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (clientReadOnlyMode) {
      return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    }
    const payload = refKey ? { op, refKey } : { op };
    return fetchJson<{ ok: boolean; error?: string }>(
      "/api/club/governance/action",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(withExpectedSaveGuid(payload)),
      }
    );
  },

  runSetPiecesSync: async (
    op: SetPieceSyncOp | string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (clientReadOnlyMode) {
      return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<{ ok: boolean; error?: string }>("/api/setpieces/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withExpectedSaveGuid({ op })),
    });
  },

  getMatchDugout: async (): Promise<MatchDugoutResponse> => {
    return fetchJson<MatchDugoutResponse>("/api/match/dugout");
  },

  runTouchlineAction: async (params: {
    op: TouchlineActionOp | string;
    value?: string | number;
    refKey?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (clientReadOnlyMode) {
      return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<{ ok: boolean; error?: string }>(
      "/api/match/touchline-action",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          withExpectedSaveGuid({
            op: params.op,
            ...(params.value !== undefined ? { value: String(params.value) } : {}),
            ...(params.refKey ? { refKey: params.refKey } : {}),
          })
        ),
      }
    );
  },

  getPortalInboxMessages: async (
    limit = 25,
    scope = "all"
  ): Promise<PortalInboxResponse> => {
    const q = new URLSearchParams({
      limit: String(Math.max(5, Math.min(40, Math.trunc(limit)))),
      scope: scope || "all",
    });
    return fetchJson<PortalInboxResponse>(`/api/inbox/messages?${q.toString()}`);
  },

  respondPortalInboxMessage: async (params: {
    messageId: number;
    buttonIndex: number;
    responseId?: number;
    responseValue?: number;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (clientReadOnlyMode) {
      return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<{ ok: boolean; error?: string }>("/api/inbox/respond", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          messageId: String(params.messageId),
          buttonIndex: String(params.buttonIndex),
          ...(params.responseId !== undefined
            ? { responseId: String(params.responseId) }
            : {}),
          ...(params.responseValue !== undefined
            ? { responseValue: String(params.responseValue) }
            : {}),
        })
      ),
    });
  },

  runPortalInboxAction: async (params: {
    op: string;
    value?: number;
    messageId?: number;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (clientReadOnlyMode) {
      return { ok: false, error: READ_ONLY_BLOCK_ERROR };
    }
    return fetchJson<{ ok: boolean; error?: string }>("/api/inbox/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        withExpectedSaveGuid({
          op: params.op,
          ...(params.value !== undefined ? { value: String(params.value) } : {}),
          ...(params.messageId !== undefined
            ? { messageId: String(params.messageId) }
            : {}),
        })
      ),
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
    readOnlyMode:
      typeof obj.readOnlyMode === "boolean"
        ? obj.readOnlyMode
        : DEFAULT_SETTINGS.readOnlyMode,
    ramWritesDisabled:
      typeof obj.ramWritesDisabled === "boolean"
        ? obj.ramWritesDisabled
        : DEFAULT_SETTINGS.ramWritesDisabled,
    wagePeriod:
      typeof obj.wagePeriod === "string" &&
      VALID_WAGE_PERIODS.has(
        obj.wagePeriod as NonNullable<AppSettings["wagePeriod"]>
      )
        ? (obj.wagePeriod as NonNullable<AppSettings["wagePeriod"]>)
        : DEFAULT_SETTINGS.wagePeriod,
    heightUnit:
      typeof obj.heightUnit === "string" &&
      VALID_HEIGHT_UNITS.has(
        obj.heightUnit as NonNullable<AppSettings["heightUnit"]>
      )
        ? (obj.heightUnit as NonNullable<AppSettings["heightUnit"]>)
        : DEFAULT_SETTINGS.heightUnit,
    weightUnit:
      typeof obj.weightUnit === "string" &&
      VALID_WEIGHT_UNITS.has(
        obj.weightUnit as NonNullable<AppSettings["weightUnit"]>
      )
        ? (obj.weightUnit as NonNullable<AppSettings["weightUnit"]>)
        : DEFAULT_SETTINGS.weightUnit,
    autoSnapshotEnabled:
      typeof obj.autoSnapshotEnabled === "boolean"
        ? obj.autoSnapshotEnabled
        : DEFAULT_SETTINGS.autoSnapshotEnabled,
    freezeAutoMigratedV2:
      typeof obj.freezeAutoMigratedV2 === "boolean"
        ? obj.freezeAutoMigratedV2
        : undefined,
    onboardingCompleted:
      typeof obj.onboardingCompleted === "boolean"
        ? obj.onboardingCompleted
        : DEFAULT_SETTINGS.onboardingCompleted,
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

  // ---- v5.0 Development Snapshots & HUD Window Mode ----
  async loadDevSnapshots(): Promise<DevSnapshot[]> {
    try {
      return await loadJsonArray<DevSnapshot>(
        "load_dev_snapshots",
        STORAGE_KEYS.devSnapshots
      );
    } catch {
      const local = readLocalJson<unknown>(STORAGE_KEYS.devSnapshots, []);
      return Array.isArray(local) ? (local as DevSnapshot[]) : [];
    }
  },

  async saveDevSnapshots(items: DevSnapshot[]): Promise<void> {
    try {
      await saveJsonStore(
        "save_dev_snapshots",
        STORAGE_KEYS.devSnapshots,
        items
      );
    } catch {
      writeLocalJson(STORAGE_KEYS.devSnapshots, items);
    }
  },

  async setHudWindowMode(
    enabled: boolean,
    restoreAlwaysOnTop?: boolean,
    opts?: { width?: number; height?: number }
  ): Promise<void> {
    if (!isTauriEnv()) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<void>("set_hud_window_mode", {
        enabled,
        ...(restoreAlwaysOnTop !== undefined ? { restoreAlwaysOnTop } : {}),
        ...(opts?.width !== undefined ? { customWidth: opts.width } : {}),
        ...(opts?.height !== undefined ? { customHeight: opts.height } : {}),
      });
    } catch {
      // Ignore if running on older native shell
    }
  },

  async loadStudioStore<T>(
    storeName: StudioStoreName,
    fallback: T
  ): Promise<T> {
    const localKey = `fm27_studio_${storeName.replace(/\.json$/i, "")}`;
    if (isTauriEnv()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const raw = await invoke<string>("load_studio_store", { storeName });
        if (typeof raw === "string" && raw.trim()) {
          return JSON.parse(raw) as T;
        }
      } catch {
        // Fallback to localStorage below
      }
    }
    return readLocalJson<T>(localKey, fallback);
  },

  async saveStudioStore(
    storeName: StudioStoreName,
    data: unknown
  ): Promise<void> {
    const localKey = `fm27_studio_${storeName.replace(/\.json$/i, "")}`;
    writeLocalJson(localKey, data);
    if (isTauriEnv()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke<void>("save_studio_store", {
          storeName,
          json: JSON.stringify(data),
        });
      } catch {
        // Already mirrored in localStorage
      }
    }
  },

  // ---- v6.3.0 Rust Transport Telemetry & Storage Health ----
  async getBridgeTelemetry(): Promise<RustBridgeTelemetryResponse | null> {
    if (!isTauriEnv()) return null;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const raw = await invoke<RustBridgeTelemetryResponse | string>(
        "get_bridge_telemetry"
      );
      const res =
        typeof raw === "string"
          ? (JSON.parse(raw) as Partial<RustBridgeTelemetryResponse>)
          : (raw as Partial<RustBridgeTelemetryResponse>);
      if (!res || typeof res !== "object") return null;
      return {
        ok: Boolean(res.ok ?? true),
        totalRequests:
          typeof res.totalRequests === "number" ? res.totalRequests : 0,
        reusedConnections:
          typeof res.reusedConnections === "number" ? res.reusedConnections : 0,
        reuseRatePct:
          typeof res.reuseRatePct === "number" ? res.reuseRatePct : 0,
        avgElapsedMs:
          typeof res.avgElapsedMs === "number" ? res.avgElapsedMs : 0,
        recent: Array.isArray(res.recent) ? res.recent : [],
      };
    } catch {
      return null;
    }
  },

  async getStorageHealth(): Promise<StorageHealthResponse | null> {
    if (!isTauriEnv()) return null;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const raw = await invoke<StorageHealthResponse | string>(
        "get_storage_health"
      );
      const res =
        typeof raw === "string"
          ? (JSON.parse(raw) as Partial<StorageHealthResponse>)
          : (raw as Partial<StorageHealthResponse>);
      if (!res || typeof res !== "object") return null;
      return {
        ok: Boolean(res.ok ?? true),
        dataDir: typeof res.dataDir === "string" ? res.dataDir : "",
        stores: Array.isArray(res.stores) ? res.stores : [],
      };
    } catch {
      return null;
    }
  },

  // ---- Game Lifecycle (Launch / Detect / Close FM27) ----
  async getGameLaunchStatus(): Promise<GameLaunchStatus | null> {
    if (!isTauriEnv()) return null;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<GameLaunchStatus>("get_game_launch_status");
    } catch {
      return null;
    }
  },

  async setGameLaunchConfig(
    exePath: string,
    launchArgs: string
  ): Promise<GameLaunchStatus> {
    if (!isTauriEnv()) {
      throw new Error("Chỉ hỗ trợ cấu hình đường dẫn FM27 trên bản Desktop.");
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<GameLaunchStatus>("set_game_launch_config", {
      exePath,
      launchArgs,
    });
  },

  async launchFm27Game(): Promise<LaunchGameResult> {
    if (!isTauriEnv()) {
      throw new Error("Chỉ hỗ trợ mở game FM27 từ ứng dụng FM27 Studio Desktop.");
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<LaunchGameResult>("launch_fm27_game");
  },

  async closeFm27Game(force = false): Promise<CloseGameResult> {
    if (!isTauriEnv()) {
      throw new Error("Chỉ hỗ trợ đóng tiến trình FM27 từ ứng dụng FM27 Studio Desktop.");
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<CloseGameResult>("close_fm27_game", { force });
  },

  // ---- Automatic FM27StudioBridge.dll Synchronization ----
  async pickFolderDialog(
    title?: string,
    initialDir?: string
  ): Promise<string | null> {
    if (!isTauriEnv()) return null;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const picked = await invoke<string | null>("pick_folder_dialog", {
        title: title ?? null,
        initialDir: initialDir?.trim() ? initialDir.trim() : null,
      });
      return typeof picked === "string" && picked.trim().length > 0
        ? picked.trim()
        : null;
    } catch {
      return null;
    }
  },

  async getBridgeSyncStatus(): Promise<BridgeSyncStatus | null> {
    if (!isTauriEnv()) return null;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<BridgeSyncStatus>("get_bridge_sync_status");
    } catch {
      return null;
    }
  },

  async syncBridgeDll(options?: {
    closeGameFirst?: boolean;
    forceClose?: boolean;
    forceDowngrade?: boolean;
  }): Promise<BridgeSyncResult> {
    if (!isTauriEnv()) {
      throw new Error("Chỉ hỗ trợ tự cập nhật FM27StudioBridge.dll trên bản Desktop.");
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<BridgeSyncResult>("sync_bridge_dll", {
      closeGameFirst: Boolean(options?.closeGameFirst),
      forceClose: Boolean(options?.forceClose),
      forceDowngrade: Boolean(options?.forceDowngrade),
    });
  },

  async installBepInExAndBridge(options?: {
    hideConsole?: boolean;
  }): Promise<InstallBepInExResult> {
    if (!isTauriEnv()) {
      throw new Error("Chỉ hỗ trợ cài đặt BepInEx 6 tự động trên bản Desktop.");
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<InstallBepInExResult>("install_bepinex_and_bridge", {
      hideConsole: options?.hideConsole ?? false,
    });
  },

  async setBepInExConsoleHidden(hide: boolean): Promise<boolean> {
    if (!isTauriEnv()) return hide;
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("set_bepinex_console_hidden", { hide });
  },

  async updateSplashState(payload: {
    message?: string;
    percent?: number;
    checks?: Array<"" | "active" | "done" | "warn" | "error">;
    checkLabels?: string[];
    dark?: boolean;
  }): Promise<void> {
    if (!isTauriEnv()) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<void>("update_splash_state", {
        message: payload.message ?? null,
        percent:
          typeof payload.percent === "number" ? Math.round(payload.percent) : null,
        checks: payload.checks ?? null,
        checkLabels: payload.checkLabels ?? null,
        dark: typeof payload.dark === "boolean" ? payload.dark : null,
      });
    } catch {
      // Ignore if splash is already closed or unavailable
    }
  },

  async finishSplash(): Promise<void> {
    if (!isTauriEnv()) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<void>("finish_splash");
    } catch {
      // Ignore if splash already closed
    }
  },

  async onBepInExInstallProgress(
    cb: (progress: BepInExInstallProgress) => void
  ): Promise<() => void> {
    if (!isTauriEnv()) return () => {};
    try {
      const { listen } = await import("@tauri-apps/api/event");
      return await listen<BepInExInstallProgress>(
        "bepinex-install-progress",
        (event) => {
          if (event.payload) cb(event.payload);
        }
      );
    } catch {
      return () => {};
    }
  },
};
