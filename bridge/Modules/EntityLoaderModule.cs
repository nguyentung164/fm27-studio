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
        private const int MaxEntitySectionDepth = 4;
        // ==================== /api/entity (Atomic Session + Minimal Pinning) ====================
        private void HandleLoadEntity(string target, string refKey, string sectionFilter, Func<bool> isCallerCancelled, Action<string> onDone, bool keepTeam = false)
        {
            Action run = () =>
            {
                int completed = 0;
                DelayedTask watchdog = null;
                EntitySession inFlightSession = null;

                Action<string> finishOnce = res =>
                {
                    if (Interlocked.Exchange(ref completed, 1) != 0) return;
                    var wd = Interlocked.Exchange(ref watchdog, null);
                    if (wd != null) wd.Cancelled = true;

                    // If session was NOT committed (failed/aborted/timed out), dispose it cleanly without touching active sessions
                    var uncommitted = Interlocked.Exchange(ref inFlightSession, null);
                    if (uncommitted != null)
                        uncommitted.Dispose(_bindings, _fieldMap, _tableMap, _rowMap);

                    try { onDone(res); }
                    catch (Exception ex) { Plugin.WriteLog("HandleLoadEntity onDone error: " + ex); }

                    if (_entityLoadQueue.Count > 0)
                    {
                        var next = _entityLoadQueue.Dequeue();
                        _mainQueue.Enqueue(next);
                    }
                    else
                    {
                        _entityLoadBusy = false;
                    }
                };

                // Skip immediately if caller already timed out while waiting in queue!
                if (isCallerCancelled != null && isCallerCancelled())
                {
                    finishOnce("{\"error\":\"Request cancelled\"}");
                    return;
                }

                Func<bool> isAborted = () => Volatile.Read(ref completed) != 0 || (isCallerCancelled != null && isCallerCancelled());

                watchdog = RunDelayed(EntityLoadWatchdogMs, () =>
                {
                    if (Volatile.Read(ref completed) != 0) return;
                    Plugin.WriteLog($"HandleLoadEntity watchdog timeout ({EntityLoadWatchdogMs}ms) for target='{target}' refKey='{refKey}'");
                    finishOnce("{\"error\":\"Entity load timed out\"}");
                });

                try
                {
                    HandleLoadEntityInternal(
                        target,
                        refKey,
                        sectionFilter,
                        keepTeam,
                        isAborted,
                        sess => Interlocked.Exchange(ref inFlightSession, sess),
                        committedSess => Interlocked.CompareExchange(ref inFlightSession, null, committedSess),
                        res => finishOnce(res));
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleLoadEntityInternal exception: " + ex);
                    finishOnce($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            };

            if (_entityLoadBusy)
            {
                _entityLoadQueue.Enqueue(run);
            }
            else
            {
                _entityLoadBusy = true;
                run();
            }
        }

        private void HandleLoadEntityInternal(
            string target,
            string refKey,
            string sectionFilter,
            bool keepTeam,
            Func<bool> isAborted,
            Action<EntitySession> onSessionCreated,
            Action<EntitySession> onSessionCommitted,
            Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"error\":{MiniJson.Esc(err)}}}"); return; }

            int loadSaveGen = Volatile.Read(ref _saveGeneration);
            long expectedUid = 0;
            if (!string.IsNullOrWhiteSpace(refKey))
                RefKeyHelper.TryParseDbRefKey(refKey.Trim(), out _, out _, out expectedUid);

            ResolveEntity(target, refKey, (rawOwnerRef, rErr) =>
            {
                if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                if (rawOwnerRef == null) { onDone($"{{\"error\":{MiniJson.Esc(rErr)}}}"); return; }
                if (Volatile.Read(ref _saveGeneration) != loadSaveGen)
                {
                    onDone("{\"error\":\"Save changed during entity load\"}");
                    return;
                }

                // [H-5] Auto-unwrap TeamReference -> Club (or Nation) before accessing .Editor unless caller explicitly requests keepTeam=1!
                Action<InteropReference> continueWithOwner = ownerRef =>
                {
                    if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                    if (ownerRef == null) { onDone("{\"error\":\"Could not resolve entity reference\"}"); return; }

                    EntityCategory cat = DetectEntityCategory(ownerRef);
                    List<string> metaProps;
                    switch (cat)
                    {
                        case EntityCategory.Club:
                            metaProps = new List<string> { "UniqueId", "Name", "Reputation", "OverallBalance", "TransferBudget", "WageBudget", "IsWomenFootballRelated", "Gender", "MaxEscSlots", "Editor" };
                            break;
                        case EntityCategory.Competition:
                        case EntityCategory.NationalTeam:
                            metaProps = new List<string> { "UniqueId", "Name", "Reputation", "IsWomenFootballRelated", "Gender", "Editor" };
                            break;
                        case EntityCategory.Nation:
                            // [HIGH-5] NationReference does NOT accept "Reputation"
                            metaProps = new List<string> { "UniqueId", "Name", "Editor" };
                            break;
                        case EntityCategory.Person:
                            metaProps = new List<string> { "UniqueId", "Name", "NameSortOrder", "PlayerCurrentAbility", "PlayerPotentialAbility", "NonPlayerCurrentAbility", "NonPlayerPotentialAbility", "Height", "SquadNumber", "IsPersonFemale", "Gender", "Regenerated", "InterestedClubs", "Editor" };
                            break;
                        default:
                            metaProps = new List<string> { "UniqueId", "Name", "Editor" };
                            break;
                    }

                    // [v5.1.0] Create session & BindingScope BEFORE binding ownerRef.Editor so
                    // ownerRef.Editor -> editorRef.*Sections -> secRef.Fields stay continuously pinned
                    // in session.Scope (preventing FM27's C++ reactive IGE engine from tearing down
                    // EditorObject and resetting leaf fields to 0/1/1946-05-14/null) with ZERO leaks!
                    long sessionId = Interlocked.Increment(ref _entitySessionCounter);
                    string pid = SafePersistentId(ownerRef);
                    string initialCanonicalId = !string.IsNullOrEmpty(pid) ? $"pid:{pid}" : $"session:{MiniJson.Num(sessionId)}";
                    var scope = new BindingScope();
                    var session = new EntitySession(sessionId, initialCanonicalId, scope)
                    {
                        OwnerRef = ownerRef,
                        Category = cat
                    };
                    onSessionCreated(session);

                    BindObjProps(ownerRef, metaProps, 550, true, (metaVals, _) =>
                    {
                        if (isAborted() || session.IsDisposed) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                        try
                        {
                            if (Volatile.Read(ref _saveGeneration) != loadSaveGen)
                            {
                                onDone("{\"error\":\"Save changed during entity load\"}");
                                return;
                            }

                            long uid = TvToLong(metaVals.GetValueOrDefault("UniqueId")) ?? 0;
                            if (expectedUid > 0 && uid > 0 && uid != expectedUid)
                            {
                                onDone($"{{\"error\":{MiniJson.Esc($"Entity UID mismatch: expected {MiniJson.Num(expectedUid)}, loaded {MiniJson.Num(uid)}")}}}");
                                return;
                            }

                            EditorReference editorRef = null;
                            try
                            {
                                editorRef = metaVals.TryGetValue("Editor", out var edTv) ? edTv?.Get()?.TryCast<EditorReference>() : null;
                            }
                            catch { }

                            if (editorRef == null)
                            {
                                onDone("{\"error\":\"EditorReference not available for this entity\"}");
                                return;
                            }

                            session.EditorRef = editorRef;

                            // Refine CanonicalId once UID is known (session remains uncommitted until EmitEntityJson!)
                            if (uid > 0)
                                session.CanonicalId = $"{RefKeyHelper.CategoryKindString(cat)}:{MiniJson.Num(uid)}";

                            try
                            {
                                _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, editorRef, TypedValue.Create((uint)EditorMode.AllSections));
                            }
                            catch (Exception ex) { Plugin.WriteLog("RefreshIgeProperties warning: " + ex.Message); }

                            RunDelayed(300, () =>
                            {
                                if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                                try
                                {
                                    if (session.IsDisposed || Volatile.Read(ref _saveGeneration) != loadSaveGen)
                                    {
                                        onDone("{\"error\":\"Entity session expired during load\"}");
                                        return;
                                    }

                                    var secProps = new List<string>();
                                    string sf = (sectionFilter ?? "all").Trim().ToLowerInvariant();
                                    if (cat == EntityCategory.Person)
                                    {
                                        long pca = TvToLong(metaVals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                        long ppa = TvToLong(metaVals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                        long nca = TvToLong(metaVals.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                                        long npa = TvToLong(metaVals.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                                        bool isPlayer = IsPlayerAbilities(pca, ppa);
                                        bool loadStaffToo = GameToolsHelper.ShouldLoadStaffSections(isPlayer, nca, npa);
                                        if (sf == "attributes") secProps.Add("PlayerAttributeSections");
                                        else if (sf == "staff") secProps.Add("StaffDetailsSections");
                                        else if (sf == "contract") secProps.Add("ClubContractSections");
                                        else if (sf == "nation_contract") secProps.Add("NationContractSections");
                                        else if (sf == "details")
                                        {
                                            secProps.Add("Sections");
                                            if (isPlayer && loadStaffToo) secProps.Add("StaffDetailsSections");
                                            secProps.Add("NationContractSections");
                                        }
                                        else
                                        {
                                            if (isPlayer)
                                            {
                                                secProps.Add("PlayerAttributeSections");
                                                if (loadStaffToo) secProps.Add("StaffDetailsSections");
                                                secProps.Add("ClubContractSections");
                                                secProps.Add("NationContractSections");
                                                secProps.Add("Sections");
                                            }
                                            else
                                            {
                                                secProps.Add("StaffDetailsSections");
                                                secProps.Add("NationContractSections");
                                                secProps.Add("Sections");
                                            }
                                        }
                                    }
                                    else
                                    {
                                        secProps.Add("Sections");
                                    }

                                    bool multiGroup = secProps.Count > 1;

                                    // [v5.1.0] Keep editorRef.*Sections pinned in session.Scope so FM27's C++ EditorObject stays live!
                                    BindObjProps(editorRef, secProps, 600, true, (edVals, __) =>
                                    {
                                        if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                                        if (session.IsDisposed || Volatile.Read(ref _saveGeneration) != loadSaveGen)
                                        {
                                            onDone("{\"error\":\"Entity session expired during load\"}");
                                            return;
                                        }

                                        Volatile.Write(ref _activeEditorSessionId, session.SessionId);

                                        try
                                        {
                                            var allRecords = new ConcurrentBag<FieldRecord>();
                                            var allTables = new ConcurrentBag<TableRecord>();
                                            var workItems = new List<(string groupName, List<EditorFieldReference> topList)>();

                                            foreach (var sp in secProps)
                                            {
                                                var rawList = edVals.TryGetValue(sp, out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                                                if (rawList.Count > 0)
                                                    workItems.Add((sp, rawList));
                                            }

                                            if (workItems.Count == 0)
                                            {
                                                EmitEntityJson(ownerRef, cat, target, refKey, metaVals, session, loadSaveGen, multiGroup, allRecords, allTables, isAborted, onSessionCommitted, onDone);
                                                return;
                                            }

                                            int workRem = workItems.Count;
                                            Action finalizeAndEmit = () =>
                                            {
                                                if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }

                                                // Lightweight [NO CTX] InterestedClubs hydration for Person entities (0ms when empty!)
                                                if (cat == EntityCategory.Person && metaVals.TryGetValue("InterestedClubs", out var icTv))
                                                {
                                                    var icList = TryGetTypedList(icTv);
                                                    if (icList != null && icList.Count > 0)
                                                    {
                                                        int icCount = Math.Min(icList.Count, 12);
                                                        var icRefs = new List<InteropReference>(icCount);
                                                        for (int ci = 0; ci < icCount; ci++)
                                                        {
                                                            InteropReference cr = null;
                                                            try { cr = icList[ci]?.Get()?.TryCast<InteropReference>(); } catch { }
                                                            if (cr != null) icRefs.Add(cr);
                                                        }
                                                        if (icRefs.Count > 0)
                                                        {
                                                            var resolvedClubs = new List<(string refKey, long uid, string name)>(icRefs.Count);
                                                            var icLock = new object();
                                                            var icProps = new List<string> { "UniqueId", "Name" };
                                                            BoundedAsyncWindow.Run(
                                                                icRefs.Count,
                                                                6,
                                                                (idx, finishSlot) =>
                                                                {
                                                                    var cr = icRefs[idx];
                                                                    BindObjProps(cr, icProps, 250, false, (cv, _) =>
                                                                    {
                                                                        try
                                                                        {
                                                                            long cUid = TvToLong(cv.GetValueOrDefault("UniqueId")) ?? 0;
                                                                            string cName = TvToStr(cv.GetValueOrDefault("Name"));
                                                                            int cDbIdx = ExtractCategoryDbIndex(cr, EntityCategory.Club);
                                                                            if (!string.IsNullOrEmpty(cName))
                                                                            {
                                                                                string cRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, cUid, cDbIdx);
                                                                                CacheEntity(cRefKey, cr);
                                                                                if (cUid > 0) CacheEntity($"c_{MiniJson.Num(cUid)}", cr);
                                                                                lock (icLock) resolvedClubs.Add((cRefKey, cUid, cName));
                                                                            }
                                                                        }
                                                                        catch { }
                                                                        finishSlot();
                                                                    });
                                                                },
                                                                () =>
                                                                {
                                                                    if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                                                                    try
                                                                    {
                                                                        EmitEntityJson(ownerRef, cat, target, refKey, metaVals, session, loadSaveGen, multiGroup, allRecords, allTables, isAborted, onSessionCommitted, onDone, resolvedClubs);
                                                                    }
                                                                    catch (Exception ex)
                                                                    {
                                                                        Plugin.WriteLog("EmitEntityJson error: " + ex);
                                                                        onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                                                                    }
                                                                });
                                                            return;
                                                        }
                                                    }
                                                }

                                                try
                                                {
                                                    EmitEntityJson(ownerRef, cat, target, refKey, metaVals, session, loadSaveGen, multiGroup, allRecords, allTables, isAborted, onSessionCommitted, onDone, null);
                                                }
                                                catch (Exception ex)
                                                {
                                                    Plugin.WriteLog("EmitEntityJson error: " + ex);
                                                    onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                                                }
                                            };

                                            Action workDone = () =>
                                            {
                                                if (Interlocked.Decrement(ref workRem) == 0)
                                                {
                                                    if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }

                                                    // [v6.0.7] Detect Human Manager FM27-locked zero attributes in StaffDetailsSections
                                                    // (e.g., Negotiating, TacticalKnowledge, Physiotherapy, SportsScience have value=0 while MinValue=1..20).
                                                    string ownerPid = SafePersistentId(ownerRef);
                                                    string mgrPid = _cachedMgrRef != null ? SafePersistentId(_cachedMgrRef) : "";
                                                    bool isHumanManager = cat == EntityCategory.Person
                                                        && (string.Equals((target ?? "").Trim(), "manager", StringComparison.OrdinalIgnoreCase)
                                                            || (uid > 0 && _cachedManagerUid > 0 && uid == _cachedManagerUid)
                                                            || (!string.IsNullOrEmpty(ownerPid) && !string.IsNullOrEmpty(mgrPid)
                                                                && string.Equals(ownerPid, mgrPid, StringComparison.Ordinal)));

                                                    if (isHumanManager && !session.IsDisposed && Volatile.Read(ref _saveGeneration) == loadSaveGen)
                                                    {
                                                        var zeroStaffCandidates = new List<FieldRecord>();
                                                        foreach (var r in allRecords)
                                                        {
                                                            if (r != null
                                                                && !r.IsReadOnly
                                                                && r.FieldRef != null
                                                                && (string.Equals(r.SectionGroup, "StaffDetailsSections", StringComparison.Ordinal)
                                                                    || string.Equals(r.SectionGroup, "Sections", StringComparison.Ordinal))
                                                                && r.Kind == "number"
                                                                && WriteRefreshPathHelper.IsZeroNumericString(r.Value))
                                                            {
                                                                // Immediate 0ms lock for FM27's 4 known Human Manager locked-zero specialist fields
                                                                var hmSpec = RamFieldRegistry.Resolve(r.SectionGroup, r.PathLabel, r.Name, PersonRamClass.HumanNonPlayer);
                                                                if (hmSpec != null && RamFieldRegistry.IsHumanManagerLockedZeroSpec(hmSpec))
                                                                {
                                                                    r.IsReadOnly = true;
                                                                    Plugin.WriteLog($"HandleLoadEntity: marked Human Manager locked-zero field '{r.Name}' readOnly (group={r.SectionGroup}, val={r.Value})");
                                                                    continue;
                                                                }
                                                                zeroStaffCandidates.Add(r);
                                                            }
                                                        }

                                                        if (zeroStaffCandidates.Count > 0)
                                                        {
                                                            int probeRem = zeroStaffCandidates.Count;
                                                            var metaCheckProps = new List<string> { "MinValue", "MaxValue" };
                                                            for (int zi = 0; zi < zeroStaffCandidates.Count; zi++)
                                                            {
                                                                var cand = zeroStaffCandidates[zi];
                                                                BindObjProps(cand.FieldRef, metaCheckProps, 250, false, (mv, ___) =>
                                                                {
                                                                    try
                                                                    {
                                                                        string minStr = TvToStrOrDyn(mv.GetValueOrDefault("MinValue"));
                                                                        string maxStr = TvToStrOrDyn(mv.GetValueOrDefault("MaxValue"));
                                                                        if (WriteRefreshPathHelper.IsLockedZeroField(cand.Value, minStr, maxStr))
                                                                        {
                                                                            cand.IsReadOnly = true;
                                                                            Plugin.WriteLog($"HandleLoadEntity: marked Human Manager locked-zero field '{cand.Name}' readOnly (val={cand.Value}, min={minStr}, max={maxStr})");
                                                                        }
                                                                    }
                                                                    catch { }
                                                                    finally
                                                                    {
                                                                        if (Interlocked.Decrement(ref probeRem) == 0)
                                                                            finalizeAndEmit();
                                                                    }
                                                                });
                                                            }
                                                            return;
                                                        }
                                                    }

                                                    finalizeAndEmit();
                                                }
                                            };

                                            foreach (var work in workItems)
                                            {
                                                try
                                                {
                                                    WalkSectionsCollect(
                                                        work.topList,
                                                        editorRef,
                                                        ownerRef,
                                                        session,
                                                        work.groupName,
                                                        "",
                                                        0,
                                                        MaxEntitySectionDepth,
                                                        new HashSet<string>(StringComparer.Ordinal),
                                                        allRecords,
                                                        allTables,
                                                        isAborted,
                                                        workDone);
                                                }
                                                catch (Exception ex)
                                                {
                                                    Plugin.WriteLog($"WalkSectionsCollect dispatch error ({work.groupName}): {ex.Message}");
                                                    workDone();
                                                }
                                            }
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog("HandleLoadEntityInternal sections error: " + ex);
                                            onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                                        }
                                    }, session.Scope, SectionsSettleDebounceMs);
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleLoadEntityInternal delayed error: " + ex);
                                    onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleLoadEntityInternal meta error: " + ex);
                            onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    }, session.Scope);
                };

                if (keepTeam && IsTeamReference(rawOwnerRef))
                    continueWithOwner(rawOwnerRef);
                else
                    UnwrapTeamRefIfNeeded(rawOwnerRef, continueWithOwner);
            });
        }

        private void WalkSectionsCollect(
            List<EditorFieldReference> sections,
            EditorReference editorRef,
            InteropReference ownerRef,
            EntitySession session,
            string groupName,
            string pathPrefix,
            int depth,
            int maxDepth,
            HashSet<string> ancestorSectionIds,
            ConcurrentBag<FieldRecord> bag,
            ConcurrentBag<TableRecord> tablesBag,
            Func<bool> isAborted,
            Action onDone,
            SectionTreeHop[] parentHops = null,
            string hopListProp = null,
            bool inClubKits = false,
            bool kitReadOnly = false)
        {
            if (sections == null || sections.Count == 0 || session.IsDisposed || isAborted())
            {
                onDone();
                return;
            }

            string curHopProp = !string.IsNullOrEmpty(hopListProp) ? hopListProp : groupName;
            var sectionsToWalk = new List<(EditorFieldReference secRef, string spid, int rawIdx)>(sections.Count);
            for (int i = 0; i < sections.Count; i++)
            {
                var secRef = sections[i];
                if (secRef == null) continue;
                string spid = SafePersistentId(secRef);
                if (!string.IsNullOrEmpty(spid) && ancestorSectionIds.Contains(spid))
                    continue;
                sectionsToWalk.Add((secRef, spid, i));
            }

            if (sectionsToWalk.Count == 0)
            {
                onDone();
                return;
            }

            int rem = sectionsToWalk.Count;
            Action sectionDone = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0) onDone();
            };

            bool isKitRow = inClubKits && curHopProp == "Rows";
            var sectionProps = new List<string> { "Name", "Fields", "Sections", "SegmentedSections", "EditorSection", "Type", "DatabaseTableType", "IsReadOnly" };
            if (isKitRow) sectionProps.Add("RowName");
            for (int i = 0; i < sectionsToWalk.Count; i++)
            {
                var secRef = sectionsToWalk[i].secRef;
                string spid = sectionsToWalk[i].spid;
                int rawSecIdx = sectionsToWalk[i].rawIdx;
                int parentLen = parentHops != null ? parentHops.Length : 0;
                var curHops = new SectionTreeHop[parentLen + 1];
                if (parentLen > 0) Array.Copy(parentHops, curHops, parentLen);
                curHops[parentLen] = new SectionTreeHop { ListProp = curHopProp, Index = rawSecIdx };

                try
                {
                    // [v5.1.0] Pin section structural properties in session.Scope so FM27's C++ reactive tree
                    // does not reset child EditorFieldReference leaves before BindLeafField reads/writes them!
                    BindObjProps(secRef, sectionProps, 450, true, (vals, _) =>
                    {
                        bool sectionDelegated = false;
                        try
                        {
                            if (session.IsDisposed || isAborted()) return;

                            int? secEditorMode = TvToEditorMode(vals.GetValueOrDefault("EditorSection"));
                            var secTypeTv = vals.GetValueOrDefault("Type");
                            int? secFieldType = KitTableExclusionHelper.ParseFieldType(TvToLong(secTypeTv), TvToStr(secTypeTv));
                            bool isClubKit = inClubKits
                                || (session.Category == EntityCategory.Club && secEditorMode == KitTableExclusionHelper.EditorModeKitEditor);
                            if (!isClubKit && KitTableExclusionHelper.IsExcludedKitField(secFieldType, secEditorMode))
                                return;

                            string secName = isKitRow ? ReadKitRowName(vals) : TvToStr(vals.GetValueOrDefault("Name"));
                            bool sectionReadOnly = TvToBool(vals.GetValueOrDefault("IsReadOnly"));
                            bool kitIsReadOnly = isClubKit && (kitReadOnly || sectionReadOnly);
                            if (isClubKit) curHops[parentLen].KitNodeName = secName;
                            if (isKitRow)
                            {
                                string rowNumber = MiniJson.Num(rawSecIdx + 1);
                                secName = string.IsNullOrEmpty(secName) ? $"#{rowNumber}" : $"{secName} ({rowNumber})";
                            }
                            string curPath = string.IsNullOrEmpty(pathPrefix) ? secName : (string.IsNullOrEmpty(secName) ? pathPrefix : $"{pathPrefix} > {secName}");

                            if (secFieldType == KitTableExclusionHelper.FieldTypeList)
                            {
                                if (isClubKit && depth < maxDepth)
                                {
                                    WalkClubKitRows(secRef, editorRef, ownerRef, session, groupName, curPath, depth, maxDepth, ancestorSectionIds, bag, isAborted, sectionDone, curHops, kitIsReadOnly);
                                    sectionDelegated = true;
                                }
                                else if (!isClubKit && tablesBag != null && KitTableExclusionHelper.IsEditableTableField(secFieldType, secEditorMode, pathPrefix, secName))
                                {
                                    int secDbtt = TvToDbTableType(vals.GetValueOrDefault("DatabaseTableType"));
                                    sectionDelegated = true;
                                    CollectTableSummary(secRef, editorRef, ownerRef, session, groupName, curPath, secName, spid, secDbtt, sectionReadOnly, tablesBag, isAborted, sectionDone);
                                }
                                return;
                            }

                            var fields = vals.TryGetValue("Fields", out var ftv) ? ExtractRefList(ftv) : new List<EditorFieldReference>();
                            var subSecs = vals.TryGetValue("Sections", out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                            var segSecs = vals.TryGetValue("SegmentedSections", out var sgtv) ? ExtractRefList(sgtv) : new List<EditorFieldReference>();

                            int maxLeaves = Math.Min(fields.Count, MaxLeavesPerSection);
                            var leavesToBind = new List<(EditorFieldReference fRef, string pid, int rawLeafIdx)>(maxLeaves);
                            for (int j = 0; j < maxLeaves; j++)
                            {
                                var fRef = fields[j];
                                if (fRef == null) continue;
                                leavesToBind.Add((fRef, SafePersistentId(fRef), j));
                            }

                            bool doLeaves = leavesToBind.Count > 0;
                            bool doSubSecs = subSecs.Count > 0 && depth < maxDepth;
                            bool doSegSecs = segSecs.Count > 0 && depth < maxDepth;
                            int branches = (doLeaves ? 1 : 0) + (doSubSecs ? 1 : 0) + (doSegSecs ? 1 : 0);

                            if (branches == 0) return;

                            sectionDelegated = true;
                            Action branchDone = () =>
                            {
                                if (Interlocked.Decrement(ref branches) == 0)
                                    sectionDone();
                            };

                            if (doLeaves)
                            {
                                int lRem = leavesToBind.Count;
                                Action leafDone = () =>
                                {
                                    if (Interlocked.Decrement(ref lRem) == 0) branchDone();
                                };

                                for (int j = 0; j < leavesToBind.Count; j++)
                                {
                                    var fRef = leavesToBind[j].fRef;
                                    string fPid = leavesToBind[j].pid;
                                    int rawLeafIdx = leavesToBind[j].rawLeafIdx;
                                    try
                                    {
                                        BindLeafField(fRef, editorRef, ownerRef, session, groupName, curPath, fPid, secEditorMode, bag, tablesBag, isAborted, leafDone, null, curHops, rawLeafIdx, isClubKit, kitIsReadOnly);
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog("WalkSectionsCollect leaf dispatch error: " + ex.Message);
                                        leafDone();
                                    }
                                }
                            }

                            if (doSubSecs)
                            {
                                var childAncestors = new HashSet<string>(ancestorSectionIds, StringComparer.Ordinal);
                                if (!string.IsNullOrEmpty(spid)) childAncestors.Add(spid);
                                try
                                {
                                    WalkSectionsCollect(subSecs, editorRef, ownerRef, session, groupName, curPath, depth + 1, maxDepth, childAncestors, bag, tablesBag, isAborted, branchDone, curHops, "Sections", isClubKit, kitIsReadOnly);
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("WalkSectionsCollect subSecs dispatch error: " + ex.Message);
                                    branchDone();
                                }
                            }

                            if (doSegSecs)
                            {
                                var childAncestors = new HashSet<string>(ancestorSectionIds, StringComparer.Ordinal);
                                if (!string.IsNullOrEmpty(spid)) childAncestors.Add(spid);
                                try
                                {
                                    WalkSectionsCollect(segSecs, editorRef, ownerRef, session, groupName, curPath, depth + 1, maxDepth, childAncestors, bag, tablesBag, isAborted, branchDone, curHops, "SegmentedSections", isClubKit, kitIsReadOnly);
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("WalkSectionsCollect segSecs dispatch error: " + ex.Message);
                                    branchDone();
                                }
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("WalkSectionsCollect section error: " + ex.Message);
                        }
                        finally
                        {
                            if (!sectionDelegated) sectionDone();
                        }
                    }, session.Scope);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("WalkSectionsCollect section dispatch error: " + ex.Message);
                    sectionDone();
                }
            }
        }

        private void ClassifyLeafTypedValue(FieldRecord rec, TypedValue pv, bool isDynamicRef, TypedValue innerDisplayTv)
        {
            rec.IsDynamicRef = isDynamicRef;

            if (pv == null || pv.IsNull)
            {
                rec.Kind = isDynamicRef ? "ref" : "null";
                rec.Value = "";
                rec.DisplayValue = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                return;
            }

            NumericTypedValue ntv = null;
            try { ntv = pv.TryCast<NumericTypedValue>(); } catch { }

            if (ntv != null)
            {
                rec.Kind = isDynamicRef ? "cash" : "number";
                rec.NumericTypeName = pv.DataType != null ? (pv.DataType.Name ?? "") : "";
                try { rec.NumericKindName = ntv.Value.Kind.ToString(); } catch { rec.NumericKindName = ""; }
                rec.Value = TvToStr(pv);
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : rec.Value;
                return;
            }

            string dtName = "";
            try { dtName = pv.DataType != null ? (pv.DataType.Name ?? "") : ""; } catch { }

            if (dtName == "Boolean")
            {
                rec.Kind = "boolean";
                rec.Value = FormatFieldValue("boolean", pv, "false");
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : rec.Value;
                return;
            }

            if (dtName == "String")
            {
                rec.Kind = "string";
                rec.Value = TvToStr(pv);
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : rec.Value;
                return;
            }

            if (dtName == "GameDate" && TryReadGameDate(pv, out string gdIso))
            {
                rec.Kind = "date";
                rec.DateTypeName = "GameDate";
                rec.Value = gdIso;
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : gdIso;
                return;
            }

            if (dtName == "DateTime" && TryReadGameDate(pv, out string dtIso))
            {
                rec.Kind = "date";
                bool isSiCoreDateTime = false;
                try { isSiCoreDateTime = pv.Get()?.TryCast<SI.Core.DateTime>() != null; } catch { }
                rec.DateTypeName = isSiCoreDateTime ? "SI.Core.DateTime" : "GameDate";
                if (isSiCoreDateTime) rec.IsReadOnly = true;
                rec.Value = dtIso;
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : dtIso;
                return;
            }

            if (dtName == "Color32" && TryReadColor32(pv, out string hex))
            {
                rec.Kind = "color";
                rec.Value = hex;
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : hex;
                return;
            }

            rec.Kind = "ref";
            rec.Value = TvToStr(pv);
            string refDv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
            rec.DisplayValue = !string.IsNullOrEmpty(refDv) ? refDv : rec.Value;
        }

        private static string ReadKitRowName(Dictionary<string, TypedValue> row)
        {
            string name = TvToStr(row.GetValueOrDefault("RowName"));
            return string.IsNullOrEmpty(name) ? TvToStr(row.GetValueOrDefault("Name")) : name;
        }

        private void WalkClubKitRows(
            EditorFieldReference listRef,
            EditorReference editorRef,
            InteropReference ownerRef,
            EntitySession session,
            string groupName,
            string path,
            int depth,
            int maxDepth,
            HashSet<string> ancestors,
            ConcurrentBag<FieldRecord> bag,
            Func<bool> isAborted,
            Action onDone,
            SectionTreeHop[] listHops,
            bool readOnly)
        {
            BindObjProps(listRef, new List<string> { "Rows" }, 450, true, (result, _) =>
            {
                try
                {
                    var rows = ExtractRefList(result.GetValueOrDefault("Rows"));
                    var rowAncestors = new HashSet<string>(ancestors, StringComparer.Ordinal);
                    string listPid = SafePersistentId(listRef);
                    if (!string.IsNullOrEmpty(listPid)) rowAncestors.Add(listPid);
                    WalkSectionsCollect(rows, editorRef, ownerRef, session, groupName, path, depth + 1, maxDepth, rowAncestors, bag, null, isAborted, onDone, listHops, "Rows", true, readOnly);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"WalkClubKitRows error ({path}): {ex.Message}");
                    onDone();
                }
            }, session.Scope, SectionsSettleDebounceMs);
        }

        // [H-4 + C-1 + H-2 + v4.0.1 Lazy DisplayString & TargetScope] Minimal-pinning leaf binder
        private void BindLeafField(
            EditorFieldReference fRef,
            EditorReference editorRef,
            InteropReference ownerRef,
            EntitySession session,
            string groupName,
            string curPath,
            string fPid,
            int? parentEditorSection,
            ConcurrentBag<FieldRecord> bag,
            ConcurrentBag<TableRecord> tablesBag,
            Func<bool> isAborted,
            Action onDone,
            BindingScope targetScope = null,
            SectionTreeHop[] treeHops = null,
            int leafIndex = -1,
            bool inClubKits = false,
            bool kitReadOnly = false)
        {
            BindingScope effectiveScope = targetScope ?? session?.Scope;
            if (fRef == null || session == null || session.IsDisposed || effectiveScope == null || effectiveScope.IsDisposed || isAborted() || !EnsureSubsystems(out _))
            {
                onDone();
                return;
            }

            string rootName = $"fm27s_{Interlocked.Increment(ref _tempCounter)}";
            Bindings.Key rootKey;
            try
            {
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(fRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindLeafField.Set('{rootName}') error: {ex.Message}");
                onDone();
                return;
            }

            // [HIGH-1] Phase 1 strictly binds the 5 core props — DisplayString is bound lazily in Phase 2 ONLY for dbrecord fields!
            const int Phase1PropCount = 5;
            var sync = new object();
            var vals = new Dictionary<string, TypedValue>(Phase1PropCount);
            var settled = new HashSet<string>(StringComparer.Ordinal);
            var delivered = new HashSet<string>(StringComparer.Ordinal);
            int propCbCount = 0;
            int phase1Finished = 0;
            int failedCount = 0;
            bool setupDone = false;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;
            Action doneCb = onDone;

            Bindings.Key nameKey = default, roKey = default, propKey = default, typeKey = default, dbttKey = default;
            bool hasNameKey = false, hasRoKey = false, hasPropKey = false, hasTypeKey = false, hasDbttKey = false;
            Bindings.ValueChangedCallback nameCb = null, roCb = null, propCb = null, typeCb = null, dbttCb = null;
            FieldRecord liveRec = null;

            Action cleanupRootAndProp = () =>
            {
                if (hasPropKey && propCb != null)
                {
                    try { var pk = propKey; _bindings.Unbind(ref pk, propCb); } catch { }
                    hasPropKey = false;
                }
                try { var rk = rootKey; _bindings.Remove(ref rk); } catch { }
            };

            Action completeLeaf = () =>
            {
                var cb = Interlocked.Exchange(ref doneCb, null);
                cb?.Invoke();
            };

            Action finishPhase1 = () =>
            {
                if (Interlocked.Exchange(ref phase1Finished, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSettle = Interlocked.Exchange(ref settleTimer, null);
                if (prevSettle != null) prevSettle.Cancelled = true;

                TypedValue nameTv, roTv, pv, typeTv, dbttTv;
                lock (sync)
                {
                    if (!settled.Contains("Name") && hasNameKey)
                    {
                        try { var k = nameKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["Name"] = v; } catch { }
                    }
                    if (!settled.Contains("IsReadOnly") && hasRoKey)
                    {
                        try { var k = roKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["IsReadOnly"] = v; } catch { }
                    }
                    if (!settled.Contains("PropertyValue") && hasPropKey)
                    {
                        try { var k = propKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["PropertyValue"] = v; } catch { }
                    }
                    if (!settled.Contains("Type") && hasTypeKey)
                    {
                        try { var k = typeKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["Type"] = v; } catch { }
                    }
                    if (!settled.Contains("DatabaseTableType") && hasDbttKey)
                    {
                        try { var k = dbttKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["DatabaseTableType"] = v; } catch { }
                    }

                    vals.TryGetValue("Name", out nameTv);
                    vals.TryGetValue("IsReadOnly", out roTv);
                    vals.TryGetValue("PropertyValue", out pv);
                    vals.TryGetValue("Type", out typeTv);
                    vals.TryGetValue("DatabaseTableType", out dbttTv);
                    vals.Clear();
                    settled.Clear();
                    delivered.Clear();
                }

                // [H-4] ALWAYS unbind metadata props immediately — ONLY PropertyValue stays pinned if writable!
                if (hasNameKey && nameCb != null) { try { var k = nameKey; _bindings.Unbind(ref k, nameCb); } catch { } hasNameKey = false; nameCb = null; }
                if (hasRoKey && roCb != null) { try { var k = roKey; _bindings.Unbind(ref k, roCb); } catch { } hasRoKey = false; roCb = null; }
                if (hasTypeKey && typeCb != null) { try { var k = typeKey; _bindings.Unbind(ref k, typeCb); } catch { } hasTypeKey = false; typeCb = null; }
                if (hasDbttKey && dbttCb != null) { try { var k = dbttKey; _bindings.Unbind(ref k, dbttCb); } catch { } hasDbttKey = false; dbttCb = null; }

                if (session.IsDisposed || effectiveScope.IsDisposed || isAborted())
                {
                    cleanupRootAndProp();
                    completeLeaf();
                    return;
                }

                string fName = TvToStr(nameTv);
                bool isRo = TvToBool(roTv) || kitReadOnly;
                int? fieldType = KitTableExclusionHelper.ParseFieldType(TvToLong(typeTv), TvToStr(typeTv));
                int dbTableType = TvToDbTableType(dbttTv);

                if (inClubKits && fieldType == KitTableExclusionHelper.FieldTypeList)
                {
                    cleanupRootAndProp();
                    if (treeHops == null || treeHops.Length >= MaxEntitySectionDepth)
                    {
                        completeLeaf();
                        return;
                    }
                    var listHops = new SectionTreeHop[treeHops.Length + 1];
                    Array.Copy(treeHops, listHops, treeHops.Length);
                    listHops[treeHops.Length] = new SectionTreeHop { ListProp = "Fields", Index = leafIndex, KitNodeName = fName };
                    string listPath = string.IsNullOrEmpty(fName) ? curPath : $"{curPath} > {fName}";
                    WalkClubKitRows(fRef, editorRef, ownerRef, session, groupName, listPath, treeHops.Length, MaxEntitySectionDepth, new HashSet<string>(StringComparer.Ordinal), bag, isAborted, completeLeaf, listHops, isRo);
                    return;
                }

                if (inClubKits ? !KitTableExclusionHelper.IsIncludedClubKitFieldType(fieldType)
                    : KitTableExclusionHelper.IsExcludedKitField(fieldType, parentEditorSection))
                {
                    cleanupRootAndProp();
                    completeLeaf();
                    return;
                }

                // Dynamic IGE Table discovery (Type == 2 `list`, excluding Kit tables!)
                if (fieldType == KitTableExclusionHelper.FieldTypeList)
                {
                    cleanupRootAndProp();
                    if (tablesBag != null && KitTableExclusionHelper.IsEditableTableField(fieldType, parentEditorSection, curPath, fName))
                    {
                        CollectTableSummary(fRef, editorRef, ownerRef, session, groupName, curPath, fName, fPid, dbTableType, isRo, tablesBag, isAborted, completeLeaf);
                        return;
                    }
                    completeLeaf();
                    return;
                }

                long seq = Interlocked.Increment(ref _fieldCounter);
                string fid = $"s{MiniJson.Num(session.SessionId)}_f{MiniJson.Num(seq)}";

                var rec = new FieldRecord
                {
                    Id = fid,
                    Sequence = seq,
                    SectionGroup = groupName,
                    PathLabel = curPath,
                    Name = fName,
                    FieldPersistentId = fPid,
                    TreeHops = treeHops,
                    LeafIndex = leafIndex,
                    IsTableCell = targetScope != null,
                    IsKitColor = inClubKits && fieldType == KitTableExclusionHelper.FieldTypeColor,
                    IsKitField = inClubKits,
                    FieldType = fieldType ?? -1,
                    DbTableType = dbTableType,
                    IsReadOnly = isRo,
                    FieldRef = fRef,
                    EditorRef = editorRef,
                    OwnerRef = ownerRef,
                    OwnerSession = session,
                    OwnerScope = effectiveScope,
                    PropKey = propKey,
                    HasPropKey = hasPropKey
                };

                bool isDbRecordField = KitTableExclusionHelper.IsDbRecordLeafField(fieldType, dbTableType, parentEditorSection);
                bool isExplicitDbRecordType = !KitTableExclusionHelper.IsExcludedKitField(fieldType, parentEditorSection)
                    && (fieldType == KitTableExclusionHelper.FieldTypeDbRecord
                        || fieldType == KitTableExclusionHelper.FieldTypeDbRecordList
                        || fieldType == KitTableExclusionHelper.FieldTypeDbTable);

                // [HIGH-1] Lazily resolve DisplayString ONLY when field is actually a DB record leaf
                Action<string, bool> finalizeDbRecord = (fallbackDisp, markAsDbRecord) =>
                {
                    if (markAsDbRecord)
                    {
                        rec.Kind = "dbrecord";
                        rec.DbTableType = dbTableType;
                    }
                    rec.HasPropKey = false;
                    rec.HasRootKey = false;
                    rec.HasInnerValueKey = false;
                    rec.HasInnerDisplayKey = false;

                    if (session.IsDisposed || effectiveScope.IsDisposed || isAborted())
                    {
                        completeLeaf();
                        return;
                    }

                    BindObjProps(fRef, new List<string> { "DisplayString" }, 250, false, (dv, _) =>
                    {
                        try
                        {
                            if (session.IsDisposed || effectiveScope.IsDisposed || isAborted())
                                return;
                            string lazyDisp = TvToStr(dv.GetValueOrDefault("DisplayString"));
                            string effDisp = !string.IsNullOrEmpty(lazyDisp) ? lazyDisp : fallbackDisp;
                            rec.DisplayValue = !string.IsNullOrEmpty(effDisp) ? effDisp : "None";
                            rec.Value = string.Equals(rec.DisplayValue, "None", StringComparison.OrdinalIgnoreCase) ? "" : rec.DisplayValue;
                            bag.Add(rec);
                        }
                        catch { }
                        finally
                        {
                            completeLeaf();
                        }
                    });
                };

                bool isDynRef = false;
                DynamicReference dynRef = null;
                if (pv != null && !pv.IsNull)
                {
                    string pvTypeName = "";
                    try { pvTypeName = pv.DataType != null ? (pv.DataType.Name ?? "") : ""; } catch { }
                    if (pvTypeName == "DynamicReference")
                    {
                        isDynRef = true;
                        try { dynRef = pv.Get()?.TryCast<DynamicReference>(); } catch { }
                    }
                }

                if (!isDynRef)
                {
                    ClassifyLeafTypedValue(rec, pv, false, null);
                    if (rec.IsKitColor && (rec.Kind != "color" || string.IsNullOrEmpty(rec.Name)))
                    {
                        cleanupRootAndProp();
                        completeLeaf();
                        return;
                    }
                    if (rec.IsKitField && !rec.IsKitColor)
                    {
                        if (rec.FieldType == KitTableExclusionHelper.FieldTypeKitStyle)
                        {
                            string pvDt = pv?.DataType?.Name ?? "null";
                            Plugin.WriteLog($"KitStyle leaf ({rec.PathLabel} | {rec.Name}): kind={rec.Kind}, pvType={pvDt}, val='{rec.Value}', disp='{rec.DisplayValue}', ro={rec.IsReadOnly}");
                        }
                        if (string.IsNullOrEmpty(rec.Name) || rec.Kind == "null" || rec.Kind == "ref")
                        {
                            cleanupRootAndProp();
                            completeLeaf();
                            return;
                        }
                    }

                    if ((isDbRecordField || isExplicitDbRecordType) && (rec.Kind == "null" || rec.Kind == "ref"
                        || fieldType == KitTableExclusionHelper.FieldTypeDbRecord
                        || fieldType == KitTableExclusionHelper.FieldTypeRecord
                        || fieldType == KitTableExclusionHelper.FieldTypeDbRecordList
                        || fieldType == KitTableExclusionHelper.FieldTypeDbTable))
                    {
                        // DB record writes use EventFmxSetDatabaseRecordSearch on rec.FieldRef, so no pinned PropKey needed
                        cleanupRootAndProp();
                        finalizeDbRecord(rec.DisplayValue, isDbRecordField);
                        return;
                    }

                    bool shouldPin = !rec.IsReadOnly
                        && rec.Kind != "null"
                        && rec.Kind != "ref"
                        && rec.Kind != "dbrecord"
                        && rec.HasPropKey
                        && !session.IsDisposed
                        && !effectiveScope.IsDisposed
                        && !isAborted();

                    if (shouldPin)
                    {
                        if (effectiveScope.AddRoot(rootKey) && effectiveScope.AddHandle(propKey, propCb))
                        {
                            rec.RootKey = rootKey;
                            rec.HasRootKey = true;
                            if (rec.Kind == "color") TryBindColorRgbKeys(rec);
                            Volatile.Write(ref liveRec, rec);
                        }
                        else
                        {
                            cleanupRootAndProp();
                            rec.HasPropKey = false;
                            rec.HasRootKey = false;
                        }
                    }
                    else
                    {
                        cleanupRootAndProp();
                        rec.HasPropKey = false;
                        rec.HasRootKey = false;
                    }

                    if (!session.IsDisposed && !effectiveScope.IsDisposed && !isAborted())
                        bag.Add(rec);
                    completeLeaf();
                    return;
                }

                // If DynamicReference is actually a DB-Record leaf field (DatabaseTableType != 74 or Type 27/30/31), handle cleanly!
                if ((isDbRecordField || isExplicitDbRecordType) && (fieldType == KitTableExclusionHelper.FieldTypeDbRecord
                    || fieldType == KitTableExclusionHelper.FieldTypeRecord
                    || fieldType == KitTableExclusionHelper.FieldTypeDbRecordList
                    || fieldType == KitTableExclusionHelper.FieldTypeDbTable))
                {
                    cleanupRootAndProp();
                    finalizeDbRecord(TvToStrOrDyn(pv), isDbRecordField);
                    return;
                }

                // [C-1 + MEDIUM-8] DynamicReference: only bind child PropertyValue / DisplayValue keys that actually exist!
                uint pvId = GetCachedPropertyId("PropertyValue");
                uint dvId = GetCachedPropertyId("DisplayValue");
                bool hasPvKey = false;
                bool hasDvKey = false;
                TypedValue directPv = null;
                TypedValue directDv = null;
                if (dynRef != null)
                {
                    try
                    {
                        hasPvKey = pvId != 0 && dynRef.ContainsKey(pvId);
                        hasDvKey = dvId != 0 && dynRef.ContainsKey(dvId);
                        if (hasPvKey) dynRef.TryGetValue(pvId, out directPv);
                        if (hasDvKey) dynRef.TryGetValue(dvId, out directDv);
                    }
                    catch { }
                }

                if (!hasPropKey || (!hasPvKey && !hasDvKey))
                {
                    ClassifyLeafTypedValue(rec, directPv, true, directDv);
                    cleanupRootAndProp();
                    if (rec.IsKitField)
                    {
                        if (rec.FieldType == KitTableExclusionHelper.FieldTypeKitStyle)
                        {
                            Plugin.WriteLog($"KitStyle dyn-fallback ({rec.PathLabel} | {rec.Name}): kind={rec.Kind}, val='{rec.Value}', disp='{rec.DisplayValue}', hasPv={hasPvKey}, hasDv={hasDvKey}");
                        }
                        completeLeaf();
                        return;
                    }
                    if ((isDbRecordField || isExplicitDbRecordType) && (rec.Kind == "ref" || rec.Kind == "null"))
                    {
                        finalizeDbRecord(rec.DisplayValue, isDbRecordField);
                        return;
                    }
                    rec.HasPropKey = false;
                    rec.HasRootKey = false;
                    if (!session.IsDisposed && !effectiveScope.IsDisposed && !isAborted()) bag.Add(rec);
                    completeLeaf();
                    return;
                }

                int childPhaseDone = 0;
                var childSync = new object();
                TypedValue childPvVal = directPv;
                TypedValue childDvVal = directDv;
                // [v5.1.0] Never treat placeholder directPv/directDv (0/-1/1/1946-05-14/""/null) as settled!
                bool childPvSettled = !hasPvKey || (IsSettledValue(directPv) && !IsLikelyLeafPlaceholder(directPv));
                bool childDvSettled = !hasDvKey || (IsSettledValue(directDv) && !IsLikelyLeafPlaceholder(directDv));
                bool childPvDelivered = !hasPvKey;
                bool childDvDelivered = !hasDvKey;
                int childPvCbCount = 0;
                int childDvCbCount = 0;
                DelayedTask childMaxTimer = null;
                DelayedTask childSettleTimer = null;

                Bindings.Key innerPvKey = default, innerDvKey = default;
                bool hasInnerPvKey = false, hasInnerDvKey = false;
                Bindings.ValueChangedCallback innerPvCb = null, innerDvCb = null;

                Action unbindAll = () =>
                {
                    if (hasInnerDvKey && innerDvCb != null)
                    {
                        try { var k = innerDvKey; _bindings.Unbind(ref k, innerDvCb); } catch { }
                        hasInnerDvKey = false;
                    }
                    if (hasInnerPvKey && innerPvCb != null)
                    {
                        try { var k = innerPvKey; _bindings.Unbind(ref k, innerPvCb); } catch { }
                        hasInnerPvKey = false;
                    }
                    cleanupRootAndProp();
                };

                Action finishChildPhase = () =>
                {
                    if (Interlocked.Exchange(ref childPhaseDone, 1) != 0) return;
                    if (childMaxTimer != null) childMaxTimer.Cancelled = true;
                    var prevCs = Interlocked.Exchange(ref childSettleTimer, null);
                    if (prevCs != null) prevCs.Cancelled = true;

                    TypedValue finalPv, finalDv;
                    lock (childSync)
                    {
                        if (!childPvSettled && hasInnerPvKey)
                        {
                            try { var k = innerPvKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) childPvVal = v; } catch { }
                        }
                        if (!childDvSettled && hasInnerDvKey)
                        {
                            try { var k = innerDvKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) childDvVal = v; } catch { }
                        }
                        finalPv = childPvVal;
                        finalDv = childDvVal;
                        childPvVal = null;
                        childDvVal = null;
                    }

                    if (session.IsDisposed || effectiveScope.IsDisposed || isAborted())
                    {
                        unbindAll();
                        completeLeaf();
                        return;
                    }

                    ClassifyLeafTypedValue(rec, finalPv, true, finalDv);
                    if (rec.IsKitColor && (rec.Kind != "color" || string.IsNullOrEmpty(rec.Name)))
                    {
                        unbindAll();
                        completeLeaf();
                        return;
                    }
                    if (rec.IsKitField && !rec.IsKitColor)
                    {
                        if (rec.FieldType == KitTableExclusionHelper.FieldTypeKitStyle)
                        {
                            Plugin.WriteLog($"KitStyle dyn ({rec.PathLabel} | {rec.Name}): kind={rec.Kind}, val='{rec.Value}', disp='{rec.DisplayValue}', ro={rec.IsReadOnly}");
                        }
                        if (string.IsNullOrEmpty(rec.Name) || rec.Kind == "null" || rec.Kind == "ref")
                        {
                            unbindAll();
                            completeLeaf();
                            return;
                        }
                    }
                    if ((isDbRecordField || isExplicitDbRecordType) && (rec.Kind == "ref" || rec.Kind == "null"))
                    {
                        unbindAll();
                        finalizeDbRecord(rec.DisplayValue, isDbRecordField);
                        return;
                    }
                    rec.InnerValueKey = innerPvKey;
                    rec.HasInnerValueKey = hasInnerPvKey;
                    rec.InnerDisplayKey = innerDvKey;
                    rec.HasInnerDisplayKey = hasInnerDvKey;

                    bool shouldPin = !rec.IsReadOnly
                        && rec.Kind != "null"
                        && rec.Kind != "ref"
                        && rec.Kind != "dbrecord"
                        && rec.HasPropKey
                        && !session.IsDisposed
                        && !effectiveScope.IsDisposed
                        && !isAborted();

                    if (shouldPin)
                    {
                        bool registered = effectiveScope.AddRoot(rootKey)
                            && effectiveScope.AddHandle(propKey, propCb)
                            && (!hasInnerPvKey || effectiveScope.AddHandle(innerPvKey, innerPvCb))
                            && (!hasInnerDvKey || effectiveScope.AddHandle(innerDvKey, innerDvCb));
                        if (registered)
                        {
                            rec.RootKey = rootKey;
                            rec.HasRootKey = true;
                            if (rec.Kind == "color") TryBindColorRgbKeys(rec);
                            Volatile.Write(ref liveRec, rec);
                        }
                        else
                        {
                            unbindAll();
                            rec.HasPropKey = false;
                            rec.HasRootKey = false;
                            rec.HasInnerValueKey = false;
                            rec.HasInnerDisplayKey = false;
                        }
                    }
                    else
                    {
                        unbindAll();
                        rec.HasPropKey = false;
                        rec.HasRootKey = false;
                        rec.HasInnerValueKey = false;
                        rec.HasInnerDisplayKey = false;
                    }

                    if (!session.IsDisposed && !effectiveScope.IsDisposed && !isAborted())
                        bag.Add(rec);
                    completeLeaf();
                };

                Action<int> scheduleChildSettle = debounceMs =>
                {
                    if (Volatile.Read(ref childPhaseDone) != 0) return;
                    var next = RunDelayed(debounceMs, finishChildPhase);
                    var prev = Interlocked.Exchange(ref childSettleTimer, next);
                    if (prev != null) prev.Cancelled = true;
                    if (Volatile.Read(ref childPhaseDone) != 0) next.Cancelled = true;
                };

                if (hasPvKey)
                {
                    innerPvCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref childPhaseDone) != 0)
                        {
                            // [HIGH-7] Never trigger NotifyChanged() from child echo; only propCb signals real C++ roundtrip!
                            return;
                        }
                        bool baseSettled = IsSettledValue(v);
                        bool likelyPlaceholder = IsLikelyLeafPlaceholder(v);
                        bool readyStrict, readyDeliv;
                        lock (childSync)
                        {
                            if (Volatile.Read(ref childPhaseDone) != 0) return;
                            childPvDelivered = true;
                            childPvCbCount++;
                            if (v != null && !v.IsNull)
                            {
                                childPvVal = v;
                                childPvSettled = LeafSettleHelper.ShouldMarkSettledOnCallback(baseSettled, likelyPlaceholder, childPvCbCount);
                            }
                            else
                            {
                                childPvSettled = false;
                            }
                            readyStrict = childPvSettled && childDvSettled;
                            readyDeliv = (childPvSettled || childPvDelivered) && (childDvSettled || childDvDelivered);
                        }
                        if (readyStrict) scheduleChildSettle(SettleDebounceMs);
                        else if (readyDeliv) scheduleChildSettle(LeafSettleHelper.LeafPlaceholderSettleMs);
                    });

                    try
                    {
                        var relPv = Il2CppSystem.MemoryExtensions.AsSpan("PropertyValue");
                        innerPvKey = _bindings.Bind(ref propKey, ref relPv, _ownerToken, innerPvCb);
                        hasInnerPvKey = true;
                        var immPv = _bindings.Get(ref innerPvKey);
                        if (immPv != null && !immPv.IsNull)
                        {
                            // [v5.1.0] Do NOT treat synchronous immPv placeholder (-1/0/1/1946-05-14/""/null) as childPvSettled!
                            bool immReal = IsSettledValue(immPv) && !IsLikelyLeafPlaceholder(immPv);
                            lock (childSync)
                            {
                                if (childPvCbCount == 0) childPvVal = immPv;
                                if (immReal) childPvSettled = true;
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"BindLeafField child PropertyValue error: {ex.Message}");
                        lock (childSync) { childPvDelivered = true; childPvSettled = true; }
                    }
                }

                if (hasDvKey)
                {
                    innerDvCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref childPhaseDone) != 0)
                        {
                            // [HIGH-7] Never trigger NotifyChanged() from child echo; only propCb signals real C++ roundtrip!
                            return;
                        }
                        bool baseSettled = IsSettledValue(v);
                        bool likelyPlaceholder = IsLikelyLeafPlaceholder(v);
                        bool readyStrict, readyDeliv;
                        lock (childSync)
                        {
                            if (Volatile.Read(ref childPhaseDone) != 0) return;
                            childDvDelivered = true;
                            childDvCbCount++;
                            if (v != null && !v.IsNull)
                            {
                                childDvVal = v;
                                childDvSettled = LeafSettleHelper.ShouldMarkSettledOnCallback(baseSettled, likelyPlaceholder, childDvCbCount);
                            }
                            else
                            {
                                childDvSettled = false;
                            }
                            readyStrict = childPvSettled && childDvSettled;
                            readyDeliv = (childPvSettled || childPvDelivered) && (childDvSettled || childDvDelivered);
                        }
                        if (readyStrict) scheduleChildSettle(SettleDebounceMs);
                        else if (readyDeliv) scheduleChildSettle(LeafSettleHelper.LeafPlaceholderSettleMs);
                    });

                    try
                    {
                        var relDv = Il2CppSystem.MemoryExtensions.AsSpan("DisplayValue");
                        innerDvKey = _bindings.Bind(ref propKey, ref relDv, _ownerToken, innerDvCb);
                        hasInnerDvKey = true;
                        var immDv = _bindings.Get(ref innerDvKey);
                        if (immDv != null && !immDv.IsNull)
                        {
                            bool immReal = IsSettledValue(immDv) && !IsLikelyLeafPlaceholder(immDv);
                            lock (childSync)
                            {
                                if (childDvCbCount == 0) childDvVal = immDv;
                                if (immReal) childDvSettled = true;
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"BindLeafField child DisplayValue error: {ex.Message}");
                        lock (childSync) { childDvDelivered = true; childDvSettled = true; }
                    }
                }

                bool childReadyStrict, childReadyDeliv;
                lock (childSync)
                {
                    childReadyStrict = childPvSettled && childDvSettled;
                    childReadyDeliv = (childPvSettled || childPvDelivered) && (childDvSettled || childDvDelivered);
                }
                if (!hasInnerPvKey && !hasInnerDvKey)
                {
                    scheduleChildSettle(0);
                }
                else if (childReadyStrict)
                {
                    scheduleChildSettle(SettleDebounceMs);
                }
                else if (childReadyDeliv)
                {
                    scheduleChildSettle(LeafSettleHelper.LeafPlaceholderSettleMs);
                }

                childMaxTimer = RunDelayed(350, finishChildPhase);
                if (Volatile.Read(ref childPhaseDone) != 0) childMaxTimer.Cancelled = true;
            };

            Action<int> schedulePhase1Settle = debounceMs =>
            {
                if (Volatile.Read(ref phase1Finished) != 0) return;
                var next = RunDelayed(debounceMs, finishPhase1);
                var prev = Interlocked.Exchange(ref settleTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref phase1Finished) != 0) next.Cancelled = true;
            };

            Action<string, TypedValue> onPhase1Prop = (p, v) =>
            {
                if (Volatile.Read(ref phase1Finished) != 0) return;
                bool isPropVal = string.Equals(p, "PropertyValue", StringComparison.Ordinal);
                bool baseSettled = IsSettledValue(v);
                bool likelyPlaceholder = isPropVal && IsLikelyLeafPlaceholder(v);
                bool allStrict = false;
                bool allDeliv = false;
                lock (sync)
                {
                    if (Volatile.Read(ref phase1Finished) != 0) return;
                    delivered.Add(p);
                    if (isPropVal) propCbCount++;
                    if (v != null && !v.IsNull)
                    {
                        vals[p] = v;
                        bool shouldSettle = isPropVal
                            ? LeafSettleHelper.ShouldMarkSettledOnCallback(baseSettled, likelyPlaceholder, propCbCount)
                            : baseSettled;
                        if (shouldSettle) settled.Add(p);
                        else settled.Remove(p);
                    }
                    else
                    {
                        settled.Remove(p);
                    }
                    if (setupDone)
                    {
                        allStrict = settled.Count + failedCount >= Phase1PropCount;
                        if (!allStrict)
                        {
                            int rc = settled.Count;
                            foreach (var dp in delivered)
                            {
                                if (!settled.Contains(dp)) rc++;
                            }
                            allDeliv = rc + failedCount >= Phase1PropCount;
                        }
                    }
                }
                if (allStrict) schedulePhase1Settle(SettleDebounceMs);
                else if (allDeliv) schedulePhase1Settle(LeafSettleHelper.LeafPlaceholderSettleMs);
            };

            nameCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("Name", v));
            roCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("IsReadOnly", v));
            typeCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("Type", v));
            dbttCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("DatabaseTableType", v));
            propCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
            {
                if (Volatile.Read(ref phase1Finished) == 0)
                {
                    onPhase1Prop("PropertyValue", v);
                }
                else
                {
                    var r = Volatile.Read(ref liveRec);
                    if (r != null) r.NotifyChanged();
                }
            });

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("Name");
                nameKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, nameCb);
                hasNameKey = true;
                var imm = _bindings.Get(ref nameKey);
                if (imm != null && !imm.IsNull) { lock (sync) { vals["Name"] = imm; if (IsSettledValue(imm)) settled.Add("Name"); } }
            }
            catch { lock (sync) { failedCount++; } }

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("IsReadOnly");
                roKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, roCb);
                hasRoKey = true;
                var imm = _bindings.Get(ref roKey);
                if (imm != null && !imm.IsNull) { lock (sync) { vals["IsReadOnly"] = imm; if (IsSettledValue(imm)) settled.Add("IsReadOnly"); } }
            }
            catch { lock (sync) { failedCount++; } }

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("PropertyValue");
                propKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, propCb);
                hasPropKey = true;
                var imm = _bindings.Get(ref propKey);
                // [v5.1.0] Store T=0 synchronous imm ONLY as fallback; NEVER add PropertyValue to settled from imm!
                if (imm != null && !imm.IsNull) { lock (sync) { if (!vals.ContainsKey("PropertyValue")) vals["PropertyValue"] = imm; } }
            }
            catch { lock (sync) { failedCount++; } }

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("Type");
                typeKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, typeCb);
                hasTypeKey = true;
                var imm = _bindings.Get(ref typeKey);
                if (imm != null && !imm.IsNull) { lock (sync) { vals["Type"] = imm; if (IsSettledValue(imm)) settled.Add("Type"); } }
            }
            catch { lock (sync) { failedCount++; } }

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("DatabaseTableType");
                dbttKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, dbttCb);
                hasDbttKey = true;
                var imm = _bindings.Get(ref dbttKey);
                if (imm != null && !imm.IsNull) { lock (sync) { vals["DatabaseTableType"] = imm; if (IsSettledValue(imm)) settled.Add("DatabaseTableType"); } }
            }
            catch { lock (sync) { failedCount++; } }

            bool readyStrictNow;
            bool readyDelivNow = false;
            bool allFailedNow;
            lock (sync)
            {
                setupDone = true;
                allFailedNow = failedCount >= Phase1PropCount;
                readyStrictNow = settled.Count + failedCount >= Phase1PropCount;
                if (!readyStrictNow && !allFailedNow)
                {
                    int rc = settled.Count;
                    foreach (var dp in delivered)
                    {
                        if (!settled.Contains(dp)) rc++;
                    }
                    readyDelivNow = rc + failedCount >= Phase1PropCount;
                }
            }

            if (allFailedNow)
            {
                finishPhase1();
                return;
            }
            if (readyStrictNow) schedulePhase1Settle(SettleDebounceMs);
            else if (readyDelivNow) schedulePhase1Settle(LeafSettleHelper.LeafPlaceholderSettleMs);

            maxTimer = RunDelayed(450, finishPhase1);
            if (Volatile.Read(ref phase1Finished) != 0) maxTimer.Cancelled = true;
        }

        private static void AppendFieldRecordJson(StringBuilder sb, FieldRecord r)
        {
            sb.Append("{");
            sb.Append($"\"id\":{MiniJson.Esc(r.Id)},");
            sb.Append($"\"group\":{MiniJson.Esc(r.SectionGroup)},");
            sb.Append($"\"path\":{MiniJson.Esc(r.PathLabel)},");
            sb.Append($"\"name\":{MiniJson.Esc(r.Name)},");
            sb.Append($"\"kind\":{MiniJson.Esc(r.Kind)},");
            if (r.IsKitColor) sb.Append("\"isKitColor\":true,");
            if (r.IsKitField) sb.Append($"\"isKitField\":true,\"fieldType\":{MiniJson.Num(r.FieldType)},");
            if (r.Kind == "dbrecord" && r.DbTableType >= 0 && r.DbTableType != KitTableExclusionHelper.DbTableTypeCount)
            {
                sb.Append($"\"dbTableType\":{MiniJson.Num(r.DbTableType)},");
            }
            sb.Append($"\"value\":{MiniJson.Esc(r.Value)},");
            sb.Append($"\"displayValue\":{MiniJson.Esc(r.DisplayValue)},");
            sb.Append($"\"isReadOnly\":{(r.IsReadOnly ? "true" : "false")}");
            sb.Append("}");
        }

        private void EmitEntityJson(
            InteropReference ownerRef,
            EntityCategory cat,
            string target,
            string requestedRefKey,
            Dictionary<string, TypedValue> meta,
            EntitySession session,
            int loadSaveGen,
            bool multiGroup,
            ConcurrentBag<FieldRecord> bag,
            ConcurrentBag<TableRecord> tablesBag,
            Func<bool> isAborted,
            Action<EntitySession> onSessionCommitted,
            Action<string> onDone,
            List<(string refKey, long uid, string name)> interestedClubs = null)
        {
            if (session.IsDisposed || isAborted() || Volatile.Read(ref _saveGeneration) != loadSaveGen)
            {
                onDone("{\"error\":\"Entity session expired during load\"}");
                return;
            }

            long uid = TvToLong(meta.GetValueOrDefault("UniqueId")) ?? 0;
            string name = TvToStr(meta.GetValueOrDefault("Name"));
            if (string.IsNullOrEmpty(name)) name = TvToStr(meta.GetValueOrDefault("NameSortOrder"));

            int dbIdx = ExtractCategoryDbIndex(ownerRef, cat);
            string canonicalKey = RefKeyHelper.BuildRefKey(cat, uid, dbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
            string refKey = (dbIdx >= 0 && cat != EntityCategory.Other)
                ? canonicalKey
                : (!string.IsNullOrWhiteSpace(requestedRefKey) ? requestedRefKey.Trim() : canonicalKey);

            var ordered = bag
                .OrderBy(r => FieldDedupeHelper.GroupOrderPriority(r.SectionGroup))
                .ThenBy(r => r.SectionGroup, StringComparer.Ordinal)
                .ThenBy(r => r.PathLabel, StringComparer.Ordinal)
                .ThenBy(r => r.Sequence)
                .ToList();

            var deduped = FieldDedupeHelper.Deduplicate(ordered, multiGroup, out _);
            session.Category = cat;
            session.Uid = uid;
            session.DbIndex = dbIdx;
            session.SnapshotFields = deduped;
            var occCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < deduped.Count; i++)
            {
                var r = deduped[i];
                string occKey = $"{r.SectionGroup}||{r.PathLabel}||{r.Name}";
                occCounts.TryGetValue(occKey, out int occ);
                r.PathNameOccurrence = occ;
                occCounts[occKey] = occ + 1;
            }

            // Deduplicate discovered editable IGE tables cleanly
            var orderedTables = (tablesBag != null ? tablesBag.ToList() : new List<TableRecord>())
                .OrderBy(t => FieldDedupeHelper.GroupOrderPriority(t.SectionGroup))
                .ThenBy(t => t.PathLabel, StringComparer.Ordinal)
                .ThenBy(t => t.Sequence)
                .ToList();
            var dedupedTables = new List<TableRecord>(orderedTables.Count);
            var seenTableKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < orderedTables.Count; i++)
            {
                var t = orderedTables[i];
                string tKey = !string.IsNullOrEmpty(t.FieldPersistentId)
                    ? $"pid:{t.FieldPersistentId}"
                    : $"{t.PathLabel}::{t.Name}";
                if (seenTableKeys.Add(tKey))
                    dedupedTables.Add(t);
            }

            var sb = new StringBuilder(16384);
            bool entityIsFemale = cat != EntityCategory.Nation && ResolveIsFemaleFromProps(meta, cat);
            sb.Append("{");
            sb.Append($"\"kind\":{MiniJson.Esc(RefKeyHelper.CategoryKindString(cat))},");
            sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
            sb.Append($"\"name\":{MiniJson.Esc(name)},");
            sb.Append($"\"isFemale\":{(entityIsFemale ? "true" : "false")},");

            if (cat == EntityCategory.Club)
            {
                sb.Append($"\"reputation\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("Reputation")) ?? 0)},");
                sb.Append($"\"balance\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("OverallBalance")) ?? 0)},");
                sb.Append($"\"transferBudget\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("TransferBudget")) ?? 0)},");
                sb.Append($"\"wageBudget\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("WageBudget")) ?? 0)},");
                long? maxEsc = TvToLongOrDyn(meta.GetValueOrDefault("MaxEscSlots"));
                if (maxEsc.HasValue && maxEsc.Value >= 0)
                    sb.Append($"\"maxEscSlots\":{MiniJson.Num(maxEsc.Value)},");
            }
            else if (cat == EntityCategory.Competition || cat == EntityCategory.Nation || cat == EntityCategory.NationalTeam)
            {
                sb.Append($"\"reputation\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("Reputation")) ?? 0)},");
            }
            else if (cat == EntityCategory.Person)
            {
                long pca = TvToLong(meta.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                long ppa = TvToLong(meta.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                long nca = TvToLong(meta.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                long npa = TvToLong(meta.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                bool isPlayer = IsPlayerAbilities(pca, ppa);
                bool isStaff = GameToolsHelper.HasStaffAbilities(nca, npa);
                bool isNewgen = TvToBool(meta.GetValueOrDefault("Regenerated"));
                sb.Append($"\"isPlayer\":{(isPlayer ? "true" : "false")},");
                sb.Append($"\"isStaff\":{(isStaff ? "true" : "false")},");
                sb.Append($"\"isNewgen\":{(isNewgen ? "true" : "false")},");
                sb.Append($"\"ca\":{MiniJson.Num(isPlayer ? pca : nca)},");
                sb.Append($"\"pa\":{MiniJson.Num(isPlayer ? ppa : npa)},");
                sb.Append($"\"staffCa\":{MiniJson.Num(nca)},");
                sb.Append($"\"staffPa\":{MiniJson.Num(npa)},");
                sb.Append($"\"height\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("Height")) ?? 0)},");
                sb.Append($"\"squadNumber\":{MiniJson.Num(TvToLong(meta.GetValueOrDefault("SquadNumber")) ?? 0)},");
                if (interestedClubs != null && interestedClubs.Count > 0)
                {
                    sb.Append("\"interestedClubs\":[");
                    for (int ic = 0; ic < interestedClubs.Count; ic++)
                    {
                        if (ic > 0) sb.Append(",");
                        var c = interestedClubs[ic];
                        sb.Append($"{{\"refKey\":{MiniJson.Esc(c.refKey)},\"uid\":{MiniJson.Num(c.uid)},\"name\":{MiniJson.Esc(c.name)}}}");
                    }
                    sb.Append("],");
                }
            }

            sb.Append("\"fields\":[");
            for (int i = 0; i < deduped.Count; i++)
            {
                if (i > 0) sb.Append(",");
                AppendFieldRecordJson(sb, deduped[i]);
            }
            sb.Append("],\"tables\":[");
            for (int i = 0; i < dedupedTables.Count; i++)
            {
                var t = dedupedTables[i];
                if (i > 0) sb.Append(",");
                sb.Append("{");
                sb.Append($"\"id\":{MiniJson.Esc(t.Id)},");
                sb.Append($"\"path\":{MiniJson.Esc(t.PathLabel)},");
                sb.Append($"\"name\":{MiniJson.Esc(t.Name)},");
                sb.Append($"\"dbTableType\":{MiniJson.Num(t.DbTableType)},");
                sb.Append($"\"allowSort\":{(t.AllowSort ? "true" : "false")},");
                sb.Append($"\"isReadOnly\":{(t.IsReadOnly ? "true" : "false")},");
                sb.Append($"\"rowCount\":{MiniJson.Num(t.RowCount)},");
                sb.Append("\"columns\":[");
                for (int ci = 0; ci < t.Columns.Count; ci++)
                {
                    if (ci > 0) sb.Append(",");
                    sb.Append(MiniJson.Esc(t.Columns[ci]));
                }
                sb.Append("]}");
            }
            sb.Append("]}");
            string payloadJson = sb.ToString();

            // [C-2] Final atomic commit! Only register session & populate _fieldMap/_tableMap AFTER JSON is fully built!
            if (session.IsDisposed || isAborted() || Volatile.Read(ref _saveGeneration) != loadSaveGen)
            {
                onDone("{\"error\":\"Entity session expired during load\"}");
                return;
            }

            RegisterSession(session);
            onSessionCommitted(session);
            for (int i = 0; i < deduped.Count; i++)
                session.TryAddField(deduped[i].Id, deduped[i], _fieldMap, MaxFieldMapSize);
            for (int i = 0; i < dedupedTables.Count; i++)
                session.TryAddTable(dedupedTables[i].Id, dedupedTables[i], _tableMap, MaxTableMapSize);

            CacheEntity(refKey, ownerRef);
            if (refKey != canonicalKey) CacheEntity(canonicalKey, ownerRef);
            if (!string.IsNullOrWhiteSpace(requestedRefKey) && requestedRefKey.Trim() != refKey)
                CacheEntity(requestedRefKey.Trim(), ownerRef);
            if (uid > 0)
            {
                CacheEntity($"{RefKeyHelper.CategoryPrefix(cat)}_{MiniJson.Num(uid)}", ownerRef);
                string t = (target ?? "").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(requestedRefKey))
                {
                    if ((t == "club" || t == "") && cat == EntityCategory.Club) _cachedClubUid = uid;
                    else if (t == "manager" && cat == EntityCategory.Person) _cachedManagerUid = uid;
                    else if (t == "captain" && cat == EntityCategory.Person) _cachedCaptainUid = uid;
                }
            }

            onDone(payloadJson);
        }
    }
}
