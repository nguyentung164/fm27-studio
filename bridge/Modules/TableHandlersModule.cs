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
        private void CollectTableSummary(
            EditorFieldReference tableRef,
            EditorReference editorRef,
            InteropReference ownerRef,
            EntitySession session,
            string groupName,
            string pathLabel,
            string tableName,
            string fieldPid,
            int dbTableType,
            bool isReadOnly,
            ConcurrentBag<TableRecord> tablesBag,
            Func<bool> isAborted,
            Action onDone)
        {
            if (tableRef == null || tablesBag == null || session.IsDisposed || isAborted())
            {
                onDone();
                return;
            }

            // [v5.1.0] Pin table summary structural props in session.Scope so columns/rows stay alive while session is open
            BindObjProps(tableRef, new List<string> { "AllowSort", "Columns", "Rows" }, 350, true, (tVals, _) =>
            {
                if (session.IsDisposed || isAborted()) { onDone(); return; }
                bool delegatedCols = false;
                try
                {
                    bool allowSort = TvToBool(tVals.GetValueOrDefault("AllowSort"));
                    var rowsList = tVals.TryGetValue("Rows", out var rtv) ? ExtractRefList(rtv) : new List<EditorFieldReference>();
                    var colRefs = tVals.TryGetValue("Columns", out var ctv) ? ExtractRefList(ctv) : new List<EditorFieldReference>();

                    long seq = Interlocked.Increment(ref _tableCounter);
                    string tid = $"s{MiniJson.Num(session.SessionId)}_t{MiniJson.Num(seq)}";
                    var rec = new TableRecord
                    {
                        Id = tid,
                        Sequence = seq,
                        SectionGroup = groupName,
                        PathLabel = pathLabel,
                        Name = !string.IsNullOrEmpty(tableName) ? tableName : pathLabel,
                        FieldPersistentId = fieldPid,
                        DbTableType = dbTableType,
                        AllowSort = allowSort,
                        IsReadOnly = isReadOnly,
                        RowCount = rowsList.Count,
                        Columns = new List<string>(),
                        FieldRef = tableRef,
                        EditorRef = editorRef,
                        OwnerRef = ownerRef,
                        OwnerSession = session,
                        OwnerScope = session.Scope
                    };

                    // For Person entities (players & staff), table columns are loaded on-demand by /api/table;
                    // skipping eager ~80 transient colRefs[ci].Name binds trims ~250-350ms from every player load
                    // while preserving Club table column classification for FinancesModule!
                    if (colRefs.Count == 0 || session.Category == EntityCategory.Person)
                    {
                        tablesBag.Add(rec);
                        return;
                    }

                    delegatedCols = true;
                    int cCount = Math.Min(colRefs.Count, 32);
                    var colNames = new string[cCount];
                    int cRem = cCount;
                    for (int ci = 0; ci < cCount; ci++)
                    {
                        int slot = ci;
                        BindObjProps(colRefs[ci], new List<string> { "Name" }, 250, false, (cv, __) =>
                        {
                            try { colNames[slot] = TvToStr(cv.GetValueOrDefault("Name")); } catch { }
                            finally
                            {
                                if (Interlocked.Decrement(ref cRem) == 0)
                                {
                                    for (int k = 0; k < colNames.Length; k++)
                                    {
                                        if (!string.IsNullOrEmpty(colNames[k]))
                                            rec.Columns.Add(colNames[k]);
                                    }
                                    if (!session.IsDisposed && !isAborted())
                                        tablesBag.Add(rec);
                                    onDone();
                                }
                            }
                        });
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"CollectTableSummary('{tableName}') error: {ex.Message}");
                }
                finally
                {
                    if (!delegatedCols) onDone();
                }
            }, session.Scope);
        }

        private void DisposeTableDetail(TableRecord tr)
        {
            tr?.DisposeDetail(_bindings, _fieldMap, _rowMap);
        }

        private bool NeedsTableHandleRefresh(TableRecord tableRec)
        {
            if (tableRec == null || tableRec.OwnerSession == null || tableRec.OwnerSession.IsDisposed)
                return false;
            bool scopeMissingOrDisposed = tableRec.OwnerScope == null || tableRec.OwnerScope.IsDisposed;
            bool scopeMismatch = !ReferenceEquals(tableRec.OwnerScope, tableRec.OwnerSession.Scope);
            return TableOpHelper.NeedsTableHandleRefresh(
                tableRec.OwnerSession.NeedsWriteRefresh,
                scopeMissingOrDisposed,
                scopeMismatch,
                tableRec.OwnerSession.SessionId,
                Volatile.Read(ref _activeEditorSessionId));
        }

        private void RefreshTableHandleForMutation(
            TableRecord tableRec,
            Action<bool, List<EditorFieldReference>, string> onDone,
            bool forceFullRefresh = false)
        {
            if (tableRec == null || tableRec.OwnerSession == null || tableRec.OwnerSession.IsDisposed)
            {
                onDone(false, null, "Entity session expired; reload the entity");
                return;
            }

            var session = tableRec.OwnerSession;
            var ownerRef = tableRec.OwnerRef ?? session.OwnerRef;
            if (ownerRef == null)
            {
                onDone(false, null, "Entity owner reference unavailable");
                return;
            }

            var freshScope = new BindingScope();
            int finished = 0;
            Action<bool, List<EditorFieldReference>, string> finishRefresh = (ok, rows, err) =>
            {
                if (Interlocked.Exchange(ref finished, 1) != 0) return;
                if (ok)
                {
                    if (!session.CommitScope(freshScope, _bindings))
                    {
                        try { freshScope.Dispose(_bindings); } catch { }
                        onDone(false, null, "Entity session expired during table refresh");
                        return;
                    }
                    tableRec.OwnerScope = freshScope;
                    session.NeedsWriteRefresh = false;
                    Volatile.Write(ref _activeEditorSessionId, session.SessionId);
                    onDone(true, rows ?? new List<EditorFieldReference>(), null);
                }
                else
                {
                    try { freshScope.Dispose(_bindings); } catch { }
                    if (!forceFullRefresh && !session.IsDisposed)
                    {
                        Plugin.WriteLog($"RefreshTableHandleForMutation fast-path miss for '{tableRec.Name}' ({err}); escalating to full refresh");
                        RefreshTableHandleForMutation(tableRec, onDone, true);
                        return;
                    }
                    onDone(false, null, err);
                }
            };

            int refreshSaveGen = Volatile.Read(ref _saveGeneration);

            Action<EditorReference> proceedWithEditor = freshEditor =>
            {
                if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                {
                    finishRefresh(false, null, "Entity session expired during table refresh");
                    return;
                }
                if (freshEditor == null)
                {
                    finishRefresh(false, null, "EditorReference unavailable during table refresh");
                    return;
                }
                session.EditorRef = freshEditor;

                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, freshEditor, TypedValue.Create((uint)EditorMode.AllSections));
                }
                catch (Exception ex) { Plugin.WriteLog("RefreshTableHandleForMutation RefreshIgeProperties warning: " + ex.Message); }

                int postEventDelayMs = forceFullRefresh ? 300 : 140;
                int topListReadTry = 0;
                Action readTopSections = null;
                readTopSections = () =>
                {
                    if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                    {
                        finishRefresh(false, null, "Entity session expired during table refresh");
                        return;
                    }

                    string grp = !string.IsNullOrEmpty(tableRec.SectionGroup) ? tableRec.SectionGroup : "Sections";
                    BindObjProps(freshEditor, new List<string> { grp }, forceFullRefresh ? 750 : 550, true, (edVals, __) =>
                    {
                        if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                        {
                            finishRefresh(false, null, "Entity session expired during table refresh");
                            return;
                        }

                        var topList = edVals.TryGetValue(grp, out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                        if (topList.Count == 0)
                        {
                            if (topListReadTry == 0)
                            {
                                topListReadTry = 1;
                                RunDelayed(220, readTopSections);
                                return;
                            }
                            finishRefresh(false, null, "No sections returned during table refresh");
                            return;
                        }

                        EditorFieldReference pidMatch = null;
                        EditorFieldReference pathNameMatch = null;
                        EditorFieldReference nameMatch = null;
                        var candLock = new object();
                        int shortCircuited = 0;

                        Action<EditorFieldReference> bindFreshTable = chosen =>
                        {
                            if (chosen == null)
                            {
                                finishRefresh(false, null, $"Could not locate refreshed table '{tableRec.Name}'");
                                return;
                            }

                            var tProps = new List<string> { "Rows", "Columns", "AllowSort", "DatabaseTableType", "IsReadOnly" };
                            BindObjProps(chosen, tProps, 550, true, (tv, ___) =>
                            {
                                if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                                {
                                    finishRefresh(false, null, "Entity session expired during table refresh");
                                    return;
                                }
                                var rowsList = tv.TryGetValue("Rows", out var rtv) ? ExtractRefList(rtv) : new List<EditorFieldReference>();
                                tableRec.FieldRef = chosen;
                                tableRec.EditorRef = freshEditor;
                                string newPid = SafePersistentId(chosen);
                                if (!string.IsNullOrEmpty(newPid)) tableRec.FieldPersistentId = newPid;
                                tableRec.RowCount = rowsList.Count;
                                if (tv.ContainsKey("AllowSort")) tableRec.AllowSort = TvToBool(tv.GetValueOrDefault("AllowSort"));
                                if (tv.ContainsKey("IsReadOnly")) tableRec.IsReadOnly = TvToBool(tv.GetValueOrDefault("IsReadOnly"));
                                int refreshedDbtt = TvToDbTableType(tv.GetValueOrDefault("DatabaseTableType"));
                                if (refreshedDbtt != KitTableExclusionHelper.DbTableTypeCount)
                                    tableRec.DbTableType = refreshedDbtt;
                                finishRefresh(true, rowsList, null);
                            }, freshScope, SettleDebounceMs, skipEmptyEarlySettle: true);
                        };

                        Action pickAndBind = () =>
                        {
                            if (Interlocked.Exchange(ref shortCircuited, 1) != 0) return;
                            EditorFieldReference chosen = Volatile.Read(ref pidMatch);
                            if (chosen == null)
                            {
                                lock (candLock)
                                {
                                    chosen = pathNameMatch ?? nameMatch;
                                }
                            }
                            bindFreshTable(chosen);
                        };

                        Action<List<EditorFieldReference>, string, int, HashSet<string>, Action> walkSections = null;
                        walkSections = (sections, pathPrefix, depth, ancestors, walkDone) =>
                        {
                            if (sections == null || sections.Count == 0 || session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref shortCircuited) != 0)
                            {
                                walkDone();
                                return;
                            }

                            var toWalk = new List<(EditorFieldReference secRef, string spid)>(sections.Count);
                            for (int i = 0; i < sections.Count; i++)
                            {
                                var sRef = sections[i];
                                if (sRef == null) continue;
                                string spid = SafePersistentId(sRef);
                                if (!string.IsNullOrEmpty(spid) && ancestors.Contains(spid)) continue;
                                if (!string.IsNullOrEmpty(tableRec.FieldPersistentId) && string.Equals(spid, tableRec.FieldPersistentId, StringComparison.Ordinal))
                                {
                                    if (Interlocked.CompareExchange(ref pidMatch, sRef, null) == null)
                                        pickAndBind();
                                    walkDone();
                                    return;
                                }
                                toWalk.Add((sRef, spid));
                            }
                            if (toWalk.Count == 0) { walkDone(); return; }

                            int rem = toWalk.Count;
                            Action oneDone = () => { if (Interlocked.Decrement(ref rem) == 0) walkDone(); };

                            for (int i = 0; i < toWalk.Count; i++)
                            {
                                var secRef = toWalk[i].secRef;
                                string spid = toWalk[i].spid;
                                BindObjProps(secRef, new List<string> { "Name", "Type", "DatabaseTableType", "Fields", "Sections", "SegmentedSections" }, 450, true, (sVals, ___) =>
                                {
                                    bool delegated = false;
                                    try
                                    {
                                        if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref shortCircuited) != 0) return;

                                        string secName = TvToStr(sVals.GetValueOrDefault("Name"));
                                        string curPath = string.IsNullOrEmpty(pathPrefix) ? secName : (string.IsNullOrEmpty(secName) ? pathPrefix : $"{pathPrefix} > {secName}");
                                        var secTypeTv = sVals.GetValueOrDefault("Type");
                                        int? secFieldType = KitTableExclusionHelper.ParseFieldType(TvToLong(secTypeTv), TvToStr(secTypeTv));

                                        if (secFieldType == KitTableExclusionHelper.FieldTypeList)
                                        {
                                            bool exactPath = !string.IsNullOrEmpty(tableRec.PathLabel) && string.Equals(curPath, tableRec.PathLabel, StringComparison.OrdinalIgnoreCase);
                                            bool exactName = !string.IsNullOrEmpty(tableRec.Name) && string.Equals(secName, tableRec.Name, StringComparison.OrdinalIgnoreCase);
                                            if (exactPath && exactName)
                                            {
                                                lock (candLock) { if (pathNameMatch == null) pathNameMatch = secRef; }
                                            }
                                            else if (exactName || exactPath)
                                            {
                                                lock (candLock) { if (nameMatch == null) nameMatch = secRef; }
                                            }
                                            return;
                                        }

                                        var fields = sVals.TryGetValue("Fields", out var ftv) ? ExtractRefList(ftv) : new List<EditorFieldReference>();
                                        var subSecs = sVals.TryGetValue("Sections", out var subtv) ? ExtractRefList(subtv) : new List<EditorFieldReference>();
                                        var segSecs = sVals.TryGetValue("SegmentedSections", out var segtv) ? ExtractRefList(segtv) : new List<EditorFieldReference>();

                                        if (fields.Count > 0 && !string.IsNullOrEmpty(tableRec.FieldPersistentId))
                                        {
                                            for (int j = 0; j < fields.Count; j++)
                                            {
                                                var lf = fields[j];
                                                if (lf != null && string.Equals(SafePersistentId(lf), tableRec.FieldPersistentId, StringComparison.Ordinal))
                                                {
                                                    if (Interlocked.CompareExchange(ref pidMatch, lf, null) == null)
                                                        pickAndBind();
                                                    return;
                                                }
                                            }
                                        }

                                        bool inspectLeaves = fields.Count > 0 && (string.IsNullOrEmpty(tableRec.PathLabel) || WriteRefreshPathHelper.IsPathAncestorOrMatch(curPath, tableRec.PathLabel));
                                        var children = new List<EditorFieldReference>(subSecs.Count + segSecs.Count);
                                        children.AddRange(subSecs);
                                        children.AddRange(segSecs);
                                        bool walkChildren = children.Count > 0 && depth < 4;

                                        int branches = (inspectLeaves ? 1 : 0) + (walkChildren ? 1 : 0);
                                        if (branches == 0) return;
                                        delegated = true;
                                        int bRem = branches;
                                        Action branchDone = () => { if (Interlocked.Decrement(ref bRem) == 0) oneDone(); };

                                        if (inspectLeaves)
                                        {
                                            int lCount = Math.Min(fields.Count, MaxLeavesPerSection);
                                            int lRem = lCount;
                                            if (lCount == 0) branchDone();
                                            else
                                            {
                                                for (int j = 0; j < lCount; j++)
                                                {
                                                    var lf = fields[j];
                                                    if (lf == null)
                                                    {
                                                        if (Interlocked.Decrement(ref lRem) == 0) branchDone();
                                                        continue;
                                                    }
                                                    BindObjProps(lf, new List<string> { "Name", "Type" }, 250, false, (lv, ____) =>
                                                    {
                                                        try
                                                        {
                                                            if (Volatile.Read(ref shortCircuited) == 0)
                                                            {
                                                                var lt = lv.GetValueOrDefault("Type");
                                                                int? lType = KitTableExclusionHelper.ParseFieldType(TvToLong(lt), TvToStr(lt));
                                                                if (lType == KitTableExclusionHelper.FieldTypeList)
                                                                {
                                                                    string lName = TvToStr(lv.GetValueOrDefault("Name"));
                                                                    bool lPath = !string.IsNullOrEmpty(tableRec.PathLabel) && string.Equals(curPath, tableRec.PathLabel, StringComparison.OrdinalIgnoreCase);
                                                                    bool lMatchName = !string.IsNullOrEmpty(tableRec.Name) && string.Equals(lName, tableRec.Name, StringComparison.OrdinalIgnoreCase);
                                                                    if (lMatchName && lPath)
                                                                    {
                                                                        lock (candLock) { if (pathNameMatch == null) pathNameMatch = lf; }
                                                                    }
                                                                    else if (lMatchName)
                                                                    {
                                                                        lock (candLock) { if (nameMatch == null) nameMatch = lf; }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                        catch { }
                                                        finally { if (Interlocked.Decrement(ref lRem) == 0) branchDone(); }
                                                    });
                                                }
                                            }
                                        }

                                        if (walkChildren)
                                        {
                                            var nextAnc = new HashSet<string>(ancestors, StringComparer.Ordinal);
                                            if (!string.IsNullOrEmpty(spid)) nextAnc.Add(spid);
                                            walkSections(children, curPath, depth + 1, nextAnc, branchDone);
                                        }
                                    }
                                    catch { }
                                    finally { if (!delegated) oneDone(); }
                                }, freshScope);
                            }
                        };

                        walkSections(topList, "", 0, new HashSet<string>(StringComparer.Ordinal), pickAndBind);
                    }, freshScope, SectionsSettleDebounceMs);
                };

                RunDelayed(postEventDelayMs, readTopSections);
            };

            if (!forceFullRefresh && session.EditorRef != null)
            {
                proceedWithEditor(session.EditorRef);
            }
            else
            {
                BindObjProps(ownerRef, new List<string> { "Editor" }, 550, true, (metaVals, _) =>
                {
                    EditorReference freshEditor = null;
                    try { freshEditor = metaVals.TryGetValue("Editor", out var edTv) ? edTv?.Get()?.TryCast<EditorReference>() : null; } catch { }
                    proceedWithEditor(freshEditor);
                }, freshScope);
            }
        }

        // ==================== /api/table (Dynamic IGE Table Reader) ====================
        private void HandleTable(string tableId, Func<bool> isCancelled, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            string id = (tableId ?? "").Trim();
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id' query parameter\"}");
                return;
            }

            if (!_tableMap.TryGetValue(id, out var tableRec))
            {
                if (IsEvictedTableOrRowId(id))
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Unknown table id '" + id + "'")}}}");
                return;
            }

            var session = tableRec.OwnerSession;
            if (session == null || session.IsDisposed)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                return;
            }

            if (tableRec.FieldRef == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Table reference unavailable\"}}");
                return;
            }

            TouchSession(session);

            Action<int> loadTablePass = null;
            loadTablePass = pass =>
            {
                if (session.IsDisposed || (isCancelled != null && isCancelled()))
                {
                    if (session.IsDisposed)
                        onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired\"}}");
                    else
                        onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Table load cancelled or superseded\"}}");
                    return;
                }

                // [HIGH-2] Dispose previous table detail bindings/rows/fields before reloading to prevent leak!
                DisposeTableDetail(tableRec);
                var detailScope = new BindingScope();
                lock (tableRec.DetailLock)
                {
                    if (session.IsDisposed)
                    {
                        detailScope.Dispose(_bindings);
                        onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                        return;
                    }
                    tableRec.DetailScope = detailScope;
                }

                Func<bool> isAborted = () => session.IsDisposed || detailScope.IsDisposed || (isCancelled != null && isCancelled());

                Action abortAndRespond = () =>
                {
                    bool isOwnScope;
                    lock (tableRec.DetailLock) { isOwnScope = ReferenceEquals(tableRec.DetailScope, detailScope); }
                    if (isOwnScope && !detailScope.IsDisposed)
                        DisposeTableDetail(tableRec);
                    if (session.IsDisposed)
                        onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired\"}}");
                    else
                        onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Table load cancelled or superseded\"}}");
                };

                // [v5.1.0 + v6.1.1] Keep tableRec.FieldRef (Rows/Columns) and rowRef (Fields) pinned in detailScope
                // and skip frame-0 empty early-settle so FM27 C++ delivers hydrated RowName/Fields on the 1st load!
                var tProps = new List<string> { "Rows", "Columns", "AllowSort", "DatabaseTableType", "IsReadOnly" };
                BindObjProps(tableRec.FieldRef, tProps, 550, true, (vals, _) =>
                {
                    if (isAborted())
                    {
                        abortAndRespond();
                        return;
                    }

                    try
                    {
                        bool allowSort = TvToBool(vals.GetValueOrDefault("AllowSort"));
                        int dbtt = TvToDbTableType(vals.GetValueOrDefault("DatabaseTableType"));
                        bool isRo = TvToBool(vals.GetValueOrDefault("IsReadOnly"));
                        tableRec.AllowSort = allowSort;
                        tableRec.DbTableType = dbtt;
                        tableRec.IsReadOnly = isRo;

                        var colRefs = vals.TryGetValue("Columns", out var ctv) ? ExtractRefList(ctv) : new List<EditorFieldReference>();
                        var rowRefs = vals.TryGetValue("Rows", out var rtv) ? ExtractRefList(rtv) : new List<EditorFieldReference>();
                        tableRec.RowCount = rowRefs.Count;

                        int rowCount = Math.Min(rowRefs.Count, MaxTableRows);
                        var colNames = new string[Math.Min(colRefs.Count, 32)];
                        var rowJsons = new string[rowCount];
                        int hydratedRowCount = 0;
                        int emptyRowCount = 0;

                        int pendingBranches = (colNames.Length > 0 ? 1 : 0) + (rowCount > 0 ? 1 : 0);

                        Action emitTable = () =>
                        {
                            if (isAborted())
                            {
                                abortAndRespond();
                                return;
                            }

                            // If FM27 returned rows whose cells/names weren't hydrated yet on pass 0, retry once cleanly!
                            if (pass == 0 && TableOpHelper.IsTableDetailUnhydrated(rowCount, Volatile.Read(ref hydratedRowCount), Volatile.Read(ref emptyRowCount)))
                            {
                                Plugin.WriteLog($"HandleTable('{tableRec.Name}'): pass 0 returned {rowCount} unhydrated row(s); retrying once...");
                                RunDelayed(220, () => loadTablePass(1));
                                return;
                            }

                            var finalCols = new List<string>();
                            for (int ci = 0; ci < colNames.Length; ci++)
                            {
                                if (!string.IsNullOrEmpty(colNames[ci])) finalCols.Add(colNames[ci]);
                            }
                            if (finalCols.Count == 0 && tableRec.Columns != null && tableRec.Columns.Count > 0)
                                finalCols.AddRange(tableRec.Columns);
                            else if (finalCols.Count > 0)
                                tableRec.Columns = finalCols;

                            var sb = new StringBuilder(4096);
                            sb.Append("{");
                            sb.Append("\"ok\":true,");
                            sb.Append($"\"id\":{MiniJson.Esc(tableRec.Id)},");
                            sb.Append($"\"name\":{MiniJson.Esc(tableRec.Name)},");
                            sb.Append($"\"path\":{MiniJson.Esc(tableRec.PathLabel)},");
                            sb.Append($"\"dbTableType\":{MiniJson.Num(dbtt)},");
                            sb.Append($"\"allowSort\":{(allowSort ? "true" : "false")},");
                            sb.Append($"\"isReadOnly\":{(isRo ? "true" : "false")},");
                            sb.Append("\"columns\":[");
                            for (int ci = 0; ci < finalCols.Count; ci++)
                            {
                                if (ci > 0) sb.Append(",");
                                sb.Append(MiniJson.Esc(finalCols[ci]));
                            }
                            sb.Append("],\"rows\":[");
                            bool firstRow = true;
                            for (int ri = 0; ri < rowJsons.Length; ri++)
                            {
                                if (rowJsons[ri] == null) continue;
                                if (!firstRow) sb.Append(",");
                                firstRow = false;
                                sb.Append(rowJsons[ri]);
                            }
                            sb.Append("]}");
                            onDone(sb.ToString());
                        };

                        if (pendingBranches == 0)
                        {
                            emitTable();
                            return;
                        }

                        Action branchDone = () =>
                        {
                            if (Interlocked.Decrement(ref pendingBranches) == 0)
                                emitTable();
                        };

                        if (colNames.Length > 0)
                        {
                            int cRem = colNames.Length;
                            for (int ci = 0; ci < colNames.Length; ci++)
                            {
                                int slot = ci;
                                BindObjProps(colRefs[ci], new List<string> { "Name" }, 350, false, (cv, __) =>
                                {
                                    try { colNames[slot] = TvToStr(cv.GetValueOrDefault("Name")); } catch { }
                                    finally { if (Interlocked.Decrement(ref cRem) == 0) branchDone(); }
                                }, null, SettleDebounceMs, skipEmptyEarlySettle: true);
                            }
                        }

                        if (rowCount > 0)
                        {
                            int rRem = rowCount;
                            var rProps = new List<string> { "RowName", "RowString", "RowRecord", "RowRecordTableType", "Fields", "IsReadOnly" };
                            for (int ri = 0; ri < rowCount; ri++)
                            {
                                int rIdx = ri;
                                var rowRef = rowRefs[ri];
                                if (rowRef == null)
                                {
                                    Interlocked.Increment(ref emptyRowCount);
                                    if (Interlocked.Decrement(ref rRem) == 0) branchDone();
                                    continue;
                                }

                                long rSeq = Interlocked.Increment(ref _rowCounter);
                                string rowId = $"s{MiniJson.Num(session.SessionId)}_r{MiniJson.Num(rSeq)}";
                                var rowRec = new RowRecord
                                {
                                    Id = rowId,
                                    RowIndex = rIdx,
                                    RowRef = rowRef,
                                    OwnerTable = tableRec,
                                    OwnerSession = session
                                };
                                lock (tableRec.DetailLock)
                                {
                                    if (!session.IsDisposed && !detailScope.IsDisposed && ReferenceEquals(tableRec.DetailScope, detailScope))
                                    {
                                        if (session.TryAddRow(rowId, rowRec, _rowMap, MaxRowMapSize))
                                            tableRec.DetailRowIds.Add(rowId);
                                    }
                                }

                                BindObjProps(rowRef, rProps, 550, true, (rv, __) =>
                                {
                                    bool delegatedCells = false;
                                    try
                                    {
                                        if (isAborted()) return;

                                        string rowName = TvToStr(rv.GetValueOrDefault("RowName"));
                                        string rowString = TvToStr(rv.GetValueOrDefault("RowString"));
                                        bool rowRo = TvToBool(rv.GetValueOrDefault("IsReadOnly"));
                                        int rowRecTt = TvToDbTableType(rv.GetValueOrDefault("RowRecordTableType"));
                                        var rowRecordRef = rv.GetValueOrDefault("RowRecord")?.Get()?.TryCast<InteropReference>();
                                        string rowRecordRefKey = "";

                                        if (rowRecordRef != null)
                                        {
                                            CaptureSaveGuid(rowRecordRef);
                                            bool gotRecIdx = TryExtractDbIndex(rowRecordRef, out int extTt, out int extIdx);
                                            int recDbIdx = gotRecIdx ? extIdx : -1;
                                            int effTt = (gotRecIdx && extTt >= 0 && extTt != KitTableExclusionHelper.DbTableTypeCount) ? extTt : rowRecTt;
                                            if (effTt == KitTableExclusionHelper.DbTableTypeCount && dbtt != KitTableExclusionHelper.DbTableTypeCount)
                                                effTt = dbtt;
                                            rowRecTt = effTt;
                                            rowRecordRefKey = DbTableTypeHelper.BuildDbRecordRefKey(effTt, 0, recDbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
                                            CacheEntity(rowRecordRefKey, rowRecordRef);
                                        }

                                        var cellRefs = rv.TryGetValue("Fields", out var cftv) ? ExtractRefList(cftv) : new List<EditorFieldReference>();

                                        Action<List<FieldRecord>> emitRow = cellsList =>
                                        {
                                            if (cellsList.Count > 0 || !string.IsNullOrEmpty(rowName) || !string.IsNullOrEmpty(rowString))
                                                Interlocked.Increment(ref hydratedRowCount);
                                            else
                                                Interlocked.Increment(ref emptyRowCount);

                                            var rsb = new StringBuilder(512);
                                            rsb.Append("{");
                                            rsb.Append($"\"rowId\":{MiniJson.Esc(rowId)},");
                                            rsb.Append($"\"index\":{MiniJson.Num(rIdx)},");
                                            rsb.Append($"\"rowName\":{MiniJson.Esc(rowName)},");
                                            rsb.Append($"\"rowString\":{MiniJson.Esc(rowString)},");
                                            rsb.Append($"\"rowRecordRefKey\":{MiniJson.Esc(rowRecordRefKey)},");
                                            rsb.Append($"\"rowRecordTableType\":{MiniJson.Num(rowRecTt)},");
                                            rsb.Append($"\"isReadOnly\":{(rowRo ? "true" : "false")},");
                                            rsb.Append("\"cells\":[");
                                            for (int ci = 0; ci < cellsList.Count; ci++)
                                            {
                                                if (ci > 0) rsb.Append(",");
                                                AppendFieldRecordJson(rsb, cellsList[ci]);
                                            }
                                            rsb.Append("]}");
                                            rowJsons[rIdx] = rsb.ToString();
                                        };

                                        if (cellRefs.Count == 0)
                                        {
                                            emitRow(new List<FieldRecord>());
                                            return;
                                        }

                                        delegatedCells = true;
                                        int cellCount = Math.Min(cellRefs.Count, 32);
                                        var cellBag = new ConcurrentBag<FieldRecord>();
                                        int cellRem = cellCount;

                                        Action cellDone = () =>
                                        {
                                            if (Interlocked.Decrement(ref cellRem) == 0)
                                            {
                                                var orderedCells = cellBag.OrderBy(c => c.Sequence).ToList();
                                                lock (tableRec.DetailLock)
                                                {
                                                    if (!session.IsDisposed && !detailScope.IsDisposed && ReferenceEquals(tableRec.DetailScope, detailScope))
                                                    {
                                                        for (int k = 0; k < orderedCells.Count; k++)
                                                        {
                                                            if (session.TryAddField(orderedCells[k].Id, orderedCells[k], _fieldMap, MaxFieldMapSize))
                                                                tableRec.DetailFieldIds.Add(orderedCells[k].Id);
                                                        }
                                                    }
                                                }
                                                emitRow(orderedCells);
                                                if (Interlocked.Decrement(ref rRem) == 0) branchDone();
                                            }
                                        };

                                        for (int ci = 0; ci < cellCount; ci++)
                                        {
                                            var cellRef = cellRefs[ci];
                                            if (cellRef == null) { cellDone(); continue; }
                                            string cellPid = SafePersistentId(cellRef);
                                            BindLeafField(
                                                cellRef,
                                                tableRec.EditorRef,
                                                tableRec.OwnerRef,
                                                session,
                                                tableRec.SectionGroup,
                                                $"{tableRec.PathLabel} [{MiniJson.Num(rIdx)}]",
                                                cellPid,
                                                null,
                                                cellBag,
                                                null,
                                                isAborted,
                                                cellDone,
                                                detailScope);
                                        }
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog($"HandleTable row[{rIdx}] error: {ex.Message}");
                                    }
                                    finally
                                    {
                                        if (!delegatedCells && Interlocked.Decrement(ref rRem) == 0) branchDone();
                                    }
                                }, detailScope, SettleDebounceMs, skipEmptyEarlySettle: true);
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleTable error: " + ex);
                        bool isOwnScope;
                        lock (tableRec.DetailLock) { isOwnScope = ReferenceEquals(tableRec.DetailScope, detailScope); }
                        if (isOwnScope && !detailScope.IsDisposed)
                            DisposeTableDetail(tableRec);
                        onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                }, detailScope, SettleDebounceMs, skipEmptyEarlySettle: true);
            };

            if (NeedsTableHandleRefresh(tableRec))
            {
                RefreshTableHandleForMutation(tableRec, (refOk, _, refErr) =>
                {
                    if (!refOk)
                    {
                        Plugin.WriteLog($"HandleTable('{tableRec.Name}'): pre-read refresh warning ({refErr}); attempting read on existing handle");
                    }
                    loadTablePass(0);
                });
            }
            else
            {
                loadTablePass(0);
            }
        }

        // ==================== /api/table/row (Dynamic IGE Table Row Mutation) ====================
        private void HandleTableRow(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string tableId = (dict.GetValueOrDefault("tableId") ?? dict.GetValueOrDefault("id") ?? "").Trim();
            string rawOp = (dict.GetValueOrDefault("op") ?? "").Trim();
            string rowId = (dict.GetValueOrDefault("rowId") ?? "").Trim();
            string recordRefKey = (dict.GetValueOrDefault("recordRefKey") ?? "").Trim();

            if (string.IsNullOrEmpty(tableId))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'tableId'\"}");
                return;
            }

            if (!_tableMap.TryGetValue(tableId, out var tableRec))
            {
                if (IsEvictedTableOrRowId(tableId))
                {
                    onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }
                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc("Unknown tableId '" + tableId + "'")}}}");
                return;
            }

            var session = tableRec.OwnerSession;
            if (session == null || session.IsDisposed)
            {
                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                return;
            }

            if (tableRec.IsReadOnly)
            {
                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":\"Table is read-only\"}}");
                return;
            }

            int? rowIndex = null;
            if (dict.TryGetValue("rowIndex", out string riStr) && !string.IsNullOrWhiteSpace(riStr)
                && int.TryParse(riStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedRi))
            {
                rowIndex = parsedRi;
            }

            int? explicitTt = null;
            if (dict.TryGetValue("dbTableType", out string ttStr) && !string.IsNullOrWhiteSpace(ttStr)
                && int.TryParse(ttStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedTt))
            {
                explicitTt = parsedTt;
            }

            int? explicitDbIdx = null;
            if (dict.TryGetValue("dbIndex", out string diStr) && !string.IsNullOrWhiteSpace(diStr)
                && int.TryParse(diStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedDi))
            {
                explicitDbIdx = parsedDi;
            }

            bool hasRecordInput = !string.IsNullOrEmpty(recordRefKey) || (explicitTt.HasValue && explicitDbIdx.HasValue);
            int? knownRowCount = tableRec.RowCount > 0 ? (int?)tableRec.RowCount : null;
            if (!TableOpHelper.TryValidateTableOp(rawOp, tableRec.DbTableType, !string.IsNullOrEmpty(rowId), rowIndex, hasRecordInput, out string normOp, out int moveTargetIdx, out string opErr, knownRowCount))
            {
                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc(opErr)}}}");
                return;
            }

            RowRecord rowRec = null;
            if (normOp == "delete" || normOp == "duplicate")
            {
                if (!_rowMap.TryGetValue(rowId, out rowRec))
                {
                    if (IsEvictedTableOrRowId(rowId))
                    {
                        onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                        return;
                    }
                    onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc("Unknown rowId '" + rowId + "'")}}}");
                    return;
                }
                if (rowRec.RowRef == null || rowRec.OwnerTable != tableRec || rowRec.OwnerSession == null || rowRec.OwnerSession.IsDisposed)
                {
                    onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":\"Row reference invalid or belongs to a different table\"}}");
                    return;
                }
            }

            TouchSession(session);

            EnqueueSerializedWrite(releaseWrite =>
            {
                int doneFlag = 0;
                Action<string> finish = json =>
                {
                    if (Interlocked.Exchange(ref doneFlag, 1) != 0) return;
                    releaseWrite();
                    onDone(json);
                };

                Action<InteropReference> executeWithRecord = resolvedRecordRef =>
                {
                    Action<int> runAttempt = null;
                    runAttempt = attempt =>
                    {
                        if (session.IsDisposed)
                        {
                            finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                            return;
                        }

                        Action<List<EditorFieldReference>, bool> proceedWithRows = (liveRows, wasRefreshed) =>
                        {
                            if (session.IsDisposed || tableRec.FieldRef == null)
                            {
                                finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                                return;
                            }

                            int beforeRows = liveRows != null ? liveRows.Count : tableRec.RowCount;
                            tableRec.RowCount = beforeRows;

                            EditorFieldReference targetRowRef = null;
                            if (normOp == "delete" || normOp == "duplicate")
                            {
                                if (wasRefreshed && liveRows != null)
                                {
                                    if (rowRec.RowIndex >= 0 && rowRec.RowIndex < liveRows.Count && liveRows[rowRec.RowIndex] != null)
                                        targetRowRef = liveRows[rowRec.RowIndex];
                                    else
                                    {
                                        finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":\"Row index out of range after table refresh; reload the table\"}}");
                                        return;
                                    }
                                }
                                else
                                {
                                    targetRowRef = rowRec.RowRef;
                                }
                            }

                            Action<bool?> verifyAfterDispatch = searchValidBeforeConfirm =>
                            {
                                bool expectsCountChange = normOp == "add" || normOp == "add_record" || normOp == "duplicate" || normOp == "delete" || normOp == "clear";

                                Action<int> pollRows = null;
                                pollRows = pollTry =>
                                {
                                    if (session.IsDisposed || tableRec.FieldRef == null)
                                    {
                                        finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired\"}}");
                                        return;
                                    }

                                    BindObjProps(tableRec.FieldRef, new List<string> { "Rows" }, 350, false, (afterVals, _) =>
                                    {
                                        var afterList = afterVals.TryGetValue("Rows", out var rtv) ? ExtractRefList(rtv) : new List<EditorFieldReference>();
                                        int afterRows = afterVals.ContainsKey("Rows") ? afterList.Count : beforeRows;

                                        bool ok = TableOpHelper.EvaluateTableRowMutationOutcome(normOp, beforeRows, afterRows, searchValidBeforeConfirm, out string outcomeErr);
                                        if (!ok && expectsCountChange && pollTry == 0 && (!searchValidBeforeConfirm.HasValue || searchValidBeforeConfirm.Value))
                                        {
                                            RunDelayed(220, () => pollRows(1));
                                            return;
                                        }

                                        tableRec.RowCount = afterRows;
                                        session.NeedsWriteRefresh = true;

                                        if (ok)
                                        {
                                            finish($"{{\"ok\":true,\"op\":{MiniJson.Esc(normOp)},\"tableId\":{MiniJson.Esc(tableId)},\"beforeRowCount\":{MiniJson.Num(beforeRows)},\"rowCount\":{MiniJson.Num(afterRows)}}}");
                                            return;
                                        }

                                        // Silent-drop self-healing: if FM27 ignored the mutation on attempt 0 and row count did not change,
                                        // force a full EditorRef + table handle refresh (re-activating g_Editor[+0xACF8]) and retry ONCE!
                                        if (attempt == 0 && afterRows == beforeRows && !session.IsDisposed)
                                        {
                                            Plugin.WriteLog($"HandleTableRow('{tableRec.Name}', op={normOp}): silent drop on attempt 0 (rows={beforeRows} -> {afterRows}, searchValid={searchValidBeforeConfirm}); auto-healing once with full refresh...");
                                            runAttempt(1);
                                            return;
                                        }

                                        Plugin.WriteLog($"HandleTableRow('{tableRec.Name}', op={normOp}): rejected/no-op after attempt {attempt} (rows={beforeRows} -> {afterRows}, searchValid={searchValidBeforeConfirm}): {outcomeErr}");
                                        finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(normOp)},\"tableId\":{MiniJson.Esc(tableId)},\"beforeRowCount\":{MiniJson.Num(beforeRows)},\"rowCount\":{MiniJson.Num(afterRows)},\"error\":{MiniJson.Esc(outcomeErr ?? "FM27 did not apply table mutation")}}}");
                                    }, null, SettleDebounceMs, skipEmptyEarlySettle: true);
                                };

                                RunDelayed(220, () => pollRows(0));
                            };

                            try
                            {
                                switch (normOp)
                                {
                                    case "add":
                                        _interop.SendEvent((uint)InteropEventIDs.EventFmxAddRow, tableRec.FieldRef, TypedValue.Null);
                                        verifyAfterDispatch(null);
                                        return;

                                    case "add_record":
                                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSetDatabaseRecordSearch, tableRec.FieldRef, TypedValue.Create(resolvedRecordRef));
                                        RunDelayed(60, () =>
                                        {
                                            if (session.IsDisposed || tableRec.FieldRef == null)
                                            {
                                                finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired\"}}");
                                                return;
                                            }
                                            BindObjProps(tableRec.FieldRef, new List<string> { "DatabaseRecordSearchIsValid" }, 180, false, (sv, _) =>
                                            {
                                                bool? searchValid = sv.ContainsKey("DatabaseRecordSearchIsValid")
                                                    ? (bool?)TvToBool(sv.GetValueOrDefault("DatabaseRecordSearchIsValid"))
                                                    : null;

                                                if (searchValid.HasValue && !searchValid.Value)
                                                {
                                                    if (attempt == 0 && !session.IsDisposed)
                                                    {
                                                        Plugin.WriteLog($"HandleTableRow('{tableRec.Name}', add_record): DatabaseRecordSearchIsValid=false on attempt 0; retrying once after full refresh...");
                                                        session.NeedsWriteRefresh = true;
                                                        runAttempt(1);
                                                        return;
                                                    }
                                                    finish($"{{\"ok\":false,\"op\":\"add_record\",\"tableId\":{MiniJson.Esc(tableId)},\"beforeRowCount\":{MiniJson.Num(beforeRows)},\"rowCount\":{MiniJson.Num(beforeRows)},\"error\":\"FM27 rejected the selected database record for this table.\"}}");
                                                    return;
                                                }

                                                try
                                                {
                                                    _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmDatabaseRecordSearch, tableRec.FieldRef, TypedValue.Null);
                                                    verifyAfterDispatch(searchValid);
                                                }
                                                catch (Exception ex)
                                                {
                                                    finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                                                }
                                            });
                                        });
                                        return;

                                    case "delete":
                                    case "duplicate":
                                        uint rowEvId = normOp == "delete"
                                            ? (uint)InteropEventIDs.EventFmxDeleteRow
                                            : (uint)InteropEventIDs.EventFmxDuplicateRow;
                                        // CRITICAL: target MUST be rowRef AND data MUST be TypedValue.Create(rowRef)!
                                        _interop.SendEvent(rowEvId, targetRowRef, TypedValue.Create(targetRowRef));
                                        verifyAfterDispatch(null);
                                        return;

                                    case "move_up":
                                    case "move_down":
                                        var idxList = new Il2CppSystem.Collections.Generic.List<TypedValue>();
                                        idxList.Add(TypedValue.Create(moveTargetIdx));
                                        _interop.SendEvent((uint)InteropEventIDs.EventFmxMoveRow, tableRec.FieldRef, TypedValue.Create(idxList));
                                        verifyAfterDispatch(null);
                                        return;

                                    case "sort":
                                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSortRows, tableRec.FieldRef, TypedValue.Null);
                                        verifyAfterDispatch(null);
                                        return;

                                    case "clear":
                                        // CRITICAL: ALWAYS EventFmxConfirmClearRows (0x69484F66), NEVER EventFmxClearRows!
                                        _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmClearRows, tableRec.FieldRef, TypedValue.Null);
                                        verifyAfterDispatch(null);
                                        return;

                                    default:
                                        finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":\"Unsupported op\"}}");
                                        return;
                                }
                            }
                            catch (Exception ex)
                            {
                                finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                            }
                        };

                        bool forceFull = attempt > 0;
                        if (forceFull || NeedsTableHandleRefresh(tableRec))
                        {
                            RefreshTableHandleForMutation(tableRec, (refOk, freshRows, refErr) =>
                            {
                                if (!refOk)
                                {
                                    finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc(refErr ?? "Failed to refresh table handle")}}}");
                                    return;
                                }
                                proceedWithRows(freshRows, true);
                            }, forceFull);
                        }
                        else
                        {
                            BindObjProps(tableRec.FieldRef, new List<string> { "Rows" }, 350, false, (curVals, _) =>
                            {
                                var curRows = curVals.TryGetValue("Rows", out var rtv) ? ExtractRefList(rtv) : null;
                                proceedWithRows(curRows, false);
                            }, null, SettleDebounceMs, skipEmptyEarlySettle: true);
                        }
                    };

                    runAttempt(0);
                };

                if (normOp == "add_record")
                {
                    ResolveGenericDbRecordRef(recordRefKey, explicitTt ?? (tableRec.DbTableType != KitTableExclusionHelper.DbTableTypeCount ? (int?)tableRec.DbTableType : null), explicitDbIdx, (recordRef, rErr) =>
                    {
                        if (recordRef == null)
                        {
                            finish($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc(rErr ?? "Could not resolve database record")}}}");
                            return;
                        }
                        executeWithRecord(recordRef);
                    });
                }
                else
                {
                    executeWithRecord(null);
                }
            });
        }

        // ==================== /api/field/set-record (DB-Record Leaf Picker Commit) ====================
        private void HandleSetFieldRecord(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string id = (dict.GetValueOrDefault("id") ?? dict.GetValueOrDefault("fieldId") ?? "").Trim();
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id'\"}");
                return;
            }

            if (!_fieldMap.TryGetValue(id, out var rec))
            {
                if (IsEvictedFieldId(id))
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Unknown field id '" + id + "'")}}}");
                return;
            }

            if ((rec.OwnerSession != null && rec.OwnerSession.IsDisposed) || (rec.OwnerScope != null && rec.OwnerScope.IsDisposed))
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                return;
            }

            if (rec.IsReadOnly)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field is read-only\"}}");
                return;
            }

            if (rec.FieldRef == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field reference unavailable\"}}");
                return;
            }

            bool clear = ScoutFilterHelper.ParseBoolFlag(dict.GetValueOrDefault("clear"));
            if (clear)
            {
                // FM27 C++ ConfirmDatabaseRecordSearch rejects null/invalid dref before dispatching field updates.
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"clear_unsupported\",\"error\":\"FM27 does not support clearing a database-record field directly; select a replacement record or delete the table row instead.\"}}");
                return;
            }

            TouchSession(rec.OwnerSession);

            string recordRefKey = (dict.GetValueOrDefault("recordRefKey") ?? "").Trim();

            int? explicitTt = null;
            if (dict.TryGetValue("dbTableType", out string ttStr) && !string.IsNullOrWhiteSpace(ttStr)
                && int.TryParse(ttStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedTt))
            {
                explicitTt = parsedTt;
            }
            int? explicitDbIdx = null;
            if (dict.TryGetValue("dbIndex", out string diStr) && !string.IsNullOrWhiteSpace(diStr)
                && int.TryParse(diStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedDi))
            {
                explicitDbIdx = parsedDi;
            }

            EnqueueSerializedWrite(releaseWrite =>
            {
                int doneFlag = 0;
                Action<string> finish = json =>
                {
                    if (Interlocked.Exchange(ref doneFlag, 1) != 0) return;
                    releaseWrite();
                    onDone(json);
                };

                if (IsFieldSessionEvicted(rec))
                {
                    finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }

                // For table cells whose owning entity session is stale or no longer the active g_Editor target,
                // return session_evicted so the client reloads the entity & remaps a fresh live table cell handle.
                if (rec.IsTableCell && rec.OwnerSession != null
                    && (rec.OwnerSession.NeedsWriteRefresh || rec.OwnerSession.SessionId != Volatile.Read(ref _activeEditorSessionId)))
                {
                    finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Table cell session requires refresh; reload the table\"}}");
                    return;
                }

                int? fallbackTt = explicitTt ?? (rec.DbTableType != KitTableExclusionHelper.DbTableTypeCount && rec.DbTableType >= 0 ? (int?)rec.DbTableType : null);
                ResolveGenericDbRecordRef(recordRefKey, fallbackTt, explicitDbIdx, (recordRef, rErr) =>
                {
                    if (recordRef == null)
                    {
                        finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(rErr ?? "Could not resolve database record")}}}");
                        return;
                    }

                    Action applyRecord = () =>
                    {
                        if (IsFieldSessionEvicted(rec) || rec.FieldRef == null)
                        {
                            finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                            return;
                        }

                        try
                        {
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxSetDatabaseRecordSearch, rec.FieldRef, TypedValue.Create(recordRef));
                            RunDelayed(60, () =>
                            {
                                if (IsFieldSessionEvicted(rec) || rec.FieldRef == null)
                                {
                                    finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired\"}}");
                                    return;
                                }
                                try
                                {
                                    _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmDatabaseRecordSearch, rec.FieldRef, TypedValue.Null);
                                    if (rec.OwnerSession != null) rec.OwnerSession.NeedsWriteRefresh = true;
                                    RunDelayed(200, () =>
                                    {
                                        if (rec.OwnerSession != null && rec.OwnerSession.IsDisposed)
                                        {
                                            finish($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"value\":\"\",\"displayValue\":\"\"}}");
                                            return;
                                        }
                                        BindObjProps(rec.FieldRef, new List<string> { "DisplayString" }, 350, false, (vals, _) =>
                                        {
                                            string disp = TvToStr(vals.GetValueOrDefault("DisplayString"));
                                            if (string.IsNullOrEmpty(disp)) disp = rec.DisplayValue;
                                            string val = string.Equals(disp, "None", StringComparison.OrdinalIgnoreCase) ? "" : disp;
                                            rec.Value = val;
                                            rec.DisplayValue = disp;
                                            finish($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"value\":{MiniJson.Esc(val)},\"displayValue\":{MiniJson.Esc(disp)}}}");
                                        });
                                    });
                                }
                                catch (Exception ex)
                                {
                                    finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    };

                    if (!rec.IsTableCell && NeedsFieldHandleRefresh(rec))
                    {
                        RefreshFieldHandleForWrite(rec, (refOk, refErr) =>
                        {
                            if (!refOk)
                            {
                                finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(refErr ?? "Failed to refresh field handle")}}}");
                                return;
                            }
                            applyRecord();
                        });
                    }
                    else
                    {
                        applyRecord();
                    }
                });
            });
        }
    }
}
