import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bridgeApi,
  clearClientBridgeTelemetry,
  getClientBridgeTelemetry,
  setActiveExpectedSaveGuid,
} from "../../api";

describe("v7.0 Extended RAM Turbo & Native Actions (A.2–A.5 + Part B) API contracts", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    setActiveExpectedSaveGuid(424242);
    clearClientBridgeTelemetry();
  });

  afterEach(() => {
    setActiveExpectedSaveGuid(0);
    vi.unstubAllGlobals();
  });

  function mockJsonOk(payload: unknown) {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(payload),
    });
  }

  it("calls GET /api/ram/tables/status cleanly", async () => {
    mockJsonOk({
      ok: true,
      ready: true,
      tables: {
        person: { ready: true, count: 120000, tableOffset: 104, vecOffset: 128 },
        club: { ready: true, count: 48000, tableOffset: 16, vecOffset: 128 },
        nation: { ready: true, count: 229, tableOffset: 40, vecOffset: 128 },
        stadium: { ready: true, count: 35000, tableOffset: 128, vecOffset: 128 },
        competition: { ready: true, count: 9000, tableOffset: 24, vecOffset: 128 },
      },
    });
    const res = await bridgeApi.getRamTablesStatus();
    expect(res.ok).toBe(true);
    expect(res.tables.club?.count).toBe(48000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain("/api/ram/tables/status");
  });

  it("calls GET /api/ram/entity/search for stadium & competition full-table RAM search", async () => {
    mockJsonOk({
      ok: true,
      engine: "ram",
      entityKind: "stadium",
      tableType: 21,
      query: "Old Trafford",
      elapsedMs: 3,
      count: 1,
      results: [
        { refKey: "db_21_900_12", uid: 900, dbIndex: 12, tableType: 21, name: "Old Trafford", metric: 74310 },
      ],
    });
    const res = await bridgeApi.ramSearchEntities("stadium", "Old Trafford", 20);
    expect(res.ok).toBe(true);
    expect(res.results[0]?.name).toBe("Old Trafford");
    expect(fetchMock.mock.calls[0][0]).toContain("/api/ram/entity/search?kind=stadium&q=Old+Trafford&limit=20");
  });

  it("calls POST /api/ram/entity/batch with items[], stringified values, expectedSaveGuid, and records ramTurbo telemetry", async () => {
    mockJsonOk({
      ok: true,
      engine: "ram",
      entityKind: "club",
      readCount: 0,
      applied: 2,
      skipped: 0,
      fallbackNeeded: 0,
      total: 2,
      elapsedMs: 1,
      results: [],
    });

    const res = await bridgeApi.ramEntityBatch({
      entityKind: "club",
      items: [
        { uid: 680, dbIndex: 12, field: "balance", mode: "add", value: 200_000_000 },
        { uid: 680, field: "training_facilities", mode: "set", value: 20 },
      ],
    });

    expect(res.ok).toBe(true);
    expect(res.applied).toBe(2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/ram/entity/batch");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body);
    expect(body.entityKind).toBe("club");
    expect(body.expectedSaveGuid).toBe(424242);
    expect(body.items[0].value).toBe("200000000");
    expect(body.items[0].dbIndex).toBe(12);
    expect(body.items[1].value).toBe("20");

    const tel = getClientBridgeTelemetry();
    expect(tel[0]?.ramTurbo).toBe(true);
  });

  it("calls POST /api/ram/person/extended for bulk age rejuvenation with expectedSaveGuid", async () => {
    mockJsonOk({
      ok: true,
      engine: "ram",
      entityKind: "person_ext",
      readCount: 0,
      applied: 3,
      skipped: 0,
      fallbackNeeded: 0,
      total: 3,
      elapsedMs: 1,
      results: [],
    });

    const res = await bridgeApi.ramPersonExtended({
      uids: [1001, 1002, 1003],
      field: "dob_year",
      mode: "add",
      value: 2,
    });
    expect(res.applied).toBe(3);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/ram/person/extended");
    const body = JSON.parse(init.body);
    expect(body.uids).toEqual([1001, 1002, 1003]);
    expect(body.field).toBe("dob_year");
    expect(body.mode).toBe("add");
    expect(body.value).toBe("2");
    expect(body.expectedSaveGuid).toBe(424242);
  });

  it("routes all 4 Native Action groups (A.2–A.5) to their exact Bridge endpoints with expectedSaveGuid", async () => {
    mockJsonOk({ ok: true, op: "immediate_transfer" });
    await bridgeApi.runTransferAction({ op: "immediate_transfer", refKey: "p_100" });
    expect(fetchMock.mock.calls[0][0]).toContain("/api/transfers/action");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      op: "immediate_transfer",
      refKey: "p_100",
      expectedSaveGuid: 424242,
    });

    mockJsonOk({ ok: true, op: "praise_performance", dispatched: 25, total: 25 });
    const intRes = await bridgeApi.runInteractionAction({
      op: "praise_performance",
      scope: "squad",
    });
    expect(intRes.dispatched).toBe(25);
    expect(fetchMock.mock.calls[1][0]).toContain("/api/interactions/action");

    mockJsonOk({ ok: true, op: "debug_scout_player", scouted: 3, total: 3 });
    const scoutRes = await bridgeApi.runScoutingAction({
      op: "debug_scout_player",
      refKeys: ["p_1", "p_2", "p_3"],
    });
    expect(scoutRes.scouted).toBe(3);
    expect(fetchMock.mock.calls[2][0]).toContain("/api/scouting/action");

    mockJsonOk({ ok: true, op: "mark_all_messages_read" });
    await bridgeApi.runWorldAction({ op: "mark_all_messages_read" });
    expect(fetchMock.mock.calls[3][0]).toContain("/api/world/action");
  });
});
