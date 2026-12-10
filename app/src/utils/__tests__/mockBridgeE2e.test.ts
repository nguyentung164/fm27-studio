import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  bridgeApi,
  clearClientBridgeTelemetry,
  getActiveExpectedSaveGuid,
  setActiveExpectedSaveGuid,
  setClientReadOnlyMode,
} from "../../api";

interface MockIncomingMessage {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  on(event: "data", listener: (chunk: Uint8Array | string) => void): void;
  on(event: "end", listener: () => void): void;
  on(event: "error", listener: (err: Error) => void): void;
}

interface MockServerResponse {
  writeHead(statusCode: number, headers?: Record<string, string>): void;
  end(body?: string): void;
}

interface MockHttpServer {
  listen(port: number, host: string, listeningListener?: () => void): void;
  address(): { port: number; address: string } | string | null;
  close(callback?: (err?: Error) => void): void;
}

interface NodeHttpModule {
  createServer(
    requestListener: (req: MockIncomingMessage, res: MockServerResponse) => void
  ): MockHttpServer;
}

interface RecordedRequest {
  method: string;
  pathname: string;
  searchParams: Record<string, string>;
  rawUrl: string;
  bodyText: string;
  bodyJson?: unknown;
}

async function loadNodeHttp(): Promise<NodeHttpModule> {
  const specifier = "node:http";
  return (await import(/* @vite-ignore */ specifier)) as NodeHttpModule;
}

function readRequestBody(req: MockIncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const decoder = new TextDecoder();
    let text = "";
    req.on("data", (chunk) => {
      text +=
        typeof chunk === "string"
          ? chunk
          : decoder.decode(chunk, { stream: true });
    });
    req.on("end", () => {
      text += decoder.decode();
      resolve(text);
    });
    req.on("error", reject);
  });
}

