using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using SI.Bindable;
using SI.Core;
using SI.Interop;
using FM.GamePlugin;
using FM.UI;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        /// <summary>
        /// Read-only binding probe used to discover FM27 UI binding paths.
        /// GET /api/diag/bind?path=game.X[&index=N][&props=A,B.C][&ctx=1]
        /// ctx=1 binds with the [human, team, club] sibling contexts many screens need.
        /// </summary>
        private void HandleDiagBind(string path, string indexText, string propsText, Action<string> onDone, string ctxText = null, string xctxText = null)
        {
            bool withCtx = (ctxText ?? "").Trim() == "1";
            void fail(string error) => onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(error)}}}");
            if (string.IsNullOrWhiteSpace(path)) { fail("path is required"); return; }
            if (!EnsureSubsystems(out var err)) { fail(err); return; }

            BindPathAsync(path.Trim(), 900, false, (_, rootTv) =>
            {
                try
                {
                    var props = new List<string>();
                    foreach (var p in (propsText ?? "").Split(','))
                        if (!string.IsNullOrWhiteSpace(p)) props.Add(p.Trim());

                    string rootJson = DescribeTypedValue(rootTv);
                    if (props.Count == 1 && props[0] == "*")
                    {
                        Il2CppSystem.Object listTarget = rootTv?.Get();
                        if (!string.IsNullOrWhiteSpace(indexText) && int.TryParse(indexText, NumberStyles.Integer, CultureInfo.InvariantCulture, out int li))
                        {
                            var l = rootTv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (l != null && li >= 0 && li < l.Count) listTarget = l[li]?.Get();
                        }
                        string tree = listTarget?.TryCast<DynamicReference>() != null ? DescribeDynamicTree(TypedValue.Create(listTarget), 0) : "null";
                        onDone($"{{\"ok\":true,\"path\":{MiniJson.Esc(path)},\"value\":{rootJson},\"properties\":{DescribeReferenceProperties(listTarget)},\"dynamic\":{tree}}}");
                        return;
                    }
                    if (props.Count == 0)
                    {
                        onDone($"{{\"ok\":true,\"path\":{MiniJson.Esc(path)},\"value\":{rootJson}}}");
                        return;
                    }

                    Il2CppSystem.Object target = null;
                    try { target = rootTv?.Get(); } catch { }
                    if (!string.IsNullOrWhiteSpace(indexText))
                    {
                        var list = rootTv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        if (list == null || !int.TryParse(indexText, NumberStyles.Integer, CultureInfo.InvariantCulture, out int idx) ||
                            idx < 0 || idx >= list.Count)
                        {
                            fail("path is not a list or index is out of range");
                            return;
                        }
                        target = list[idx]?.Get();
                    }
                    if (target == null) { fail("target is null"); return; }

                    void emit(Dictionary<string, TypedValue> vals)
                    {
                        try
                        {
                            var sb = new StringBuilder();
                            foreach (var p in props)
                            {
                                if (sb.Length > 0) sb.Append(',');
                                var v = vals.GetValueOrDefault(p);
                                bool isDyn = false;
                                try { isDyn = v?.Get()?.TryCast<DynamicReference>() != null; } catch { }
                                sb.Append(MiniJson.Esc(p)).Append(':').Append(isDyn ? DescribeDynamicTree(v, 0) : DescribeTypedValue(v));
                            }
                            string ptr = "0x" + target.Pointer.ToInt64().ToString("X", CultureInfo.InvariantCulture);
                            onDone($"{{\"ok\":true,\"path\":{MiniJson.Esc(path)},\"ctx\":{(withCtx ? "true" : "false")},\"ptr\":{MiniJson.Esc(ptr)},\"value\":{rootJson},\"props\":{{{sb}}}}}");
                        }
                        catch (Exception ex) { fail(ex.Message); }
                    }
                    Dictionary<string, TypedValue> xctx = null;
                    // xctx=Name:true;Other:3  (bool or number extra contexts, keyed by context name)
                    foreach (var part in (xctxText ?? "").Split(';'))
                    {
                        int c = part.IndexOf(':');
                        if (c <= 0) continue;
                        string k = part.Substring(0, c).Trim();
                        string v = part.Substring(c + 1).Trim();
                        xctx ??= new Dictionary<string, TypedValue>();
                        if (bool.TryParse(v, out bool bv)) xctx[k] = TypedValue.Create(bv);
                        else if (int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out int iv)) xctx[k] = TypedValue.Create(iv);
                    }
                    if (withCtx || xctx != null)
                        EnsureContextRefsThen(() =>
                            BindObjPropsWithContextCore(target, props, 1200, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, xctx, null, SettleDebounceMs, (vals, _, __) => emit(vals)));
                    else
                        BindObjProps(target, props, 900, false, (vals, __) => emit(vals));
                }
                catch (Exception ex) { fail(ex.Message); }
            });
        }

        private static string FourCcOrHex(uint id)
        {
            var chars = new[] { (char)(id >> 24), (char)((id >> 16) & 0xFF), (char)((id >> 8) & 0xFF), (char)(id & 0xFF) };
            foreach (var c in chars) if (c < 0x20 || c > 0x7E) return "0x" + id.ToString("X8", CultureInfo.InvariantCulture);
            return new string(chars);
        }

        /// <summary>Dumps a DynamicReference (keys, types, values) and its child lists, for reverse-engineering menus.</summary>
        private string DescribeDynamicTree(TypedValue tv, int depth)
        {
            DynamicReference dyn = null;
            try { dyn = tv?.Get()?.TryCast<DynamicReference>(); } catch { }
            if (dyn == null) return DescribeTypedValue(tv);
            var sb = new StringBuilder("{");
            bool first = true;
            try
            {
                foreach (uint key in dyn.Keys)
                {
                    if (!dyn.TryGetValue(key, out var value)) continue;
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append(MiniJson.Esc(FourCcOrHex(key))).Append(':');
                    var list = value?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                    if (list != null && depth < 3)
                    {
                        sb.Append('[');
                        for (int i = 0; i < list.Count && i < 30; i++)
                        {
                            if (i > 0) sb.Append(',');
                            sb.Append(DescribeDynamicTree(list[i], depth + 1));
                        }
                        sb.Append(']');
                    }
                    else if (value?.Get()?.TryCast<DynamicReference>() != null && depth < 3)
                    {
                        sb.Append(DescribeDynamicTree(value, depth + 1));
                    }
                    else
                    {
                        sb.Append(DescribeTypedValue(value));
                    }
                }
            }
            catch (Exception ex) { sb.Append(first ? "" : ",").Append("\"error\":").Append(MiniJson.Esc(ex.Message)); }
            return sb.Append('}').ToString();
        }

        /// <summary>Lists the binding properties a reference exposes (ids + names).</summary>
        private string DescribeReferenceProperties(Il2CppSystem.Object obj)
        {
            if (obj == null) return "[]";
            var ids = new Il2CppSystem.Collections.Generic.List<SI.Bindable.Reference.Core.PropertyID>();
            DynamicReference dyn = null;
            try
            {
                dyn = obj.TryCast<DynamicReference>();
                if (dyn != null) dyn.GetProperties(ids);
                else obj.TryCast<SI.Interop.InteropReference>()?.GetProperties(ids);
            }
            catch (Exception ex) { return "[" + MiniJson.Esc("error: " + ex.Message) + "]"; }
            var sb = new StringBuilder("[");
            for (int i = 0; i < ids.Count && i < 800; i++)
            {
                uint id = ids[i].ID;
                string name = "";
                if (dyn != null) { try { name = DynamicReference.GetPropertyDescriptionInternal(id) ?? ""; } catch { } }
                if (i > 0) sb.Append(',');
                sb.Append($"{{\"id\":{MiniJson.Esc(FourCcOrHex(id))},\"name\":{MiniJson.Esc(name)}}}");
            }
            return sb.Append(']').ToString();
        }

        private string DescribeTypedValue(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "null";
            var parts = new List<string>();
            Il2CppSystem.Object obj = null;
            try { obj = tv.Get(); } catch { }
            string typeName = "";
            try { typeName = obj?.GetIl2CppType()?.Name ?? ""; } catch { }
            parts.Add("\"type\":" + MiniJson.Esc(typeName));
            try
            {
                var list = obj?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                if (list != null)
                {
                    parts.Add("\"count\":" + list.Count.ToString(CultureInfo.InvariantCulture));
                    var items = new StringBuilder();
                    for (int i = 0; i < list.Count && i < 3; i++)
                    {
                        if (i > 0) items.Append(',');
                        string itemType = "";
                        string itemStr = "";
                        try { itemType = list[i]?.Get()?.GetIl2CppType()?.Name ?? ""; } catch { }
                        try { itemStr = TvToStrOrDyn(list[i]); } catch { }
                        items.Append($"{{\"type\":{MiniJson.Esc(itemType)},\"str\":{MiniJson.Esc(itemStr)}}}");
                    }
                    parts.Add("\"items\":[" + items + "]");
                }
            }
            catch { }
            try { parts.Add("\"str\":" + MiniJson.Esc(TvToStrOrDyn(tv))); } catch { }
            try
            {
                double? num = TvToDouble(tv);
                if (num.HasValue && !double.IsNaN(num.Value) && !double.IsInfinity(num.Value))
                    parts.Add("\"num\":" + MiniJson.Num(num.Value));
            }
            catch { }
            return "{" + string.Join(",", parts) + "}";
        }
    }
}

