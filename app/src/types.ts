export type NavTab =
  | "dashboard"
  | "squad"
  | "editor"
  | "club"
  | "manager"
  | "database"
  | "compare"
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
}

export interface StaffResponse {
  ok: boolean;
  count: number;
  staff: StaffMember[];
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
}

export interface MovePersonResponse {
  ok: boolean;
  message?: string;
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
}

export type DatabaseScanItem = ScanItem;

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
  ca?: number;
  pa?: number;
  height?: number;
  squadNumber?: number;
  reputation?: number;
  balance?: number;
  transferBudget?: number;
  wageBudget?: number;
  fields: FieldItem[];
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
  createdAt: string;
  lastEnforcedAt?: string;
}

export interface AppSettings {
  dark: boolean;
  accent: ThemeAccent;
  instantMode: boolean;
  freezeAutoEnabled: boolean;
  freezeIntervalSec: number;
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
