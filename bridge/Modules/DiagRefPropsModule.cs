using System;
using System.Reflection;
using System.Text;
using SI.Bindable.Reference.Core;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        /// <summary>
        /// Read-only probe: lists every bindable property (FourCC, description, kind) a generated
        /// reference type exposes, e.g. TeamTacticReference.
        /// GET /api/diag/ref-props?type=TeamTacticReference
        /// </summary>
        private void HandleDiagRefProps(string typeName, Action<string> onDone)
        {
            try
            {
                typeName = (typeName ?? "").Trim();
                if (typeName.Length == 0) { onDone("{\"ok\":false,\"error\":\"type is required\"}"); return; }
                Type t = null;
                foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
                {
                    string an = asm.GetName().Name ?? "";
                    if (!an.StartsWith("FM.", StringComparison.Ordinal) && !an.StartsWith("SI.", StringComparison.Ordinal)) continue;
                    try
                    {
                        foreach (var ct in asm.GetTypes())
                            if (ct.Name == typeName) { t = ct; break; }
                    }
                    catch { }
                    if (t != null) break;
                }
                if (t == null) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("type not found: " + typeName)}}}"); return; }

                const BindingFlags SF = BindingFlags.Public | BindingFlags.Static;
                var getProps = t.GetMethod("GetPropertiesInternal", SF);
                var getDesc = t.GetMethod("GetPropertyDescriptionInternal", SF);
                var getKind = t.GetMethod("GetPropertyTypeInternal", SF);
                var sb = new StringBuilder();
                sb.Append("{\"ok\":true,\"type\":").Append(MiniJson.Esc(t.FullName));
                try
                {
                    var idProp = t.GetProperty("Identifier", SF);
                    if (idProp?.GetValue(null) is ReferenceID rid) sb.Append(",\"refId\":").Append(MiniJson.Esc(FourCcText(rid.ID)));
                }
                catch { }
                sb.Append(",\"properties\":[");
                if (getProps != null)
                {
                    var list = new Il2CppSystem.Collections.Generic.List<PropertyID>();
                    getProps.Invoke(null, new object[] { list });
                    for (int i = 0; i < list.Count; i++)
                    {
                        uint id = list[i].ID;
                        string desc = "";
                        string kind = "";
                        try { desc = getDesc?.Invoke(null, new object[] { id })?.ToString() ?? ""; } catch { }
                        try { kind = getKind?.Invoke(null, new object[] { id })?.ToString() ?? ""; } catch { }
                        string pname = "";
                        try
                        {
                            var map = PropertyIdentifierSet.Instance?.m_idToInfo;
                            if (map != null && map.ContainsKey(id)) pname = map[id]?.Name ?? "";
                        }
                        catch { }
                        var ctxNames = new StringBuilder();
                        try
                        {
                            var getCtx = t.GetMethod("GetContextsInternal", SF);
                            if (getCtx != null)
                            {
                                var clist = new Il2CppSystem.Collections.Generic.List<ContextID>();
                                getCtx.Invoke(null, new object[] { id, clist });
                                var cmap = ContextIdentifierSet.Instance?.m_idToInfo;
                                for (int c = 0; c < clist.Count; c++)
                                {
                                    uint cid = clist[c].ID;
                                    string cname = cmap != null && cmap.ContainsKey(cid) ? cmap[cid]?.Name ?? "" : "";
                                    if (ctxNames.Length > 0) ctxNames.Append('|');
                                    ctxNames.Append(FourCcText(cid)).Append(':').Append(cname);
                                }
                            }
                        }
                        catch (Exception ce) { ctxNames.Append("!" + ce.GetType().Name); }
                        if (i > 0) sb.Append(',');
                        sb.Append("{\"id\":").Append(MiniJson.Esc(FourCcText(id)))
                          .Append(",\"name\":").Append(MiniJson.Esc(pname))
                          .Append(",\"contexts\":").Append(MiniJson.Esc(ctxNames.ToString()))
                          .Append(",\"hex\":").Append(MiniJson.Esc("0x" + id.ToString("X8")))
                          .Append(",\"desc\":").Append(MiniJson.Esc(desc))
                          .Append(",\"kind\":").Append(MiniJson.Esc(kind)).Append('}');
                    }
                }
                sb.Append("]}");
                onDone(sb.ToString());
            }
            catch (Exception ex)
            {
                var inner = ex is TargetInvocationException tie && tie.InnerException != null ? tie.InnerException : ex;
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(inner.GetType().Name + ": " + inner.Message)}}}");
            }
        }

        /// <summary>
        /// Read-only: searches the global property name table.
        /// GET /api/diag/prop-names?filter=artnership
        /// </summary>
        private void HandleDiagPropNames(string filter, Action<string> onDone)
        {
            try
            {
                filter = filter ?? "";
                var sb = new StringBuilder("{\"ok\":true,\"items\":[");
                int n = 0;
                int total = 0;
                var map = PropertyIdentifierSet.Instance?.m_idToInfo;
                if (map != null)
                {
                    foreach (var kv in map)
                    {
                        total++;
                        string name = kv.Value?.Name ?? "";
                        if (filter.StartsWith("ids:", StringComparison.Ordinal))
                        {
                            if (Array.IndexOf(filter.Substring(4).Split(','), FourCcText(kv.Key)) < 0) continue;
                        }
                        else if (filter.Length > 0 && name.IndexOf(filter, StringComparison.OrdinalIgnoreCase) < 0) continue;
                        if (n >= 500) continue;
                        if (n++ > 0) sb.Append(',');
                        sb.Append("{\"id\":").Append(MiniJson.Esc(FourCcText(kv.Key)))
                          .Append(",\"hex\":").Append(MiniJson.Esc("0x" + kv.Key.ToString("X8")))
                          .Append(",\"name\":").Append(MiniJson.Esc(name)).Append('}');
                    }
                }
                sb.Append("],\"total\":").Append(total).Append('}');
                onDone(sb.ToString());
            }
            catch (Exception ex)
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.GetType().Name + ": " + ex.Message)}}}");
            }
        }

        private static string FourCcText(uint id)
        {
            var chars = new char[4];
            for (int i = 0; i < 4; i++)
            {
                char c = (char)((id >> (24 - 8 * i)) & 0xFF);
                chars[i] = c >= 32 && c < 127 ? c : '?';
            }
            return new string(chars);
        }
    }
}
