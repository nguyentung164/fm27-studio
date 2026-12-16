using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        // ==================== HTTP Server ====================
        private string StartHttpServer()
        {
            if (!_running) return "bridge_stopped";
            HttpListener listener = null;
            try
            {
                listener = new HttpListener();
                listener.Prefixes.Add("http://127.0.0.1:27027/");
                listener.Start();
                _http = listener;
                _httpThread = new Thread(HttpLoop) { IsBackground = true, Name = "FM27StudioHttp" };
                _httpThread.Start();
                return null;
            }
            catch (Exception ex)
            {
                try { listener?.Close(); } catch { }
                return $"{ex.GetType().Name}: {ex.Message}";
            }
        }

        private void HttpLoop()
        {
            while (_running && _http != null && _http.IsListening)
            {
                try
                {
                    var ctx = _http.GetContext();
                    ThreadPool.QueueUserWorkItem(HandleHttpCallback, ctx);
                }
                catch (HttpListenerException hex)
                {
                    if (!_running || _http == null || !_http.IsListening) break;
                    Plugin.WriteLog($"HttpLoop transient HttpListenerException ({hex.ErrorCode}): {hex.Message}");
                    continue;
                }
                catch (ObjectDisposedException)
                {
                    break;
                }
                catch (Exception ex)
                {
                    if (!_running || _http == null || !_http.IsListening) break;
                    Plugin.WriteLog("HttpLoop error: " + ex.Message);
                    continue;
                }
            }
        }

        private void HandleHttpCallback(object state)
        {
            HandleHttp((HttpListenerContext)state);
        }

        private static bool TryReadRequestBodyCapped(HttpListenerRequest req, int maxBytes, out string body, out string err)
        {
            body = "";
            err = null;
            if (!req.HasEntityBody) return true;

            if (req.ContentLength64 > maxBytes)
            {
                err = $"Request body exceeds {maxBytes} byte limit";
                return false;
            }

            using (var ms = new MemoryStream())
            {
                byte[] buf = new byte[16384];
                int total = 0;
                int read;
                while ((read = req.InputStream.Read(buf, 0, buf.Length)) > 0)
                {
                    total += read;
                    if (total > maxBytes)
                    {
                        err = $"Request body exceeds {maxBytes} byte limit";
                        return false;
                    }
                    ms.Write(buf, 0, read);
                }
                body = Encoding.UTF8.GetString(ms.ToArray());
                return true;
            }
        }

        private static void WriteJsonResponseWithStatus(HttpListenerResponse resp, int statusCode, string json)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(json ?? "{}");
            resp.StatusCode = statusCode;
            resp.ContentType = "application/json; charset=utf-8";
            resp.ContentLength64 = bytes.Length;
            resp.OutputStream.Write(bytes, 0, bytes.Length);
        }

        private static void WriteJsonResponse(HttpListenerResponse resp, string json)
        {
            WriteJsonResponseWithStatus(resp, 200, json);
        }

        private void HandleHttp(HttpListenerContext ctx)
        {
            try
            {
                // [M-1 + v6.3.1] Restrict CORS strictly to localhost / 127.0.0.1 / tauri.localhost & block evil cross-origin CSRF
                string origin = ctx.Request.Headers["Origin"];
                if (CorsHelper.ShouldBlockCrossOrigin(origin))
                {
                    WriteJsonResponseWithStatus(
                        ctx.Response,
                        403,
                        "{\"ok\":false,\"code\":\"origin_forbidden\",\"error\":\"Blocked cross-origin request\"}");
                    return;
                }
                if (CorsHelper.IsAllowedOrigin(origin))
                {
                    ctx.Response.Headers.Add("Access-Control-Allow-Origin", origin);
                    ctx.Response.Headers.Add("Vary", "Origin");
                    ctx.Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                    ctx.Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type");
                    ctx.Response.Headers.Add("Access-Control-Allow-Private-Network", "true");
                }

                if (string.Equals(ctx.Request.HttpMethod, "OPTIONS", StringComparison.OrdinalIgnoreCase))
                {
                    ctx.Response.StatusCode = 204;
                    return;
                }

                string rawPath = ctx.Request.Url != null ? (ctx.Request.Url.AbsolutePath ?? "/") : "/";
                string path = rawPath.TrimEnd('/').ToLowerInvariant();
                if (path.Length == 0) path = "/";

                var qs = ctx.Request.QueryString;

                if (TryHandleImageRequest(ctx, path, qs))
                    return;

                // [v6.3.0 + v6.3.1] Handle lightweight /api/cancel, /api/logs, and /api/safety directly off-main-thread
                // so cancelling a long scan, viewing logs, or toggling safety locks NEVER blocks behind Unity main-thread work!
                if (path == "/api/cancel")
                {
                    string cancelId = (qs["id"] ?? qs["reqId"] ?? "").Trim();
                    WriteJsonResponse(ctx.Response, RegisterCooperativeCancel(cancelId));
                    return;
                }
                if (path == "/api/logs")
                {
                    int tail = int.TryParse(qs["tail"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int tl) ? tl : 60;
                    WriteJsonResponse(ctx.Response, BuildBridgeLogsJson(tail));
                    return;
                }
                if (path == "/api/safety")
                {
                    if (string.Equals(ctx.Request.HttpMethod, "POST", StringComparison.OrdinalIgnoreCase))
                    {
                        if (!TryReadRequestBodyCapped(ctx.Request, MaxRequestBodyBytes, out string safetyBody, out string safetyBodyErr))
                        {
                            WriteJsonResponse(ctx.Response, $"{{\"ok\":false,\"error\":{MiniJson.Esc(safetyBodyErr)}}}");
                            return;
                        }
                        WriteJsonResponse(ctx.Response, HandlePostSafety(safetyBody));
                    }
                    else
                    {
                        WriteJsonResponse(ctx.Response, BuildSafetyJson());
                    }
                    return;
                }

                if (_readOnlyMode && IsMutatingEndpointPath(path))
                {
                    WriteJsonResponse(ctx.Response, ReadOnlyModeErrorJson);
                    return;
                }

                if (!TryReadRequestBodyCapped(ctx.Request, MaxRequestBodyBytes, out string body, out string bodyErr))
                {
                    WriteJsonResponse(ctx.Response, $"{{\"ok\":false,\"error\":{MiniJson.Esc(bodyErr)}}}");
                    return;
                }

                string reqId = (qs["reqId"] ?? "").Trim();
                var tcs = new TaskCompletionSource<string>();
                int callerCancelled = 0;
                Func<bool> isCancelled = () => Volatile.Read(ref callerCancelled) != 0
                    || (!string.IsNullOrEmpty(reqId) && _cancelledReqIds.ContainsKey(reqId));

                _mainQueue.Enqueue(() =>
                {
                    if (isCancelled())
                    {
                        tcs.TrySetResult("{\"ok\":false,\"error\":\"Request timed out\"}");
                        return;
                    }

                    // [v6.3.3] Single-flight coalescing for /api/status (avoids duplicate 24-prop SI.Bindable waves)
                    if (path == "/" || path == "/status" || path == "/api/status")
                    {
                        HandleStatusCoalesced(isCancelled, res => tcs.TrySetResult(res));
                        return;
                    }

                    Action<Action> executeRoute = releaseRead =>
                    {
                        Action<string> done = res =>
                        {
                            releaseRead?.Invoke();
                            tcs.TrySetResult(res);
                        };

                        if (isCancelled())
                        {
                            done("{\"ok\":false,\"code\":\"cancelled\",\"error\":\"Request cancelled\"}");
                            return;
                        }

                        try
                        {
                            if (IsMutatingEndpointPath(path))
                            {
                                if (_readOnlyMode)
                                {
                                    done(ReadOnlyModeErrorJson);
                                    return;
                                }
                                if (!TryCheckWriteSaveGuid(body, out string saveGuidErr))
                                {
                                    done(saveGuidErr);
                                    return;
                                }
                            }

                            switch (path)
                            {
                                case "/api/teams":
                                    HandleTeams(qs["refKey"] ?? qs["clubRefKey"], done);
                                    break;
                                case "/api/squad":
                                    int? teamIdx = int.TryParse(qs["teamIndex"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int ti) ? ti : (int?)null;
                                    HandleSquad(teamIdx, qs["scope"] ?? "first", qs["clubRefKey"], done);
                                    break;
                                case "/api/staff":
                                    HandleStaff(qs["clubRefKey"] ?? qs["refKey"], done);
                                    break;
                                case "/api/nations":
                                    HandleNations(done);
                                    break;
                                case "/api/viewed":
                                    HandleViewed(done);
                                    break;
                                case "/api/entity":
                                    HandleLoadEntity(
                                        qs["target"] ?? "club",
                                        qs["refKey"],
                                        qs["sections"] ?? "all",
                                        isCancelled,
                                        done,
                                        ScoutFilterHelper.ParseBoolFlag(qs["keepTeam"]));
                                    break;
                                case "/api/scan":
                                    int start = int.TryParse(qs["start"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int s) ? s : 0;
                                    int cnt = int.TryParse(qs["count"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int c) ? c : 40;
                                    if (!ParseScoutFilterCriteria(qs, out var scanFilter, out string scanAttrsErr))
                                    {
                                        done($"{{\"ok\":false,\"error\":{MiniJson.Esc(scanAttrsErr)},\"items\":[]}}");
                                        break;
                                    }
                                    HandleScan(qs["type"] ?? "person", start, cnt, scanFilter, done);
                                    break;
                                case "/api/scout":
                                    if (!ParseScoutFilterCriteria(qs, out var scoutFilter, out string scoutAttrsErr))
                                    {
                                        done($"{{\"ok\":false,\"error\":{MiniJson.Esc(scoutAttrsErr)},\"type\":\"person\",\"smart\":true,\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"start\":0,\"count\":0,\"items\":[]}}");
                                        break;
                                    }
                                    int? scoutLimitRaw = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int scl) ? scl : (int?)null;
                                    int scoutLimit = SmartScoutHelper.ClampLimit(scoutLimitRaw);
                                    HandleSmartScout(scoutFilter, scoutLimit, isCancelled, done);
                                    break;
                                case "/api/search":
                                    int lim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int l) ? l : 60;
                                    HandleSearch(qs["q"] ?? qs["query"] ?? "", lim, isCancelled, done);
                                    break;
                                case "/api/db-search":
                                    if (!int.TryParse(qs["tableType"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int dbTt))
                                    {
                                        done("{\"ok\":false,\"error\":\"Missing or invalid 'tableType' query parameter\",\"count\":0,\"results\":[]}");
                                        break;
                                    }
                                    int dbLim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int dl) ? dl : 40;
                                    HandleDbSearch(dbTt, qs["q"] ?? qs["query"] ?? "", dbLim, isCancelled, done, qs["contextMode"] ?? qs["context"] ?? "");
                                    break;
                                case "/api/table":
                                    HandleTable(qs["id"] ?? qs["tableId"], isCancelled, done);
                                    break;
                                case "/api/table/row":
                                    HandleTableRow(body, done);
                                    break;
                                case "/api/field/meta":
                                    HandleFieldMeta(qs["id"] ?? qs["fieldId"], done);
                                    break;
                                case "/api/field/optional":
                                    HandleFieldOptional(body, done);
                                    break;
                                case "/api/field/set":
                                    HandleSetField(body, done);
                                    break;
                                case "/api/field/set-record":
                                    HandleSetFieldRecord(body, done);
                                    break;
                                case "/api/fields/batch":
                                    HandleBatchFields(body, done);
                                    break;
                                case "/api/action":
                                    HandleAction(body, done);
                                    break;
                                case "/api/event":
                                    HandleEvent(body, done);
                                    break;
                                case "/api/move":
                                    HandleMove(body, done);
                                    break;
                                case "/api/swap":
                                    HandleSwap(body, done);
                                    break;
                                case "/api/person/stats":
                                    HandlePersonStats(qs["refKey"], qs["target"], done);
                                    break;
                                case "/api/youth-intake":
                                    HandleYouthIntake(qs["refKey"] ?? qs["clubRefKey"], done);
                                    break;
                                case "/api/shortlists":
                                    int? slIdx = int.TryParse(qs["index"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int sli) ? sli : (int?)null;
                                    HandleShortlists(qs["kind"] ?? "player", slIdx, isCancelled, done);
                                    break;
                                case "/api/club/audit":
                                    HandleClubAudit(qs["clubRefKey"] ?? qs["refKey"], done);
                                    break;
                                case "/api/similar":
                                    int? simMaxAge = int.TryParse(qs["maxAge"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int sma) ? sma : (int?)null;
                                    int? simMinPa = int.TryParse(qs["minPa"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int smpa) ? smpa : (int?)null;
                                    bool simFree = ScoutFilterHelper.ParseBoolFlag(qs["freeAgent"]);
                                    int? simContractMonths = int.TryParse(qs["contractMonths"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int scm) ? scm : (int?)null;
                                    int? simLimit = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int slm) ? slm : (int?)null;
                                    int? simScanLimit = int.TryParse(qs["scanLimit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int ssl) ? ssl : (int?)null;
                                    int? simStart = int.TryParse(qs["start"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int sst) ? sst : (int?)null;
                                    HandleSimilar(qs["refKey"], simMaxAge, simMinPa, simFree, simContractMonths, simLimit, simScanLimit, simStart, qs["gender"], isCancelled, done);
                                    break;
                                case "/api/opposition":
                                    HandleOpposition(qs["clubRefKey"] ?? qs["refKey"], done);
                                    break;
                                case "/api/bargains":
                                    int bMaxAge = int.TryParse(qs["maxAge"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int bma) ? bma : 32;
                                    int bMinPa = int.TryParse(qs["minPa"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int bmp) ? bmp : 135;
                                    long bMaxFee = long.TryParse(qs["maxFee"], NumberStyles.Integer, CultureInfo.InvariantCulture, out long bmf) ? bmf : 0L;
                                    int bMonths = int.TryParse(qs["contractMonths"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int bcm) ? bcm : 12;
                                    int bLim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int blm) ? blm : 60;
                                    HandleBargains(qs["mode"] ?? "all", bMaxAge, bMinPa, bMaxFee, bMonths, bLim, qs["gender"] ?? "", isCancelled, done);
                                    break;
                                case "/api/db-tables":
                                    HandleExtendedDbTables(done);
                                    break;
                                case "/api/tactics":
                                    HandleTactics(qs["clubRefKey"] ?? qs["refKey"], done, qs["scope"], qs["teamIndex"]);
                                    break;
                                case "/api/tactics/grid":
                                    HandleTacticsGrid(qs["phase"], done);
                                    break;
                                case "/api/tactics/teams":
                                    HandleTacticsTeams(done);
                                    break;
                                case "/api/datahub":
                                    HandleDataHub(qs["clubRefKey"] ?? qs["refKey"], done);
                                    break;
                                case "/api/match/live":
                                    HandleLiveMatch(done);
                                    break;
                                case "/api/finances":
                                    HandleFinances(qs["clubRefKey"] ?? qs["refKey"], done);
                                    break;
                                case "/api/dynamics":
                                    HandleDynamics(qs["clubRefKey"] ?? qs["refKey"], done);
                                    break;
                                case "/api/diag/event-record":
                                    HandleDiagEventRecord(body, done);
                                    break;
                                case "/api/training/coach-assign":
                                    HandleCoachAssign(body, done);
                                    break;
                                case "/api/partnerships":
                                    HandlePartnerships(isCancelled, done);
                                    break;
                                case "/api/partnerships/set":
                                    HandlePartnershipSet(body, done);
                                    break;
                                case "/api/diag/person-ptr":
                                    HandleDiagPersonPtr(qs["dbIndex"], done);
                                    break;
                                case "/api/diag/mem":
                                    HandleDiagMem(qs["addr"], qs["len"], done);
                                    break;
                                case "/api/diag/memscan":
                                    HandleDiagMemScan(qs["value"], qs["size"], qs["max"], qs["align"], done);
                                    break;
                                case "/api/diag/prop-names":
                                    HandleDiagPropNames(qs["filter"], done);
                                    break;
                                case "/api/diag/ref-props":
                                    HandleDiagRefProps(qs["type"], done);
                                    break;
                                case "/api/diag/tactics-panel":
                                    HandleDiagTacticsPanel(done);
                                    break;
                                case "/api/diag/bind":
                                    HandleDiagBind(qs["path"], qs["index"], qs["props"], done, qs["ctx"], qs["xctx"]);
                                    break;
                                case "/api/training/coaches":
                                    HandleTrainingCoaches(qs["clubUid"], done);
                                    break;
                                case "/api/fixtures":
                                    int fixLim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int fl) ? fl : 15;
                                    HandleFixtures(qs["clubRefKey"] ?? qs["refKey"], fixLim, done);
                                    break;
                                case "/api/image/status":
                                    HandleImageStatus(done);
                                    break;
                                case "/api/ram/diag":
                                    HandleRamDiag(done);
                                    break;
                                case "/api/ram/reset":
                                    HandleRamReset(done);
                                    break;
                                case "/api/ram/batch":
                                    HandleRamBatch(body, done);
                                    break;
                                case "/api/ram/tables/status":
                                    HandleRamTablesStatus(done);
                                    break;
                                case "/api/ram/entity/batch":
                                    HandleRamEntityBatch(body, done);
                                    break;
                                case "/api/ram/entity/search":
                                    int ramSrchLim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int rsl) ? rsl : 25;
                                    HandleRamEntitySearch(qs["kind"] ?? qs["entityKind"] ?? "", qs["q"] ?? qs["query"] ?? "", ramSrchLim, done);
                                    break;
                                case "/api/ram/person/extended":
                                    HandleRamPersonExtended(body, done);
                                    break;
                                case "/api/ram/stadium/detail":
                                    long stadUid = long.TryParse(qs["uid"], NumberStyles.Integer, CultureInfo.InvariantCulture, out long su) ? su : 0L;
                                    int stadDbIdx = int.TryParse(qs["dbIndex"] ?? qs["dbIdx"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int sdi) ? sdi : -1;
                                    HandleRamStadiumDetail(stadUid, stadDbIdx, done);
                                    break;
                                case "/api/ram/stadium/stands":
                                    HandleRamStadiumStands(body, done);
                                    break;
                                case "/api/ram/club/teams":
                                    long ctUid = long.TryParse(qs["uid"] ?? qs["clubUid"], NumberStyles.Integer, CultureInfo.InvariantCulture, out long ctu) ? ctu : 0L;
                                    int ctDbIdx = int.TryParse(qs["dbIndex"] ?? qs["dbIdx"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int ctdi) ? ctdi : -1;
                                    HandleRamClubTeams(ctUid, ctDbIdx, qs["clubRefKey"] ?? qs["refKey"], done);
                                    break;
                                case "/api/ram/club/team/action":
                                    HandleRamClubTeamAction(body, done);
                                    break;
                                case "/api/ram/languages":
                                    HandleRamLanguages(isCancelled, done);
                                    break;
                                case "/api/ram/person/languages":
                                    HandleRamPersonLanguages(qs["refKeys"], qs["refKey"], qs["uids"] ?? qs["uid"], done);
                                    break;
                                case "/api/ram/injuries":
                                    HandleRamInjuries(done);
                                    break;
                                case "/api/ram/club/finances":
                                    long cfUid = long.TryParse(qs["uid"] ?? qs["clubUid"], NumberStyles.Integer, CultureInfo.InvariantCulture, out long cfu) ? cfu : 0L;
                                    int cfDbIdx = int.TryParse(qs["dbIndex"] ?? qs["dbIdx"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int cfdi) ? cfdi : -1;
                                    HandleRamClubFinances(cfUid, cfDbIdx, qs["clubRefKey"] ?? qs["refKey"], done);
                                    break;
                                case "/api/ram/person/intel":
                                    long piUid = long.TryParse(qs["uid"], NumberStyles.Integer, CultureInfo.InvariantCulture, out long piu) ? piu : 0L;
                                    int piDbIdx = int.TryParse(qs["dbIndex"] ?? qs["dbIdx"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int pidi) ? pidi : -1;
                                    HandleRamPersonIntel(qs["refKey"] ?? qs["personRefKey"] ?? "", piUid, piDbIdx, done);
                                    break;
                                case "/api/ram/release-clauses":
                                    int? rcMaxFee = long.TryParse(qs["maxFee"], NumberStyles.Integer, CultureInfo.InvariantCulture, out long rcmxf) && rcmxf > 0
                                        ? (int)Math.Min(rcmxf, int.MaxValue)
                                        : (int?)null;
                                    int? rcMinFee = long.TryParse(qs["minFee"], NumberStyles.Integer, CultureInfo.InvariantCulture, out long rcmnf) && rcmnf > 0
                                        ? (int)Math.Min(rcmnf, int.MaxValue)
                                        : (int?)null;
                                    int? rcMinCa = int.TryParse(qs["minCa"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int rcmca) && rcmca > 0 ? rcmca : (int?)null;
                                    int? rcMinPa = int.TryParse(qs["minPa"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int rcmpa) && rcmpa > 0 ? rcmpa : (int?)null;
                                    int? rcMaxAge = int.TryParse(qs["maxAge"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int rcma) && rcma > 0 ? rcma : (int?)null;
                                    string rcClauseType = qs["clauseType"] ?? "all";
                                    bool rcNewgenOnly = ScoutFilterHelper.ParseBoolFlag(qs["newgenOnly"]);
                                    int rcLimit = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int rclim) && rclim > 0 ? rclim : RamPhase4ClauseOffsets.DefaultScanLimit;
                                    HandleRamReleaseClauses(rcMaxFee, rcMinFee, rcMinCa, rcMinPa, rcMaxAge, rcClauseType, rcNewgenOnly, rcLimit, done);
                                    break;
                                case "/api/ram/nation/clubs":
                                    long ncNatUid = long.TryParse(qs["nationUid"] ?? qs["uid"], NumberStyles.Integer, CultureInfo.InvariantCulture, out long ncu) ? ncu : 0L;
                                    string ncGender = qs["gender"] ?? "all";
                                    int ncLimit = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int nclim) && nclim > 0 ? nclim : RamPhase4ClauseOffsets.DefaultNationClubsLimit;
                                    HandleRamNationClubs(ncNatUid, ncGender, ncLimit, done);
                                    break;
                                case "/api/bulk/add-language":
                                    HandleBulkAddLanguage(body, isCancelled, done);
                                    break;
                                case "/api/transfers/action":
                                    HandleTransferAction(body, done);
                                    break;
                                case "/api/interactions/action":
                                    HandleInteractionAction(body, done);
                                    break;
                                case "/api/scouting/action":
                                    HandleScoutingAction(body, done);
                                    break;
                                case "/api/world/action":
                                    HandleWorldAction(body, done);
                                    break;
                                case "/api/forced-results":
                                    HandleGetForcedResults(done);
                                    break;
                                case "/api/forced-results/mutate":
                                    HandleMutateForcedResult(body, done);
                                    break;
                                case "/api/game/run-to-date":
                                    HandleRunToDate(body, done);
                                    break;
                                case "/api/store":
                                    HandleGetStoreItems(done);
                                    break;
                                case "/api/store/unlock":
                                    HandleStoreUnlock(body, done);
                                    break;
                                case "/api/shortlists/manage":
                                    HandleManageShortlist(body, done);
                                    break;
                                case "/api/leagues/manage":
                                    HandleManageLeagues(body, done);
                                    break;
                                case "/api/tactics/edit":
                                    HandleTacticsEdit(body, done);
                                    break;
                                case "/api/dynamics/edit":
                                    HandleDynamicsEdit(body, done);
                                    break;
                                case "/api/club/extras":
                                    HandleGetClubExtras(qs["clubRefKey"] ?? qs["refKey"], done);
                                    break;
                                case "/api/finances/edit":
                                    HandleFinancesEdit(body, done);
                                    break;
                                case "/api/training/action":
                                    HandleTrainingAction(body, done);
                                    break;
                                case "/api/squad/number":
                                    HandleSetSquadNumber(body, done);
                                    break;
                                case "/api/youth/boost":
                                    HandleYouthBoost(body, done);
                                    break;
                                case "/api/sim/state":
                                    HandleSimState(ScoutFilterHelper.ParseBoolFlag(qs["full"]), done);
                                    break;
                                case "/api/sim/continue":
                                    HandleSimContinue(body, done);
                                    break;
                                case "/api/sim/instant-result":
                                    HandleSimInstantResult(body, done);
                                    break;
                                case "/api/sim/holiday":
                                    HandleSimHoliday(body, done);
                                    break;
                                case "/api/sim/holiday/return":
                                    HandleSimHolidayReturn(done);
                                    break;
                                case "/api/sim/resolve-task":
                                    HandleSimResolveTask(body, done);
                                    break;
                                case "/api/sim/news-respond":
                                    HandleSimNewsRespond(body, done);
                                    break;
                                case "/api/sim/detail-levels":
                                    HandleSimDetailLevels(body, done);
                                    break;
                                case "/api/sim/responsibilities":
                                    HandleSimResponsibilities(body, done);
                                    break;
                                case "/api/sim/live-match-assist":
                                    HandleSimLiveMatchAssist(body, done);
                                    break;
                                case "/api/sim/autopilot/start":
                                    HandleSimAutoPilotStart(body, done);
                                    break;
                                case "/api/sim/autopilot/pause":
                                    HandleSimAutoPilotPause(done);
                                    break;
                                case "/api/sim/autopilot/resume":
                                    HandleSimAutoPilotResume(done);
                                    break;
                                case "/api/sim/autopilot/stop":
                                    HandleSimAutoPilotStop(body, done);
                                    break;
                                case "/api/sim/load-last-save":
                                    HandleSimLoadLastSave(done);
                                    break;
                                case "/api/sim/save-game":
                                    HandleSimSaveGame(body, done);
                                    break;
                                case "/api/sim/quit-game":
                                    HandleSimQuitGame(body, done);
                                    break;
                                case "/api/sim/logs/clear":
                                    HandleSimClearLogs(done);
                                    break;
                                case "/api/analytics/match-maps":
                                    HandleMatchAnalyticsMaps(qs["side"] ?? "auto", done);
                                    break;
                                case "/api/transfers/intel":
                                    HandleTransferIntel(qs["refKey"] ?? qs["personRefKey"] ?? "", done);
                                    break;
                                case "/api/transfers/intel/action":
                                    HandleTransferIntelAction(body, done);
                                    break;
                                case "/api/training/pro":
                                    HandleTrainingPro(done);
                                    break;
                                case "/api/training/pro/action":
                                    HandleTrainingProAction(body, done);
                                    break;
                                case "/api/intel/radar":
                                    int intelLim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int il) && il > 0 ? il : 60;
                                    HandleSecretIntelRadar(intelLim, done);
                                    break;
                                case "/api/intel/work-permit":
                                    HandleWorkPermitIntel(qs["refKey"] ?? qs["personRefKey"] ?? "", done);
                                    break;
                                case "/api/intel/fixture-conditions":
                                    HandleFixtureConditions(done);
                                    break;
                                case "/api/intel/action":
                                    HandleSecretIntelAction(body, done);
                                    break;
                                case "/api/club/governance":
                                    HandleClubGovernance(done);
                                    break;
                                case "/api/club/governance/action":
                                    HandleClubGovernanceAction(body, done);
                                    break;
                                case "/api/setpieces/sync":
                                    HandleSetPiecesSync(body, done);
                                    break;
                                case "/api/match/dugout":
                                    HandleMatchDugout(done);
                                    break;
                                case "/api/match/touchline-action":
                                    HandleTouchlineAction(body, done);
                                    break;
                                case "/api/inbox/messages":
                                    int inboxLim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int inl) && inl > 0 ? inl : 25;
                                    HandlePortalInboxMessages(inboxLim, qs["scope"] ?? "all", done);
                                    break;
                                case "/api/inbox/respond":
                                    HandlePortalInboxRespond(body, done);
                                    break;
                                case "/api/inbox/action":
                                    HandlePortalInboxAction(body, done);
                                    break;
                                default:
                                    done("{\"ok\":false,\"error\":\"Unknown endpoint\"}");
                                    break;
                            }
                        }
                        catch (Exception ex) { done($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}"); }
                    };

                    if (IsNativeReadEndpointPath(path) && _nativeReadGate != null)
                    {
                        _nativeReadGate.Enqueue(isCancelled, executeRoute, abortedJson => tcs.TrySetResult(abortedJson));
                    }
                    else
                    {
                        executeRoute(null);
                    }
                });

                string resp;
                int waitTimeoutMs = (path == "/api/bulk/add-language" || path == "/api/training/pro/action") ? 90000 : 30000;
                if (tcs.Task.Wait(waitTimeoutMs))
                {
                    resp = tcs.Task.Result;
                }
                else
                {
                    Interlocked.Exchange(ref callerCancelled, 1);
                    resp = "{\"ok\":false,\"error\":\"Request timed out\"}";
                }

                WriteJsonResponse(ctx.Response, resp);
                if (!string.IsNullOrEmpty(reqId))
                    _cancelledReqIds.TryRemove(reqId, out _);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleHttp error: " + ex.Message);
            }
            finally
            {
                try { ctx.Response.Close(); } catch { }
            }
        }
    }
}
