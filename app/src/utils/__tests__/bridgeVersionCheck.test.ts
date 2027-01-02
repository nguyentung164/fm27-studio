import { describe, expect, it } from "vitest";
import {
  BRIDGE_DEPLOY_COMMAND,
  compareSemver,
  evaluateBridgeVersionDrift,
  EXPECTED_BRIDGE_VERSION,
  parseSemver,
  REQUIRED_V710_CAPABILITIES,
} from "../bridgeVersionCheck";

describe("bridgeVersionCheck — Semver parsing, comparison & live drift detection", () => {
  describe("parseSemver", () => {
    it("parses standard semver strings with optional v prefix and prerelease metadata", () => {
      expect(parseSemver("7.1.0")).toEqual([7, 1, 0]);
      expect(parseSemver("v7.1.0")).toEqual([7, 1, 0]);
      expect(parseSemver("  V6.3.3  ")).toEqual([6, 3, 3]);
      expect(parseSemver("7.1")).toEqual([7, 1, 0]);
      expect(parseSemver("7.1.0-beta.2+build.9")).toEqual([7, 1, 0]);
    });

    it("returns null for empty, nullish, or malformed semver strings", () => {
      expect(parseSemver(undefined)).toBeNull();
      expect(parseSemver(null)).toBeNull();
      expect(parseSemver("")).toBeNull();
      expect(parseSemver("   ")).toBeNull();
      expect(parseSemver("v")).toBeNull();
      expect(parseSemver("7")).toBeNull();
      expect(parseSemver("abc")).toBeNull();
      expect(parseSemver("7.1.x")).toBeNull();
      expect(parseSemver("7.1.0.1")).toBeNull();
      expect(parseSemver("-1.0.0")).toBeNull();
      expect(parseSemver("7.-1.0")).toBeNull();
    });
  });

  describe("compareSemver", () => {
    it("orders major, minor, and patch numbers accurately", () => {
      expect(compareSemver("7.1.0", "7.1.0")).toBe(0);
      expect(compareSemver("v7.1.0", "7.1.0")).toBe(0);
      expect(compareSemver("7.1.0", "7.1.1")).toBe(-1);
      expect(compareSemver("7.1.2", "7.1.1")).toBe(1);
      expect(compareSemver("7.0.9", "7.1.0")).toBe(-1);
      expect(compareSemver("7.2.0", "7.1.9")).toBe(1);
      expect(compareSemver("6.9.9", "7.0.0")).toBe(-1);
      expect(compareSemver("10.0.0", "7.1.0")).toBe(1);
    });

    it("handles malformed inputs without throwing", () => {
      expect(compareSemver("bad", "bad")).toBe(0);
      expect(compareSemver("bad", "7.1.0")).toBe(-1);
      expect(compareSemver("7.1.0", "bad")).toBe(1);
    });
  });

  describe("evaluateBridgeVersionDrift", () => {
    it("returns 'ok' on exact version match with all required v7.3.1 capabilities", () => {
      const res = evaluateBridgeVersionDrift({
        connected: true,
        bridgeVersion: EXPECTED_BRIDGE_VERSION,
        capabilities: [...REQUIRED_V710_CAPABILITIES, "ram_turbo"],
      });

      expect(res.status).toBe("ok");
      expect(res.isOutdated).toBe(false);
      expect(res.bridgeVersion).toBe(EXPECTED_BRIDGE_VERSION);
      expect(res.expectedVersion).toBe(EXPECTED_BRIDGE_VERSION);
      expect(res.missingCapabilities).toEqual([]);
      expect(res.deployCommand).toBe(BRIDGE_DEPLOY_COMMAND);
    });

    it("returns 'ok' on exact version match when capabilities list is omitted", () => {
      const res = evaluateBridgeVersionDrift({
        connected: true,
        bridgeVersion: `v${EXPECTED_BRIDGE_VERSION}`,
      });

      expect(res.status).toBe("ok");
      expect(res.isOutdated).toBe(false);
      expect(res.bridgeVersion).toBe(EXPECTED_BRIDGE_VERSION);
      expect(res.missingCapabilities).toEqual([]);
    });

    it("detects outdated patch, minor, and major bridge versions", () => {
      const outdatedPatch = evaluateBridgeVersionDrift({
        connected: true,
        bridgeVersion: "7.1.0",
        expectedVersion: "7.1.2",
        capabilities: [...REQUIRED_V710_CAPABILITIES],
      });
      expect(outdatedPatch.status).toBe("outdated");
      expect(outdatedPatch.isOutdated).toBe(true);
      expect(outdatedPatch.message).toContain("v7.1.0");
      expect(outdatedPatch.message).toContain("v7.1.2");

      const outdatedMinor = evaluateBridgeVersionDrift({
        connected: true,
        bridgeVersion: "7.0.4",
        capabilities: ["ram_injuries", "ram_club_finances"],
      });
      expect(outdatedMinor.status).toBe("outdated");
      expect(outdatedMinor.isOutdated).toBe(true);
      expect(outdatedMinor.missingCapabilities).toEqual(
        REQUIRED_V710_CAPABILITIES.filter(
          (c) => c !== "ram_injuries" && c !== "ram_club_finances"
        )
      );

      const outdatedMajor = evaluateBridgeVersionDrift({
        connected: true,
        bridgeVersion: "6.3.3",
        capabilities: [],
      });
      expect(outdatedMajor.status).toBe("outdated");
      expect(outdatedMajor.isOutdated).toBe(true);
      expect(outdatedMajor.missingCapabilities).toEqual([
        ...REQUIRED_V710_CAPABILITIES,
      ]);
      expect(outdatedMajor.message).toContain("v6.3.3");
      expect(outdatedMajor.message).toContain(`v${EXPECTED_BRIDGE_VERSION}`);
      expect(outdatedMajor.deployCommand).toBe(BRIDGE_DEPLOY_COMMAND);
    });

    it("flags 'outdated' when Bridge reports current version but is missing required capabilities", () => {
      const res = evaluateBridgeVersionDrift({
        connected: true,
        bridgeVersion: EXPECTED_BRIDGE_VERSION,
        capabilities: ["ram_injuries", "ram_club_finances", "ram_person_intel"],
      });

      expect(res.status).toBe("outdated");
      expect(res.isOutdated).toBe(true);
      expect(res.missingCapabilities).toEqual(
        REQUIRED_V710_CAPABILITIES.filter(
          (c) =>
            c !== "ram_injuries" &&
            c !== "ram_club_finances" &&
            c !== "ram_person_intel"
        )
      );
      expect(res.message).toContain("ram_languages");
      expect(res.message).toContain("match_maps_pro");
      expect(res.message).toContain("build.ps1 -Deploy");
    });

    it("returns 'ahead' when live Bridge version is newer than expected version", () => {
      const [major, minor] = parseSemver(EXPECTED_BRIDGE_VERSION)!;
      const aheadVersion = `${major}.${minor + 1}.0`;
      const res = evaluateBridgeVersionDrift({
        connected: true,
        bridgeVersion: aheadVersion,
        capabilities: [...REQUIRED_V710_CAPABILITIES],
      });

      expect(res.status).toBe("ahead");
      expect(res.isOutdated).toBe(false);
      expect(res.bridgeVersion).toBe(aheadVersion);
      expect(res.missingCapabilities).toEqual([]);
    });

    it("returns 'disconnected' when not connected regardless of stale version data", () => {
      const res = evaluateBridgeVersionDrift({
        connected: false,
        bridgeVersion: "6.3.3",
        capabilities: [],
      });

      expect(res.status).toBe("disconnected");
      expect(res.isOutdated).toBe(false);
      expect(res.missingCapabilities).toEqual([]);
    });

    it("returns 'unknown' when connected with missing or malformed semver", () => {
      const empty = evaluateBridgeVersionDrift({
        connected: true,
        bridgeVersion: "",
      });
      expect(empty.status).toBe("unknown");
      expect(empty.isOutdated).toBe(false);

      const malformed = evaluateBridgeVersionDrift({
        connected: true,
        bridgeVersion: "custom-dev-build",
      });
      expect(malformed.status).toBe("unknown");
      expect(malformed.isOutdated).toBe(false);
      expect(malformed.bridgeVersion).toBe("custom-dev-build");
    });
  });
});
