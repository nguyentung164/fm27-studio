using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    /// <summary>
    /// FM27 "tactical analysis" overlay (Tactics screen grid toggle).
    ///
    /// The overlay element (FM.UI.FMTacticsWithAnalysis) binds "tactic.TacticsGrid" on a
    /// TeamTacticReference with the context InPossession (bool). Result: List of 30 cells
    /// (6 depth bands F9eP=0..5 x 5 width lanes L748=0..4). Cell DynamicReference keys:
    ///   F9eP depth col (0..5), L748 lane row (0..4), xlpP score, RptH rating band (1..6), pIdy secondary value,
    ///   iM5M summary text, sRcd flag, E4jX list of players { xlpP score, Posi position mask,
    ///   plyr PersonReference, iM5M explanation }.
    /// </summary>
    internal sealed partial class BridgeController
    {
        private static uint Cc(string fourCc)
        {
            return ((uint)fourCc[0] << 24) | ((uint)fourCc[1] << 16) | ((uint)fourCc[2] << 8) | fourCc[3];
        }

        private static string NumOrNull(double? v) => v.HasValue ? MiniJson.Num(v.Value) : "null";

        private static TypedValue DynGet(DynamicReference dyn, string key)
        {
            if (dyn == null) return null;
            try { return dyn.TryGetValue(Cc(key), out var v) ? v : null; } catch { return null; }
        }

        /// <summary>GET /api/tactics/grid?phase=ip|oop</summary>
        private void HandleTacticsGrid(string phaseText, Action<string> onDone)
        {
            bool inPossession = !string.Equals((phaseText ?? "ip").Trim(), "oop", StringComparison.OrdinalIgnoreCase);
            void fail(string code, string msg) => onDone($"{{\"ok\":false,\"code\":{MiniJson.Esc(code)},\"error\":{MiniJson.Esc(msg)}}}");
            if (!EnsureSubsystems(out var subErr)) { fail("not_ready", subErr); return; }

            EnsureContextRefsThen(() =>
            {
                if (_cachedTeamRef == null) { fail("no_team", "Managed team not found"); return; }
                ResolveTeamTactic(tacticObj =>
                {
                    if (tacticObj == null) { fail("tactic_unavailable", "Could not resolve the team's tactic"); return; }
                    var ctx = new Dictionary<string, TypedValue> { ["InPossession"] = TypedValue.Create(inPossession) };
                    BindObjPropsWithContextCore(tacticObj, new List<string> { "TacticsGrid", "Name" }, 1500, false,
                        _cachedMgrRef, _cachedTeamRef, _cachedClubRef, ctx, null, SettleDebounceMs, (vals, _, __) =>
                        {
                            try
                            {
                                var gridTv = vals.GetValueOrDefault("TacticsGrid");
                                var list = gridTv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (list == null || list.Count == 0) { fail("grid_empty", "TacticsGrid returned no cells"); return; }
                                EmitTacticsGrid(list, TvToStr(vals.GetValueOrDefault("Name")), inPossession, onDone);
                            }
                            catch (Exception ex) { fail("grid_error", ex.Message); }
                        });
                });
            });
        }

        /// <summary>Team.Tactic needs an unnamed Boolean context; try true, then false.</summary>
        private void ResolveTeamTactic(Action<Il2CppSystem.Object> cb)
        {
            void attempt(int step)
            {
                if (step > 2) { cb(null); return; }
                Dictionary<string, TypedValue> ctx = step == 2 ? null
                    : new Dictionary<string, TypedValue> { ["Boolean"] = TypedValue.Create(step == 0) };
                BindObjPropsWithContextCore(_cachedTeamRef, new List<string> { "Tactic" }, 1200, false,
                    _cachedMgrRef, _cachedTeamRef, _cachedClubRef, ctx, null, SettleDebounceMs, (vals, _, __) =>
                    {
                        Il2CppSystem.Object obj = null;
                        try
                        {
                            var tv = vals.GetValueOrDefault("Tactic");
                            obj = tv?.Get();
                            if (obj != null && obj.GetIl2CppType().Name == "NullReference") obj = null;
                        }
                        catch { obj = null; }
                        if (obj != null) cb(obj);
                        else attempt(step + 1);
                    });
            }
            attempt(0);
        }

        private sealed class GridPlayerEntry
        {
            public Il2CppSystem.Object Person;
            public double? Score;
            public long Position;
            public string Text = "";
        }

        private sealed class GridCell
        {
            public int Col, Row, Rating;
            public double? Score, Secondary;
            public bool Flag;
            public string Summary = "";
            public List<GridPlayerEntry> Players = new List<GridPlayerEntry>();
        }

        private void EmitTacticsGrid(Il2CppSystem.Collections.Generic.List<TypedValue> list, string tacticName, bool inPossession, Action<string> onDone)
        {
            var cells = new List<GridCell>();
            var people = new List<Il2CppSystem.Object>();
            var personIndex = new Dictionary<IntPtr, int>();
            for (int i = 0; i < list.Count; i++)
            {
                var dyn = list[i]?.Get()?.TryCast<DynamicReference>();
                if (dyn == null) continue;
                var cell = new GridCell
                {
                    Col = (int)(TvToDouble(DynGet(dyn, "F9eP")) ?? i / 5),
                    Row = (int)(TvToDouble(DynGet(dyn, "L748")) ?? i % 5),
                    Score = TvToDouble(DynGet(dyn, "xlpP")),
                    Rating = (int)(TvToDouble(DynGet(dyn, "RptH")) ?? 0),
                    Secondary = TvToDouble(DynGet(dyn, "pIdy")),
                    Summary = TvToStr(DynGet(dyn, "iM5M")) ?? "",
                };
                try { cell.Flag = TvToBool(DynGet(dyn, "sRcd")); } catch { }
                var plist = DynGet(dyn, "E4jX")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                for (int p = 0; plist != null && p < plist.Count; p++)
                {
                    var pd = plist[p]?.Get()?.TryCast<DynamicReference>();
                    if (pd == null) continue;
                    var entry = new GridPlayerEntry
                    {
                        Score = TvToDouble(DynGet(pd, "xlpP")),
                        Position = (long)(TvToDouble(DynGet(pd, "Posi")) ?? 0),
                        Text = TvToStr(DynGet(pd, "iM5M")) ?? "",
                    };
                    try { entry.Person = DynGet(pd, "plyr")?.Get(); } catch { }
                    if (entry.Person != null && !personIndex.ContainsKey(entry.Person.Pointer))
                    {
                        personIndex[entry.Person.Pointer] = people.Count;
                        people.Add(entry.Person);
                    }
                    cell.Players.Add(entry);
                }
                cells.Add(cell);
            }

            // Resolve UID + name for every distinct person, then emit.
            var uids = new long[people.Count];
            var names = new string[people.Count];
            int pending = people.Count;
            void finish()
            {
                var sb = new StringBuilder();
                sb.Append("{\"ok\":true,\"phase\":").Append(MiniJson.Esc(inPossession ? "ip" : "oop"))
                  .Append(",\"tacticName\":").Append(MiniJson.Esc(tacticName ?? ""))
                  .Append(",\"cells\":[");
                for (int c = 0; c < cells.Count; c++)
                {
                    var cell = cells[c];
                    if (c > 0) sb.Append(',');
                    sb.Append("{\"col\":").Append(cell.Col).Append(",\"row\":").Append(cell.Row)
                      .Append(",\"score\":").Append(NumOrNull(cell.Score))
                      .Append(",\"rating\":").Append(cell.Rating)
                      .Append(",\"secondary\":").Append(NumOrNull(cell.Secondary))
                      .Append(",\"flag\":").Append(cell.Flag ? "true" : "false")
                      .Append(",\"summary\":").Append(MiniJson.Esc(cell.Summary))
                      .Append(",\"players\":[");
                    for (int p = 0; p < cell.Players.Count; p++)
                    {
                        var e = cell.Players[p];
                        int pi = e.Person != null && personIndex.TryGetValue(e.Person.Pointer, out int ix) ? ix : -1;
                        if (p > 0) sb.Append(',');
                        sb.Append("{\"uid\":").Append(pi >= 0 ? uids[pi] : 0)
                          .Append(",\"name\":").Append(MiniJson.Esc(pi >= 0 ? names[pi] ?? "" : ""))
                          .Append(",\"score\":").Append(NumOrNull(e.Score))
                          .Append(",\"position\":").Append(e.Position)
                          .Append(",\"text\":").Append(MiniJson.Esc(e.Text)).Append('}');
                    }
                    sb.Append("]}");
                }
                sb.Append("]}");
                onDone(sb.ToString());
            }
            if (pending == 0) { finish(); return; }
            var sync = new object();
            for (int i = 0; i < people.Count; i++)
            {
                int idx = i;
                BindObjProps(people[i], new List<string> { "UniqueId", "Name" }, 800, false, (vals, _) =>
                {
                    uids[idx] = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                    names[idx] = TvToStr(vals.GetValueOrDefault("Name")) ?? "";
                    bool done;
                    lock (sync) { pending--; done = pending == 0; }
                    if (done) finish();
                });
            }
        }
    }
}
