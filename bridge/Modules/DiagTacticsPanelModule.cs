using System;
using System.Collections.Generic;
using System.Text;
using FM.UI;
using SI.Bindable;
using SI.Core;
using Il2CppInterop.Runtime;
using UnityEngine.UIElements;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        /// <summary>
        /// Read-only probe: walks every live UIDocument tree, finds FM27's tactics pitch
        /// (FMTacticsPanel) and reports where it binds partnership scores from.
        /// GET /api/diag/tactics-panel
        /// </summary>
        private void HandleDiagTacticsPanel(Action<string> onDone)
        {
            try
            {
                var sb = new StringBuilder();
                sb.Append("{\"ok\":true");
                var roots = new List<VisualElement>();
                var docs = UnityEngine.Object.FindObjectsOfType(Il2CppType.Of<UIDocument>());
                int docCount = docs?.Length ?? 0;
                for (int d = 0; d < docCount; d++)
                {
                    try
                    {
                        var root = docs[d]?.TryCast<UIDocument>()?.rootVisualElement;
                        if (root != null) roots.Add(root.panel?.visualTree ?? root);
                    }
                    catch { }
                }
                // Screens can live in panels that have no UIDocument; reach them through PanelSettings.
                var settings = UnityEngine.Resources.FindObjectsOfTypeAll(Il2CppType.Of<PanelSettings>());
                int settingsCount = settings?.Length ?? 0;
                for (int i = 0; i < settingsCount; i++)
                {
                    try
                    {
                        var vt = settings[i]?.TryCast<PanelSettings>()?.panel?.visualTree;
                        if (vt != null) roots.Add(vt);
                    }
                    catch { }
                }
                sb.Append(",\"documents\":").Append(docCount);
                sb.Append(",\"panelSettings\":").Append(settingsCount);
                sb.Append(",\"panels\":[");
                int found = 0;
                int visited = 0;
                var seen = new HashSet<IntPtr>();
                var tacticTypes = new Dictionary<string, int>(StringComparer.Ordinal);
                var extras = new StringBuilder();
                foreach (var root in roots)
                {
                    if (root == null || !seen.Add(root.Pointer)) continue;
                    var stack = new Stack<VisualElement>();
                    stack.Push(root);
                    while (stack.Count > 0 && visited < 600000)
                    {
                        var ve = stack.Pop();
                        visited++;
                        string tn = "";
                        try { tn = ve.GetIl2CppType().Name; } catch { }
                        if (tn.IndexOf("Tactic", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            tn.IndexOf("Pitch", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            tacticTypes.TryGetValue(tn, out int cnt);
                            tacticTypes[tn] = cnt + 1;
                        }
                        if (tn == "FMTacticsWithAnalysis" || tn == "FMTacticsWithPhases")
                        {
                            if (extras.Length > 0) extras.Append(',');
                            AppendAnalysisElement(extras, ve, tn);
                        }
                        if (tn == "FMTacticsPanel")
                        {
                            var tp = ve.TryCast<FMTacticsPanel>();
                            if (tp != null)
                            {
                                if (found++ > 0) sb.Append(',');
                                AppendTacticsPanel(sb, tp);
                            }
                        }
                        int n = 0;
                        try { n = ve.hierarchy.childCount; } catch { }
                        for (int i = 0; i < n; i++)
                        {
                            VisualElement c = null;
                            try { c = ve.hierarchy[i]; } catch { }
                            if (c != null) stack.Push(c);
                        }
                    }
                }
                sb.Append("],\"tacticTypes\":{");
                int k = 0;
                foreach (var kv in tacticTypes)
                {
                    if (k++ > 0) sb.Append(',');
                    sb.Append(MiniJson.Esc(kv.Key)).Append(':').Append(kv.Value);
                }
                sb.Append('}');
                sb.Append(",\"roots\":").Append(seen.Count);
                sb.Append(",\"analysis\":[").Append(extras).Append(']');
                // Expose the debug partnerships reference as a global binding root for /api/diag/bind.
                string dbg = "none";
                try
                {
                    var inst = DebugPlayerPartnershipsReference.GetInstance();
                    if (inst != null)
                    {
                        var span = Il2CppSystem.MemoryExtensions.AsSpan("fm27s_dbgpart");
                        _bindings.Set(ref span, TypedValue.Create(inst), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                        dbg = "fm27s_dbgpart";
                    }
                }
                catch (Exception e) { dbg = "!" + e.GetType().Name + ": " + e.Message; }
                sb.Append(",\"debugPartnershipsRoot\":").Append(MiniJson.Esc(dbg));
                string tt = "none";
                try
                {
                    var tinst = TeamTacticReference.GetInstance();
                    if (tinst != null)
                    {
                        var span2 = Il2CppSystem.MemoryExtensions.AsSpan("fm27s_teamtactic");
                        _bindings.Set(ref span2, TypedValue.Create(tinst), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                        tt = "fm27s_teamtactic";
                    }
                }
                catch (Exception e) { tt = "!" + e.GetType().Name + ": " + e.Message; }
                sb.Append(",\"teamTacticRoot\":").Append(MiniJson.Esc(tt));
                sb.Append("],\"visited\":").Append(visited).Append('}');
                onDone(sb.ToString());
            }
            catch (Exception ex)
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.GetType().Name + ": " + ex.Message)}}}");
            }
        }

        private void AppendAnalysisElement(StringBuilder sb, VisualElement ve, string typeName)
        {
            string Safe(Func<string> f) { try { return f() ?? ""; } catch (Exception e) { return "!" + e.GetType().Name; } }
            sb.Append("{\"type\":").Append(MiniJson.Esc(typeName));
            sb.Append(",\"name\":").Append(MiniJson.Esc(Safe(() => ve.name)));
            var a = ve.TryCast<FMTacticsWithAnalysis>();
            if (a != null)
            {
                sb.Append(",\"analysisPath\":").Append(MiniJson.Esc(Safe(() => a.AnalysisBindingPath?.Path)));
                sb.Append(",\"showAnalysisPath\":").Append(MiniJson.Esc(Safe(() => a.ShowAnalysisBindingPath?.Path)));
                sb.Append(",\"showAnalysis\":").Append(MiniJson.Esc(Safe(() => a.m_showAnalysis.ToString())));
                string tree = "null";
                try
                {
                    var tv = a.m_analysisData;
                    var list = tv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                    if (list != null)
                    {
                        var lb = new StringBuilder("[");
                        for (int i = 0; i < list.Count; i++) { if (i > 0) lb.Append(','); lb.Append(DescribeDynamicTree(list[i], 0)); }
                        tree = lb.Append(']').ToString();
                    }
                    else if (tv != null) tree = DescribeDynamicTree(tv, 0);
                }
                catch (Exception e) { tree = MiniJson.Esc("!" + e.Message); }
                sb.Append(",\"analysisData\":").Append(tree);
            }
            var ph = ve.TryCast<FMTacticsWithPhases>();
            if (ph != null)
            {
                sb.Append(",\"projectedPath\":").Append(MiniJson.Esc(Safe(() => ph.ProjectedPositionsBinding?.Path)));
                sb.Append(",\"zonePath\":").Append(MiniJson.Esc(Safe(() => ph.SelectedZoneBinding?.Path)));
                sb.Append(",\"phasePath\":").Append(MiniJson.Esc(Safe(() => ph.SelectedPhaseBinding?.Path)));
            }
            sb.Append('}');
        }

        private void AppendTacticsPanel(StringBuilder sb, FMTacticsPanel tp)
        {
            string Safe(Func<string> f) { try { return f() ?? ""; } catch (Exception e) { return "!" + e.GetType().Name; } }
            sb.Append('{');
            sb.Append("\"name\":").Append(MiniJson.Esc(Safe(() => tp.name)));
            sb.Append(",\"visible\":").Append(Safe(() => tp.resolvedStyle.display.ToString()) != "None" ? "true" : "false");
            sb.Append(",\"scoresPath\":").Append(MiniJson.Esc(Safe(() => tp.m_partnershipScoresPath)));
            sb.Append(",\"showLinesBinding\":").Append(MiniJson.Esc(Safe(() => tp.ShowPartnershipLinesBinding?.ToString())));
            sb.Append(",\"scoresKey\":").Append(MiniJson.Esc(Safe(() => tp.m_partnershipScoresKey.ToString())));
            sb.Append(",\"scoresPathDebug\":").Append(MiniJson.Esc(Safe(() => { var k = tp.m_partnershipScoresKey; return _bindings.GetPathDebug(ref k)?.ToString(); })));
            sb.Append(",\"shouldDraw\":").Append(MiniJson.Esc(Safe(() => tp.ShouldDrawPartnershipLines.ToString())));
            var chain = new List<string>();
            try
            {
                VisualElement p = tp.hierarchy.parent;
                for (int i = 0; p != null && i < 40; i++, p = p.hierarchy.parent)
                {
                    string entry = $"{p.GetIl2CppType().Name}#{p.name}";
                    var rm = p.TryCast<SI.Bindable.BindingRemapper>();
                    if (rm != null)
                    {
                        entry += " key=" + Safe(() => { var k = rm.Key; return _bindings.GetPathDebug(ref k); });
                        try
                        {
                            var maps = rm.Mappings;
                            for (int m = 0; maps != null && m < maps.Count; m++)
                                entry += $" | {Safe(() => maps[m].from)} -> {Safe(() => maps[m].to?.Path)}";
                        }
                        catch { }
                    }
                    var vars = p.TryCast<SI.Bindable.BindingVariables>();
                    if (vars != null)
                    {
                        entry += " key=" + Safe(() => { var k = vars.Key; return _bindings.GetPathDebug(ref k); });
                        try
                        {
                            var refsV = vars.m_core?.ReferenceVariables;
                            for (int m = 0; refsV != null && m < refsV.Count; m++)
                                entry += $" | ref {Safe(() => refsV[m].Name)}:{Safe(() => refsV[m].Type.ToString())}";
                            var valsV = vars.m_core?.ValueVariables;
                            for (int m = 0; valsV != null && m < valsV.Count; m++)
                                entry += $" | val {Safe(() => valsV[m].Name)}";
                        }
                        catch { }
                    }
                    chain.Add(entry);
                }
            }
            catch { }
            sb.Append(",\"parents\":[");
            for (int i = 0; i < chain.Count; i++) { if (i > 0) sb.Append(','); sb.Append(MiniJson.Esc(chain[i])); }
            sb.Append(']');
            sb.Append(",\"scores\":[");
            try
            {
                var data = tp.m_partnershipScoresData;
                int rows = data?.Count ?? 0;
                for (int r = 0; r < rows; r++)
                {
                    if (r > 0) sb.Append(',');
                    sb.Append('[');
                    var row = data[r];
                    int cols = row?.Count ?? 0;
                    for (int c = 0; c < cols; c++) { if (c > 0) sb.Append(','); sb.Append(row[c]); }
                    sb.Append(']');
                }
            }
            catch { }
            sb.Append("]}");
        }
    }
}
