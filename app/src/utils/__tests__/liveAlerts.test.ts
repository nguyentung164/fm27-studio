import { describe, expect, it } from "vitest";
import type {
  DevSnapshot,
  LiveAlertPrefs,
  RamReleaseClauseHit,
  SquadPlayer,
} from "../../types";
import {
  DEFAULT_LIVE_ALERT_PREFS,
  evaluateLiveAlerts,
  LIVE_ALERT_CATEGORY_META,
  parseContractMonthsRemaining,
  sanitizeLiveAlertPrefs,
} from "../liveAlerts";

function makePlayer(overrides: Partial<SquadPlayer> = {}): SquadPlayer {
  return {
    refKey: "p_1001",
    uid: 1001,
    name: "Nguyen Van A",
    sortName: "Nguyen Van A",
    ca: 130,
    pa: 160,
    height: 180,
    squadNumber: 10,
    position: "AM (C)",
    age: 20,
    nationality: "Vietnam",
    contractExpiry: "2029-06-30",
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<DevSnapshot> = {}): DevSnapshot {
  return {
    id: "snap_1",
    saveGuid: 777,
    uid: 1001,
    refKey: "p_1001",
    name: "Nguyen Van A",
    gameDate: "2026-09-01",
    capturedAt: 1_700_000_000_000,
    ca: 120,
    pa: 160,
    age: 19,
    attrs: {},
    ...overrides,
  };
}

function makeClauseHit(
  overrides: Partial<RamReleaseClauseHit> = {}
): RamReleaseClauseHit {
  return {
    refKey: "p_9001",
    uid: 9001,
    dbIndex: 500,
    name: "Lamine Wonder",
    age: 19,
    ca: 138,
    pa: 175,
    headroom: 37,
    clubUid: 400,
    clubDbIndex: 12,
    clubRefKey: "c_400",
    clubName: "Real Sociedad",
    weeklyWage: 45_000,
    expiryDateIso: "2029-06-30",
    isNewgen: true,
    clauseTypeId: 1,
    clauseCode: "MIN_RELEASE",
    clauseLabel: "Phí giải phóng tối thiểu",
    releaseFee: 18_500_000,
    flags: 0,
    ...overrides,
  };
}

describe("liveAlerts — parseContractMonthsRemaining", () => {
  it("parses ISO, DMY, and English month-year formats accurately", () => {
    expect(parseContractMonthsRemaining("2027-06-30", "2027-01-01")).toBeCloseTo(5.9, 1);
    expect(parseContractMonthsRemaining("30/06/2027", "01/04/2027")).toBeCloseTo(3.0, 1);
    expect(parseContractMonthsRemaining("Jun 2027", "2027-03-15")).toBeCloseTo(3.5, 1);
    expect(parseContractMonthsRemaining("30 Jun 2027", "2027-01-01")).toBeCloseTo(5.9, 1);
    expect(parseContractMonthsRemaining("2028-06-30", "2027-01-01")).toBeGreaterThan(12);
  });

  it("returns null for empty, rolling, or invalid expiry strings", () => {
    expect(parseContractMonthsRemaining("", "2027-01-01")).toBeNull();
    expect(parseContractMonthsRemaining(undefined, "2027-01-01")).toBeNull();
    expect(parseContractMonthsRemaining("Rolling", "2027-01-01")).toBeNull();
    expect(parseContractMonthsRemaining("99/99/2027", "2027-01-01")).toBeNull();
  });
});

describe("liveAlerts — Contract Bosman window detection", () => {
  it("emits critical for <= 3 months or CA >= 140 within 6 months, and warning otherwise", () => {
    const squad: SquadPlayer[] = [
      makePlayer({
        uid: 1,
        refKey: "p_1",
        name: "Expiring Soon",
        ca: 125,
        contractExpiry: "2027-06-30",
      }),
      makePlayer({
        uid: 2,
        refKey: "p_2",
        name: "Star Bosman",
        ca: 152,
        contractExpiry: "2027-08-30",
      }),
      makePlayer({
        uid: 3,
        refKey: "p_3",
        name: "Mid Rotation",
        ca: 128,
        contractExpiry: "2027-08-30",
      }),
      makePlayer({
        uid: 4,
        refKey: "p_4",
        name: "Long Deal",
        ca: 160,
        contractExpiry: "2029-06-30",
      }),
      makePlayer({
        uid: 5,
        refKey: "p_5",
        name: "Loaned In Player",
        ca: 145,
        contractExpiry: "2027-05-30",
        isLoanIn: true,
      }),
    ];

    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-04-01",
      squad,
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        categories: {
          contract: true,
          development: false,
          intake: false,
          release_clause: false,
          injury: false,
        },
      },
    });

    expect(alerts).toHaveLength(3);
    const byName = new Map(alerts.map((a) => [a.entityName, a]));
    expect(byName.get("Expiring Soon")?.severity).toBe("critical");
    expect(byName.get("Star Bosman")?.severity).toBe("critical");
    expect(byName.get("Mid Rotation")?.severity).toBe("warning");
    expect(byName.get("Star Bosman")?.entityKind).toBe("person");
    expect(byName.get("Star Bosman")?.targetTab).toBe("squad");
    expect(byName.has("Long Deal")).toBe(false);
    expect(byName.has("Loaned In Player")).toBe(false);
  });
});

