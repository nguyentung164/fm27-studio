import { describe, expect, it } from "vitest";
import type { RamReleaseClauseHit, SquadPlayer } from "../../types";
import {
  AI_COPILOT_SYSTEM_PROMPT,
  AI_QUICK_PROMPTS,
  DEFAULT_COPILOT_STORE,
  buildCompactSaveContext,
  runOfflineSportingDirector,
  sanitizeCoPilotStore,
  type SaveContextInput,
} from "../aiCoPilotContext";

function makePlayer(overrides: Partial<SquadPlayer> = {}): SquadPlayer {
  const uid = overrides.uid ?? 1000;
  return {
    refKey: overrides.refKey ?? `p_${uid}`,
    uid,
    name: overrides.name ?? `Player ${uid}`,
    sortName: overrides.sortName ?? overrides.name ?? `Player ${uid}`,
    ca: overrides.ca ?? 140,
    pa: overrides.pa ?? 155,
    height: overrides.height ?? 182,
    squadNumber: overrides.squadNumber ?? 10,
    position: overrides.position ?? "M (C)",
    age: overrides.age ?? 24,
    wage: overrides.wage ?? 80_000,
    contractExpiry: overrides.contractExpiry ?? "2029-06-30",
    condition: overrides.condition ?? 95,
    fatigue: overrides.fatigue ?? 120,
    isInjured: overrides.isInjured ?? false,
    injuryText: overrides.injuryText,
    suspensions: overrides.suspensions ?? 0,
    isGoalkeeper: overrides.isGoalkeeper ?? false,
    ...overrides,
  };
}

function makeReleaseClause(
  overrides: Partial<RamReleaseClauseHit> = {}
): RamReleaseClauseHit {
  const uid = overrides.uid ?? 5000;
  const ca = overrides.ca ?? 138;
  const pa = overrides.pa ?? 175;
  return {
    refKey: overrides.refKey ?? `p_${uid}`,
    uid,
    dbIndex: overrides.dbIndex ?? uid,
    name: overrides.name ?? `Gem ${uid}`,
    age: overrides.age ?? 19,
    ca,
    pa,
    headroom: overrides.headroom ?? Math.max(0, pa - ca),
    clubUid: overrides.clubUid ?? 900,
    clubDbIndex: overrides.clubDbIndex ?? 900,
    clubRefKey: overrides.clubRefKey ?? "c_900",
    clubName: overrides.clubName ?? "River Plate",
    weeklyWage: overrides.weeklyWage ?? 15_000,
    expiryDateIso: overrides.expiryDateIso ?? "2028-06-30",
    isNewgen: overrides.isNewgen ?? false,
    clauseTypeId: overrides.clauseTypeId ?? 1,
    clauseCode: overrides.clauseCode ?? "min_fee",
    clauseLabel: overrides.clauseLabel ?? "Minimum Fee Release Clause",
    releaseFee: overrides.releaseFee ?? 12_000_000,
    flags: overrides.flags ?? 0,
    ...overrides,
  };
}

