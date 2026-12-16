using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        internal static bool ShouldFireDebouncedRamUiRefresh(long sessionId, long activeEditorSessionId)
        {
            return sessionId > 0 && sessionId == activeEditorSessionId;
        }

        private void ScheduleDebouncedRamUiRefresh(EntitySession session)
        {
            if (session == null || session.IsDisposed || session.EditorRef == null || _interop == null)
                return;
            long sid = session.SessionId;
            if (!ShouldFireDebouncedRamUiRefresh(sid, Volatile.Read(ref _activeEditorSessionId)))
                return;
            if (_ramUiRefreshTimers.TryGetValue(sid, out var prev) && prev != null)
            {
                prev.Cancelled = true;
            }
            _ramUiRefreshTimers[sid] = RunDelayed(140, () =>
            {
                _ramUiRefreshTimers.Remove(sid);
                if (session.IsDisposed || session.EditorRef == null || _interop == null) return;
                if (!ShouldFireDebouncedRamUiRefresh(sid, Volatile.Read(ref _activeEditorSessionId))) return;
                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, session.EditorRef, TypedValue.Create((uint)EditorMode.AllSections));
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("Debounced RAM UI refresh warning: " + ex.Message);
                }
            });
        }

        private void EnsureRamEngineReady()
        {
            if (!_ramEngine.IsReady)
                _ramEngine.InitializeSync();
        }

        private void HandleRamDiag(Action<string> onDone)
        {
            EntitySession latest = null;
            lock (_sessionLock)
            {
                if (_sessionLru.First != null)
                    latest = _sessionLru.First.Value;
            }
            string baseJson = _ramEngine.BuildDiagnosticsJson(latest);
            if (_nativeReadGate != null && !string.IsNullOrEmpty(baseJson) && baseJson.EndsWith("}", StringComparison.Ordinal))
            {
                string bindPoolJson = _transientBindPool != null
                    ? $",\"bindPool\":{{\"active\":{MiniJson.Num(_transientBindPool.ActiveCount)},\"peak\":{MiniJson.Num(_transientBindPool.PeakActive)},\"queued\":{MiniJson.Num(_transientBindPool.QueuedCount)},\"throttled\":{MiniJson.Num(_transientBindPool.TotalThrottled)}}}"
                    : "";
                string gateJson = $"{{\"busy\":{(_nativeReadGate.IsBusy ? "true" : "false")},\"queued\":{MiniJson.Num(_nativeReadGate.QueuedCount)},\"totalExecuted\":{MiniJson.Num(_nativeReadGate.TotalExecuted)},\"droppedCancelled\":{MiniJson.Num(_nativeReadGate.DroppedCancelled)},\"rejectedBusy\":{MiniJson.Num(_nativeReadGate.RejectedBusy)},\"watchdogReleases\":{MiniJson.Num(_nativeReadGate.WatchdogReleases)},\"statusCoalesced\":{MiniJson.Num(Interlocked.Read(ref _statusCoalescedCount))}}}";
                baseJson = baseJson.Substring(0, baseJson.Length - 1) + $",\"nativeReadGate\":{gateJson}{bindPoolJson}}}";
            }
            onDone(baseJson);
        }

        // ==================== POST /api/ram/reset (v6.3.0 Circuit Breaker & Quarantine Reset) ====================
        private void HandleRamReset(Action<string> onDone)
        {
            _ramEngine.ResetCircuitAndQuarantine();
            EnsureRamEngineReady();
            HandleRamDiag(onDone);
        }

        // ==================== POST /api/ram/batch (v6.2.0 Direct Multi-Person RAM Batch) ====================
        private void HandleRamBatch(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            if (!HybridRamEngine.TryParseDirectBatchRequest(body, out var items, out string parseErr))
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(parseErr ?? "Invalid batch request JSON")},\"applied\":0,\"skipped\":0,\"fallbackNeeded\":0,\"total\":0,\"elapsedMs\":0,\"writtenUids\":[],\"results\":[]}}");
                return;
            }

            bool hasMutatingItem = false;
            if (items != null)
            {
                for (int i = 0; i < items.Count; i++)
                {
                    var it = items[i];
                    string m = string.IsNullOrWhiteSpace(it?.Mode) ? "set" : it.Mode.Trim().ToLowerInvariant();
                    if (m != "read")
                    {
                        hasMutatingItem = true;
                        break;
                    }
                }
            }

            if (hasMutatingItem)
            {
                if (_readOnlyMode)
                {
                    onDone(ReadOnlyModeErrorJson);
                    return;
                }
                if (!TryCheckWriteSaveGuid(body, out string saveGuidErr))
                {
                    onDone(saveGuidErr);
                    return;
                }
            }

            EnsureRamEngineReady();

            EnqueueSerializedWrite(releaseWrite =>
            {
                if (hasMutatingItem)
                {
                    if (_readOnlyMode)
                    {
                        releaseWrite();
                        onDone(ReadOnlyModeErrorJson);
                        return;
                    }
                    if (!TryCheckWriteSaveGuid(body, out string queuedSaveErr))
                    {
                        releaseWrite();
                        onDone(queuedSaveErr);
                        return;
                    }
                }

                string json;
                try
                {
                    var summary = _ramEngine.ExecuteDirectBatch(items);
                    if (summary.WrittenUids != null && summary.WrittenUids.Count > 0)
                    {
                        var updatesByUid = new Dictionary<long, Dictionary<string, (string val, string disp)>>();
                        if (summary.Results != null)
                        {
                            for (int i = 0; i < summary.Results.Count; i++)
                            {
                                var r = summary.Results[i];
                                if (r == null || !r.Ok || !r.Written || r.Uid <= 0 || string.IsNullOrEmpty(r.SpecKey))
                                    continue;
                                if (!updatesByUid.TryGetValue(r.Uid, out var specMap))
                                {
                                    specMap = new Dictionary<string, (string val, string disp)>(StringComparer.Ordinal);
                                    updatesByUid[r.Uid] = specMap;
                                }
                                specMap[r.SpecKey] = (r.Value ?? "", r.DisplayValue ?? r.Value ?? "");
                            }
                        }

                        var sessionsToRefresh = new List<EntitySession>();
                        lock (_sessionLock)
                        {
                            for (var node = _sessionLru.First; node != null; node = node.Next)
                            {
                                var s = node.Value;
                                if (s != null && !s.IsDisposed && s.Category == EntityCategory.Person && s.Uid > 0 && summary.WrittenUids.Contains(s.Uid))
                                    sessionsToRefresh.Add(s);
                            }
                        }

                        for (int si = 0; si < sessionsToRefresh.Count; si++)
                        {
                            var s = sessionsToRefresh[si];
                            if (s.IsDisposed) continue;
                            if (updatesByUid.TryGetValue(s.Uid, out var specMap)
                                && s.SnapshotFields != null
                                && s.DbIndex >= 0
                                && _ramEngine.TryResolvePerson(s.DbIndex, s.Uid, out var resolvedPerson, out _))
                            {
                                for (int fi = 0; fi < s.SnapshotFields.Count; fi++)
                                {
                                    var f = s.SnapshotFields[fi];
                                    if (f == null || f.IsTableCell || f.Kind != "number") continue;
                                    var spec = RamFieldRegistry.Resolve(f.SectionGroup, f.PathLabel, f.Name, resolvedPerson.RamClass);
                                    if (spec != null && specMap.TryGetValue(spec.CanonicalKey, out var upd))
                                    {
                                        f.Value = upd.val;
                                        f.DisplayValue = upd.disp;
                                    }
                                }
                            }
                            s.NeedsWriteRefresh = true;
                            ScheduleDebouncedRamUiRefresh(s);
                        }
                    }

                    json = HybridRamEngine.SerializeDirectBatchJson(summary);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleRamBatch error: " + ex.Message);
                    json = $"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(ex.Message)},\"applied\":0,\"skipped\":0,\"fallbackNeeded\":0,\"total\":0,\"elapsedMs\":0,\"writtenUids\":[],\"results\":[]}}";
                }
                finally
                {
                    releaseWrite();
                }
                onDone(json);
            });
        }

        private void HandleRamEntitySearch(string kindStr, string query, int limit, Action<string> onDone)
        {
            if (onDone == null) return;
            if (!ExtendedRamFieldRegistry.TryParseEntityKind(kindStr, out var kind)
                || (kind != ExtendedRamEntityKind.Stadium && kind != ExtendedRamEntityKind.Competition))
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc($"RAM search supports stadium|competition (got '{kindStr}')")},\"count\":0,\"results\":[]}}");
                return;
            }

            EnsureRamEngineReady();
            if (_ramEngine == null)
            {
                onDone("{\"ok\":false,\"engine\":\"ram\",\"error\":\"ram_engine_unavailable\",\"count\":0,\"results\":[]}");
                return;
            }

            if (!_ramEngine.TrySearchEntitiesInRam(kind, query, limit, out var hits, out long elapsedMs, out string err))
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"entityKind\":{MiniJson.Esc(ExtendedRamFieldRegistry.KindToString(kind))},\"error\":{MiniJson.Esc(err)},\"elapsedMs\":{MiniJson.Num(elapsedMs)},\"count\":0,\"results\":[]}}");
                return;
            }

            int tableType = kind == ExtendedRamEntityKind.Stadium
                ? (int)DatabaseTableType.Stadium
                : (int)DatabaseTableType.Comp;
            var sb = new StringBuilder(256 + hits.Count * 140);
            sb.Append("{");
            sb.Append("\"ok\":true,\"engine\":\"ram\",");
            sb.Append($"\"entityKind\":{MiniJson.Esc(ExtendedRamFieldRegistry.KindToString(kind))},");
            sb.Append($"\"tableType\":{MiniJson.Num(tableType)},");
            sb.Append($"\"query\":{MiniJson.Esc(query ?? "")},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(elapsedMs)},");
            sb.Append($"\"count\":{MiniJson.Num(hits.Count)},");
            sb.Append("\"results\":[");
            for (int i = 0; i < hits.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var h = hits[i];
                string refKey = DbTableTypeHelper.BuildDbRecordRefKey(tableType, h.Uid, h.DbIndex);
                try
                {
                    var dbRef = CreateDbRecordRef(tableType, h.DbIndex);
                    if (dbRef != null) CacheEntity(refKey, dbRef);
                }
                catch { }
                sb.Append("{");
                sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                sb.Append($"\"uid\":{MiniJson.Num(h.Uid)},");
                sb.Append($"\"dbIndex\":{MiniJson.Num(h.DbIndex)},");
                sb.Append($"\"tableType\":{MiniJson.Num(tableType)},");
                sb.Append($"\"name\":{MiniJson.Esc(h.Name)},");
                sb.Append($"\"metric\":{MiniJson.Num(h.Metric)},");
                sb.Append("\"isFemale\":false");
                sb.Append("}");
            }
            sb.Append("]}");
            onDone(sb.ToString());
        }

        private bool TryServeDbSearchFromRam(int tableType, string q, int limit, Action<string> onDone)
        {
            ExtendedRamEntityKind kind;
            if (tableType == (int)DatabaseTableType.Stadium)
                kind = ExtendedRamEntityKind.Stadium;
            else if (tableType == (int)DatabaseTableType.Comp)
                kind = ExtendedRamEntityKind.Competition;
            else
                return false;

            EnsureRamEngineReady();
            if (_ramEngine == null || !_ramEngine.IsReady) return false;
            if (!_ramEngine.TrySearchEntitiesInRam(kind, q, limit, out var hits, out long elapsedMs, out _))
                return false;

            var sb = new StringBuilder(256 + hits.Count * 140);
            sb.Append($"{{\"ok\":true,\"engine\":\"ram\",\"tableType\":{MiniJson.Num(tableType)},\"query\":{MiniJson.Esc(q ?? "")},\"elapsedMs\":{MiniJson.Num(elapsedMs)},\"count\":{MiniJson.Num(hits.Count)},\"results\":[");
            for (int i = 0; i < hits.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var h = hits[i];
                string refKey = DbTableTypeHelper.BuildDbRecordRefKey(tableType, h.Uid, h.DbIndex);
                try
                {
                    var dbRef = CreateDbRecordRef(tableType, h.DbIndex);
                    if (dbRef != null) CacheEntity(refKey, dbRef);
                }
                catch { }
                sb.Append($"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(h.Uid)},\"name\":{MiniJson.Esc(h.Name)},\"tableType\":{MiniJson.Num(tableType)},\"dbIndex\":{MiniJson.Num(h.DbIndex)},\"isFemale\":false}}");
            }
            sb.Append("]}");
            onDone(sb.ToString());
            return true;
        }
        private void HandleRamTablesStatus(Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            try
            {
                if (_ramEngine == null)
                {
                    onDone("{\"ok\":false,\"ready\":false,\"error\":\"ram_engine_unavailable\",\"tables\":{}}");
                    return;
                }
                onDone(_ramEngine.BuildExtendedTablesStatusJson());
            }
            catch (Exception ex)
            {
                onDone($"{{\"ok\":false,\"ready\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tables\":{{}}}}");
            }
        }

        private void HandleRamEntityBatch(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            var obj = MiniJson.ParseFlatObject(body);
            string kindStr = GetDictVal(obj, "entityKind", "entity");
            if (!ExtendedRamFieldRegistry.TryParseEntityKind(kindStr, out var kind))
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc($"Invalid entityKind '{kindStr}' (expected club|nation|stadium|competition|person_ext)")},\"results\":[]}}");
                return;
            }

            var items = ParseExtendedRamBatchItems(obj, kind);
            if (items.Count == 0)
            {
                onDone("{\"ok\":false,\"engine\":\"ram\",\"error\":\"No items provided\",\"results\":[]}");
                return;
            }

            bool hasWrite = HasMutatingExtendedItems(items);
            if (hasWrite)
            {
                if (_readOnlyMode)
                {
                    onDone(ReadOnlyModeErrorJson);
                    return;
                }
                if (!TryCheckWriteSaveGuid(body, out string saveGuidErr))
                {
                    onDone(saveGuidErr);
                    return;
                }
            }

            EnsureRamEngineReady();
            EnqueueSerializedWrite(releaseWrite =>
            {
                if (hasWrite)
                {
                    if (_readOnlyMode)
                    {
                        releaseWrite();
                        onDone(ReadOnlyModeErrorJson);
                        return;
                    }
                    if (!TryCheckWriteSaveGuid(body, out string queuedErr))
                    {
                        releaseWrite();
                        onDone(queuedErr);
                        return;
                    }
                }

                string json;
                try
                {
                    var summary = _ramEngine.ExecuteExtendedEntityBatch(kind, items, _readOnlyMode);
                    json = HybridRamEngine.SerializeExtendedBatchJson(summary);
                }
                catch (Exception ex)
                {
                    json = $"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(ex.Message)},\"results\":[]}}";
                }
                finally
                {
                    releaseWrite();
                }
                onDone(json);
            });
        }

        private void HandleRamPersonExtended(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            var obj = MiniJson.ParseFlatObject(body);
            var items = ParseExtendedRamBatchItems(obj, ExtendedRamEntityKind.PersonExt);
            if (items.Count == 0)
            {
                onDone("{\"ok\":false,\"engine\":\"ram\",\"error\":\"Provide items/edits or uid/uids with field\",\"results\":[]}");
                return;
            }

            bool hasWrite = HasMutatingExtendedItems(items);
            if (hasWrite)
            {
                if (_readOnlyMode)
                {
                    onDone(ReadOnlyModeErrorJson);
                    return;
                }
                if (!TryCheckWriteSaveGuid(body, out string saveGuidErr))
                {
                    onDone(saveGuidErr);
                    return;
                }
            }

            EnsureRamEngineReady();
            EnqueueSerializedWrite(releaseWrite =>
            {
                if (hasWrite)
                {
                    if (_readOnlyMode)
                    {
                        releaseWrite();
                        onDone(ReadOnlyModeErrorJson);
                        return;
                    }
                    if (!TryCheckWriteSaveGuid(body, out string queuedErr))
                    {
                        releaseWrite();
                        onDone(queuedErr);
                        return;
                    }
                }

                string json;
                try
                {
                    var summary = _ramEngine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.PersonExt, items, _readOnlyMode);
                    json = HybridRamEngine.SerializeExtendedBatchJson(summary);
                }
                catch (Exception ex)
                {
                    json = $"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(ex.Message)},\"results\":[]}}";
                }
                finally
                {
                    releaseWrite();
                }
                onDone(json);
            });
        }

        private static bool HasMutatingExtendedItems(List<ExtendedRamBatchRequestItem> items)
        {
            if (items == null) return false;
            for (int i = 0; i < items.Count; i++)
            {
                string m = string.IsNullOrWhiteSpace(items[i].Mode) ? "set" : items[i].Mode.Trim().ToLowerInvariant();
                if (m != "read") return true;
            }
            return false;
        }

        private static string GetDictVal(Dictionary<string, string> dict, params string[] keys)
        {
            if (dict == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                if (dict.TryGetValue(keys[i], out string v) && v != null)
                    return v;
            }
            return "";
        }

        private static List<long> ParseLongArrayRaw(string raw)
        {
            var result = new List<long>();
            if (string.IsNullOrWhiteSpace(raw)) return result;
            string trimmed = raw.Trim();
            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
                trimmed = trimmed.Substring(1, trimmed.Length - 2);
            string[] parts = trimmed.Split(new[] { ',', ';', ' ', '\t', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < parts.Length; i++)
            {
                string p = parts[i].Trim().Trim('"');
                if (long.TryParse(p, NumberStyles.Integer, CultureInfo.InvariantCulture, out long v) && v > 0)
                    result.Add(v);
            }
            return result;
        }

        internal static List<ExtendedRamBatchRequestItem> ParseExtendedRamBatchItems(
            Dictionary<string, string> obj,
            ExtendedRamEntityKind kind)
        {
            var list = new List<ExtendedRamBatchRequestItem>();
            if (obj == null) return list;

            // 1. Explicit array in "items" or "edits"
            string arrRaw = GetDictVal(obj, "items", "edits");
            if (!string.IsNullOrWhiteSpace(arrRaw) && arrRaw.TrimStart().StartsWith("["))
            {
                var parsedList = MiniJson.ParseEditsArray(arrRaw);
                for (int i = 0; i < parsedList.Count; i++)
                {
                    var d = parsedList[i];
                    if (d == null) continue;
                    string field = GetDictVal(d, "field", "name", "fieldName");
                    if (string.IsNullOrWhiteSpace(field)) continue;
                    long.TryParse(GetDictVal(d, "uid").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out long uid);
                    int dbIdx = -1;
                    if (int.TryParse(GetDictVal(d, "dbIndex", "dbIdx").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int pIdx))
                        dbIdx = pIdx;
                    string mode = GetDictVal(d, "mode").Trim().ToLowerInvariant();
                    list.Add(new ExtendedRamBatchRequestItem
                    {
                        Key = string.IsNullOrEmpty(GetDictVal(d, "key")) ? $"item_{i}" : GetDictVal(d, "key"),
                        Uid = uid,
                        DbIndex = dbIdx,
                        Field = field,
                        Value = GetDictVal(d, "value"),
                        Mode = string.IsNullOrEmpty(mode) ? "set" : mode
                    });
                }
                if (list.Count > 0) return list;
            }

            // 2. Shorthand: { uid / uids, field (optional for read), value, mode }
            var uidList = new List<long>();
            if (long.TryParse(GetDictVal(obj, "uid").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out long singleUid) && singleUid > 0)
                uidList.Add(singleUid);
            string uidsRaw = GetDictVal(obj, "uids");
            if (!string.IsNullOrWhiteSpace(uidsRaw))
            {
                var parsedUids = ParseLongArrayRaw(uidsRaw);
                for (int i = 0; i < parsedUids.Count; i++)
                {
                    if (!uidList.Contains(parsedUids[i])) uidList.Add(parsedUids[i]);
                }
            }

            if (uidList.Count == 0) return list;

            string topMode = GetDictVal(obj, "mode").Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(topMode)) topMode = "set";
            string topField = GetDictVal(obj, "field", "name");
            string topVal = GetDictVal(obj, "value");

            if (string.IsNullOrEmpty(topField) && topMode == "read")
            {
                var allFields = ExtendedRamFieldRegistry.GetCanonicalFields(kind);
                for (int u = 0; u < uidList.Count; u++)
                {
                    for (int f = 0; f < allFields.Count; f++)
                    {
                        list.Add(new ExtendedRamBatchRequestItem
                        {
                            Key = $"{uidList[u]}:{allFields[f].Key}",
                            Uid = uidList[u],
                            Field = allFields[f].Key,
                            Mode = "read"
                        });
                    }
                }
            }
            else if (!string.IsNullOrEmpty(topField))
            {
                for (int u = 0; u < uidList.Count; u++)
                {
                    list.Add(new ExtendedRamBatchRequestItem
                    {
                        Key = $"{uidList[u]}:{topField}",
                        Uid = uidList[u],
                        Field = topField,
                        Value = topVal,
                        Mode = topMode
                    });
                }
            }

            return list;
        }

        // ==================== GET /api/ram/stadium/detail & POST /api/ram/stadium/stands ====================
        private void HandleRamStadiumDetail(long uid, int dbIndex, Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            if (_ramEngine == null)
            {
                onDone("{\"ok\":false,\"error\":\"ram_engine_unavailable\"}");
                return;
            }

            var detail = _ramEngine.ReadStadiumDetail(uid, dbIndex);
            if (!detail.Ok)
            {
                onDone($"{{\"ok\":false,\"uid\":{MiniJson.Num(uid)},\"error\":{MiniJson.Esc(detail.Error)}}}");
                return;
            }

            var sb = new StringBuilder(1024);
            sb.Append("{");
            sb.Append("\"ok\":true,\"engine\":\"ram\",");
            sb.Append($"\"uid\":{MiniJson.Num(detail.Uid)},");
            sb.Append($"\"dbIndex\":{MiniJson.Num(detail.DbIndex)},");
            sb.Append($"\"name\":{MiniJson.Esc(detail.Name)},");
            sb.Append($"\"hasStandsData\":{(detail.HasStandsData ? "true" : "false")},");
            sb.Append("\"metrics\":{");
            sb.Append($"\"capacity\":{MiniJson.Num(detail.Capacity)},");
            sb.Append($"\"seatingCapacity\":{MiniJson.Num(detail.SeatingCapacity)},");
            sb.Append($"\"usedCapacity\":{MiniJson.Num(detail.UsedCapacity)},");
            sb.Append($"\"expansionCapacity\":{MiniJson.Num(detail.ExpansionCapacity)},");
            sb.Append($"\"covered\":{(detail.Covered ? "true" : "false")},");
            sb.Append($"\"undersoilHeating\":{(detail.UndersoilHeating ? "true" : "false")},");
            sb.Append($"\"retractableRoof\":{(detail.RetractableRoof ? "true" : "false")},");
            sb.Append($"\"pitchLengthDm\":{MiniJson.Num(detail.PitchLengthDm)},");
            sb.Append($"\"pitchWidthDm\":{MiniJson.Num(detail.PitchWidthDm)},");
            sb.Append($"\"intlLengthDm\":{MiniJson.Num(detail.IntlLengthDm)},");
            sb.Append($"\"intlWidthDm\":{MiniJson.Num(detail.IntlWidthDm)},");
            sb.Append($"\"minLengthDm\":{MiniJson.Num(detail.MinLengthDm)},");
            sb.Append($"\"minWidthDm\":{MiniJson.Num(detail.MinWidthDm)},");
            sb.Append($"\"maxLengthDm\":{MiniJson.Num(detail.MaxLengthDm)},");
            sb.Append($"\"maxWidthDm\":{MiniJson.Num(detail.MaxWidthDm)},");
            sb.Append($"\"pitchCondition\":{MiniJson.Num(detail.PitchCondition)},");
            sb.Append($"\"decay\":{MiniJson.Num(detail.Decay)}");
            sb.Append("},\"stands\":[");
            for (int i = 0; i < detail.Stands.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var s = detail.Stands[i];
                sb.Append("{");
                sb.Append($"\"index\":{MiniJson.Num(s.Index)},");
                sb.Append($"\"id\":{MiniJson.Esc(s.Id)},");
                sb.Append($"\"label\":{MiniJson.Esc(s.Label)},");
                sb.Append($"\"capacity\":{MiniJson.Num(s.Capacity)},");
                sb.Append($"\"age\":{MiniJson.Num(s.Age)},");
                sb.Append($"\"condition\":{MiniJson.Num(s.Condition)},");
                sb.Append($"\"exists\":{(s.Exists ? "true" : "false")},");
                sb.Append($"\"isSeated\":{(s.IsSeated ? "true" : "false")},");
                sb.Append($"\"inUse\":{(s.InUse ? "true" : "false")},");
                sb.Append($"\"hasTunnel\":{(s.HasTunnel ? "true" : "false")},");
                sb.Append($"\"hasRoof\":{(s.HasRoof ? "true" : "false")},");
                sb.Append($"\"rawFlags\":{MiniJson.Num(s.RawFlags)},");
                sb.Append($"\"editable\":{(s.Editable ? "true" : "false")}");
                sb.Append("}");
            }
            sb.Append("]}");
            onDone(sb.ToString());
        }

        private static bool? ParseOptionalBoolField(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            string s = raw.Trim().ToLowerInvariant();
            if (s == "true" || s == "1" || s == "yes") return true;
            if (s == "false" || s == "0" || s == "no") return false;
            return null;
        }

        private void HandleRamStadiumStands(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            if (_readOnlyMode) { onDone(ReadOnlyModeErrorJson); return; }
            if (!TryCheckWriteSaveGuid(body, out string saveErr)) { onDone(saveErr); return; }

            var obj = MiniJson.ParseFlatObject(body);
            long.TryParse(GetDictVal(obj, "uid").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out long uid);
            int dbIdx = int.TryParse(GetDictVal(obj, "dbIndex", "dbIdx").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedIdx) ? parsedIdx : -1;
            bool syncCap = ParseOptionalBoolField(GetDictVal(obj, "syncTotalCapacity")) ?? true;

            string standsRaw = GetDictVal(obj, "stands", "items");
            var updates = new List<StadiumStandUpdate>();
            if (!string.IsNullOrWhiteSpace(standsRaw) && standsRaw.TrimStart().StartsWith("["))
            {
                var arr = MiniJson.ParseEditsArray(standsRaw);
                for (int i = 0; i < arr.Count; i++)
                {
                    var d = arr[i];
                    if (d == null) continue;
                    string idOrIdx = GetDictVal(d, "id", "index", "standId");
                    if (!StadiumStandHelper.TryResolveStandIndex(idOrIdx, out int sIdx)) continue;
                    int? cap = int.TryParse(GetDictVal(d, "capacity").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int cVal) ? cVal : (int?)null;
                    updates.Add(new StadiumStandUpdate
                    {
                        Index = sIdx,
                        Capacity = cap,
                        HasRoof = ParseOptionalBoolField(GetDictVal(d, "hasRoof")),
                        IsSeated = ParseOptionalBoolField(GetDictVal(d, "isSeated")),
                        HasTunnel = ParseOptionalBoolField(GetDictVal(d, "hasTunnel"))
                    });
                }
            }

            if (updates.Count == 0)
            {
                onDone("{\"ok\":false,\"error\":\"No valid stand updates provided\"}");
                return;
            }

            EnsureRamEngineReady();
            EnqueueSerializedWrite(releaseWrite =>
            {
                string json;
                try
                {
                    if (_readOnlyMode)
                    {
                        json = ReadOnlyModeErrorJson;
                    }
                    else if (!TryCheckWriteSaveGuid(body, out string qErr))
                    {
                        json = qErr;
                    }
                    else if (_ramEngine.WriteStadiumStands(uid, dbIdx, updates, syncCap, _readOnlyMode, out int applied, out int skipped, out string err))
                    {
                        json = $"{{\"ok\":true,\"engine\":\"ram\",\"uid\":{MiniJson.Num(uid)},\"applied\":{MiniJson.Num(applied)},\"skipped\":{MiniJson.Num(skipped)}}}";
                    }
                    else
                    {
                        json = $"{{\"ok\":false,\"engine\":\"ram\",\"uid\":{MiniJson.Num(uid)},\"error\":{MiniJson.Esc(err)}}}";
                    }
                }
                catch (Exception ex)
                {
                    json = $"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(ex.Message)}}}";
                }
                finally
                {
                    releaseWrite();
                }
                onDone(json);
            });
        }

        // ==================== GET /api/ram/club/teams & POST /api/ram/club/team/action ====================
        private void HandleRamClubTeams(long uid, int dbIndex, string clubRefKey, Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            if (_ramEngine == null)
            {
                onDone("{\"ok\":false,\"error\":\"ram_engine_unavailable\",\"teams\":[]}");
                return;
            }

            if (uid <= 0 && dbIndex < 0 && !string.IsNullOrWhiteSpace(clubRefKey))
            {
                if (RefKeyHelper.TryParseDbRefKey(clubRefKey.Trim(), out _, out int parsedDb, out long parsedUid))
                {
                    if (parsedUid > 0) uid = parsedUid;
                    if (parsedDb >= 0) dbIndex = parsedDb;
                }
                else if (clubRefKey.Trim().StartsWith("club_", StringComparison.OrdinalIgnoreCase)
                    && long.TryParse(clubRefKey.Trim().Substring(5), NumberStyles.Integer, CultureInfo.InvariantCulture, out long cUid))
                {
                    uid = cUid;
                }
            }

            if (uid <= 0 && dbIndex < 0 && _cachedClubUid > 0)
                uid = _cachedClubUid;

            var sw = Stopwatch.StartNew();
            var raw = _ramEngine.ReadClubTeamsRaw(uid, dbIndex);
            if (!raw.Ok)
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(raw.Error)},\"teams\":[]}}");
                return;
            }

            // Collect unique player dbIndices (up to 180) + team dbIndices for lightweight [NO CTX] name hydration
            var teamNameMap = new Dictionary<int, string>();
            var teamCohesionMap = new Dictionary<int, int>();
            var playerMetaMap = new Dictionary<int, (string name, int age, bool isFemale, string pos, string val, long wage)>();
            var uniquePlayerDbIds = new List<int>();
            var seenPlayerDb = new HashSet<int>();
            var uniqueTeamDbIds = new List<int>();
            var seenTeamDb = new HashSet<int>();

            for (int ti = 0; ti < raw.Teams.Count; ti++)
            {
                var team = raw.Teams[ti];
                if (team.TeamDbIndex >= 0 && seenTeamDb.Add(team.TeamDbIndex))
                    uniqueTeamDbIds.Add(team.TeamDbIndex);
                for (int pi = 0; pi < team.Players.Count; pi++)
                {
                    int pDb = team.Players[pi].DbIndex;
                    if (pDb >= 0 && uniquePlayerDbIds.Count < 180 && seenPlayerDb.Add(pDb))
                        uniquePlayerDbIds.Add(pDb);
                }
            }

            Action emitFinalJson = () =>
            {
                sw.Stop();
                var sb = new StringBuilder(4096);
                sb.Append("{");
                sb.Append("\"ok\":true,\"engine\":\"ram\",");
                sb.Append($"\"clubUid\":{MiniJson.Num(raw.ClubUid)},");
                sb.Append($"\"clubDbIndex\":{MiniJson.Num(raw.ClubDbIndex)},");
                sb.Append($"\"womenClubUid\":{MiniJson.Num(raw.WomenClubUid)},");
                sb.Append($"\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},");
                sb.Append("\"teams\":[");
                for (int ti = 0; ti < raw.Teams.Count; ti++)
                {
                    if (ti > 0) sb.Append(",");
                    var t = raw.Teams[ti];
                    string tName = teamNameMap.TryGetValue(t.TeamDbIndex, out string resolvedName) && !string.IsNullOrEmpty(resolvedName)
                        ? (t.IsWomenClub && resolvedName.IndexOf("Women", StringComparison.OrdinalIgnoreCase) < 0 && resolvedName.IndexOf("Nữ", StringComparison.OrdinalIgnoreCase) < 0
                            ? $"{resolvedName} (Nữ)"
                            : resolvedName)
                        : t.FallbackName;

                    string tCat = ClubTeamRamHelper.RefineCategoryFromTeamName(t.Category, tName, t.IsWomenClub);
                    sb.Append("{");
                    sb.Append($"\"id\":{MiniJson.Esc(t.Id)},");
                    sb.Append($"\"index\":{MiniJson.Num(t.Index)},");
                    sb.Append($"\"teamDbIndex\":{MiniJson.Num(t.TeamDbIndex)},");
                    sb.Append($"\"uid\":{MiniJson.Num(t.TeamUid)},");
                    sb.Append($"\"teamType\":{MiniJson.Num(t.TeamType)},");
                    sb.Append($"\"name\":{MiniJson.Esc(tName)},");
                    sb.Append($"\"category\":{MiniJson.Esc(tCat)},");
                    sb.Append($"\"isFemale\":{(t.IsWomenClub ? "true" : "false")},");
                    sb.Append($"\"reputation\":{MiniJson.Num(t.Reputation)},");
                    if (t.FamiliarityPct.HasValue)
                        sb.Append($"\"familiarity\":{MiniJson.Num(t.FamiliarityPct.Value)},");
                    else
                        sb.Append("\"familiarity\":null,");
                    if (teamCohesionMap.TryGetValue(t.TeamDbIndex, out int cohPct))
                        sb.Append($"\"cohesion\":{MiniJson.Num(cohPct)},");
                    else
                        sb.Append("\"cohesion\":null,");
                    sb.Append("\"players\":[");
                    for (int pi = 0; pi < t.Players.Count; pi++)
                    {
                        if (pi > 0) sb.Append(",");
                        var p = t.Players[pi];
                        string pName = $"#{p.Uid}";
                        int pAge = p.Age;
                        bool pFemale = t.IsWomenClub;
                        string pPos = p.Position;
                        string pVal = "";
                        long pWage = 0;
                        if (playerMetaMap.TryGetValue(p.DbIndex, out var pm))
                        {
                            if (!string.IsNullOrEmpty(pm.name)) pName = pm.name;
                            if (pm.age > 0) pAge = pm.age;
                            pFemale = pm.isFemale;
                            if (!string.IsNullOrEmpty(pm.pos)) pPos = pm.pos;
                            pVal = pm.val ?? "";
                            pWage = pm.wage;
                        }
                        sb.Append("{");
                        sb.Append($"\"refKey\":{MiniJson.Esc(p.RefKey)},");
                        sb.Append($"\"uid\":{MiniJson.Num(p.Uid)},");
                        sb.Append($"\"name\":{MiniJson.Esc(pName)},");
                        sb.Append($"\"ca\":{MiniJson.Num(p.Ca)},");
                        sb.Append($"\"pa\":{MiniJson.Num(p.Pa)},");
                        sb.Append($"\"age\":{MiniJson.Num(pAge)},");
                        sb.Append($"\"position\":{MiniJson.Esc(pPos)},");
                        sb.Append($"\"morale\":{MiniJson.Num(p.Morale)},");
                        sb.Append($"\"sharpness\":{MiniJson.Num(p.Sharpness)},");
                        sb.Append($"\"condition\":{MiniJson.Num(p.Condition)},");
                        sb.Append($"\"fatigue\":{MiniJson.Num(p.Fatigue)},");
                        sb.Append($"\"value\":{MiniJson.Esc(pVal)},");
                        sb.Append($"\"wage\":{MiniJson.Num(pWage)},");
                        sb.Append($"\"isGoalkeeper\":{(p.IsGoalkeeper ? "true" : "false")},");
                        sb.Append($"\"isFemale\":{(pFemale ? "true" : "false")},");
                        sb.Append($"\"isNewgen\":{(p.IsNewgen ? "true" : "false")},");
                        sb.Append($"\"isCaptain\":{(p.IsCaptain ? "true" : "false")},");
                        sb.Append($"\"isViceCaptain\":{(p.IsViceCaptain ? "true" : "false")}");
                        sb.Append("}");
                    }
                    sb.Append("]}");
                }
                sb.Append("]}");
                onDone(sb.ToString());
            };

            if (!EnsureSubsystems(out _) || (uniquePlayerDbIds.Count == 0 && uniqueTeamDbIds.Count == 0))
            {
                emitFinalJson();
                return;
            }

            // Hydrate Team labels + Player names/age/value via bounded [NO CTX] / context-safe batching
            int pendingStages = (uniqueTeamDbIds.Count > 0 ? 1 : 0) + (uniquePlayerDbIds.Count > 0 ? 1 : 0);
            Action stageDone = () =>
            {
                if (Interlocked.Decrement(ref pendingStages) == 0)
                    emitFinalJson();
            };

            if (uniqueTeamDbIds.Count > 0)
            {
                var tProps = new List<string> { "TeamTypeStringDefault", "TeamCohesion", "MatchCohesionFeedback" };
                var tLock = new object();
                BoundedAsyncWindow.Run(
                    uniqueTeamDbIds.Count,
                    8,
                    (idx, finishSlot) =>
                    {
                        int tDb = uniqueTeamDbIds[idx];
                        InteropReference tRef = null;
                        try { tRef = CreateDbRecordRef((int)DatabaseTableType.Team, tDb); } catch { }
                        if (tRef == null) { finishSlot(); return; }
                        BindObjProps(tRef, tProps, 280, false, (vals, _) =>
                        {
                            try
                            {
                                string lbl = TvToStr(vals.GetValueOrDefault("TeamTypeStringDefault"));
                                int? cohPct = null;
                                long? rawCoh = TvToLongOrDyn(vals.GetValueOrDefault("TeamCohesion"));
                                if (rawCoh.HasValue && rawCoh.Value >= 0)
                                {
                                    if (rawCoh.Value <= 100) cohPct = (int)rawCoh.Value;
                                    else if (rawCoh.Value <= 10000) cohPct = (int)((rawCoh.Value + 50) / 100);
                                }
                                if (!cohPct.HasValue)
                                    cohPct = TeamCohesionHelper.ReadCohesionPct(vals.GetValueOrDefault("MatchCohesionFeedback"));
                                if (!cohPct.HasValue)
                                {
                                    string cohStr = TvToStrOrDyn(vals.GetValueOrDefault("MatchCohesionFeedback"));
                                    cohPct = ParseCohesionFeedbackPercent(cohStr);
                                }
                                lock (tLock)
                                {
                                    if (!string.IsNullOrEmpty(lbl)) teamNameMap[tDb] = lbl;
                                    if (cohPct.HasValue) teamCohesionMap[tDb] = cohPct.Value;
                                }
                            }
                            catch { }
                            finishSlot();
                        });
                    },
                    stageDone);
            }

            if (uniquePlayerDbIds.Count > 0)
            {
                var pProps = new List<string> { "Name", "NameSortOrder", "Age", "IsPersonFemale", "PositionCombinedString", "TransferValueRange", "ContextContractWeeklyWage" };
                var pLock = new object();
                BoundedAsyncWindow.Run(
                    uniquePlayerDbIds.Count,
                    BoundedAsyncWindow.DefaultBindWindow,
                    (idx, finishSlot) =>
                    {
                        int pDb = uniquePlayerDbIds[idx];
                        InteropReference pRef = null;
                        try { pRef = CreateDbRef(EntityCategory.Person, pDb); } catch { }
                        if (pRef == null) { finishSlot(); return; }
                        BindObjPropsWithContext(pRef, pProps, 320, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, _) =>
                        {
                            try
                            {
                                string nm = TvToStr(vals.GetValueOrDefault("Name"));
                                if (string.IsNullOrEmpty(nm)) nm = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                                int age = (int)(TvToLong(vals.GetValueOrDefault("Age")) ?? 0);
                                bool fem = TvToBool(vals.GetValueOrDefault("IsPersonFemale"));
                                string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                                string val = TvToTransferValueRange(vals.GetValueOrDefault("TransferValueRange"));
                                long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                                lock (pLock)
                                {
                                    playerMetaMap[pDb] = (nm, age, fem, pos, val, wage);
                                }
                            }
                            catch { }
                            finishSlot();
                        });
                    },
                    stageDone);
            }
        }

        private static int? ParseCohesionFeedbackPercent(string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return null;
            string s = text.Trim().ToLowerInvariant();
            if (s.Contains("excellent") || s.Contains("tuyệt vời") || s.Contains("very good") || s.Contains("rất tốt")) return 92;
            if (s.Contains("good") || s.Contains("tốt")) return 76;
            if (s.Contains("average") || s.Contains("trung bình") || s.Contains("developing")) return 55;
            if (s.Contains("poor") || s.Contains("kém") || s.Contains("abysmal")) return 28;
            return null;
        }

        private void HandleRamClubTeamAction(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            if (_readOnlyMode) { onDone(ReadOnlyModeErrorJson); return; }
            if (!TryCheckWriteSaveGuid(body, out string saveErr)) { onDone(saveErr); return; }

            var obj = MiniJson.ParseFlatObject(body);
            if (!ClubTeamRamHelper.TryValidateClubTeamAction(GetDictVal(obj, "action", "op"), out string action))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid club team action (expected inspire_all|heal_all|unban_all|destroy_all|max_tactics|max_cohesion)\"}");
                return;
            }

            long.TryParse(GetDictVal(obj, "clubUid", "uid").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out long clubUid);
            int clubDbIdx = int.TryParse(GetDictVal(obj, "clubDbIndex", "dbIndex").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int cdi) ? cdi : -1;
            int teamIndex = int.TryParse(GetDictVal(obj, "teamIndex", "index").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int ti) ? ti : 0;
            int explicitTeamDbIdx = int.TryParse(GetDictVal(obj, "teamDbIndex").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int tdi) ? tdi : -1;
            bool isWomenClub = ParseOptionalBoolField(GetDictVal(obj, "isWomenClub", "isFemale")) ?? false;

            if (clubUid <= 0 && clubDbIdx < 0 && _cachedClubUid > 0)
                clubUid = _cachedClubUid;

            EnsureRamEngineReady();
            EnqueueSerializedWrite(releaseWrite =>
            {
                if (_readOnlyMode)
                {
                    releaseWrite();
                    onDone(ReadOnlyModeErrorJson);
                    return;
                }
                if (!TryCheckWriteSaveGuid(body, out string qErr))
                {
                    releaseWrite();
                    onDone(qErr);
                    return;
                }

                int affected = 0;
                int resolvedTeamDbIdx = explicitTeamDbIdx;
                if (action == "inspire_all" || action == "heal_all" || action == "destroy_all")
                {
                    if (!_ramEngine.ExecuteClubTeamRamBatch(clubUid, clubDbIdx, teamIndex, isWomenClub, action, _readOnlyMode, out affected, out int foundTeamDb, out string ramErr))
                    {
                        releaseWrite();
                        onDone($"{{\"ok\":false,\"action\":{MiniJson.Esc(action)},\"error\":{MiniJson.Esc(ramErr)}}}");
                        return;
                    }
                    if (foundTeamDb >= 0) resolvedTeamDbIdx = foundTeamDb;
                    if (action == "inspire_all" || action == "destroy_all")
                    {
                        releaseWrite();
                        onDone($"{{\"ok\":true,\"engine\":\"ram\",\"action\":{MiniJson.Esc(action)},\"affected\":{MiniJson.Num(affected)},\"teamDbIndex\":{MiniJson.Num(resolvedTeamDbIdx)}}}");
                        return;
                    }
                }
                else if (resolvedTeamDbIdx < 0)
                {
                    // Resolve teamDbIndex via RAM so native action hits the exact selected team!
                    _ramEngine.ExecuteClubTeamRamBatch(clubUid, clubDbIdx, teamIndex, isWomenClub, action, _readOnlyMode, out _, out int foundTeamDb, out _);
                    if (foundTeamDb >= 0) resolvedTeamDbIdx = foundTeamDb;
                }

                // Native ActionID step (heal_all injury clear, unban_all, max_tactics, max_cohesion)
                ActionID nativeAct = action == "heal_all" ? ActionID.TeamRemoveAllInjuries
                    : action == "unban_all" ? ActionID.TeamRemoveAllBans
                    : action == "max_tactics" ? ActionID.TeamMaximiseTacticalUnderstanding
                    : ActionID.TeamImproveTeamCohesion;

                string teamRefKey = "";
                if (resolvedTeamDbIdx >= 0)
                {
                    try
                    {
                        var tRef = CreateDbRecordRef((int)DatabaseTableType.Team, resolvedTeamDbIdx);
                        if (tRef != null)
                        {
                            teamRefKey = $"team_db_{MiniJson.Num(resolvedTeamDbIdx)}";
                            CacheEntity(teamRefKey, tRef);
                        }
                    }
                    catch { }
                }

                releaseWrite();
                DispatchCanonicalAction(nativeAct, "team", teamRefKey, nativeResp =>
                {
                    if (action == "heal_all")
                    {
                        bool nativeOk = !string.IsNullOrEmpty(nativeResp) && nativeResp.IndexOf("\"ok\":true", StringComparison.OrdinalIgnoreCase) >= 0;
                        onDone($"{{\"ok\":true,\"engine\":\"hybrid\",\"action\":\"heal_all\",\"affected\":{MiniJson.Num(affected)},\"injuriesCleared\":{(nativeOk ? "true" : "false")},\"teamDbIndex\":{MiniJson.Num(resolvedTeamDbIdx)}}}");
                    }
                    else
                    {
                        onDone(nativeResp);
                    }
                });
            });
        }

        // ==================== GET /api/ram/release-clauses (Phase 4 <50ms Global Release Clause Scanner) ====================
        private void HandleRamReleaseClauses(
            int? maxFee,
            int? minFee,
            int? minCa,
            int? minPa,
            int? maxAge,
            string clauseType,
            bool newgenOnly,
            int limit,
            Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            if (_ramEngine == null || !_ramEngine.IsReady)
            {
                string err = _ramEngine == null ? "ram_engine_unavailable" : (_ramEngine.Layout?.Error ?? "ram_not_ready");
                onDone($"{{\"ok\":false,\"source\":\"unavailable\",\"elapsedMs\":0,\"scannedPersons\":0,\"matchedTotal\":0,\"count\":0,\"items\":[],\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            System.DateTime? refDate = null;
            if (!string.IsNullOrWhiteSpace(_cachedGameDateIso)
                && System.DateTime.TryParseExact(
                    _cachedGameDateIso.Trim(),
                    "yyyy-MM-dd",
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal,
                    out System.DateTime parsedGameDate))
            {
                refDate = parsedGameDate;
            }

            var query = new RamReleaseClauseScanQuery
            {
                MaxFee = maxFee,
                MinFee = minFee,
                MinCa = minCa,
                MinPa = minPa,
                MaxAge = maxAge,
                ClauseType = string.IsNullOrWhiteSpace(clauseType) ? "all" : clauseType.Trim(),
                NewgenOnly = newgenOnly,
                Limit = RamPhase4ClauseHelper.ClampLimit(limit),
                ReferenceDateUtc = refDate
            };

            var scanResult = _ramEngine.ScanReleaseClausesInRam(query);
            onDone(RamPhase4ClauseHelper.SerializeReleaseClausesJson(scanResult));
        }

        // ==================== GET /api/ram/nation/clubs (<5ms Domestic Clubs by Nation UID) ====================
        private void HandleRamNationClubs(long nationUid, string gender, int limit, Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            if (_ramEngine == null || !_ramEngine.IsReady)
            {
                string err = _ramEngine == null ? "ram_engine_unavailable" : (_ramEngine.Layout?.Error ?? "ram_not_ready");
                onDone($"{{\"ok\":false,\"source\":\"unavailable\",\"nationUid\":{MiniJson.Num(nationUid)},\"gender\":{MiniJson.Esc(RamPhase4ClauseHelper.NormalizeGenderFilter(gender))},\"elapsedMs\":0,\"scannedClubs\":0,\"totalMatched\":0,\"maleCount\":0,\"femaleCount\":0,\"count\":0,\"clubs\":[],\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            var scanResult = _ramEngine.ScanNationClubsInRam(nationUid, gender, limit);
            onDone(RamPhase4ClauseHelper.SerializeNationClubsJson(scanResult));
        }
    }
}