describe("liveAlerts — Development surge & stagnation across saves", () => {
  it("detects youth CA surge (+4 CA) for players <= 23 and ignores older players", () => {
    const squad: SquadPlayer[] = [
      makePlayer({ uid: 10, refKey: "p_10", name: "Wonderkid A", age: 19, ca: 128, pa: 170 }),
      makePlayer({ uid: 11, refKey: "p_11", name: "Senior B", age: 25, ca: 150, pa: 160 }),
    ];
    const devSnapshots: DevSnapshot[] = [
      // Later snapshot should not hide earliest snapshot
      makeSnapshot({ id: "s2", saveGuid: 777, uid: 10, refKey: "p_10", gameDate: "2027-01-01", ca: 126 }),
      makeSnapshot({ id: "s1", saveGuid: 777, uid: 10, refKey: "p_10", gameDate: "2026-08-01", ca: 122 }),
      makeSnapshot({ id: "s3", saveGuid: 777, uid: 11, refKey: "p_11", gameDate: "2026-08-01", ca: 140 }),
    ];

    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-02-01",
      squad,
      devSnapshots,
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        categories: {
          contract: false,
          development: true,
          intake: false,
          release_clause: false,
          injury: false,
        },
      },
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].category).toBe("development");
    expect(alerts[0].severity).toBe("opportunity");
    expect(alerts[0].title).toContain("+6 CA");
    expect(alerts[0].entityRefKey).toBe("p_10");
    expect(alerts[0].targetTab).toBe("squad");
  });

  it("detects youth stagnation after >= 90 days with 0 CA gain and >= 12 headroom", () => {
    const squad: SquadPlayer[] = [
      makePlayer({ uid: 20, refKey: "p_20", name: "Stalled Kid", age: 20, ca: 115, pa: 155 }),
      makePlayer({ uid: 21, refKey: "p_21", name: "Near Ceiling", age: 21, ca: 148, pa: 155 }),
      makePlayer({ uid: 22, refKey: "p_22", name: "Too Recent", age: 18, ca: 110, pa: 165 }),
    ];
    const devSnapshots: DevSnapshot[] = [
      makeSnapshot({ id: "a", saveGuid: 777, uid: 20, refKey: "p_20", gameDate: "2026-10-01", ca: 115 }),
      makeSnapshot({ id: "b", saveGuid: 777, uid: 21, refKey: "p_21", gameDate: "2026-10-01", ca: 148 }),
      makeSnapshot({ id: "c", saveGuid: 777, uid: 22, refKey: "p_22", gameDate: "2027-01-10", ca: 110 }),
    ];

    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-02-15",
      squad,
      devSnapshots,
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        categories: {
          contract: false,
          development: true,
          intake: false,
          release_clause: false,
          injury: false,
        },
      },
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].entityName).toBe("Stalled Kid");
    expect(alerts[0].severity).toBe("warning");
    expect(alerts[0].title).toContain("Đình trệ phát triển");
  });

  it("isolates development snapshots strictly by saveGuid", () => {
    const squad: SquadPlayer[] = [
      makePlayer({ uid: 30, refKey: "p_30", name: "Cross Save Kid", age: 18, ca: 130, pa: 170 }),
    ];
    const devSnapshots: DevSnapshot[] = [
      makeSnapshot({ id: "other-save", saveGuid: 999, uid: 30, refKey: "p_30", gameDate: "2026-07-01", ca: 110 }),
    ];

    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-02-01",
      squad,
      devSnapshots,
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        categories: {
          contract: false,
          development: true,
          intake: false,
          release_clause: false,
          injury: false,
        },
      },
    });

    expect(alerts).toHaveLength(0);
  });
});

