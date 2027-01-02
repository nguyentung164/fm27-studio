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
  | "chronicle"
  | "sandbox"
  | "vault"
  | "autosim"
  | "training"
  | "intel"
  | "inbox"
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

export interface AutoSimStatusFragment {
  running: boolean;
  paused: boolean;
  status: string;
  stopReason?: string;
  waitingKind?: string;
  waitingTitle?: string;
  daysAdvanced?: number;
  matchesSimulated?: number;
  tasksResolved?: number;
  turboActive?: boolean;
  canInstantResult?: boolean;
  isSaving?: boolean;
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
  autoSim?: AutoSimStatusFragment;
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
  isNewgen?: boolean;
  isFemale?: boolean;
  languages?: SpokenLanguageItem[];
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

export interface CoachingAssignmentsResponse {
  ok: boolean;
  clubUid?: number;
  /** Coaches FM27 lists in the team's coach assignment table. */
  assignableCoachUids?: number[];
  categories?: Array<{
    id: string;
    /** FM27's category code for EventFmx(Un)AssignCoach. */
    catg?: number;
    /** Lead coach rating on FM27's 0–20 scale (4 points per star). */
    rating?: number | null;
    stars: number | null;
    workload: "light" | "average" | "heavy" | "very_heavy" | null;
    /** Coaches FM27 currently assigns to this category. */
    coachUids?: number[];
  }>;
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

export interface ActionInspectFieldValue {
  type?: string;
  str?: string;
  num?: number;
}

export interface ActionInspectItem {
  text?: ActionInspectFieldValue;
  tick?: ActionInspectFieldValue;
  hint?: ActionInspectFieldValue;
  even?: ActionInspectFieldValue;
  "726j"?: ActionInspectFieldValue;
  acdt?: {
    tick?: ActionInspectFieldValue;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface ActionInspectResponse {
  ok: boolean;
  inspect?: boolean;
  action?: string;
  items?: ActionInspectItem[];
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
  isNewgen?: boolean;
  attrValues?: Record<string, number>;
  languages?: SpokenLanguageItem[];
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
  isKitColor?: boolean;
  isKitField?: boolean;
  fieldType?: number;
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

export interface InterestedClubEntry {
  refKey: string;
  uid: number;
  name: string;
}

export interface EntityResponse {
  kind: EntityKind;
  refKey: string;
  uid: number;
  name: string;
  isPlayer?: boolean;
  isStaff?: boolean;
  isFemale?: boolean;
  isNewgen?: boolean;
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
  maxEscSlots?: number;
  interestedClubs?: InterestedClubEntry[];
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

export type WagePeriod = "weekly" | "monthly" | "yearly";
export type HeightUnit = "cm" | "ft";
export type WeightUnit = "kg" | "lbs";

export interface AppSettings {
  dark: boolean;
  accent: ThemeAccent;
  instantMode: boolean;
  freezeAutoEnabled: boolean;
  freezeIntervalSec: number;
  readOnlyMode?: boolean;
  ramWritesDisabled?: boolean;
  wagePeriod?: WagePeriod;
  heightUnit?: HeightUnit;
  weightUnit?: WeightUnit;
  autoSnapshotEnabled?: boolean;
  freezeAutoMigratedV2?: boolean;
  onboardingCompleted?: boolean;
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

export interface TableRowMutationResult {
  ok: boolean;
  op?: TableRowOp | string;
  tableId?: string;
  beforeRowCount?: number;
  rowCount?: number;
  code?: string;
  error?: string;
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

export type RamDirectBatchMode =
  | "set"
  | "enforce_exact"
  | "enforce_min"
  | "enforce_max"
  | "read";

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

// ---------------------------------------------------------------------------
// FM27 Studio v7.0 Extended Multi-Table RAM Turbo & Native Actions (A.2–A.5 + Part B)
// ---------------------------------------------------------------------------

export type ExtendedRamEntityKind =
  | "club"
  | "nation"
  | "stadium"
  | "competition"
  | "person_ext";

export type ExtendedRamMode =
  | "read"
  | "set"
  | "add"
  | "enforce_min"
  | "enforce_max";

export interface RamTableSlotInfo {
  ready: boolean;
  count: number;
  tableOffset: number;
  vecOffset: number;
}

export interface RamTablesStatusResponse {
  ok: boolean;
  ready: boolean;
  ramWritesDisabled?: boolean;
  circuitOpen?: boolean;
  resolutionMs?: number;
  writes?: number;
  tables: {
    person?: RamTableSlotInfo;
    club?: RamTableSlotInfo;
    nation?: RamTableSlotInfo;
    stadium?: RamTableSlotInfo;
    competition?: RamTableSlotInfo;
  };
  supportedFields?: Record<string, string[]>;
  error?: string;
}

export interface ExtendedRamBatchItem {
  key?: string;
  uid: number;
  dbIndex?: number;
  field: string;
  value?: string | number | boolean;
  mode?: ExtendedRamMode;
}

export interface ExtendedRamBatchItemResult {
  key: string;
  uid: number;
  dbIndex: number;
  field: string;
  mode: string;
  ok: boolean;
  written: boolean;
  skipped: boolean;
  fallbackNeeded: boolean;
  previousValue: string;
  value: string;
  error: string;
}

export interface ExtendedRamBatchResponse {
  ok: boolean;
  engine: string;
  entityKind: string;
  readCount: number;
  applied: number;
  skipped: number;
  fallbackNeeded: number;
  total: number;
  elapsedMs: number;
  error?: string;
  results: ExtendedRamBatchItemResult[];
}

export interface RamEntitySearchHit extends DbSearchResult {
  metric?: number;
}

export interface RamEntitySearchResponse {
  ok: boolean;
  engine: string;
  entityKind: string;
  tableType?: number;
  query: string;
  elapsedMs?: number;
  count: number;
  results: RamEntitySearchHit[];
  error?: string;
}

export type TransferActionOp =
  | "immediate_transfer"
  | "auto_extend_contract"
  | "set_playing_time"
  | "set_transfer_status"
  | "remove_transfer_list"
  | "remove_loan_list"
  | "set_for_release"
  | "release_on_free"
  | "set_dof_renewal"
  | "move_club_squad"
  | "move_to_affiliate"
  | "move_to_child_affiliate"
  | "available_reserves"
  | "offer_trial"
  | "loan_one_match"
  | "make_buyback_offer"
  | "allow_leave"
  | "recall_holiday"
  | "discipline_player"
  | "persuade_agent"
  | "ask_agent_renewal"
  | "ask_agent_offer_clubs"
  | "ask_intermediary"
  | "ask_agent_interest"
  | "event_immediate_transfer"
  | "withdraw_transfer_offer"
  | "remove_loan_to_buy_fees"
  | "remove_exchange_players"
  | "withdraw_contract_neg"
  | "dof_negotiate_contract"
  | "event_set_for_release"
  | "delay_one_week"
  | "delay_end_current_season"
  | "delay_end_new_season"
  | "discard_all_agent_offers";

export type InteractionActionOp =
  | "praise_performance"
  | "praise_training"
  | "praise_loan"
  | "praise_conduct"
  | "praise_international"
  | "warn_performance"
  | "warn_training"
  | "warn_loan"
  | "warn_conduct"
  | "warn_remove_captaincy"
  | "talk_unhappy_teammate"
  | "rest_player"
  | "talk_injury"
  | "team_meeting"
  | "select_captain"
  | "select_vice_captain"
  | "board_request"
  | "request_increase_budgets"
  | "request_affiliate"
  | "request_senior_affiliate"
  | "request_manager_contract"
  | "quick_pick_captain"
  | "quick_pick_penalty"
  | "press_send_assistant"
  | "press_no_comment"
  | "press_storm_out"
  | "press_early_exit"
  | "propose_affiliate"
  | "cancel_affiliate_proposal"
  | "bonus_league_high"
  | "bonus_league_normal"
  | "bonus_league_low"
  | "bonus_cup_high"
  | "bonus_cup_normal"
  | "bonus_cup_low"
  | "bonus_continental_high"
  | "bonus_continental_normal"
  | "bonus_continental_low"
  | "code_of_conduct_inc"
  | "code_of_conduct_dec"
  | "resp_take_control"
  | "resp_delegate_recommended"
  | "auto_assign_coaches"
  | "auto_assign_individual_training"
  | "take_control_general_training"
  | "take_control_player_training";

export type ScoutingActionOp =
  | "debug_scout_player"
  | "create_recruitment_focus"
  | "edit_scouting_range"
  | "quick_scout_club"
  | "quick_scout_nation"
  | "squad_planner_add_club"
  | "squad_planner_add_nation"
  | "call_up_national"
  | "add_nation_shortlist"
  | "remove_nation_shortlist"
  | "offer_staff_national_job"
  | "set_intl_instructions"
  | "national_training_intensity"
  | "commit_to_nation"
  | "move_other_national_team"
  | "prioritise_scout_player"
  | "cancel_scout_player"
  | "prioritise_scout_team"
  | "cancel_scout_team"
  | "scouting_acknowledge"
  | "scouting_discard"
  | "create_recommended_focus"
  | "dof_create_group"
  | "dof_delete_group"
  | "dof_rename_group"
  | "dof_add_target"
  | "dof_remove_target"
  | "squad_planner_ask_assistant"
  | "squad_planner_copy"
  | "squad_planner_import"
  | "training_set_intensity"
  | "training_clear_schedule"
  | "training_confirm_schedule"
  | "training_create_custom"
  | "training_save_custom"
  | "training_delete_custom"
  | "training_bulk_intensity"
  | "training_bulk_focus"
  | "training_bulk_position"
  | "training_bulk_oop"
  | "training_set_availability";

export type WorldActionOp =
  | "go_on_holiday"
  | "propose_friendly"
  | "keep_retired_data"
  | "export_team"
  | "mark_all_messages_read"
  | "mark_all_messages_unread"
  | "continue_game"
  | "force_continue_all"
  | "break_processing"
  | "confirm_arrange_friendly"
  | "cancel_friendly"
  | "confirm_detail_levels"
  | "set_match_rules"
  | "reset_iae_consumables"
  | "trigger_pivotal_moment"
  | "change_language"
  | "import_shortlist"
  | "confirm_save_game"
  | "apply_all_advice"
  | "acknowledge_all_advice";

export interface NativeActionBatchResponse extends ActionResponse {
  op?: string;
  event?: string;
  dispatched?: number;
  scouted?: number;
  failed?: number;
  total?: number;
}

export interface RamStadiumStandInfo {
  index: number;
  id: "north" | "ne" | "east" | "se" | "south" | "sw" | "west" | "nw";
  label: string;
  capacity: number;
  age: number;
  condition: number;
  exists: boolean;
  isSeated: boolean;
  inUse: boolean;
  hasTunnel: boolean;
  hasRoof: boolean;
  rawFlags: number;
  editable: boolean;
}

export interface RamStadiumDetailResponse {
  ok: boolean;
  engine?: string;
  uid: number;
  dbIndex?: number;
  name: string;
  hasStandsData: boolean;
  metrics?: {
    capacity: number;
    seatingCapacity: number;
    usedCapacity: number;
    expansionCapacity: number;
    covered: boolean;
    undersoilHeating: boolean;
    retractableRoof: boolean;
    pitchLengthDm: number;
    pitchWidthDm: number;
    intlLengthDm: number;
    intlWidthDm: number;
    minLengthDm: number;
    minWidthDm: number;
    maxLengthDm: number;
    maxWidthDm: number;
    pitchCondition: number;
    decay: number;
  };
  stands: RamStadiumStandInfo[];
  error?: string;
}

export interface RamStadiumStandsWriteRequest {
  uid: number;
  dbIndex?: number;
  syncTotalCapacity?: boolean;
  stands: Array<{
    id: string;
    index?: number;
    capacity?: number;
    hasRoof?: boolean;
    isSeated?: boolean;
    hasTunnel?: boolean;
  }>;
}

export interface RamStadiumStandsWriteResponse {
  ok: boolean;
  engine?: string;
  uid?: number;
  applied?: number;
  skipped?: number;
  error?: string;
}

export type RamClubTeamActionOp =
  | "inspire_all"
  | "heal_all"
  | "unban_all"
  | "destroy_all"
  | "max_tactics"
  | "max_cohesion";

export interface RamClubTeamPlayer {
  refKey: string;
  uid: number;
  name: string;
  ca: number;
  pa: number;
  age: number;
  position: string;
  morale: number;
  sharpness: number;
  condition: number;
  fatigue: number;
  value?: string;
  wage?: number;
  isGoalkeeper: boolean;
  isFemale: boolean;
  isNewgen: boolean;
  isCaptain: boolean;
  isViceCaptain: boolean;
}

export interface RamClubTeam {
  id: string;
  index: number;
  teamDbIndex: number;
  uid: number;
  teamType: number;
  name: string;
  category: "senior" | "u21" | "u19" | "women" | "reserves" | "other";
  isFemale: boolean;
  reputation: number;
  familiarity: number | null;
  cohesion: number | null;
  players: RamClubTeamPlayer[];
}

export interface RamClubTeamsResponse {
  ok: boolean;
  engine?: string;
  clubUid: number;
  clubDbIndex?: number;
  womenClubUid?: number;
  elapsedMs?: number;
  teams: RamClubTeam[];
  error?: string;
}

export interface RamClubTeamActionResponse {
  ok: boolean;
  engine?: string;
  action?: string;
  affected?: number;
  injuriesCleared?: boolean;
  teamDbIndex?: number;
  error?: string;
}

export interface SpokenLanguageItem {
  dbIndex: number;
  uid: number;
  name: string;
  refKey: string;
  proficiency: number;
  cannotSpeak: boolean;
}

export interface RamLanguageEntry {
  dbIndex: number;
  uid: number;
  name: string;
  refKey: string;
}

export interface RamLanguagesResponse {
  ok: boolean;
  source?: string;
  count: number;
  languages: RamLanguageEntry[];
  error?: string;
}

export interface RamPersonLanguagesItem {
  uid: number;
  dbIndex: number;
  refKey: string;
  primaryLanguageIndex: number;
  primaryLanguageName: string;
  languages: SpokenLanguageItem[];
  error?: string;
}

export interface RamPersonLanguagesResponse {
  ok: boolean;
  source?: string;
  count: number;
  elapsedMs?: number;
  items: RamPersonLanguagesItem[];
  error?: string;
}

export interface BulkAddLanguageRequest {
  refKeys: string[];
  languageRefKey?: string;
  languageDbIndex?: number;
  proficiency?: number;
}

export interface BulkAddLanguageResultItem {
  refKey: string;
  name?: string;
  status: "added" | "skipped" | "failed" | string;
  reason?: string;
  error?: string;
}

export interface BulkAddLanguageResponse {
  ok: boolean;
  languageRefKey?: string;
  languageDbIndex?: number;
  proficiency?: number;
  total: number;
  added: number;
  skipped: number;
  failed: number;
  cancelled?: boolean;
  elapsedMs?: number;
  results: BulkAddLanguageResultItem[];
  code?: string;
  error?: string;
}

export interface RamInjuryEntry {
  dbIndex: number;
  uid: number;
  name: string;
  shortName?: string;
  minDays?: number;
  extraDays?: number;
  maxDays?: number;
  category?: number;
  seriousness?: number;
  severity?: number;
  contagious?: boolean;
  isRecurring?: boolean;
  refKey: string;
}

export interface RamInjuriesResponse {
  ok: boolean;
  source?: string;
  elapsedMs?: number;
  count: number;
  injuries: RamInjuryEntry[];
  error?: string;
}

export interface RamClubFinancesResponse {
  ok: boolean;
  source?: string;
  clubUid?: number;
  clubDbIndex?: number;
  elapsedMs?: number;
  balance?: number;
  transferBudget?: number;
  wageBudget?: number;
  sugarDaddy?: number;
  transferEmbargoType?: number;
  inAdministration?: boolean;
  avgTicketPrice?: number;
  avgSeasonTicketPrice?: number;
  corporateFacilities?: number;
  trainingFacilities?: number;
  youthFacilities?: number;
  juniorCoaching?: number;
  youthRecruitment?: number;
  youthImportance?: number;
  clubMorale?: number;
  seasonTicketHolders?: number;
  socialMediaFollowers?: number;
  avgAttendance?: number;
  minAttendance?: number;
  maxAttendance?: number;
  worldReputation?: number;
  reputation?: number;
  error?: string;
}

export type RamContractClauseCategory =
  | "release_clause"
  | "wage_clause"
  | "extension"
  | "sell_on"
  | "bonus"
  | "other";

export interface RamContractClauseEntry {
  typeId: number;
  code: string;
  category: RamContractClauseCategory;
  label: string;
  value: number;
  subValue?: number | null;
  flags: number;
  isReleaseClause: boolean;
}

export interface RamReleaseClauseHit {
  refKey: string;
  uid: number;
  dbIndex: number;
  name: string;
  age: number;
  dobIso?: string;
  ca: number;
  pa: number;
  headroom: number;
  clubUid: number;
  clubDbIndex: number;
  clubRefKey: string;
  clubName: string;
  weeklyWage: number;
  expiryDateIso: string;
  isNewgen: boolean;
  isFemale?: boolean;
  clauseTypeId: number;
  clauseCode: string;
  clauseLabel: string;
  releaseFee: number;
  flags: number;
  professionalism?: number;
  ambition?: number;
  consistency?: number;
  importantMatches?: number;
  injuryProneness?: number;
}

export interface RamReleaseClausesResponse {
  ok: boolean;
  source?: string;
  elapsedMs?: number;
  scannedPersons?: number;
  matchedTotal?: number;
  count: number;
  items: RamReleaseClauseHit[];
  error?: string;
}

export interface RamNationClubItem {
  refKey: string;
  uid: number;
  dbIndex: number;
  name: string;
  shortName: string;
  nationUid: number;
  isFemale: boolean;
  reputation: number;
  worldReputation: number;
  balance: number | null;
  transferBudget: number | null;
  wageBudget: number | null;
  trainingFacilities: number | null;
  youthFacilities: number | null;
  juniorCoaching: number | null;
  youthRecruitment: number | null;
}

export interface RamNationClubsResponse {
  ok: boolean;
  source?: string;
  nationUid: number;
  gender?: "all" | "male" | "female";
  elapsedMs?: number;
  scannedClubs?: number;
  totalMatched?: number;
  maleCount?: number;
  femaleCount?: number;
  count: number;
  clubs: RamNationClubItem[];
  error?: string;
}

export interface RamPersonContractSnapshot {
  contractKind?: string;
  clubName?: string;
  clubUid?: number;
  clubDbIndex?: number;
  clubRefKey?: string;
  weeklyWage?: number;
  annualWage?: number;
  isRolling?: boolean;
  startDateIso?: string;
  expiryDateIso?: string;
  transferType?: number;
  squadNumber?: number | null;
  job?: number | null;
  squadStatus?: number | null;
  bonusCount?: number | null;
  clauseCount?: number | null;
  minReleaseFee?: number | null;
  clauses?: RamContractClauseEntry[];
  bonuses?: RamContractClauseEntry[];
  releaseClauses?: RamContractClauseEntry[];
  [key: string]: unknown;
}

export interface RamPersonRelationshipEntry {
  targetKind?: number;
  relationshipType?: number;
  entityKind?: string;
  targetDbIndex?: number;
  targetUid?: number;
  targetRefKey?: string;
  [key: string]: unknown;
}

export interface RamPersonIntelResponse {
  ok: boolean;
  source?: string;
  uid?: number;
  dbIndex?: number;
  refKey?: string;
  ramClass?: string;
  isNewgen?: boolean;
  elapsedMs?: number;
  primaryLanguageName?: string;
  languages?: SpokenLanguageItem[];
  extended?: Record<string, unknown>;
  contract?: RamPersonContractSnapshot | null;
  secondaryContract?: RamPersonContractSnapshot | null;
  relationships?: {
    count: number;
    entries: RamPersonRelationshipEntry[];
  };
  error?: string;
}

// ---------------------------------------------------------------------------
// FM27 Studio v7.2 — Pro Analytics, Custom Weights, Saved Scout & Chronicle
// ---------------------------------------------------------------------------

export type StudioStoreName =
  | "chronicle.json"
  | "scout_filters.json"
  | "role_weights.json"
  | "alerts.json"
  | "scenario.json"
  | "autosim.json";

export interface CustomWeightProfile {
  id: string;
  name: string;
  description?: string;
  positionGroup: "ALL" | "GK" | "DEF" | "MID" | "ATT";
  /** For positionGroup="ALL": automatically exclude cross-line irrelevant stats (e.g. tackling on ST, finishing on CB). Defaults to true. */
  autoRoleFilter?: boolean;
  /** Attribute key (e.g. "pace", "acceleration", "passing") -> weight 0..5 */
  weights: Record<string, number>;
  updatedAt: string;
}

export type ScoutRuleField =
  | "age"
  | "ca"
  | "pa"
  | "headroom"
  | "wage"
  | "metaScore"
  | "position"
  | "nationality"
  | "club"
  | "isNewgen"
  | "contractMonths"
  | "attr";

export type ScoutRuleOp =
  | "gte"
  | "lte"
  | "eq"
  | "neq"
  | "contains"
  | "is_true"
  | "is_false";

export interface ScoutQueryRule {
  id: string;
  field: ScoutRuleField;
  attrKey?: string;
  op: ScoutRuleOp;
  value: string;
}

export interface ScoutQueryGroup {
  logic: "AND" | "OR";
  rules: ScoutQueryRule[];
}

export interface SavedScoutFilter {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  /** Standard ScoutFilters snapshot (nullable/partial for forward compatibility) */
  baseFilters?: Record<string, unknown>;
  /** Optional custom AND/OR rule group evaluated on scan results */
  queryGroup?: ScoutQueryGroup;
  /** Optional relationship filter (e.g. likes user's club or manager UID) */
  favorsClubUid?: number;
  favorsPersonUid?: number;
}

export interface SeasonArchiveTopPlayer {
  uid: number;
  refKey: string;
  name: string;
  position: string;
  age?: number;
  ca: number;
  pa: number;
  goals?: number;
  assists?: number;
  avgRating?: number;
}

export interface SeasonArchiveRecord {
  id: string;
  saveGuid: number;
  seasonLabel: string;
  capturedDate: string;
  capturedAt: string;
  clubName: string;
  clubUid?: number;
  managerName?: string;
  squadCount: number;
  avgCa: number;
  avgPa: number;
  avgAge: number;
  totalWeeklyWage?: number;
  clubBalance?: number;
  transferBudget?: number;
  leaguePosition?: string;
  topPlayers: SeasonArchiveTopPlayer[];
  notes?: string;
}

export interface TrophyEntry {
  id: string;
  saveGuid: number;
  seasonLabel: string;
  competitionName: string;
  clubName: string;
  tier: "continental" | "domestic_league" | "domestic_cup" | "super_cup" | "international" | "other";
  wonDate?: string;
  notes?: string;
}

export interface SaveDiaryEntry {
  id: string;
  saveGuid: number;
  gameDate: string;
  createdAt: string;
  title: string;
  category: "milestone" | "transfer" | "tactics" | "youth" | "match" | "note";
  body: string;
}

export interface SaveChallengeItem {
  id: string;
  saveGuid: number;
  templateId: string;
  title: string;
  description: string;
  completed: boolean;
  completedDate?: string;
}

export interface CareerChronicleStore {
  seasons: SeasonArchiveRecord[];
  trophies: TrophyEntry[];
  diary: SaveDiaryEntry[];
  challenges: SaveChallengeItem[];
}

// ---------------------------------------------------------------------------
// FM27 Studio v7.3 — AI Sporting Director Co-Pilot, Live Alerts & Sandbox
// ---------------------------------------------------------------------------

export type LiveAlertCategory =
  | "contract"
  | "development"
  | "intake"
  | "release_clause"
  | "injury";

export type LiveAlertSeverity = "critical" | "warning" | "info" | "opportunity";

export interface LiveAlertItem {
  id: string;
  category: LiveAlertCategory;
  severity: LiveAlertSeverity;
  title: string;
  detail: string;
  badge?: string;
  createdAt: string;
  entityRefKey?: string;
  entityName?: string;
  entityKind?: EntityKind;
  targetTab?: NavTab;
}

export interface LiveAlertPrefs {
  enabled: boolean;
  categories: Record<LiveAlertCategory, boolean>;
  maxReleaseFee: number;
  minReleaseClausePa: number;
  dismissedIds: string[];
  readIds: string[];
}

export interface LegendBlueprint {
  id: string;
  name: string;
  era: string;
  archetype: string;
  primaryPosition: string;
  isGoalkeeper?: boolean;
  recommendedAge: number;
  ca: number;
  pa: number;
  description: string;
  highlights: string[];
  /** Canonical RAM / field attribute keys mapped to target 1..20 values */
  attributes: Record<string, number>;
  /** Hidden mental/consistency keys (1..20) */
  hidden: {
    professionalism: number;
    ambition: number;
    pressure: number;
    consistency: number;
    importantMatches: number;
    injuryProneness: number;
    loyalty: number;
    temperament: number;
  };
  recommendedLanguages: string[];
}

export interface BuildANationSnapshot {
  id: string;
  saveGuid: number;
  nationUid: number;
  nationRefKey: string;
  nationName: string;
  capturedDate: string;
  capturedAt: string;
  clubsTracked: number;
  avgTrainingFacilities: number;
  avgYouthFacilities: number;
  avgJuniorCoaching: number;
  avgYouthRecruitment: number;
  domesticNewgenCount: number;
  avgTopNewgenPa: number;
  notes?: string;
}

export interface ScenarioStore {
  targetNationRefKey?: string;
  targetNationName?: string;
  targetNationUid?: number;
  snapshots: BuildANationSnapshot[];
}

/**
 * One player partnership remembered by the human manager (drives FM27's tactics-pitch
 * partnership lines). fields = raw int16 values from RAM:
 * [0],[1] role/position codes, [2] accumulated score, [3] games together, [4] goals for, [5] goals against.
 */
export interface PartnershipItem {
  index: number;
  uid1: number;
  dbIndex1: number;
  uid2: number;
  dbIndex2: number;
  name1?: string;
  name2?: string;
  pos1?: string;
  pos2?: string;
  fields: number[];
}

/** One cell of FM27's tactical analysis grid (Tactics screen "analysis" toggle). */
export interface TacticsGridPlayer {
  uid: number;
  name: string;
  score: number | null;
  position: number;
  text: string;
}

export interface TacticsGridCell {
  /** Depth band 0..5: 0 = own goal area, 5 = attacking third. */
  col: number;
  /** Lane 0..4 from left to right. */
  row: number;
  score: number | null;
  /** FM27 rating band (higher is better; 2 = "Vấn đề lớn"). */
  rating: number;
  secondary: number | null;
  flag: boolean;
  summary: string;
  players: TacticsGridPlayer[];
}

export interface TacticsGridResponse {
  ok: boolean;
  phase?: "ip" | "oop";
  tacticName?: string;
  cells: TacticsGridCell[];
  error?: string;
  code?: string;
}

// ===========================================================================
// Auto-Sim, Instant Result Pro, Go on Holiday Pro & Must-Respond Automation
// ===========================================================================

export type AutoSimMode = "autopilot" | "holiday";
export type AutoSimStopMode =
  | "date"
  | "days"
  | "matches"
  | "next_match_before"
  | "next_match_after"
  | "transfer_window"
  | "end_of_season"
  | "indefinite";
export type AutoSimLineupStrategy =
  | "keep"
  | "fix_unavailable"
  | "best_xi"
  | "rotated_slight"
  | "rotated_more"
  | "rotated_full"
  | "youngsters"
  | "smart_opponent";
export type AutoSimPressPolicy = "assistant" | "no_comment" | "early_exit" | "pause";
export type AutoSimSquadNumbersPolicy = "auto_number" | "pause";
export type AutoSimRegistrationPolicy = "auto_select" | "pause";
export type AutoSimCupDrawPolicy = "draw_all" | "pause";
export type AutoSimAdvicePolicy = "apply_all" | "acknowledge" | "ignore";
export type AutoSimTransferOfferPolicy = "pause" | "delay_week" | "reject_all";
export type AutoSimExpiringContractPolicy = "ignore" | "dof_negotiate" | "pause";
export type AutoSimCaptainPolicy = "quick_pick" | "pause";
export type AutoSimBonusPolicy = "high" | "normal" | "low" | "pause";
export type AutoSimInjuryTreatmentPolicy = "physio" | "specialist" | "injection" | "pause";
export type AutoSimUnknownFallback = "pause" | "holiday_1day";
export type AutoSimPresetId =
  | "matchday_turbo"
  | "smart_season"
  | "unattended_fast"
  | "holiday_pro";

export type PositionScoutProfileMode = "all" | "starter" | "wonderkid" | "bargain";

export interface PositionScoutIntent {
  id: number;
  positions: string[];
  slotCode?: string;
  slotLabel?: string;
  roleCode?: string;
  roleNameVi?: string;
  keyAttrKeys?: string[];
  referenceCa?: number;
  profileMode?: PositionScoutProfileMode;
  sourceTab?: "tactics" | "planner";
}

export interface AutoSimConfig {
  mode: AutoSimMode;
  stopMode: AutoSimStopMode;
  targetDate: string;
  targetDays: number;
  targetMatches: number;

  instantResultEnabled: boolean;
  lineupStrategy: AutoSimLineupStrategy;
  matchPlanIndex: number;
  applyOppInstructions: boolean;
  handOverTeamTalk: boolean;
  autoSkipPostMatch: boolean;

  pressPolicy: AutoSimPressPolicy;
  squadNumbersPolicy: AutoSimSquadNumbersPolicy;
  registrationPolicy: AutoSimRegistrationPolicy;
  cupDrawPolicy: AutoSimCupDrawPolicy;
  advicePolicy: AutoSimAdvicePolicy;
  transferOfferPolicy: AutoSimTransferOfferPolicy;
  expiringContractPolicy: AutoSimExpiringContractPolicy;
  captainPolicy: AutoSimCaptainPolicy;
  bonusPolicy: AutoSimBonusPolicy;
  injuryTreatmentPolicy: AutoSimInjuryTreatmentPolicy;
  dismissForcedScreens: boolean;
  markInboxRead: boolean;
  unknownTaskFallback: AutoSimUnknownFallback;

  stopBeforeBigMatch: boolean;
  stopOnKeyInjury: boolean;
  keyPlayerMinCa: number;
  stopOnLosingStreak: number;
  stopOnTransferOffer: boolean;
  stopOnYouthIntake: boolean;
  stopOnPivotalMoment: boolean;

  buffHealTeam: boolean;
  buffMaxFitness: boolean;
  buffRemoveBans: boolean;
  buffMaxMorale: boolean;
  buffOnlyCongested: boolean;

  turboDetailLevels: boolean;
  autoSaveBeforeStart: boolean;
  autoSaveEveryMatches: number;

  holidayUseCurrentTactics: boolean;
  holidayUseTeamSelection: boolean;
  holidayOnlySellListed: boolean;
  holidayTransferOffersType: number;
  holidayApplyForJobs: boolean;
  holidayApplyForJobsOption: number;
}

export interface AutoSimPreset {
  id: AutoSimPresetId;
  name: string;
  badge: string;
  subtitle: string;
  accent: "emerald" | "sky" | "violet" | "amber";
  patch: Partial<AutoSimConfig>;
}

export interface AutoSimDropdownOption {
  index: number;
  value: number;
  label: string;
}

export interface AutoSimNewsResponseButton {
  index: number;
  title: string;
  subtitle?: string;
  responseId: number;
  responseValue: number;
  actionId?: number;
  checked?: boolean;
}

export interface AutoSimLogEntry {
  seq: number;
  time: string;
  gameDate: string;
  kind: "info" | "action" | "match" | "task" | "warn" | "stop" | "buff" | "error" | string;
  title: string;
  detail: string;
}

export interface AutoPilotRuntimeSnapshot {
  running: boolean;
  paused: boolean;
  status: "idle" | "running" | "paused" | "waiting_user" | "completed" | "stopped" | "error" | string;
  stopReason: string;
  startDate: string;
  lastDate: string;
  daysAdvanced: number;
  matchesSimulated: number;
  tasksResolved: number;
  waitingKind: string;
  waitingTitle: string;
  turboActive: boolean;
  holidayBypassActive: boolean;
  config?: Partial<AutoSimConfig>;
  logs: AutoSimLogEntry[];
}

export interface AutoSimStateResponse {
  ok: boolean;
  error?: string;
  code?: string;
  gameDate: string;
  continueState: string;
  continueButtonText: string;
  mustRespondGrouping: number;
  classifiedKind: string;
  isProcessing: boolean;
  isWaiting: boolean;
  isDuringMatch: boolean;
  isViewingMatch: boolean;
  isOnHoliday: boolean;
  isProcessingInstantResult: boolean;
  hasTeamSelectionTask: boolean;
  hasImmediateTask: boolean;
  immediateTaskButtonText: string;
  immediateTaskTitle: string;
  immediateTaskBody?: string;
  immediateTaskNewsId: number;
  immediateTaskButtons?: AutoSimNewsResponseButton[];
  hasPivotalMoment: boolean;
  unreadMessages: number;
  agendaTaskCount: number;
  playersNeedNumbers: number;
  registration: {
    windowOpen: boolean;
    canConfirm: boolean;
    meetsRule: boolean;
    deadline: string;
    ruleText: string;
  };
  nextMatch: {
    opponent: string;
    competition: string;
    daysText: string;
    location: string;
    isBigMatch: boolean;
  };
  teamSelection: {
    canConfirm: boolean;
    valid: boolean;
    allFilled: boolean;
  };
  recentForm?: string[];
  detailLevels: {
    club: number;
    clubLabel: string;
    intl: number;
    intlLabel: string;
    turboActive: boolean;
  };
  autosaveText: string;
  holiday: {
    isOnHoliday: boolean;
    returnDateText: string;
    canConfirm: boolean;
    returnDateType: number;
    returnDays: number;
    useCurrentTactics: boolean;
    useTeamSelection: boolean;
    onlySellListed: boolean;
    applyForJobs: boolean;
    earliestDate: string;
    latestDate: string;
    returnOptions: AutoSimDropdownOption[];
    jobOptions: AutoSimDropdownOption[];
  };
  matchPlans: AutoSimDropdownOption[];
  autoPilot: AutoPilotRuntimeSnapshot;
}

export interface SimActionResult {
  ok: boolean;
  error?: string;
  code?: string;
  method?: string;
  summary?: string;
  action?: string;
  blocked?: boolean;
  waitingKind?: string;
  waitingTitle?: string;
  waitingButtonText?: string;
  message?: string;
  savingFirst?: boolean;
  alreadyQuitting?: boolean;
  previousSaveDate?: string;
  kind?: string;
  op?: string;
  turboActive?: boolean;
  club?: number;
  intl?: number;
  autoPilot?: AutoPilotRuntimeSnapshot;
}

export type SimContinueResponse = SimActionResult;

export interface GameLaunchStatus {
  ok: boolean;
  isRunning: boolean;
  pid?: number | null;
  detectedExePath: string;
  detectedArgs: string;
  detectedSource: "custom" | "shortcut" | "assets" | "standard" | "none" | string;
  customExePath: string;
  customArgs: string;
}

export interface LaunchGameResult {
  ok: boolean;
  launched: boolean;
  alreadyRunning: boolean;
  pid?: number | null;
  exePath: string;
  args: string;
  message: string;
}

export interface CloseGameResult {
  ok: boolean;
  closed: boolean;
  alreadyClosed: boolean;
  method: string;
  message: string;
}

export type BridgeSyncState =
  | "synced"
  | "ready_to_sync"
  | "waiting_for_game_close"
  | "needs_game_dir"
  | "needs_bepinex"
  | "ahead"
  | "no_bundled_dll";

export interface BridgeSyncStatus {
  ok: boolean;
  appVersion: string;
  bundledAvailable: boolean;
  bundledPath: string;
  bundledVersion: string;
  gameRoot: string;
  gameSource: "custom" | "shortcut" | "assets" | "standard" | "none" | string;
  bepinexInstalled: boolean;
  targetDllPath: string;
  installedExists: boolean;
  installedVersion: string;
  isUpToDate: boolean;
  isAhead: boolean;
  needsUpdate: boolean;
  gameRunning: boolean;
  canAutoSync: boolean;
  state: BridgeSyncState | string;
  message: string;
}

export interface BridgeSyncResult {
  ok: boolean;
  updated: boolean;
  alreadyUpToDate: boolean;
  waitingForGameClose: boolean;
  needsGameDir: boolean;
  needsBepinex: boolean;
  closedGame: boolean;
  targetDllPath: string;
  installedVersion: string;
  bundledVersion: string;
  message: string;
  status: BridgeSyncStatus;
}

export interface BepInExInstallProgress {
  stage: "downloading" | "verifying" | "extracting" | "syncing_bridge" | "done" | string;
  percent?: number | null;
  downloadedBytes: number;
  totalBytes?: number | null;
  message: string;
}

export interface InstallBepInExResult {
  ok: boolean;
  bepinexVersion: string;
  bridgeUpdated: boolean;
  bridgeVersion: string;
  gameRoot: string;
  message: string;
  status: BridgeSyncStatus;
}
