export type NavTab =
  | "dashboard"
  | "squad"
  | "editor"
  | "club"
  | "manager"
  | "tactics"
  | "datahub"
  | "livematch"
  | "bargains"
  | "finances"
  | "dynamics"
  | "fixtures"
  | "database"
  | "compare"
  | "opposition"
  | "vault"
  | "freeze"
  | "actions";

export type ThemeAccent = "emerald" | "sapphire" | "gold" | "crimson";

export type EntityKind =
  | "club"
  | "person"
  | "competition"
  | "nation"
  | "national_team";

export type PresetCategory =
  | "Player"
  | "Club"
  | "Staff"
  | "Competition"
  | "Nation";

export type VaultEntityCategory =
  | "player"
  | "club"
  | "staff"
  | "competition"
  | "nation"
  | "other";

export type FieldKind =
  | "number"
  | "boolean"
  | "bool"
  | "string"
  | "cash"
  | "enum"
  | "date"
  | "color"
  | "dbrecord"
  | "ref"
  | "null"
  | "unknown";

export type FieldSemanticType =
  | "attr20"
  | "ability200"
  | "reputation10k"
  | "fitness10k"
  | "fatigue"
  | "currency"
  | "wage"
  | "enum"
  | "measurement"
  | "capacity"
  | "percentage"
  | "number"
  | "boolean"
  | "string"
  | "date"
  | "color"
  | "nationId"
  | "dbrecord"
  | "ref"
  | "null";

export type ScanEntityType =
  | "person"
  | "club"
  | "competition"
  | "nation"
  | "national_team";

export interface RadarAxis {
  label: string;
  short: string;
  value: number; // 0..20
}

export interface ClubSummary {
  name: string;
  uid: number;
  reputation: number;
  balance: number;
  transferBudget: number;
  wageBudget: number;
  remainingWageText: string;
}

export interface ManagerSummary {
  name: string;
  uid: number;
  ca: number;
  pa: number;
}

export interface RamTurboStatus {
  ready: boolean;
  peopleCount: number;
  writes: number;
  fallbacks: number;
  resolutionMs?: number;
  error?: string;
  lastFallback?: string;
  circuitOpen?: boolean;
  circuitReason?: string;
  quarantineCount?: number;
  quarantinedFields?: string[];
  ramWritesDisabled?: boolean;
}

export interface SafetySettingsResponse {
  ok: boolean;
  readOnlyMode: boolean;
  ramWritesDisabled: boolean;
  error?: string;
}

export interface StatusResponse {
  connected: boolean;
  ready: boolean;
  version?: string;
  saveGuid?: number;
  igeAvailable?: boolean;
  igeUsed?: string;
  lastSaveDate?: string;
  gameStartDate?: string;
  gameDate?: string;
  currencySymbol?: string;
  squadCount?: number;
  club?: ClubSummary;
  manager?: ManagerSummary;
  captain?: { name: string; uid: number };
  viewed?: { type: string; id: string };
  capabilities?: string[];
  ramTurbo?: RamTurboStatus;
  safety?: { readOnlyMode: boolean; ramWritesDisabled: boolean };
  inMatch?: boolean;
  error?: string;
}

export interface SquadPlayer {
  refKey: string;
  uid: number;
  name: string;
  sortName: string;
  ca: number;
  pa: number;
  height: number;
  squadNumber: number;
  position: string;
  age?: number;
  nationality?: string;
  condition?: number;
  sharpness?: number;
  fatigue?: number;
  morale?: number;
  moraleText?: string;
  isInjured?: boolean;
  injuryText?: string;
  suspensions?: number;
  wage?: string | number;
  value?: string;
  contractExpiry?: string;
  isLoanIn?: boolean;
  reputation?: number;
  isGoalkeeper?: boolean;
}

export interface TeamSummary {
  index: number;
  name: string;
  uid: number;
  playerCount: number;
}

export interface TeamsResponse {
  ok: boolean;
  clubName?: string;
  teams: TeamSummary[];
  loanedOutCount?: number;
  youthCandidatesCount?: number;
  error?: string;
}