namespace FM27StudioBridge
{
    internal static class RecordEventHelper
    {
        /// <summary>Parses "indx=117841,catg=8" (FourCC=int pairs) into property ids and values.</summary>
        public static bool TryParseFields(string raw, out List<KeyValuePair<uint, int>> fields, out string error)
        {
            fields = new List<KeyValuePair<uint, int>>();
            error = null;
            foreach (var part in (raw ?? "").Split(','))
            {
                if (string.IsNullOrWhiteSpace(part)) continue;
                var kv = part.Split('=');
                string key = kv[0].Trim();
                if (kv.Length != 2 || key.Length != 4 ||
                    !int.TryParse(kv[1].Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int value))
                {
                    error = "Each field must be FOURCC=int, e.g. indx=12,catg=3";
                    return false;
                }
                uint id = ((uint)key[0] << 24) | ((uint)key[1] << 16) | ((uint)key[2] << 8) | key[3];
                fields.Add(new KeyValuePair<uint, int>(id, value));
            }
            if (fields.Count == 0) { error = "fields is required"; return false; }
            return true;
        }

        public static bool TryParseDbIndex(string refKey, out int dbIndex)
        {
            dbIndex = -1;
            int at = (refKey ?? "").LastIndexOf("_db_", StringComparison.Ordinal);
            return at >= 0 && int.TryParse(refKey.Substring(at + 4), NumberStyles.None, CultureInfo.InvariantCulture, out dbIndex);
        }
    }