describe("liveAlerts — Youth Intake calendar integration", () => {
  it("emits an opportunity alert when top nations are actively in their intake window", () => {
    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-03-16",
      squad: [],
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        categories: {
          contract: false,
          development: false,
          intake: true,
          release_clause: false,
          injury: false,
        },
      },
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].category).toBe("intake");
    expect(alerts[0].severity).toBe("opportunity");
    expect(alerts[0].targetTab).toBe("squad");
    expect(alerts[0].detail).toContain("Anh");
  });

  it("emits an info alert when top nations are within <= 10 days of opening", () => {
    // Germany opens 10 Mar -> 2027-03-04 is 6 days away, no S/A nation active yet
    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-03-04",
      squad: [],
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        categories: {
          contract: false,
          development: false,
          intake: true,
          release_clause: false,
          injury: false,
        },
      },
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].category).toBe("intake");
    expect(alerts[0].severity).toBe("info");
    expect(alerts[0].badge).toContain("6");
  });

  it("emits no intake alert during quiet months outside all top intake windows", () => {
    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-06-15",
      squad: [],
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        categories: {
          contract: false,
          development: false,
          intake: true,
          release_clause: false,
          injury: false,
        },
      },
    });

    expect(alerts).toHaveLength(0);
  });
});

describe("liveAlerts — Release clause gems filtering & sorting", () => {
  it("filters by PA and maxReleaseFee, sorts by PA desc then fee asc, and caps at top 8", () => {
    const hits: RamReleaseClauseHit[] = [
      // Should be filtered out (PA too low)
      makeClauseHit({ uid: 1, refKey: "p_1", name: "Low PA", pa: 145, releaseFee: 5_000_000 }),
      // Should be filtered out (fee too high)
      makeClauseHit({ uid: 2, refKey: "p_2", name: "Too Expensive", pa: 185, releaseFee: 45_000_000 }),
      // Should be filtered out (zero fee)
      makeClauseHit({ uid: 3, refKey: "p_3", name: "Zero Fee", pa: 180, releaseFee: 0 }),
      // Valid gems (10 hits -> should keep top 8)
      ...Array.from({ length: 10 }, (_, idx) =>
        makeClauseHit({
          uid: 100 + idx,
          refKey: `p_${100 + idx}`,
          name: `Gem ${idx}`,
          pa: idx < 2 ? 180 : 160 + idx,
          releaseFee: idx === 0 ? 20_000_000 : idx === 1 ? 12_000_000 : 10_000_000 + idx * 1_000_000,
        })
      ),
    ];

    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-06-15",
      currencySymbol: "€",
      squad: [],
      releaseClauses: hits,
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        maxReleaseFee: 30_000_000,
        minReleaseClausePa: 150,
        categories: {
          contract: false,
          development: false,
          intake: false,
          release_clause: true,
          injury: false,
        },
      },
    });

    expect(alerts).toHaveLength(8);
    // Gem 1 (PA 180, €12M) beats Gem 0 (PA 180, €20M)
    expect(alerts[0].entityName).toBe("Gem 1");
    expect(alerts[1].entityName).toBe("Gem 0");
    expect(alerts[0].severity).toBe("opportunity");
    expect(alerts[0].targetTab).toBe("bargains");
    expect(alerts[0].title).toContain("€");

    // Verify Vietnamese clause translation + women's football indicator
    const femaleHit = makeClauseHit({
      uid: 500,
      refKey: "p_500",
      name: "Aitana Bonmati",
      pa: 185,
      releaseFee: 15_000_000,
      clubName: "Barcelona",
      clauseCode: "min_fee_release_domestic",
      clauseLabel: "Min Fee Release (Domestic Clubs)",
      isFemale: true,
    });
    const femaleAlerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-06-15",
      currencySymbol: "£",
      squad: [],
      releaseClauses: [femaleHit],
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        categories: {
          contract: false,
          development: false,
          intake: false,
          release_clause: true,
          injury: false,
        },
      },
    });
    expect(femaleAlerts).toHaveLength(1);
    expect(femaleAlerts[0].detail).toContain("Phá vỡ (CLB trong nước)");
    expect(femaleAlerts[0].detail).toContain("· Nữ");
  });
});