function buildRichSaveInput(): SaveContextInput {
  const squad: SquadPlayer[] = [
    makePlayer({
      uid: 1,
      name: "David Raya",
      position: "GK",
      isGoalkeeper: true,
      age: 30,
      ca: 158,
      pa: 160,
      wage: 120_000,
      contractExpiry: "2028-06-30",
    }),
    makePlayer({
      uid: 2,
      name: "William Saliba",
      position: "D (C)",
      age: 25,
      ca: 174,
      pa: 180,
      wage: 220_000,
      contractExpiry: "2027-06-30", // expiring within 12m of 2026-09-01
    }),
    makePlayer({
      uid: 3,
      name: "Gabriel Magalhaes",
      position: "D (C)",
      age: 28,
      ca: 168,
      pa: 170,
      wage: 185_000,
      contractExpiry: "2029-06-30",
    }),
    makePlayer({
      uid: 4,
      name: "Declan Rice",
      position: "DM, M (C)",
      age: 27,
      ca: 172,
      pa: 175,
      wage: 250_000,
      condition: 74, // fatigued
      fatigue: 580,
    }),
    makePlayer({
      uid: 5,
      name: "Martin Odegaard",
      position: "M (C), AM (C)",
      age: 27,
      ca: 176,
      pa: 178,
      wage: 280_000,
      isInjured: true,
      injuryText: "Chấn thương mắt cá (3 tuần)",
    }),
    makePlayer({
      uid: 6,
      name: "Bukayo Saka",
      position: "AM (R)",
      age: 24,
      ca: 175,
      pa: 182,
      wage: 260_000,
    }),
    makePlayer({
      uid: 7,
      name: "Ethan Nwaneri",
      position: "M (C), AM (RC)",
      age: 19,
      ca: 136,
      pa: 178,
      wage: 35_000,
    }),
    makePlayer({
      uid: 8,
      name: "Myles Lewis-Skelly",
      position: "D (L), DM",
      age: 19,
      ca: 132,
      pa: 170,
      wage: 28_000,
    }),
    makePlayer({
      uid: 9,
      name: "Max Dowman",
      position: "AM (C)",
      age: 17,
      ca: 112,
      pa: 176,
      wage: 6_000,
    }),
    makePlayer({
      uid: 10,
      name: "Old Overpaid Veteran",
      position: "M (C)",
      age: 33,
      ca: 128,
      pa: 135,
      wage: "£240,000 p/w",
      contractExpiry: "2027-06-30",
    }),
    makePlayer({
      uid: 11,
      name: "Kai Havertz",
      position: "AM (C), ST (C)",
      age: 27,
      ca: 162,
      pa: 166,
      wage: 275_000,
    }),
  ];

  const releaseClauses: RamReleaseClauseHit[] = [
    makeReleaseClause({
      uid: 501,
      name: "Franco Mastantuono",
      clubName: "River Plate",
      age: 18,
      ca: 134,
      pa: 184,
      releaseFee: 25_000_000,
      weeklyWage: 18_000,
    }),
    makeReleaseClause({
      uid: 502,
      name: "Nico Williams",
      clubName: "Athletic Club",
      age: 23,
      ca: 164,
      pa: 176,
      releaseFee: 48_000_000,
      weeklyWage: 135_000,
    }),
    makeReleaseClause({
      uid: 503,
      name: "Viktor Gyokeres",
      clubName: "Sporting CP",
      age: 27,
      ca: 166,
      pa: 170,
      releaseFee: 85_000_000,
      weeklyWage: 95_000,
    }),
  ];

  return {
    clubName: "Arsenal",
    managerName: "Mikel Arteta",
    gameDate: "2026-09-01",
    currencySymbol: "£",
    squad,
    clubBalance: 142_000_000,
    transferBudget: 55_000_000,
    wageBudget: 2_400_000,
    releaseClauses,
    tacticalFormation: "4-3-3 DM Wide",
    nextOpponentName: "Manchester City",
  };
}