export interface StaffCoachingAttrs {
  attacking: number;
  defending: number;
  fitness: number;
  goalkeeping: number;
  gkShotStopping?: number;
  gkHandling?: number;
  tactical: number;
  technical: number;
  possession: number;
  setPieces: number;
  determination: number;
  discipline: number;
  motivating: number;
  peopleManagement?: number;
  workingWithYoungsters?: number;
}

export interface StaffMember {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  nationality: string;
  job: string;
  ca: number;
  pa: number;
  reputation: number;
  wage?: string | number;
  isBoard?: boolean;
  coaching?: StaffCoachingAttrs;
}

export interface StaffResponse {
  ok: boolean;
  count: number;
  staff: StaffMember[];
  ramTurbo?: {
    used: boolean;
    ramHits: number;
    total: number;
    elapsedMs: number;
  };
  error?: string;
}

export interface NationEntry {
  dbIndex: number;
  uid: number;
  name: string;
  shortName: string;
  threeLetter: string;
  reputation: number;
  refKey: string;
}

export interface NationsResponse {
  ok: boolean;
  saveGuid?: number;
  count: number;
  nations: NationEntry[];
  error?: string;
}

export interface GlobalSearchResult {
  refKey: string;
  uid: number;
  name: string;
  kind: EntityKind;
  category?: string;
  dbType?: number;
  isFemale?: boolean;
}

export interface GlobalSearchResponse {
  ok: boolean;
  query: string;
  count: number;
  results: GlobalSearchResult[];
  error?: string;
}

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldMetaResponse {
  ok: boolean;
  id: string;
  code?: string;
  hint?: string;
  minValue?: string;
  maxValue?: string;
  isOptional?: boolean;
  isOptionalFieldTicked?: boolean;
  options: FieldOption[];
  error?: string;
}

export interface MovePersonRequest {
  personRefKey: string;
  clubRefKey: string;
  mode: "permanent" | "loan";
  fee?: number;
  squadNumber?: number;
  targetKind?: "club" | "national_team";
  transferDate?: string;
  loanEndDate?: string;
  loanMonthlyFee?: number;
  wagePercent?: number;
  feeToBuy?: number;
  buyBackPrice?: number;
  sellOnPercent?: number;
  canBeRecalled?: boolean;
  canPlayCupMatches?: boolean;
  canPlayAgainstParentClub?: boolean;
}

export interface MovePersonResponse {
  ok: boolean;
  message?: string;
  code?: string;
  error?: string;
}

export interface ActionResponse {
  ok: boolean;
  action?: string;
  event?: string;
  actionId?: number;
  message?: string;
  code?: string;
  error?: string;
}

export interface ViewedEntity {
  found: boolean;
  kind?: "club" | "player" | "staff" | "competition" | "nation" | "national_team";
  refKey?: string;
  uid?: number;
  name?: string;
  ca?: number;
  pa?: number;
  reputation?: number;
  balance?: number;
  transferBudget?: number;
  error?: string;
}

export interface ScanItem {
  index: number;
  kind: "club" | "player" | "staff" | "competition" | "nation" | "national_team";
  refKey: string;
  uid: number;
  name: string;
  ca?: number;
  pa?: number;
  reputation?: number;
  balance?: number;
  transferBudget?: number;
  age?: number;
  position?: string;
  nationality?: string;
  clubName?: string;
  isPlayer?: boolean;
  isNonPlayer?: boolean;
  isUnemployed?: boolean;
  isInjured?: boolean;
  value?: string;
  wage?: string | number;
  personality?: string;
  consistency?: number;
  importantMatches?: number;
  injuryProneness?: number;
  professionalism?: number;
  contractExpiry?: string;
  isFemale?: boolean;
  attrValues?: Record<string, number>;
}

export type DatabaseScanItem = ScanItem;

export interface SmartScoutResponse {
  ok?: boolean;
  error?: string;
  type?: string;
  smart?: boolean;
  ramTurbo?: boolean;
  ramScanMs?: number;
  elapsedMs?: number;
  scanned: number;
  eliteClubsScanned: number;
  bandsScanned: number;
  start: number;
  count: number;
  items: ScanItem[];
}