describe("liveAlerts — Injury severity detection", () => {
  it("classifies long-term keywords and star players (CA >= 145) as critical, minor injuries as warning", () => {
    const squad: SquadPlayer[] = [
      makePlayer({
        uid: 41,
        refKey: "p_41",
        name: "ACL Victim",
        ca: 120,
        isInjured: true,
        injuryText: "Damaged cruciate ligaments (7 months)",
      }),
      makePlayer({
        uid: 42,
        refKey: "p_42",
        name: "Vietnamese Fracture",
        ca: 118,
        isInjured: true,
        injuryText: "Gãy xương cổ chân (3 tháng)",
      }),
      makePlayer({
        uid: 43,
        refKey: "p_43",
        name: "Star Knock",
        ca: 155,
        isInjured: true,
        injuryText: "Bruised thigh (4 days)",
      }),
      makePlayer({
        uid: 44,
        refKey: "p_44",
        name: "Rotation Knock",
        ca: 125,
        isInjured: false,
        injuryText: "Tight hamstring (5 days)",
      }),
      makePlayer({
        uid: 45,
        refKey: "p_45",
        name: "Healthy Player",
        ca: 150,
        isInjured: false,
        injuryText: "",
      }),
    ];

    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-06-15",
      squad,
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        categories: {
          contract: false,
          development: false,
          intake: false,
          release_clause: false,
          injury: true,
        },
      },
    });

    expect(alerts).toHaveLength(4);
    const byName = new Map(alerts.map((a) => [a.entityName, a]));
    expect(byName.get("ACL Victim")?.severity).toBe("critical");
    expect(byName.get("Vietnamese Fracture")?.severity).toBe("critical");
    expect(byName.get("Star Knock")?.severity).toBe("critical");
    expect(byName.get("Rotation Knock")?.severity).toBe("warning");
    expect(byName.has("Healthy Player")).toBe(false);
  });
});