    internal sealed partial class BridgeController
    {
        /// <summary>
        /// POST /api/diag/event-record {event, targetPath, fields:"indx=1,catg=2"}
        /// Sends an interop event whose payload is a DynamicReference record.
        /// </summary>
        private void HandleDiagEventRecord(string body, Action<string> onDone)
        {
            void fail(string error) => onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(error)}}}");
            if (_readOnlyMode) { fail("Read-only mode is on."); return; }
            if (!EnsureSubsystems(out var err)) { fail(err); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr)) { fail("Invalid JSON payload: " + parseErr); return; }

            string eventRaw = (dict.GetValueOrDefault("event") ?? "").Trim();
            uint evId;
            if (Enum.TryParse<InteropEventIDs>(eventRaw, true, out var named)) evId = (uint)named;
            else if (!uint.TryParse(eventRaw, NumberStyles.None, CultureInfo.InvariantCulture, out evId)) { fail("Unknown event"); return; }
            if (!RecordEventHelper.TryParseFields(dict.GetValueOrDefault("fields"), out var fields, out var fieldErr)) { fail(fieldErr); return; }
            string targetPath = (dict.GetValueOrDefault("targetPath") ?? "").Trim();
            if (targetPath.Length == 0) { fail("targetPath is required"); return; }
            SendRecordEvent(evId, targetPath, fields, onDone);
        }

        private void SendRecordEvent(uint evId, string targetPath, List<KeyValuePair<uint, int>> fields, Action<string> onDone)
        {
            void fail(string error) => onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(error)}}}");
            BindPathAsync(targetPath, 650, false, (_, tv) =>
            {
                try
                {
                    var target = tv?.Get()?.TryCast<InteropReference>();
                    if (target == null) { fail("targetPath did not resolve to a reference"); return; }
                    var dyn = new DynamicReference();
                    foreach (var f in fields) dyn[f.Key] = TypedValue.Create(f.Value);
                    _interop.SendEvent(evId, target, TypedValue.Create(dyn));
                    Plugin.WriteLog($"Record event {evId} sent on {SafePersistentId(target)} ({fields.Count} fields)");
                    onDone($"{{\"ok\":true,\"eventId\":{MiniJson.Num(evId)},\"target\":{MiniJson.Esc(SafePersistentId(target))}}}");
                }
                catch (Exception ex) { fail(ex.Message); }
            });
        }

        // FM27 handles EventFmxAssignCoach / EventFmxUnassignCoach with a record { indx = coach, catg = category }.
        private const uint EventAssignCoach = 0x43775941;
        private const uint EventUnassignCoach = 0x6C556F79;

        /// <summary>POST /api/training/coach-assign {coachRefKey, catg, assign, targetPath?, indx?}</summary>
        private void HandleCoachAssign(string body, Action<string> onDone)
        {
            void fail(string error) => onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(error)}}}");
            if (_readOnlyMode) { fail("Read-only mode is on."); return; }
            if (!EnsureSubsystems(out var err)) { fail(err); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr)) { fail("Invalid JSON payload: " + parseErr); return; }

            int indx;
            string indxRaw = (dict.GetValueOrDefault("indx") ?? "").Trim();
            if (indxRaw.Length > 0)
            {
                if (!int.TryParse(indxRaw, NumberStyles.Integer, CultureInfo.InvariantCulture, out indx)) { fail("indx must be an integer"); return; }
            }
            else if (!RecordEventHelper.TryParseDbIndex(dict.GetValueOrDefault("coachRefKey"), out indx))
            {
                fail("coachRefKey with a database index is required");
                return;
            }
            // Only the nine single-category codes; FM27 applies codes >= 9 to every category.
            if (!int.TryParse((dict.GetValueOrDefault("catg") ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int catg) || catg < 0 || catg > 8)
            {
                fail("catg must be 0-8");
                return;
            }
            bool assign = string.Equals((dict.GetValueOrDefault("assign") ?? "").Trim(), "true", StringComparison.OrdinalIgnoreCase);
            string targetPath = (dict.GetValueOrDefault("targetPath") ?? "").Trim();
            if (targetPath.Length == 0) targetPath = "game.GameCurrentManager.ManagedClubTeam.TeamTraining";

            var fields = new List<KeyValuePair<uint, int>>
            {
                new KeyValuePair<uint, int>(0x696E6478, indx),
                new KeyValuePair<uint, int>(0x63617467, catg),
            };
            SendRecordEvent(assign ? EventAssignCoach : EventUnassignCoach, targetPath, fields, onDone);
        }
    }
}