describe("aiCoPilotContext", () => {
  it("exports 6 Vietnamese quick prompts and a Sporting Director system prompt", () => {
    expect(AI_QUICK_PROMPTS).toHaveLength(6);
    const labels = AI_QUICK_PROMPTS.map((q) => q.label);
    expect(labels).toContain("Đánh giá đội hình & điểm yếu");
    expect(labels).toContain("Kế hoạch chuyển nhượng & thanh lý");
    expect(labels).toContain("Tối ưu quỹ lương & FFP");
    expect(labels).toContain("Báo cáo chấn thương & xoay tua");
    expect(labels).toContain("Phát triển Wonderkid & Cho mượn");
    expect(labels).toContain("Săn điều khoản phá vỡ HĐ giá hời");
    for (const q of AI_QUICK_PROMPTS) {
      expect(q.id.length).toBeGreaterThan(2);
      expect(q.category.length).toBeGreaterThan(1);
      expect(q.prompt.length).toBeGreaterThan(20);
    }
    expect(AI_COPILOT_SYSTEM_PROMPT).toContain("Giám đốc Thể thao");
    expect(AI_COPILOT_SYSTEM_PROMPT).toContain("Football Manager 27");
  });

  it("buildCompactSaveContext includes club, manager, date, formation, opponent, and finances", () => {
    const ctx = buildCompactSaveContext(buildRichSaveInput());
    expect(ctx).toContain("CLB: Arsenal");
    expect(ctx).toContain("HLV: Mikel Arteta");
    expect(ctx).toContain("Ngày: 2026-09-01");
    expect(ctx).toContain("Sơ đồ: 4-3-3 DM Wide");
    expect(ctx).toContain("Đối thủ tới: Manchester City");
    expect(ctx).toContain("Số dư: £142.00M");
    expect(ctx).toContain("Ngân sách CN: £55.00M");
    expect(ctx).toContain("Quỹ lương: £2.40M/w");
    expect(ctx).toContain("Tổng lương đội:");
  });

  it("buildCompactSaveContext extracts top players, wonderkids sorted by headroom, injuries, expiring contracts, and weak positions", () => {
    const ctx = buildCompactSaveContext(buildRichSaveInput());
    expect(ctx).toContain("11 cầu thủ");
    expect(ctx).toContain("Chấn thương: 1");
    expect(ctx).toContain("Hết HĐ <=12t: 2");
    expect(ctx).toContain("[TOP 8 TRỤ CỘT THEO CA]");
    expect(ctx).toContain("Martin Odegaard");
    expect(ctx).toContain("Bukayo Saka");
    expect(ctx).toContain("[TOP 5 WONDERKID <=21T]");
    // Max Dowman has +64 headroom, Ethan Nwaneri +42, Myles Lewis-Skelly +38
    const wkSection = ctx.slice(ctx.indexOf("[TOP 5 WONDERKID <=21T]"));
    const idxDowman = wkSection.indexOf("Max Dowman");
    const idxNwaneri = wkSection.indexOf("Ethan Nwaneri");
    const idxSkelly = wkSection.indexOf("Myles Lewis-Skelly");
    expect(idxDowman).toBeGreaterThan(-1);
    expect(idxNwaneri).toBeGreaterThan(idxDowman);
    expect(idxSkelly).toBeGreaterThan(idxNwaneri);
    expect(ctx).toContain("[VỊ TRÍ MỎNG/YẾU]");
    expect(ctx).toContain("[CHẤN THƯƠNG]");
    expect(ctx).toContain("Chấn thương mắt cá");
    expect(ctx).toContain("[HẾT HẠN HĐ <=12T]");
    expect(ctx).toContain("William Saliba");
  });

  it("buildCompactSaveContext includes top 5 RAM release clauses", () => {
    const ctx = buildCompactSaveContext(buildRichSaveInput());
    expect(ctx).toContain("[TOP 5 ĐIỀU KHOẢN PHÁ VỠ HĐ (RAM)]");
    expect(ctx).toContain("Franco Mastantuono");
    expect(ctx).toContain("River Plate");
    expect(ctx).toContain("£25.00M");
  });

  it("buildCompactSaveContext strictly caps output below 3,500 characters even on huge squads", () => {
    const hugeSquad: SquadPlayer[] = Array.from({ length: 65 }, (_, i) =>
      makePlayer({
        uid: i + 1,
        name: `Super Long Player Name International Wonderkid Edition Number ${i + 1}`,
        position: "D/WB/M/AM (RLC), ST (C)",
        age: i % 3 === 0 ? 18 : 26,
        ca: 120 + (i % 60),
        pa: 150 + (i % 45),
        wage: 50_000 + i * 3_500,
        isInjured: i % 5 === 0,
        injuryText: "Chấn thương dây chằng chéo trước rất nghiêm trọng cần phẫu thuật",
        contractExpiry: "2027-06-30",
      })
    );
    const hugeClauses: RamReleaseClauseHit[] = Array.from({ length: 20 }, (_, i) =>
      makeReleaseClause({
        uid: 8000 + i,
        name: `Elite South American Release Clause Superstar ${i + 1}`,
        clubName: `Club Atletico Super Largo ${i + 1}`,
        ca: 140 + (i % 20),
        pa: 175 + (i % 20),
        releaseFee: 10_000_000 + i * 2_000_000,
      })
    );

    const ctx = buildCompactSaveContext({
      clubName: "Real Madrid CF",
      managerName: "Carlo Ancelotti",
      gameDate: "2026-10-15",
      currencySymbol: "€",
      squad: hugeSquad,
      clubBalance: 350_000_000,
      transferBudget: 120_000_000,
      wageBudget: 5_000_000,
      releaseClauses: hugeClauses,
    });

    expect(ctx.length).toBeLessThan(3500);
    expect(ctx).toContain("CLB: Real Madrid CF");
  });

  it("buildCompactSaveContext handles empty squad safely without NaN", () => {
    const ctx = buildCompactSaveContext({
      clubName: "FC Empty",
      squad: [],
    });
    expect(ctx).toContain("CLB: FC Empty");
    expect(ctx).toContain("Chưa có dữ liệu cầu thủ");
    expect(ctx).not.toContain("NaN");
  });

  it("runOfflineSportingDirector handles squad audit & weakness intent with concrete player data", () => {
    const reply = runOfflineSportingDirector(
      "Đánh giá đội hình & điểm yếu hiện tại",
      buildRichSaveInput()
    );
    expect(reply).toContain("Đánh Giá Đội Hình & Điểm Yếu");
    expect(reply).toContain("Martin Odegaard");
    expect(reply).toContain("Vị Trí Đang Mỏng & Yếu Nhất");
    expect(reply).toContain("Bước hành động đề xuất");
  });

  it("runOfflineSportingDirector handles transfer & clearout intent citing expiring contracts & overpaid players", () => {
    const reply = runOfflineSportingDirector(
      "Lập kế hoạch chuyển nhượng và thanh lý đội hình",
      buildRichSaveInput()
    );
    expect(reply).toContain("Kế Hoạch Chuyển Nhượng & Thanh Lý");
    expect(reply).toContain("William Saliba");
    expect(reply).toContain("Old Overpaid Veteran");
    expect(reply).toContain("£55.00M");
  });

  it("runOfflineSportingDirector handles wage & FFP intent with wage totals and top earners", () => {
    const reply = runOfflineSportingDirector(
      "Tối ưu quỹ lương và FFP",
      buildRichSaveInput()
    );
    expect(reply).toContain("Quỹ Lương & An Toàn FFP");
    expect(reply).toContain("Martin Odegaard");
    expect(reply).toContain("Old Overpaid Veteran");
    expect(reply).toContain("£2.40M/w");
  });

  it("runOfflineSportingDirector handles injury & rotation intent citing injured and fatigued players", () => {
    const reply = runOfflineSportingDirector(
      "Báo cáo chấn thương và phương án xoay tua thể lực",
      buildRichSaveInput()
    );
    expect(reply).toContain("Chấn Thương, Thể Lực & Xoay Tua");
    expect(reply).toContain("Martin Odegaard");
    expect(reply).toContain("Chấn thương mắt cá");
    expect(reply).toContain("Declan Rice");
    expect(reply).toContain("Thể lực 74%");
  });

  it("runOfflineSportingDirector handles wonderkid & loan intent citing U21 players and PA headroom", () => {
    const reply = runOfflineSportingDirector(
      "Phát triển Wonderkid & Cho mượn cầu thủ trẻ",
      buildRichSaveInput()
    );
    expect(reply).toContain("Wonderkid & Cho Mượn");
    expect(reply).toContain("Max Dowman");
    expect(reply).toContain("+64");
    expect(reply).toContain("Ethan Nwaneri");
  });

  it("runOfflineSportingDirector handles release clause intent with affordability checks and empty fallback", () => {
    const rich = buildRichSaveInput();
    const reply = runOfflineSportingDirector(
      "Săn điều khoản phá vỡ HĐ giá hời",
      rich
    );
    expect(reply).toContain("Săn Điều Khoản Phá Vỡ Hợp Đồng");
    expect(reply).toContain("Franco Mastantuono");
    expect(reply).toContain("Trong ngân sách");
    expect(reply).toContain("Viktor Gyokeres");
    expect(reply).toContain("Cần bán bớt/trả góp");

    const emptyRcReply = runOfflineSportingDirector(
      "Săn điều khoản phá vỡ HĐ",
      { ...rich, releaseClauses: [] }
    );
    expect(emptyRcReply).toContain("Chưa có dữ liệu".toLowerCase().replace("chưa", "chưa"));
    expect(emptyRcReply).toContain("RAM Release Clauses");
  });

  it("runOfflineSportingDirector handles overview fallback and empty squad fallback cleanly", () => {
    const overview = runOfflineSportingDirector(
      "Tóm tắt nhanh tình hình CLB giúp tôi",
      buildRichSaveInput()
    );
    expect(overview).toContain("Báo Cáo Tổng Quan Giám Đốc Thể Thao");
    expect(overview).toContain("Arsenal");
    expect(overview).toContain("Martin Odegaard");

    const emptyReply = runOfflineSportingDirector("Đánh giá đội hình", {
      clubName: "Test FC",
      squad: [],
      clubBalance: 10_000_000,
    });
    expect(emptyReply).toContain("Chưa Có Dữ Liệu Đội Hình Trực Tiếp");
    expect(emptyReply).toContain("£10.00M");
  });

  it("sanitizeCoPilotStore safely hydrates corrupted inputs, enforces offline mode, and preserves valid threads", () => {
    expect(sanitizeCoPilotStore(null)).toEqual(DEFAULT_COPILOT_STORE);
    expect(sanitizeCoPilotStore("broken")).toEqual(DEFAULT_COPILOT_STORE);

    const sanitized = sanitizeCoPilotStore({
      preferredProvider: "openai",
      preferredAuthMode: "subscription_cli",
      models: {
        openai: "  gpt-5.4  ",
        anthropic: "   ",
        invalid_provider: "foo",
      },
      apiKeys: {
        anthropic: " sk-ant-123 ",
        google: 12345,
      },
      threadsBySave: {
        "42": [
          {
            id: "m1",
            role: "user",
            content: "  Đánh giá đội hình  ",
            createdAt: "2026-09-01T10:00:00Z",
          },
          {
            id: "m2",
            role: "assistant",
            content: "### Kết quả\n- Tốt",
            createdAt: "2026-09-01T10:00:02Z",
            provider: "openai",
            authMode: "subscription_cli",
            modelUsed: "gpt-5.4",
            elapsedMs: 1420.6,
          },
          {
            role: "system",
            content: "should be dropped",
          },
          {
            role: "user",
            content: "   ",
          },
        ],
      },
    });

    expect(sanitized.preferredProvider).toBe("openai");
    expect(sanitized.preferredAuthMode).toBe("subscription_cli");
    expect(sanitized.models).toEqual({ openai: "gpt-5.4" });
    expect(sanitized.apiKeys).toEqual({ anthropic: "sk-ant-123" });
    expect(sanitized.threadsBySave["42"]).toHaveLength(2);
    expect(sanitized.threadsBySave["42"][0].content).toBe("Đánh giá đội hình");
    expect(sanitized.threadsBySave["42"][1].elapsedMs).toBe(1421);

    // Offline provider forces offline authMode
    const offlineForced = sanitizeCoPilotStore({
      preferredProvider: "offline",
      preferredAuthMode: "api_key",
    });
    expect(offlineForced.preferredProvider).toBe("offline");
    expect(offlineForced.preferredAuthMode).toBe("offline");
  });

  it("protects elite superstars (CA >= 165) from FFP clearout suggestions and never clips positions mid-parenthesis", () => {
    const squad: SquadPlayer[] = [
      makePlayer({
        uid: 101,
        name: "Bruno Fernandes",
        position: "M (C), AM (RLC), ST (C)",
        age: 31,
        ca: 178,
        pa: 180,
        wage: 300_000,
      }),
      makePlayer({
        uid: 102,
        name: "Aging Rotation Defender",
        position: "D (C)",
        age: 33,
        ca: 142,
        pa: 145,
        wage: 200_000,
      }),
      makePlayer({
        uid: 103,
        name: "Squad Depth Mid",
        position: "DM, M (C)",
        age: 25,
        ca: 138,
        pa: 148,
        wage: 140_000,
      }),
      makePlayer({
        uid: 104,
        name: "Young Starter",
        position: "D (RLC), WB (RL), DM, M (C)",
        age: 20,
        ca: 148,
        pa: 174,
        wage: 60_000,
      }),
    ];

    const ffpReply = runOfflineSportingDirector(
      "Phân tích quỹ lương & FFP, cầu thủ nào nên bán",
      {
        clubName: "Man Utd",
        gameDate: "2026-07-26",
        currencySymbol: "£",
        squad,
        wageBudget: 650_000,
      }
    );
    expect(ffpReply).not.toContain("Bruno Fernandes** (31t");
    expect(ffpReply).toContain("Aging Rotation Defender");

    const ctx = buildCompactSaveContext({
      clubName: "Man Utd",
      gameDate: "2026-07-26",
      currencySymbol: "£",
      squad,
    });
    // Ensure zero unclosed parentheses in truncated position strings
    expect(ctx).not.toMatch(/ST \(,/);
    expect(ctx).not.toMatch(/\([^)]*,\s*\d+t\)/);
  });
});