describe("liveAlerts — Category toggles, dismissal, sorting & cap", () => {
  it("returns empty array when master enabled flag is false", () => {
    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-03-16",
      squad: [makePlayer({ isInjured: true, injuryText: "Broken leg", ca: 160 })],
      prefs: { ...DEFAULT_LIVE_ALERT_PREFS, enabled: false },
    });
    expect(alerts).toEqual([]);
  });

  it("generates deterministic IDs and excludes dismissed alerts", () => {
    const input = {
      saveGuid: 777,
      currentGameDate: "2027-03-16",
      squad: [
        makePlayer({
          uid: 50,
          refKey: "p_50",
          name: "Injured Star",
          ca: 155,
          isInjured: true,
          injuryText: "Torn Achilles",
        }),
      ],
    };

    const first = evaluateLiveAlerts(input);
    const second = evaluateLiveAlerts(input);
    expect(first.map((a) => a.id)).toEqual(second.map((a) => a.id));

    const injuryId = first.find((a) => a.category === "injury")!.id;
    const afterDismiss = evaluateLiveAlerts({
      ...input,
      prefs: {
        ...DEFAULT_LIVE_ALERT_PREFS,
        dismissedIds: [injuryId],
      },
    });
    expect(afterDismiss.some((a) => a.id === injuryId)).toBe(false);
  });

  it("sorts alerts by severity (critical -> opportunity -> warning -> info) and caps at 60", () => {
    const hugeSquad: SquadPlayer[] = Array.from({ length: 75 }, (_, i) =>
      makePlayer({
        uid: 500 + i,
        refKey: `p_${500 + i}`,
        name: `Player ${i}`,
        ca: i < 5 ? 150 : 120,
        contractExpiry: i % 2 === 0 ? "2027-06-30" : "2029-06-30",
        isInjured: true,
        injuryText: i < 3 ? "Broken leg" : "Minor knock",
      })
    );

    const alerts = evaluateLiveAlerts({
      saveGuid: 777,
      currentGameDate: "2027-03-04",
      squad: hugeSquad,
      releaseClauses: [makeClauseHit({ uid: 9999, pa: 185, releaseFee: 10_000_000 })],
    });

    expect(alerts.length).toBe(60);

    const order = { critical: 0, opportunity: 1, warning: 2, info: 3 } as const;
    for (let i = 1; i < alerts.length; i += 1) {
      expect(order[alerts[i].severity]).toBeGreaterThanOrEqual(
        order[alerts[i - 1].severity]
      );
    }
  });
});

describe("liveAlerts — sanitizeLiveAlertPrefs & category metadata", () => {
  it("sanitizes corrupted, null, or out-of-range preference payloads safely", () => {
    expect(sanitizeLiveAlertPrefs(null)).toEqual(DEFAULT_LIVE_ALERT_PREFS);
    expect(sanitizeLiveAlertPrefs(undefined)).toEqual(DEFAULT_LIVE_ALERT_PREFS);
    expect(sanitizeLiveAlertPrefs("invalid")).toEqual(DEFAULT_LIVE_ALERT_PREFS);

    const cleaned: LiveAlertPrefs = sanitizeLiveAlertPrefs({
      enabled: false,
      categories: { contract: false, injury: "bad" as unknown as boolean },
      maxReleaseFee: -500,
      minReleaseClausePa: 999,
      dismissedIds: ["id-1", "id-1", "  ", 123, "id-2"],
      readIds: ["r-1", "r-1"],
    });

    expect(cleaned.enabled).toBe(false);
    expect(cleaned.categories.contract).toBe(false);
    expect(cleaned.categories.injury).toBe(true);
    expect(cleaned.categories.intake).toBe(true);
    expect(cleaned.maxReleaseFee).toBe(DEFAULT_LIVE_ALERT_PREFS.maxReleaseFee);
    expect(cleaned.minReleaseClausePa).toBe(200);
    expect(cleaned.dismissedIds).toEqual(["id-1", "id-2"]);
    expect(cleaned.readIds).toEqual(["r-1"]);
  });

  it("exposes Vietnamese metadata for all 5 live alert categories", () => {
    expect(LIVE_ALERT_CATEGORY_META.contract.label).toBe("Hợp đồng");
    expect(LIVE_ALERT_CATEGORY_META.development.label).toBe("Phát triển");
    expect(LIVE_ALERT_CATEGORY_META.intake.label).toBe("Lò trẻ Intake");
    expect(LIVE_ALERT_CATEGORY_META.release_clause.label).toBe("Phá vỡ HĐ");
    expect(LIVE_ALERT_CATEGORY_META.injury.label).toBe("Chấn thương");
  });
});