export interface FieldItem {
  id: string;
  group: string;
  path: string;
  name: string;
  kind: FieldKind;
  value: string;
  displayValue: string;
  isReadOnly: boolean;
  isOptional?: boolean;
  isOptionalFieldTicked?: boolean;
  dbTableType?: number;
  /** Stable identifier computed as `${path}::${name}` */
  stableKey: string;
  semanticType?: FieldSemanticType;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

/** Raw field record returned by Bridge before client-side enrichment */
export type RawFieldItem = Omit<
  FieldItem,
  "stableKey" | "semanticType" | "min" | "max" | "step" | "unit"
> &
  Partial<
    Pick<FieldItem, "stableKey" | "semanticType" | "min" | "max" | "step" | "unit">
  >;

export type RawField = RawFieldItem;

export interface EntityResponse {
  kind: EntityKind;
  refKey: string;
  uid: number;
  name: string;
  isPlayer?: boolean;
  isStaff?: boolean;
  isFemale?: boolean;
  ca?: number;
  pa?: number;
  staffCa?: number;
  staffPa?: number;
  height?: number;
  squadNumber?: number;
  reputation?: number;
  balance?: number;
  transferBudget?: number;
  wageBudget?: number;
  fields: FieldItem[];
  tables?: EditorTableSummary[];
  error?: string;
}

export type RawEntityResponse = Omit<EntityResponse, "fields"> & {
  fields?: RawFieldItem[];
};

export interface PresetEntry {
  path?: string;
  name: string;
  value: string;
}

export interface PresetItem {
  id: string;
  name: string;
  category: string;
  description: string;
  values: Record<string, string | number | boolean>;
  entries?: PresetEntry[];
  builtIn?: boolean;
  created_at: string;
}

export interface VaultRecord {
  /** Composite key: `${saveGuid}::${entityCategory}::${entityUid}::${fieldPath}::${fieldName}` */
  id: string;
  saveGuid: number;
  entityCategory: VaultEntityCategory;
  entityKind: EntityKind;
  entityUid: number;
  entityRefKey: string;
  entityName: string;
  fieldGroup: string;
  fieldPath: string;
  fieldName: string;
  fieldKind: FieldItem["kind"];
  originalValue: string;
  originalDisplay: string;
  currentValue: string;
  currentDisplay: string;
  editCount: number;
  firstEditedAt: string;
  lastEditedAt: string;
  restored: boolean;
  batchId?: string;
  batchLabel?: string;
}

export interface ActionLogEntry {
  id: string;
  saveGuid: number;
  action: string;
  label: string;
  target: string;
  entityName: string;
  entityUid?: number;
  timestamp: string;
}

export interface FreezeRule {
  id: string;
  saveGuid: number;
  entityCategory: VaultEntityCategory;
  entityKind: EntityKind;
  entityUid: number;
  entityRefKey: string;
  entityName: string;
  fieldPath: string;
  fieldName: string;
  fieldKind: FieldItem["kind"];
  targetValue: string;
  displayValue: string;
  enabled: boolean;
  allowIncreaseOnly?: boolean;
  createdAt: string;
  lastEnforcedAt?: string;
}

export interface AppSettings {
  dark: boolean;
  accent: ThemeAccent;
  instantMode: boolean;
  freezeAutoEnabled: boolean;
  freezeIntervalSec: number;
  readOnlyMode?: boolean;
  ramWritesDisabled?: boolean;
}

export interface SetFieldResponse {
  ok: boolean;
  id?: string;
  code?: string;
  value?: string;
  displayValue?: string;
  error?: string;
}

export interface BatchSetFieldResultItem {
  id: string;
  ok: boolean;
  code?: string;
  value: string;
  displayValue?: string;
  error?: string;
}

export type BatchSetFieldItemResult = BatchSetFieldResultItem;

export interface BatchSetFieldsResponse {
  ok: boolean;
  code?: string;
  applied: number;
  total: number;
  results: BatchSetFieldResultItem[];
  error?: string;
}

export interface ExportJsonResult {
  path?: string;
  method: "native" | "browser";
}

export interface ToastMsg {
  id: string;
  title: string;
  detail?: string;
  tone: "success" | "error" | "info" | "warning";
}

// ---------------------------------------------------------------------------
// FM27 Studio v4.0 Types (Tables, DB Record Picker, Swap, Stats, Intake, Scout)
// ---------------------------------------------------------------------------

export interface EditorTableSummary {
  id: string;
  path: string;
  name: string;
  dbTableType: number;
  allowSort: boolean;
  isReadOnly: boolean;
  rowCount: number;
  columns: string[];
}

export interface EditorTableRow {
  rowId: string;
  index: number;
  rowName: string;
  rowString: string;
  rowRecordRefKey?: string;
  rowRecordTableType?: number;
  isReadOnly: boolean;
  cells: FieldItem[];
}

export type RawEditorTableRow = Omit<EditorTableRow, "cells"> & {
  cells?: RawFieldItem[];
};

export interface EditorTableDetail {
  ok: boolean;
  id: string;
  code?: string;
  name: string;
  path: string;
  dbTableType: number;
  allowSort: boolean;
  isReadOnly: boolean;
  columns: string[];
  rows: EditorTableRow[];
  error?: string;
}

export type RawEditorTableDetail = Omit<EditorTableDetail, "rows"> & {
  rows?: RawEditorTableRow[];
};

export type TableRowOp =
  | "add"
  | "add_record"
  | "delete"
  | "duplicate"
  | "move_up"
  | "move_down"
  | "sort"
  | "clear";

export interface TableRowMutationRequest {
  tableId: string;
  op: TableRowOp;
  rowId?: string;
  rowIndex?: number;
  recordRefKey?: string;
  dbTableType?: number;
  dbIndex?: number;
}

export interface DbSearchResult {
  refKey: string;
  uid: number;
  name: string;
  tableType: number;
  dbIndex?: number;
  isFemale?: boolean;
}

export interface DbSearchResponse {
  ok: boolean;
  tableType: number;
  query: string;
  count: number;
  results: DbSearchResult[];
  error?: string;
}

export interface SwapPlayersRequest {
  personARefKey: string;
  personBRefKey: string;
}

export interface SwapPlayersResponse {
  ok: boolean;
  personAName?: string;
  personBName?: string;
  clubAName?: string;
  clubBName?: string;
  code?: string;
  error?: string;
}

export interface PersonSeasonStats {
  ok: boolean;
  uid: number;
  name: string;
  isGoalkeeper: boolean;
  season: {
    apps: number;
    starts: number;
    subs: number;
    minutes: number;
    goals: number;
    assists: number;
    avgRating: number;
    xg: number;
    xa: number;
    goalsPer90: number;
    assistsPer90: number;
    potm: number;
    yellowCards: number;
    redCards: number;
    passPct: number;
    shotOnTargetPct: number;
    tacklePct: number;
    headerPct: number;
    keyPasses: number;
    chancesCreated: number;
    dribbles: number;
    interceptions: number;
    clearances: number;
    cleanSheets: number;
    conceded: number;
    totalSaves: number;
    savePct: number;
    xgPrevented: number;
    penaltiesScored: number;
    penaltiesSaved: number;
  };
  lastFive: {
    rating: number;
    goals: number;
    assists: number;
    cleanSheets: number;
  };
  career: {
    apps: number;
    goals: number;
    intlCaps: number;
    intlGoals: number;
    seasonIntlApps: number;
    seasonIntlGoals: number;
  };
  error?: string;
}

export interface YouthIntakeInfo {
  ok: boolean;
  clubName: string;
  daysUntilIntake: number;
  intakeDate: string;
  feedback: string;
  level: number;
  rating: number;
  setupCategory: string;
  candidatesCount: number;
  grade: string;
  status: string;
  previewTitle: string;
  previewDescription: string;
  error?: string;
}

export interface ShortlistSummary {
  index: number;
  name: string;
  countText: string;
  isActive: boolean;
  isDefault: boolean;
}

export interface ShortlistResponse {
  ok: boolean;
  kind: "player" | "staff";
  shortlists: ShortlistSummary[];
  selectedIndex: number;
  count: number;
  items: ScanItem[];
  error?: string;
}

export interface AttrFilterRule {
  attrKey: string;
  min: number;
}

export interface MassEditTarget {
  refKey: string;
  uid: number;
  name: string;
  kind: "person" | "club";
  isStaff?: boolean;
  ca?: number;
  pa?: number;
}

// ---------------------------------------------------------------------------
// FM27 Studio v5.0 Types (Club Audit, Similar Players, Opposition, Dev Tracker)
// ---------------------------------------------------------------------------

export interface ClubAuditPlayer {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  ca: number;
  pa: number;
  condition: number;
  sharpness: number;
  fatigue: number;
  morale: number;
  moraleText: string;
  isInjured: boolean;
  injuryText: string;
  suspensions: number;
  injuryProneness: number;
  wage: number;
  marketValue: number;
  valueText: string;
  releaseClause: number;
  contractExpiry: string;
  contractMonthsLeft: number;
  willLeave: boolean;
  unhappy: boolean;
}

export interface ClubAuditResponse {
  ok: boolean;
  clubName: string;
  gameDate: string;
  count: number;
  players: ClubAuditPlayer[];
  error?: string;
}

export interface SimilarPlayerMatch {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  isFemale?: boolean;
  position: string;
  nationality: string;
  clubName: string;
  ca: number;
  pa: number;
  wage: number | string;
  value: string;
  contractExpiry: string;
  similarityPct: number;
  topMatchingAttrs: Array<{ key: string; sourceVal: number; targetVal: number }>;
}

export interface SimilarPlayersResponse {
  ok: boolean;
  ramTurbo?: boolean;
  ramScanMs?: number;
  elapsedMs?: number;
  source: {
    refKey: string;
    uid: number;
    name: string;
    age: number;
    position: string;
    isGoalkeeper: boolean;
    isFemale?: boolean;
    ca: number;
    pa: number;
  };
  scanned: number;
  eliteClubsScanned?: number;
  bandsScanned?: number;
  count: number;
  matches: SimilarPlayerMatch[];
  error?: string;
}

export interface OppositionPlayer {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  isGoalkeeper: boolean;
  ca: number;
  pa: number;
  condition: number;
  sharpness: number;
  fatigue: number;
  morale: number;
  moraleText: string;
  isInjured: boolean;
  injuryText: string;
  suspensions: number;
  composure: number;
  bravery: number;
  concentration: number;
  anticipation: number;
  pace: number;
  acceleration: number;
  finishing: number;
  importantMatches: number;
  consistency: number;
  dirtiness: number;
  injuryProneness: number;
}

export interface OppositionScoutResponse {
  ok: boolean;
  club: {
    refKey: string;
    uid: number;
    name: string;
    reputation: number;
    managerName: string;
    managerCa: number;
  };
  count: number;
  players: OppositionPlayer[];
  ramTurbo?: {
    used: boolean;
    ramHits: number;
    total: number;
    elapsedMs: number;
  };
  error?: string;
}

export interface DevSnapshot {
  id: string;
  saveGuid: number;
  uid: number;
  refKey: string;
  name: string;
  gameDate: string;
  capturedAt: number;
  ca: number;
  pa: number;
  age?: number;
  attrs: Record<string, number>;
}

// ---------------------------------------------------------------------------
// FM27 Studio v6.2 Direct RAM Multi-Person Batch Types (POST /api/ram/batch)
// ---------------------------------------------------------------------------

export type RamDirectBatchMode = "set" | "enforce_min" | "enforce_max" | "read";

export interface RamDirectBatchEdit {
  key: string;
  refKey: string;
  uid: number;
  sectionGroup: string;
  path: string;
  name: string;
  value: string;
  mode?: RamDirectBatchMode;
  expectedPrev?: string;
}

export interface RamDirectBatchItemResult {
  key: string;
  ok: boolean;
  written: boolean;
  skipped: boolean;
  fallbackNeeded: boolean;
  previousValue?: string;
  value?: string;
  displayValue?: string;
  engine?: string;
  code?: string;
  error?: string;
}

export interface RamDirectBatchResponse {
  ok: boolean;
  applied: number;
  skipped: number;
  fallbackNeeded: number;
  total: number;
  elapsedMs: number;
  results: RamDirectBatchItemResult[];
  code?: string;
  error?: string;
}

// ---------------------------------------------------------------------------
// FM27 Studio v6.3 Diagnostics, Telemetry & Storage Health Types
// ---------------------------------------------------------------------------

export interface RamSessionAudit {
  canonicalId: string;
  uid: number;
  dbIdx: number;
  resolved: boolean;
  ramClass?: string;
  subObjOffset?: number;
  playerScaled?: boolean;
  nonPlayerScaled?: boolean;
  mappedFields?: number;
  matchedFields?: number;
  mismatchCount?: number;
  mismatches?: string[];
  error?: string;
}

export interface RamDiagnosticsResponse {
  ok: boolean;
  ready: boolean;
  moduleBase: string;
  resolutionMs: number;
  databaseRva: string;
  personTableOffset: number;
  personTableVecOffset: number;
  peopleCount: number;
  writes: number;
  fallbacks: number;
  error: string;
  lastFallback: string;
  circuitOpen?: boolean;
  circuitReason?: string;
  quarantineCount?: number;
  quarantinedFields?: string[];
  ramWritesDisabled?: boolean;
  sessionAudit?: RamSessionAudit;
}

export interface BridgeLogResponse {
  ok: boolean;
  count: number;
  lines: string[];
  logPath?: string;
  error?: string;
}

export interface ClientBridgeTelemetryEntry {
  id: number;
  method: string;
  path: string;
  ok: boolean;
  elapsedMs: number;
  ramTurbo?: boolean;
  error?: string;
  at: number;
}

export interface RustBridgeTelemetryEntry {
  method: string;
  path: string;
  statusCode: number;
  elapsedMs: number;
  reusedConn: boolean;
  ok: boolean;
  error?: string;
  timestampMs: number;
}

export interface RustBridgeTelemetryResponse {
  ok: boolean;
  totalRequests: number;
  reusedConnections: number;
  reuseRatePct: number;
  avgElapsedMs: number;
  recent: RustBridgeTelemetryEntry[];
}

export interface StorageStoreHealth {
  name: string;
  exists: boolean;
  sizeBytes: number;
  backupCount: number;
  modifiedMs: number;
}

export interface StorageHealthResponse {
  ok: boolean;
  dataDir: string;
  stores: StorageStoreHealth[];
}

export interface ForcedResultItem {
  index: number;
  refKey: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  date: string;
  competition: string;
}

export interface ForcedResultsResponse {
  ok: boolean;
  available: boolean;
  maxIndex?: number;
  items: ForcedResultItem[];
  error?: string;
}

export interface StoreItemEntry {
  id: number;
  refKey: string;
  name: string;
  description: string;
  status: string;
  unlocked: boolean;
  applied: boolean;
}

export interface StoreItemsResponse {
  ok: boolean;
  items: StoreItemEntry[];
  error?: string;
}

export interface ClubBudgetAdjustmentInfo {
  canEdit: boolean;
  canUp: boolean;
  canDown: boolean;
  sliderValue: number;
  editedTransfer: number;
  editedWage: number;
  spendText: string;
  ffpText: string;
  boardText: string;
}

export interface ClubAffiliateItem {
  index: number;
  refKey: string;
  uid: number;
  name: string;
  linkType: string;
  annualFee: number;
  canCancel: boolean;
}

export interface ClubVisionObjectiveItem {
  index: number;
  refKey: string;
  title: string;
  importance: string;
  status: string;
}

export interface ClubExtrasResponse {
  ok: boolean;
  clubName?: string;
  budgetAdjustment: ClubBudgetAdjustmentInfo | null;
  boardObjectives: ClubVisionObjectiveItem[];
  affiliates: ClubAffiliateItem[];
  error?: string;
}

export interface YouthBoostResponse {
  ok: boolean;
  candidates?: number;
  boostedPlayers?: number;
  applied?: number;
  targetPa?: number;
  maxAge?: number;
  message?: string;
  error?: string;
}