describe("Mock-Bridge Real Local HTTP E2E Smoke Suite", () => {
  const BRIDGE_ORIGIN = "http://127.0.0.1:27027";
  const originalFetch = globalThis.fetch;

  let server: MockHttpServer | null = null;
  let mockOrigin = "";
  const recordedRequests: RecordedRequest[] = [];

  beforeAll(async () => {
    const http = await loadNodeHttp();

    server = http.createServer((req, res) => {
      void (async () => {
        const method = (req.method ?? "GET").toUpperCase();
        const rawUrl = req.url ?? "/";
        const parsedUrl = new URL(rawUrl, "http://127.0.0.1");
        const searchParams: Record<string, string> = {};
        parsedUrl.searchParams.forEach((value, key) => {
          searchParams[key] = value;
        });

        const bodyText =
          method === "POST" || method === "PUT" || method === "PATCH"
            ? await readRequestBody(req)
            : "";
        let bodyJson: unknown;
        if (bodyText.trim()) {
          try {
            bodyJson = JSON.parse(bodyText);
          } catch {
            bodyJson = undefined;
          }
        }

        recordedRequests.push({
          method,
          pathname: parsedUrl.pathname,
          searchParams,
          rawUrl,
          bodyText,
          bodyJson,
        });

        const sendJson = (payload: unknown, statusCode = 200) => {
          res.writeHead(statusCode, {
            "Content-Type": "application/json; charset=utf-8",
          });
          res.end(JSON.stringify(payload));
        };

        if (method === "GET" && parsedUrl.pathname === "/api/status") {
          sendJson({
            connected: true,
            ready: true,
            version: "7.1.0",
            saveGuid: 77441122,
            igeAvailable: true,
            gameDate: "2026-08-20",
            currencySymbol: "£",
            capabilities: [
              "tables",
              "ram_languages",
              "bulk_add_language",
              "contextual_db_search",
              "fortress_safety",
              "save_guid_write_guard",
            ],
          });
          return;
        }

        if (method === "GET" && parsedUrl.pathname === "/api/table") {
          const tableId = parsedUrl.searchParams.get("id") ?? "";
          sendJson({
            ok: true,
            id: tableId,
            name: "Ngôn ngữ bổ sung",
            path: "Cá nhân > Ngôn ngữ",
            dbTableType: 8,
            allowSort: true,
            isReadOnly: false,
            columns: ["Ngôn ngữ", "Mức độ"],
            rows: [
              {
                rowId: "r0",
                index: 0,
                rowName: "Tiếng Anh",
                rowString: "Tiếng Anh (Lưu loát)",
                rowRecordRefKey: "dbr_8_7",
                rowRecordTableType: 8,
                isReadOnly: false,
                cells: [
                  {
                    id: "s1_t1_r0_c0",
                    group: "Table",
                    path: "Cá nhân > Ngôn ngữ",
                    name: "Ngôn ngữ",
                    kind: "dbrecord",
                    value: "dbr_8_7",
                    displayValue: "Tiếng Anh",
                    isReadOnly: false,
                    dbTableType: 8,
                  },
                  {
                    id: "s1_t1_r0_c1",
                    group: "Table",
                    path: "Cá nhân > Ngôn ngữ",
                    name: "Mức độ",
                    kind: "number",
                    value: "10",
                    displayValue: "10",
                    isReadOnly: false,
                  },
                ],
              },
            ],
          });
          return;
        }

        if (method === "POST" && parsedUrl.pathname === "/api/table/row") {
          const payload = (bodyJson ?? {}) as Record<string, unknown>;
          if (payload.recordRefKey === "dbr_8_999") {
            sendJson({
              ok: false,
              op: payload.op,
              tableId: payload.tableId,
              beforeRowCount: 1,
              rowCount: 1,
              error: "FM27 did not add record dbr_8_999 (already exists or rejected)",
            });
            return;
          }
          sendJson({
            ok: true,
            op: payload.op,
            tableId: payload.tableId,
            beforeRowCount: 1,
            rowCount: 2,
          });
          return;
        }

        if (method === "GET" && parsedUrl.pathname === "/api/ram/languages") {
          await new Promise((resolve) => setTimeout(resolve, 25));
          sendJson({
            ok: true,
            source: "ram",
            count: 3,
            languages: [
              { dbIndex: 7, uid: 1007, name: "Tiếng Anh", refKey: "dbr_8_7" },
              { dbIndex: 90, uid: 1090, name: "Tiếng Việt", refKey: "dbr_8_90" },
              { dbIndex: 12, uid: 1012, name: "Tiếng Tây Ban Nha", refKey: "dbr_8_12" },
            ],
          });
          return;
        }

        if (
          method === "GET" &&
          parsedUrl.pathname === "/api/ram/person/languages"
        ) {
          const rawKeys = parsedUrl.searchParams.get("refKeys") ?? "";
          const keys = rawKeys
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean);
          sendJson({
            ok: true,
            source: "ram",
            count: keys.length,
            elapsedMs: 3,
            items: keys.map((rk, idx) => ({
              uid: 10000 + idx,
              dbIndex: idx,
              refKey: rk,
              primaryLanguageIndex: 7,
              primaryLanguageName: "Tiếng Anh",
              languages: [
                {
                  dbIndex: 7,
                  uid: 1007,
                  name: "Tiếng Anh",
                  refKey: "dbr_8_7",
                  proficiency: 10,
                  cannotSpeak: false,
                },
              ],
            })),
          });
          return;
        }

        if (
          method === "POST" &&
          parsedUrl.pathname === "/api/bulk/add-language"
        ) {
          const payload = (bodyJson ?? {}) as {
            refKeys?: string[];
            languageRefKey?: string;
            proficiency?: number;
          };
          const keys = Array.isArray(payload.refKeys) ? payload.refKeys : [];
          let added = 0;
          let skipped = 0;
          let failed = 0;
          const results = keys.map((rk) => {
            const num = Number(rk.replace(/^p_/, ""));
            if (num % 10 === 0) {
              failed += 1;
              return {
                refKey: rk,
                status: "failed",
                error: "Person locked in match",
              };
            }
            if (num % 5 === 0) {
              skipped += 1;
              return {
                refKey: rk,
                status: "skipped",
                reason: "already_known",
              };
            }
            added += 1;
            return { refKey: rk, status: "added" };
          });
          sendJson({
            ok: true,
            languageRefKey: payload.languageRefKey,
            proficiency: payload.proficiency,
            total: keys.length,
            added,
            skipped,
            failed,
            elapsedMs: 11,
            results,
          });
          return;
        }

        if (method === "GET" && parsedUrl.pathname === "/api/db-search") {
          sendJson({
            ok: true,
            tableType: Number(parsedUrl.searchParams.get("tableType") ?? "0"),
            query: parsedUrl.searchParams.get("q") ?? "",
            count: 1,
            results: [
              {
                refKey: "c_602_db_14",
                uid: 602,
                dbIndex: 14,
                name: "Arsenal",
                tableType: 3,
              },
            ],
          });
          return;
        }

        sendJson({ ok: false, error: `Unknown endpoint: ${parsedUrl.pathname}` }, 404);
      })();
    });

    await new Promise<void>((resolve) => {
      server!.listen(0, "127.0.0.1", () => resolve());
    });

    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Mock HTTP server did not bind to an IPv4 ephemeral port");
    }
    mockOrigin = `http://127.0.0.1:${addr.port}`;

    // Route real bridge requests (http://127.0.0.1:27027/...) to our ephemeral local HTTP server
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const rawUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;
      if (rawUrl.startsWith(BRIDGE_ORIGIN)) {
        const rewritten = `${mockOrigin}${rawUrl.slice(BRIDGE_ORIGIN.length)}`;
        return originalFetch(rewritten, init);
      }
      return originalFetch(input, init);
    }) as typeof fetch;
  });

  beforeEach(() => {
    recordedRequests.length = 0;
    setClientReadOnlyMode(false);
    setActiveExpectedSaveGuid(0);
    clearClientBridgeTelemetry();
  });

  afterEach(() => {
    setClientReadOnlyMode(false);
    setActiveExpectedSaveGuid(0);
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    setClientReadOnlyMode(false);
    setActiveExpectedSaveGuid(0);
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((err) => (err ? reject(err) : resolve()));
      });
      server = null;
    }
  });

  it("1. GET /api/status parses readiness, version, capabilities, and tracks active save GUID", async () => {
    const status = await bridgeApi.getStatus();

    expect(status.ready).toBe(true);
    expect(status.version).toBe("7.1.0");
    expect(status.capabilities).toEqual(
      expect.arrayContaining([
        "tables",
        "ram_languages",
        "bulk_add_language",
        "contextual_db_search",
      ])
    );
    expect(getActiveExpectedSaveGuid()).toBe(77441122);
    expect(recordedRequests).toHaveLength(1);
    expect(recordedRequests[0]).toMatchObject({
      method: "GET",
      pathname: "/api/status",
    });
  });

  it("2. GET /api/table returns columns, rows, and client-enriched cell metadata", async () => {
    const detail = await bridgeApi.getTable("s1_t1");

    expect(detail.ok).toBe(true);
    expect(detail.id).toBe("s1_t1");
    expect(detail.columns).toEqual(["Ngôn ngữ", "Mức độ"]);
    expect(detail.rows).toHaveLength(1);
    expect(detail.rows[0]?.rowName).toBe("Tiếng Anh");
    expect(detail.rows[0]?.cells).toHaveLength(2);
    expect(detail.rows[0]?.cells[0]).toMatchObject({
      id: "s1_t1_r0_c0",
      kind: "dbrecord",
      semanticType: "dbrecord",
      stableKey: "Cá nhân > Ngôn ngữ::Ngôn ngữ",
    });
    expect(detail.rows[0]?.cells[1]?.stableKey).toBe(
      "Cá nhân > Ngôn ngữ::Mức độ"
    );
    expect(recordedRequests[0]?.searchParams).toEqual({ id: "s1_t1" });
  });

  it("3. POST /api/table/row forwards expectedSaveGuid on success and propagates rejection errors verbatim", async () => {
    setActiveExpectedSaveGuid(77441122);

    const okRes = await bridgeApi.mutateTableRow({
      tableId: "s1_t1",
      op: "add_record",
      recordRefKey: "dbr_8_7",
      dbTableType: 8,
      dbIndex: 7,
    });

    expect(okRes).toMatchObject({
      ok: true,
      rowCount: 2,
      beforeRowCount: 1,
    });
    expect(recordedRequests[0]?.method).toBe("POST");
    expect(recordedRequests[0]?.pathname).toBe("/api/table/row");
    expect(recordedRequests[0]?.bodyJson).toEqual({
      tableId: "s1_t1",
      op: "add_record",
      recordRefKey: "dbr_8_7",
      dbTableType: 8,
      dbIndex: 7,
      expectedSaveGuid: 77441122,
    });

    const rejectRes = await bridgeApi.mutateTableRow({
      tableId: "s1_t1",
      op: "add_record",
      recordRefKey: "dbr_8_999",
      dbTableType: 8,
      dbIndex: 999,
    });

    expect(rejectRes.ok).toBe(false);
    expect(rejectRes.error).toBe(
      "FM27 did not add record dbr_8_999 (already exists or rejected)"
    );
  });

  it("4. GET /api/ram/languages deduplicates concurrent in-flight requests and parses catalog", async () => {
    const [first, second] = await Promise.all([
      bridgeApi.getRamLanguages(),
      bridgeApi.getRamLanguages(),
    ]);

    expect(recordedRequests).toHaveLength(1);
    expect(recordedRequests[0]?.pathname).toBe("/api/ram/languages");
    expect(first.ok).toBe(true);
    expect(first.count).toBe(3);
    expect(first.languages.map((l) => l.name)).toEqual([
      "Tiếng Anh",
      "Tiếng Việt",
      "Tiếng Tây Ban Nha",
    ]);
    expect(second).toEqual(first);
  });

  it("5. GET /api/ram/person/languages chunks 205 refKeys into 180 + 25 HTTP GETs and aggregates all 205 items", async () => {
    const refKeys = Array.from({ length: 205 }, (_, i) => `p_${10000 + i}`);

    const res = await bridgeApi.getRamPersonLanguages({ refKeys });

    expect(recordedRequests).toHaveLength(2);
    expect(recordedRequests[0]?.method).toBe("GET");
    expect(recordedRequests[0]?.pathname).toBe("/api/ram/person/languages");
    expect(recordedRequests[0]?.searchParams.refKeys.split(",")).toHaveLength(
      180
    );
    expect(recordedRequests[1]?.searchParams.refKeys.split(",")).toHaveLength(
      25
    );

    expect(res.ok).toBe(true);
    expect(res.count).toBe(205);
    expect(res.items).toHaveLength(205);
    expect(res.items[0]?.refKey).toBe("p_10000");
    expect(res.items[204]?.refKey).toBe("p_10204");
    expect(res.elapsedMs).toBe(6);
  });

  it("6. POST /api/bulk/add-language chunks 55 refKeys into 40 + 15 HTTP POSTs and aggregates added/skipped/failed", async () => {
    setActiveExpectedSaveGuid(77441122);
    const refKeys = Array.from({ length: 55 }, (_, i) => `p_${20001 + i}`);

    const res = await bridgeApi.bulkAddLanguage({
      refKeys,
      languageRefKey: "dbr_8_7",
      proficiency: 10,
    });

    expect(recordedRequests).toHaveLength(2);
    expect(recordedRequests[0]?.method).toBe("POST");
    expect(recordedRequests[0]?.pathname).toBe("/api/bulk/add-language");

    const body1 = recordedRequests[0]?.bodyJson as {
      refKeys: string[];
      languageRefKey: string;
      proficiency: number;
      expectedSaveGuid: number;
    };
    const body2 = recordedRequests[1]?.bodyJson as {
      refKeys: string[];
      languageRefKey: string;
      proficiency: number;
      expectedSaveGuid: number;
    };

    expect(body1.refKeys).toHaveLength(40);
    expect(body2.refKeys).toHaveLength(15);
    expect(body1.languageRefKey).toBe("dbr_8_7");
    expect(body1.proficiency).toBe(10);
    expect(body1.expectedSaveGuid).toBe(77441122);
    expect(body2.expectedSaveGuid).toBe(77441122);

    // For 20001..20055 (55 items):
    // divisible by 10 -> 20010, 20020, 20030, 20040, 20050 (5 failed)
    // divisible by 5 (not 10) -> 20005, 20015, 20025, 20035, 20045, 20055 (6 skipped)
    // remaining -> 44 added
    expect(res.ok).toBe(true);
    expect(res.total).toBe(55);
    expect(res.failed).toBe(5);
    expect(res.skipped).toBe(6);
    expect(res.added).toBe(44);
    expect(res.results).toHaveLength(55);
    expect(res.elapsedMs).toBe(22);
  });

  it("7. GET /api/db-search forwards contextMode=move_club query parameter over real HTTP", async () => {
    const res = await bridgeApi.searchDbRecords(
      3,
      "Arsenal",
      20,
      undefined,
      "move_club"
    );

    expect(res.ok).toBe(true);
    expect(res.results[0]?.name).toBe("Arsenal");
    expect(recordedRequests).toHaveLength(1);
    expect(recordedRequests[0]?.pathname).toBe("/api/db-search");
    expect(recordedRequests[0]?.searchParams).toEqual({
      tableType: "3",
      q: "Arsenal",
      limit: "20",
      contextMode: "move_club",
    });
  });

  it("8. client Read-Only lock blocks mutateTableRow and bulkAddLanguage locally without hitting HTTP", async () => {
    setClientReadOnlyMode(true);

    const mutateRes = await bridgeApi.mutateTableRow({
      tableId: "s1_t1",
      op: "add_record",
      recordRefKey: "dbr_8_7",
      dbTableType: 8,
      dbIndex: 7,
    });
    const bulkRes = await bridgeApi.bulkAddLanguage({
      refKeys: ["p_1", "p_2", "p_3"],
      languageRefKey: "dbr_8_7",
      proficiency: 10,
    });

    expect(mutateRes.ok).toBe(false);
    expect(mutateRes.code).toBe("read_only_mode");
    expect(bulkRes).toMatchObject({
      ok: false,
      code: "read_only_mode",
      total: 3,
      added: 0,
      skipped: 0,
      failed: 3,
      results: [],
    });
    expect(recordedRequests).toHaveLength(0);
  });
});
