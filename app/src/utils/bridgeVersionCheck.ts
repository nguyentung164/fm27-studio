export const EXPECTED_BRIDGE_VERSION = "7.3.2";

export const BRIDGE_DEPLOY_COMMAND =
  "powershell -ExecutionPolicy Bypass -File bridge\\build.ps1 -Deploy";

export const REQUIRED_V710_CAPABILITIES = [
  "ram_languages",
  "bulk_add_language",
  "contextual_db_search",
  "ram_injuries",
  "ram_club_finances",
  "ram_person_intel",
  "match_maps_pro",
  "transfer_intel_pro",
  "training_pro",
  "secret_intel_radar",
  "club_governance_pro",
  "touchline_console",
  "portal_inbox_pro",
] as const;

export type RequiredV710Capability =
  (typeof REQUIRED_V710_CAPABILITIES)[number];

export type BridgeVersionDriftKind =
  | "disconnected"
  | "ok"
  | "outdated"
  | "ahead"
  | "unknown";

export interface BridgeVersionDriftParams {
  bridgeVersion?: string | null;
  expectedVersion?: string;
  capabilities?: string[] | null;
  connected: boolean;
}

export interface BridgeVersionDriftStatus {
  status: BridgeVersionDriftKind;
  isOutdated: boolean;
  bridgeVersion: string;
  expectedVersion: string;
  missingCapabilities: string[];
  message: string;
  deployCommand: string;
}

const SEMVER_RX =
  /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/i;

/**
 * Parses a semver string (e.g. "7.1.0", "v7.1.0", "7.1", "7.1.0-beta.1")
 * into a `[major, minor, patch]` numeric tuple, or returns `null` if malformed.
 */
export function parseSemver(
  v: string | undefined | null
): [number, number, number] | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  if (!trimmed) return null;

  const match = SEMVER_RX.exec(trimmed);
  if (!match) return null;

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = match[3] !== undefined ? Number(match[3]) : 0;

  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch) ||
    major < 0 ||
    minor < 0 ||
    patch < 0
  ) {
    return null;
  }

  return [major, minor, patch];
}

/**
 * Compares two semver strings.
 * Returns `-1` if `a < b`, `0` if `a === b`, and `1` if `a > b`.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);

  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;

  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

/**
 * Evaluates live FM27StudioBridge.dll version & capability parity against
 * the expected App version (default `7.3.0`).
 */
export function evaluateBridgeVersionDrift(
  params: BridgeVersionDriftParams
): BridgeVersionDriftStatus {
  const expectedVersion =
    (params.expectedVersion ?? EXPECTED_BRIDGE_VERSION).trim().replace(/^v/i, "") ||
    EXPECTED_BRIDGE_VERSION;
  const cleanBridgeVersion = (params.bridgeVersion ?? "")
    .trim()
    .replace(/^v/i, "");

  if (!params.connected) {
    return {
      status: "disconnected",
      isOutdated: false,
      bridgeVersion: cleanBridgeVersion,
      expectedVersion,
      missingCapabilities: [],
      message: "Chưa kết nối tới FM27 Bridge.",
      deployCommand: BRIDGE_DEPLOY_COMMAND,
    };
  }

  const missingCapabilities: string[] = Array.isArray(params.capabilities)
    ? (() => {
        const capSet = new Set(
          params.capabilities
            .map((c) => (typeof c === "string" ? c.trim() : ""))
            .filter(Boolean)
        );
        return REQUIRED_V710_CAPABILITIES.filter((cap) => !capSet.has(cap));
      })()
    : [];

  const parsedBridge = parseSemver(cleanBridgeVersion);
  const parsedExpected = parseSemver(expectedVersion);

  if (!parsedBridge || !parsedExpected) {
    return {
      status: "unknown",
      isOutdated: false,
      bridgeVersion: cleanBridgeVersion,
      expectedVersion,
      missingCapabilities,
      message: cleanBridgeVersion
        ? `Không thể đọc định dạng phiên bản FM27StudioBridge.dll ("${cleanBridgeVersion}").`
        : "Không thể xác định phiên bản FM27StudioBridge.dll đang chạy.",
      deployCommand: BRIDGE_DEPLOY_COMMAND,
    };
  }

  const cmp = compareSemver(cleanBridgeVersion, expectedVersion);

  if (cmp < 0) {
    return {
      status: "outdated",
      isOutdated: true,
      bridgeVersion: cleanBridgeVersion,
      expectedVersion,
      missingCapabilities,
      message: `FM27StudioBridge.dll đang chạy là bản v${cleanBridgeVersion} (cần v${expectedVersion} để dùng đầy đủ sửa bảng, Ngôn ngữ & Học ngôn ngữ hàng loạt). Hãy đóng FM27 và chạy build.ps1 -Deploy.`,
      deployCommand: BRIDGE_DEPLOY_COMMAND,
    };
  }

  if (cmp === 0 && missingCapabilities.length > 0) {
    return {
      status: "outdated",
      isOutdated: true,
      bridgeVersion: cleanBridgeVersion,
      expectedVersion,
      missingCapabilities,
      message: `FM27StudioBridge.dll v${cleanBridgeVersion} đang thiếu ${missingCapabilities.length} năng lực của bản v${expectedVersion} (${missingCapabilities.join(", ")}). Hãy đóng FM27 và chạy build.ps1 -Deploy.`,
      deployCommand: BRIDGE_DEPLOY_COMMAND,
    };
  }

  if (cmp > 0) {
    return {
      status: "ahead",
      isOutdated: false,
      bridgeVersion: cleanBridgeVersion,
      expectedVersion,
      missingCapabilities,
      message: `FM27StudioBridge.dll (v${cleanBridgeVersion}) mới hơn phiên bản App mong đợi (v${expectedVersion}).`,
      deployCommand: BRIDGE_DEPLOY_COMMAND,
    };
  }

  return {
    status: "ok",
    isOutdated: false,
    bridgeVersion: cleanBridgeVersion,
    expectedVersion,
    missingCapabilities: [],
    message: `Đã đồng bộ App và FM27StudioBridge.dll v${cleanBridgeVersion}.`,
    deployCommand: BRIDGE_DEPLOY_COMMAND,
  };
}
