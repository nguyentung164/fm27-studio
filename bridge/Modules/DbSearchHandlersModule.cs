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
        // ==================== /api/search (Native Instant Global Search) ====================
        private void HandleSearch(string query, int limit, Func<bool> isCancelled, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"count\":0,\"results\":[]}}"); return; }

            string q = (query ?? "").Trim();
            limit = Math.Max(1, Math.Min(limit, 150));
            if (string.IsNullOrEmpty(q))
            {
                onDone("{\"ok\":true,\"query\":\"\",\"count\":0,\"results\":[]}");
                return;
            }

            Action run = () =>
            {
                int doneFlag = 0;
                Action<string> finishSearch = json =>
                {
                    if (Interlocked.Exchange(ref doneFlag, 1) != 0) return;
                    try { onDone(json); } catch { }
                    if (_searchQueue.Count > 0)
                    {
                        var next = _searchQueue.Dequeue();
                        _mainQueue.Enqueue(next);
                    }
                    else
                    {
                        _searchBusy = false;
                    }
                };

                if (isCancelled != null && isCancelled())
                {
                    finishSearch("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                    return;
                }

                RunNativeSearchInternal(q, limit, isCancelled, finishSearch);
            };

            if (_searchBusy)
            {
                _searchQueue.Enqueue(run);
            }
            else
            {
                _searchBusy = true;
                run();
            }
        }

        private static bool? TvToNullableBool(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            try
            {
                if (tv.DataType != null && tv.DataType.Name == "Boolean" && tv.TryGet<bool>(out bool bv))
                    return bv;
            }
            catch { }
            try
            {
                string s = TvToStr(tv);
                if (string.IsNullOrWhiteSpace(s)) return null;
                string norm = s.Trim().ToLowerInvariant();
                if (norm == "true") return true;
                if (norm == "false") return false;
            }
            catch { }
            return null;
        }

        private bool ResolveIsFemaleFromProps(Dictionary<string, TypedValue> vals, EntityCategory cat)
        {
            if (vals == null || vals.Count == 0) return false;
            bool? isPersonFemale = TvToNullableBool(vals.GetValueOrDefault("IsPersonFemale"));
            bool? isWomenRelated = TvToNullableBool(vals.GetValueOrDefault("IsWomenFootballRelated"));
            var gTv = vals.GetValueOrDefault("Gender");
            bool? genderBool = TvToNullableBool(gTv);
            long? genderNum = genderBool.HasValue ? null : TvToLongOrDyn(gTv);
            string genderStr = (genderBool.HasValue || genderNum.HasValue) ? null : TvToStr(gTv);
            return GenderFlagHelper.IsFemaleValue(
                isPersonFemale,
                isWomenRelated,
                genderBool,
                genderNum,
                genderStr,
                cat == EntityCategory.Person);
        }

        private static List<string> BuildSearchRowProps(EntityCategory cat)
        {
            if (cat == EntityCategory.Person)
                return new List<string> { "UniqueId", "Name", "IsPersonFemale", "Gender" };
            if (cat == EntityCategory.Club || cat == EntityCategory.Competition || cat == EntityCategory.NationalTeam)
                return new List<string> { "UniqueId", "Name", "IsWomenFootballRelated", "Gender" };
            return new List<string> { "UniqueId", "Name" };
        }

        private static List<string> BuildDbTableSearchRowProps(int tableType)
        {
            if (tableType == (int)DatabaseTableType.Person)
                return new List<string> { "UniqueId", "Name", "IsPersonFemale", "Gender" };
            if (tableType == (int)DatabaseTableType.Club
                || tableType == (int)DatabaseTableType.Comp
                || tableType == (int)DatabaseTableType.Team
                || tableType == (int)DatabaseTableType.NationalTeamContainer)
                return new List<string> { "UniqueId", "Name", "IsWomenFootballRelated", "Gender" };
            return new List<string> { "UniqueId", "Name" };
        }

        private void ResolveSearchRefAsync(Action<InteropReference> onDone)
        {
            var cached = _cachedSearchRef;
            if (cached != null)
            {
                onDone(cached);
                return;
            }
            int saveGen = Volatile.Read(ref _saveGeneration);
            BindPathAsync("game.Search", 750, true, (_, stv) =>
            {
                var sr = stv?.Get()?.TryCast<InteropReference>();
                if (sr != null && Volatile.Read(ref _saveGeneration) == saveGen)
                    _cachedSearchRef = sr;
                onDone(sr);
            }, _pinned);
        }

        private void RunNativeSearchInternal(string q, int limit, Func<bool> isCancelled, Action<string> onDone)
        {
            var searchScope = new BindingScope();
            Action<string> completeWithCleanup = json =>
            {
                try { searchScope.Dispose(_bindings); } catch { }
                onDone(json);
            };

            ResolveSearchRefAsync(searchRef =>
            {
                if (isCancelled != null && isCancelled())
                {
                    completeWithCleanup("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                    return;
                }

                if (searchRef == null)
                {
                    completeWithCleanup("{\"ok\":false,\"error\":\"game.Search reference unavailable\",\"count\":0,\"results\":[]}");
                    return;
                }

                int phaseDone = 0;
                int sawSearchingFalse = 0;
                DelayedTask maxTimer = null;
                DelayedTask settleTimer = null;
                long querySentTicks = 0;
                Bindings.Key nameKey = default;
                bool hasNameKey = false;

                Action<List<(InteropReference srRef, EntityCategory fallbackCat)>> resolveSearchItems = rawItems =>
                {
                    if (rawItems == null || rawItems.Count == 0)
                    {
                        completeWithCleanup($"{{\"ok\":true,\"query\":{MiniJson.Esc(q)},\"count\":0,\"results\":[]}}");
                        return;
                    }

                    var resultJsons = new string[rawItems.Count];
                    int rem = rawItems.Count;
                    // [CRITICAL-1] RowData (0x526F7744) is the actual matched database record; LinkedRecord is only a related secondary entity!
                    var srProps = new List<string> { "Name", "DatabaseRecordType", "RowData" };

                    Action emitSearchIfDone = () =>
                    {
                        if (Interlocked.Decrement(ref rem) == 0)
                        {
                            var valid = resultJsons.Where(x => x != null).ToList();
                            completeWithCleanup($"{{\"ok\":true,\"query\":{MiniJson.Esc(q)},\"count\":{MiniJson.Num(valid.Count)},\"results\":[{string.Join(",", valid)}]}}");
                        }
                    };

                    for (int i = 0; i < rawItems.Count; i++)
                    {
                        int idx = i;
                        var entry = rawItems[i];
                        BindObjProps(entry.srRef, srProps, 400, false, (srVals, ___) =>
                        {
                            bool delegatedUid = false;
                            try
                            {
                                string srName = TvToStr(srVals.GetValueOrDefault("Name"));
                                string dbTypeStr = TvToStr(srVals.GetValueOrDefault("DatabaseRecordType"));
                                var rowRef = srVals.GetValueOrDefault("RowData")?.Get()?.TryCast<InteropReference>();
                                if (rowRef != null)
                                {
                                    CaptureSaveGuid(rowRef);
                                    EntityCategory cat = DetectEntityCategory(rowRef);
                                    if (cat == EntityCategory.Other) cat = entry.fallbackCat;
                                    int dbIdx = ExtractCategoryDbIndex(rowRef, cat);

                                    delegatedUid = true;
                                    BindObjProps(rowRef, BuildSearchRowProps(cat), 250, false, (rv, ____) =>
                                    {
                                        try
                                        {
                                            long uid = TvToLong(rv.GetValueOrDefault("UniqueId")) ?? 0;
                                            string finalName = !string.IsNullOrEmpty(srName) ? srName : TvToStr(rv.GetValueOrDefault("Name"));
                                            bool isFemale = cat != EntityCategory.Nation && ResolveIsFemaleFromProps(rv, cat);
                                            string refKey = RefKeyHelper.BuildRefKey(cat, uid, dbIdx, $"sr_{MiniJson.Num(Interlocked.Increment(ref _tempCounter))}");
                                            CacheEntity(refKey, rowRef);
                                            if (uid > 0) CacheEntity($"{RefKeyHelper.CategoryPrefix(cat)}_{MiniJson.Num(uid)}", rowRef);

                                            string kindStr = RefKeyHelper.CategoryKindString(cat);
                                            if (string.IsNullOrEmpty(dbTypeStr)) dbTypeStr = kindStr;
                                            resultJsons[idx] = $"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(finalName)},\"kind\":{MiniJson.Esc(kindStr)},\"category\":{MiniJson.Esc(kindStr)},\"dbType\":{MiniJson.Esc(dbTypeStr)},\"isFemale\":{(isFemale ? "true" : "false")}}}";
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog($"HandleSearch rowData[{idx}] error: {ex.Message}");
                                        }
                                        finally
                                        {
                                            emitSearchIfDone();
                                        }
                                    });
                                }
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog($"HandleSearch item[{idx}] error: {ex.Message}");
                            }
                            finally
                            {
                                if (!delegatedUid) emitSearchIfDone();
                            }
                        });
                    }
                };

                Action readSearchResults = () =>
                {
                    if (Interlocked.Exchange(ref phaseDone, 1) != 0) return;
                    if (maxTimer != null) maxTimer.Cancelled = true;
                    var ps = Interlocked.Exchange(ref settleTimer, null);
                    if (ps != null) ps.Cancelled = true;

                    if (isCancelled != null && isCancelled())
                    {
                        completeWithCleanup("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                        return;
                    }

                    // Keep searchScope ALIVE while reading buckets and resolving SearchResultReference rows!
                    var bucketProps = new List<string> { "Clubs", "PersonList", "Competitions", "Nations", "NationalTeamContainers" };
                    BindObjProps(searchRef, bucketProps, 500, false, (bVals, __) =>
                    {
                        try
                        {
                            var rawItems = new List<(InteropReference srRef, EntityCategory fallbackCat)>();
                            var buckets = new (string prop, EntityCategory cat)[]
                            {
                                ("PersonList", EntityCategory.Person),
                                ("Clubs", EntityCategory.Club),
                                ("Competitions", EntityCategory.Competition),
                                ("Nations", EntityCategory.Nation),
                                ("NationalTeamContainers", EntityCategory.NationalTeam)
                            };

                            var bucketLists = new Il2CppSystem.Collections.Generic.List<TypedValue>[buckets.Length];
                            var availableCounts = new int[buckets.Length];
                            for (int bi = 0; bi < buckets.Length; bi++)
                            {
                                var list = bVals.GetValueOrDefault(buckets[bi].prop)?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                bucketLists[bi] = list;
                                availableCounts[bi] = list != null ? list.Count : 0;
                            }

                            var allocatedCounts = SearchBucketQuotaHelper.AllocateCounts(availableCounts, limit);
                            for (int bi = 0; bi < buckets.Length; bi++)
                            {
                                var list = bucketLists[bi];
                                int take = allocatedCounts[bi];
                                if (list == null || take <= 0) continue;
                                for (int i = 0; i < take && rawItems.Count < limit; i++)
                                {
                                    var sr = list[i]?.Get()?.TryCast<InteropReference>();
                                    if (sr != null) rawItems.Add((sr, buckets[bi].cat));
                                }
                            }

                            if (rawItems.Count > 0)
                            {
                                resolveSearchItems(rawItems);
                                return;
                            }

                            // Fallback to unified Results list if all 5 typed buckets are empty
                            BindObjProps(searchRef, new List<string> { "Results" }, 400, false, (rVals, ___) =>
                            {
                                try
                                {
                                    var fallbackItems = new List<(InteropReference srRef, EntityCategory fallbackCat)>();
                                    var resList = rVals.GetValueOrDefault("Results")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (resList != null)
                                    {
                                        int take = Math.Min(resList.Count, limit);
                                        for (int i = 0; i < take; i++)
                                        {
                                            var sr = resList[i]?.Get()?.TryCast<InteropReference>();
                                            if (sr != null) fallbackItems.Add((sr, EntityCategory.Other));
                                        }
                                    }
                                    resolveSearchItems(fallbackItems);
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleSearch Results fallback error: " + ex);
                                    completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"results\":[]}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleSearch buckets error: " + ex);
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"results\":[]}}");
                        }
                    });
                };

                // Mount searchRef and bind writable Name (0x6E616D65) + SearchIsFinished inside searchScope
                try
                {
                    string rootName = $"fm27s_srch_{Interlocked.Increment(ref _tempCounter)}";
                    var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                    var rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(searchRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                    searchScope.AddRoot(rootKey);

                    Bindings.ValueChangedCallback nameCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                    var relName = Il2CppSystem.MemoryExtensions.AsSpan("Name");
                    nameKey = _bindings.Bind(ref rootKey, ref relName, _ownerToken, nameCb);
                    hasNameKey = true;
                    searchScope.AddHandle(nameKey, nameCb);

                    Bindings.ValueChangedCallback finCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref phaseDone) != 0) return;
                        long sentAt = Volatile.Read(ref querySentTicks);
                        if (sentAt == 0) return;
                        if (!TvToBool(v))
                        {
                            Volatile.Write(ref sawSearchingFalse, 1);
                            var prevF = Interlocked.Exchange(ref settleTimer, null);
                            if (prevF != null) prevF.Cancelled = true;
                            return;
                        }
                        long elapsedMs = (System.DateTime.UtcNow.Ticks - sentAt) / TimeSpan.TicksPerMillisecond;
                        int waitAfter = Volatile.Read(ref sawSearchingFalse) != 0
                            ? 60
                            : (elapsedMs < 80 ? 280 : 80);
                        var next = RunDelayed(waitAfter, readSearchResults);
                        var prev = Interlocked.Exchange(ref settleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                        if (Volatile.Read(ref phaseDone) != 0) next.Cancelled = true;
                    });

                    var relFin = Il2CppSystem.MemoryExtensions.AsSpan("SearchIsFinished");
                    var finKey = _bindings.Bind(ref rootKey, ref relFin, _ownerToken, finCb);
                    searchScope.AddHandle(finKey, finCb);
                }
                catch (Exception ex)
                {
                    _cachedSearchRef = null;
                    Plugin.WriteLog("HandleSearch bind Name/SearchIsFinished warning: " + ex.Message);
                }

                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxSearchReset, searchRef, TypedValue.Null);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("EventFmxSearchReset warning: " + ex.Message);
                }
                if (hasNameKey)
                {
                    try
                    {
                        var resetKey = nameKey;
                        _bindings.Set(ref resetKey, TypedValue.Create(""), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch { }
                }

                RunDelayed(40, () =>
                {
                    if (Volatile.Read(ref phaseDone) != 0) return;
                    if (isCancelled != null && isCancelled())
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                        return;
                    }
                    if (!hasNameKey)
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup("{\"ok\":false,\"error\":\"game.Search Name property could not be bound\",\"count\":0,\"results\":[]}");
                        return;
                    }
                    try
                    {
                        Volatile.Write(ref sawSearchingFalse, 0);
                        Volatile.Write(ref querySentTicks, System.DateTime.UtcNow.Ticks);
                        var qk = nameKey;
                        _bindings.Set(ref qk, TypedValue.Create(q), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch (Exception ex)
                    {
                        _cachedSearchRef = null;
                        Plugin.WriteLog("HandleSearch Set Name error: " + ex.Message);
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"results\":[]}}");
                        return;
                    }

                    // Bounded timeout 2500ms
                    maxTimer = RunDelayed(2500, readSearchResults);
                    if (Volatile.Read(ref phaseDone) != 0) maxTimer.Cancelled = true;
                });
            });
        }

        // ==================== /api/db-search (Database Record Picker Search) ====================
        private void HandleDbSearch(int tableType, string query, int limit, Func<bool> isCancelled, Action<string> onDone, string contextMode = null)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}"); return; }

            if (!DbTableTypeHelper.IsValidDbTableType(tableType))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Invalid or unsupported DatabaseTableType: {tableType}")},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                return;
            }

            string q = (query ?? "").Trim();
            string normContextMode = (contextMode ?? "").Trim().ToLowerInvariant();
            bool hasContextBucket = DbTableTypeHelper.TryGetContextualSearchBucketProp(tableType, normContextMode, out _);
            limit = Math.Max(1, Math.Min(limit, 100));

            EnsureSaveGuidThen(() =>
            {
                // Fast ~2-5ms C++ RAM search across ALL 28,533 stadiums (and empty-query competitions sorted by reputation)
                if (!hasContextBucket
                    && (tableType == (int)DatabaseTableType.Stadium
                        || (tableType == (int)DatabaseTableType.Comp && string.IsNullOrEmpty(q))))
                {
                    if (TryServeDbSearchFromRam(tableType, q, limit, onDone))
                        return;
                }

                // Empty query: fast bounded wave scan so picker opens pre-populated immediately!
                if (string.IsNullOrEmpty(q))
                {
                    RunBoundedDbTableWaveScan(tableType, "", limit, 128, isCancelled, onDone);
                    return;
                }

                // 12 native-search tableTypes use serialized game.Search + DatabaseTableTypeSearchResult
                if (DbTableTypeHelper.IsNativeSearchSupported(tableType) || tableType == (int)DatabaseTableType.Team)
                {
                    Action run = () =>
                    {
                        int doneFlag = 0;
                        Action<string> finishSearch = json =>
                        {
                            if (Interlocked.Exchange(ref doneFlag, 1) != 0) return;
                            try { onDone(json); } catch { }
                            if (_searchQueue.Count > 0)
                            {
                                var next = _searchQueue.Dequeue();
                                _mainQueue.Enqueue(next);
                            }
                            else
                            {
                                _searchBusy = false;
                            }
                        };

                        if (isCancelled != null && isCancelled())
                        {
                            finishSearch($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                            return;
                        }

                        if (tableType == (int)DatabaseTableType.Team)
                            RunNativeTeamSearchInternal(q, limit, isCancelled, finishSearch);
                        else
                            RunNativeDbTableSearchInternal(tableType, q, limit, isCancelled, finishSearch, normContextMode);
                    };

                    if (_searchBusy)
                        _searchQueue.Enqueue(run);
                    else
                    {
                        _searchBusy = true;
                        run();
                    }
                    return;
                }

                // Unmapped types (City=2, Injury=6, Derby=18, etc.): bounded wave scan
                int maxScan = (tableType == (int)DatabaseTableType.City || tableType == (int)DatabaseTableType.Derby) ? 768 : 256;
                RunBoundedDbTableWaveScan(tableType, q, limit, maxScan, isCancelled, onDone);
            }, guidErr =>
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(guidErr)},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
            });
        }

        private void RunNativeDbTableSearchInternal(int tableType, string q, int limit, Func<bool> isCancelled, Action<string> onDone, string contextMode = null)
        {
            var searchScope = new BindingScope();
            Action<string> completeWithCleanup = json =>
            {
                try { searchScope.Dispose(_bindings); } catch { }
                onDone(json);
            };

            ResolveSearchRefAsync(searchRef =>
            {
                if (isCancelled != null && isCancelled())
                {
                    completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                    return;
                }

                if (searchRef == null)
                {
                    completeWithCleanup($"{{\"ok\":false,\"error\":\"game.Search reference unavailable\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                    return;
                }

                int phaseDone = 0;
                int sawSearchingFalse = 0;
                DelayedTask maxTimer = null;
                DelayedTask settleTimer = null;
                long querySentTicks = 0;
                Bindings.Key nameKey = default;
                bool hasNameKey = false;

                Action readResults = () =>
                {
                    if (Interlocked.Exchange(ref phaseDone, 1) != 0) return;
                    if (maxTimer != null) maxTimer.Cancelled = true;
                    var ps = Interlocked.Exchange(ref settleTimer, null);
                    if (ps != null) ps.Cancelled = true;

                    if (isCancelled != null && isCancelled())
                    {
                        completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                        return;
                    }

                    // Keep searchScope ALIVE while reading contextual VTA bucket (if requested), DatabaseTableTypeSearchResult, and direct bucket fallback!
                    var extraCtx = new Dictionary<string, TypedValue>
                    {
                        ["DatabaseTableType"] = TypedValue.Create((int)tableType)
                    };
                    var readProps = new List<string> { "DatabaseTableTypeSearchResult" };
                    string contextBucketProp = null;
                    if (DbTableTypeHelper.TryGetContextualSearchBucketProp(tableType, contextMode, out contextBucketProp))
                        readProps.Add(contextBucketProp);
                    string directBucketProp = null;
                    if (DbTableTypeHelper.TryGetDirectSearchBucketProp(tableType, out directBucketProp))
                        readProps.Add(directBucketProp);

                    BindObjPropsWithContextCore(
                        searchRef,
                        readProps,
                        500,
                        false,
                        _cachedMgrRef,
                        _cachedTeamRef,
                        _cachedClubRef,
                        extraCtx,
                        null,
                        SettleDebounceMs,
                        (bVals, __, ___) =>
                        {
                            try
                            {
                                Il2CppSystem.Collections.Generic.List<TypedValue> list = null;
                                string usedBucket = "";
                                if (!string.IsNullOrEmpty(contextBucketProp))
                                {
                                    list = bVals.GetValueOrDefault(contextBucketProp)?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (list != null && list.Count > 0)
                                        usedBucket = contextBucketProp;
                                }
                                if (list == null || list.Count == 0)
                                {
                                    list = bVals.GetValueOrDefault("DatabaseTableTypeSearchResult")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (list != null && list.Count > 0)
                                        usedBucket = "DatabaseTableTypeSearchResult";
                                }
                                if ((list == null || list.Count == 0) && !string.IsNullOrEmpty(directBucketProp))
                                {
                                    list = bVals.GetValueOrDefault(directBucketProp)?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (list != null && list.Count > 0)
                                        usedBucket = directBucketProp;
                                }
                                string contextSuffix = !string.IsNullOrEmpty(contextMode)
                                    ? $",\"contextMode\":{MiniJson.Esc(contextMode)},\"bucket\":{MiniJson.Esc(usedBucket)}"
                                    : "";

                                if (list == null || list.Count == 0)
                                {
                                    if (!string.IsNullOrEmpty(q) && DbTableTypeHelper.TryGetFallbackWaveScanLimit(tableType, out int fallbackMaxScan))
                                    {
                                        try { searchScope.Dispose(_bindings); } catch { }
                                        RunBoundedDbTableWaveScan(tableType, q, limit, fallbackMaxScan, isCancelled, onDone);
                                        return;
                                    }
                                    completeWithCleanup($"{{\"ok\":true,\"tableType\":{MiniJson.Num(tableType)},\"query\":{MiniJson.Esc(q)}{contextSuffix},\"count\":0,\"results\":[]}}");
                                    return;
                                }

                                int take = Math.Min(list.Count, limit);
                                var resultJsons = new string[take];
                                int rem = take;
                                var srProps = new List<string> { "Name", "DatabaseRecordType", "RowData" };

                                Action emitIfDone = () =>
                                {
                                    if (Interlocked.Decrement(ref rem) == 0)
                                    {
                                        var valid = resultJsons.Where(x => x != null).ToList();
                                        if (valid.Count == 0 && !string.IsNullOrEmpty(q) && DbTableTypeHelper.TryGetFallbackWaveScanLimit(tableType, out int fbMax))
                                        {
                                            try { searchScope.Dispose(_bindings); } catch { }
                                            RunBoundedDbTableWaveScan(tableType, q, limit, fbMax, isCancelled, onDone);
                                            return;
                                        }
                                        completeWithCleanup($"{{\"ok\":true,\"tableType\":{MiniJson.Num(tableType)},\"query\":{MiniJson.Esc(q)}{contextSuffix},\"count\":{MiniJson.Num(valid.Count)},\"results\":[{string.Join(",", valid)}]}}");
                                    }
                                };

                                for (int i = 0; i < take; i++)
                                {
                                    int idx = i;
                                    var srRef = list[i]?.Get()?.TryCast<InteropReference>();
                                    if (srRef == null) { emitIfDone(); continue; }

                                    BindObjProps(srRef, srProps, 400, false, (srVals, ____) =>
                                    {
                                        bool delegatedUid = false;
                                        try
                                        {
                                            string srName = TvToStr(srVals.GetValueOrDefault("Name"));
                                            var rowRef = srVals.GetValueOrDefault("RowData")?.Get()?.TryCast<InteropReference>();
                                            if (rowRef != null)
                                            {
                                                CaptureSaveGuid(rowRef);
                                                bool gotIdx = TryExtractDbIndex(rowRef, out int extractedTt, out int extractedIdx);
                                                int dbIdx = gotIdx ? extractedIdx : -1;
                                                int effectiveTt = (gotIdx && extractedTt >= 0 && extractedTt != KitTableExclusionHelper.DbTableTypeCount) ? extractedTt : tableType;

                                                delegatedUid = true;
                                                BindObjProps(rowRef, BuildDbTableSearchRowProps(effectiveTt), 250, false, (rv, _____) =>
                                                {
                                                    try
                                                    {
                                                        long uid = TvToLong(rv.GetValueOrDefault("UniqueId")) ?? 0;
                                                        string finalName = !string.IsNullOrEmpty(srName) ? srName : TvToStr(rv.GetValueOrDefault("Name"));
                                                        var rowCat = effectiveTt == (int)DatabaseTableType.Person ? EntityCategory.Person : EntityCategory.Club;
                                                        bool isFemale = ResolveIsFemaleFromProps(rv, rowCat);
                                                        string refKey = DbTableTypeHelper.BuildDbRecordRefKey(effectiveTt, uid, dbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
                                                        CacheEntity(refKey, rowRef);
                                                        resultJsons[idx] = $"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(finalName)},\"tableType\":{MiniJson.Num(effectiveTt)},\"dbIndex\":{MiniJson.Num(dbIdx)},\"isFemale\":{(isFemale ? "true" : "false")}}}";
                                                    }
                                                    catch (Exception ex) { Plugin.WriteLog($"HandleDbSearch row[{idx}] error: {ex.Message}"); }
                                                    finally { emitIfDone(); }
                                                });
                                            }
                                        }
                                        catch (Exception ex) { Plugin.WriteLog($"HandleDbSearch sr[{idx}] error: {ex.Message}"); }
                                        finally { if (!delegatedUid) emitIfDone(); }
                                    });
                                }
                            }
                            catch (Exception ex)
                            {
                                completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                            }
                        });
                };

                try
                {
                    string rootName = $"fm27s_dbsrch_{Interlocked.Increment(ref _tempCounter)}";
                    var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                    var containerKey = _bindings.Create(ref rootSpan, Bindings.NodeFlags.None);
                    searchScope.AddRoot(containerKey);

                    var dbttSpan = Il2CppSystem.MemoryExtensions.AsSpan("DatabaseTableType");
                    searchScope.AddRoot(_bindings.Set(ref containerKey, ref dbttSpan, TypedValue.Create((int)tableType), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    if (_cachedMgrRef != null)
                    {
                        var hSpan = Il2CppSystem.MemoryExtensions.AsSpan("human");
                        searchScope.AddRoot(_bindings.Set(ref containerKey, ref hSpan, TypedValue.Create(_cachedMgrRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    }
                    if (_cachedTeamRef != null)
                    {
                        var tSpan = Il2CppSystem.MemoryExtensions.AsSpan("team");
                        searchScope.AddRoot(_bindings.Set(ref containerKey, ref tSpan, TypedValue.Create(_cachedTeamRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    }
                    if (_cachedClubRef != null)
                    {
                        var cSpan = Il2CppSystem.MemoryExtensions.AsSpan("club");
                        searchScope.AddRoot(_bindings.Set(ref containerKey, ref cSpan, TypedValue.Create(_cachedClubRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    }

                    var targetSpan = Il2CppSystem.MemoryExtensions.AsSpan("target");
                    var targetKey = _bindings.Set(ref containerKey, ref targetSpan, TypedValue.Create(searchRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                    searchScope.AddRoot(targetKey);

                    Bindings.ValueChangedCallback nameCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                    var relName = Il2CppSystem.MemoryExtensions.AsSpan("Name");
                    nameKey = _bindings.Bind(ref targetKey, ref relName, _ownerToken, nameCb);
                    hasNameKey = true;
                    searchScope.AddHandle(nameKey, nameCb);

                    Bindings.ValueChangedCallback finCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref phaseDone) != 0) return;
                        long sentAt = Volatile.Read(ref querySentTicks);
                        if (sentAt == 0) return;
                        if (!TvToBool(v))
                        {
                            Volatile.Write(ref sawSearchingFalse, 1);
                            var prevF = Interlocked.Exchange(ref settleTimer, null);
                            if (prevF != null) prevF.Cancelled = true;
                            return;
                        }
                        long elapsedMs = (System.DateTime.UtcNow.Ticks - sentAt) / TimeSpan.TicksPerMillisecond;
                        int waitAfter = Volatile.Read(ref sawSearchingFalse) != 0
                            ? 60
                            : (elapsedMs < 80 ? 280 : 80);
                        var next = RunDelayed(waitAfter, readResults);
                        var prev = Interlocked.Exchange(ref settleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                        if (Volatile.Read(ref phaseDone) != 0) next.Cancelled = true;
                    });

                    var relFin = Il2CppSystem.MemoryExtensions.AsSpan("SearchIsFinished");
                    var finKey = _bindings.Bind(ref targetKey, ref relFin, _ownerToken, finCb);
                    searchScope.AddHandle(finKey, finCb);
                }
                catch (Exception ex)
                {
                    _cachedSearchRef = null;
                    Plugin.WriteLog("HandleDbSearch bind Name/SearchIsFinished warning: " + ex.Message);
                }

                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxSearchReset, searchRef, TypedValue.Null); } catch { }
                if (hasNameKey)
                {
                    try
                    {
                        var resetKey = nameKey;
                        _bindings.Set(ref resetKey, TypedValue.Create(""), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch { }
                }

                RunDelayed(40, () =>
                {
                    if (Volatile.Read(ref phaseDone) != 0) return;
                    if (isCancelled != null && isCancelled())
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                        return;
                    }
                    if (!hasNameKey)
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                        {
                            if (!string.IsNullOrEmpty(q) && DbTableTypeHelper.TryGetFallbackWaveScanLimit(tableType, out int fbMax))
                            {
                                try { searchScope.Dispose(_bindings); } catch { }
                                RunBoundedDbTableWaveScan(tableType, q, limit, fbMax, isCancelled, onDone);
                                return;
                            }
                            completeWithCleanup($"{{\"ok\":false,\"error\":\"game.Search Name property could not be bound\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                        }
                        return;
                    }
                    try
                    {
                        Volatile.Write(ref sawSearchingFalse, 0);
                        Volatile.Write(ref querySentTicks, System.DateTime.UtcNow.Ticks);
                        var qk = nameKey;
                        _bindings.Set(ref qk, TypedValue.Create(q), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch (Exception ex)
                    {
                        _cachedSearchRef = null;
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                        return;
                    }

                    maxTimer = RunDelayed(2500, readResults);
                    if (Volatile.Read(ref phaseDone) != 0) maxTimer.Cancelled = true;
                });
            });
        }

        private void RunNativeTeamSearchInternal(string q, int limit, Func<bool> isCancelled, Action<string> onDone)
        {
            var searchScope = new BindingScope();
            Action<string> completeWithCleanup = json =>
            {
                try { searchScope.Dispose(_bindings); } catch { }
                onDone(json);
            };

            ResolveSearchRefAsync(searchRef =>
            {
                if (isCancelled != null && isCancelled())
                {
                    completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":24,\"count\":0,\"results\":[]}}");
                    return;
                }

                if (searchRef == null)
                {
                    completeWithCleanup("{\"ok\":false,\"error\":\"game.Search reference unavailable\",\"tableType\":24,\"count\":0,\"results\":[]}");
                    return;
                }

                int phaseDone = 0;
                int sawSearchingFalse = 0;
                DelayedTask maxTimer = null;
                DelayedTask settleTimer = null;
                long querySentTicks = 0;
                Bindings.Key nameKey = default;
                bool hasNameKey = false;

                Action readClubs = () =>
                {
                    if (Interlocked.Exchange(ref phaseDone, 1) != 0) return;
                    if (maxTimer != null) maxTimer.Cancelled = true;
                    var ps = Interlocked.Exchange(ref settleTimer, null);
                    if (ps != null) ps.Cancelled = true;

                    if (isCancelled != null && isCancelled())
                    {
                        completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":24,\"count\":0,\"results\":[]}}");
                        return;
                    }

                    // Keep searchScope ALIVE while reading Clubs and resolving team rows!
                    BindObjProps(searchRef, new List<string> { "Clubs" }, 500, false, (bVals, __) =>
                    {
                        try
                        {
                            var list = bVals.GetValueOrDefault("Clubs")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (list == null || list.Count == 0)
                            {
                                if (!string.IsNullOrEmpty(q))
                                {
                                    try { searchScope.Dispose(_bindings); } catch { }
                                    RunBoundedDbTableWaveScan((int)DatabaseTableType.Team, q, limit, 1200, isCancelled, onDone);
                                    return;
                                }
                                completeWithCleanup($"{{\"ok\":true,\"tableType\":24,\"query\":{MiniJson.Esc(q)},\"count\":0,\"results\":[]}}");
                                return;
                            }

                            int take = Math.Min(list.Count, limit);
                            var resultJsons = new string[take];
                            int rem = take;

                            Action emitIfDone = () =>
                            {
                                if (Interlocked.Decrement(ref rem) == 0)
                                {
                                    var valid = resultJsons.Where(x => x != null).ToList();
                                    if (valid.Count == 0 && !string.IsNullOrEmpty(q))
                                    {
                                        try { searchScope.Dispose(_bindings); } catch { }
                                        RunBoundedDbTableWaveScan((int)DatabaseTableType.Team, q, limit, 1200, isCancelled, onDone);
                                        return;
                                    }
                                    completeWithCleanup($"{{\"ok\":true,\"tableType\":24,\"query\":{MiniJson.Esc(q)},\"count\":{MiniJson.Num(valid.Count)},\"results\":[{string.Join(",", valid)}]}}");
                                }
                            };

                            for (int i = 0; i < take; i++)
                            {
                                int idx = i;
                                var srRef = list[i]?.Get()?.TryCast<InteropReference>();
                                if (srRef == null) { emitIfDone(); continue; }

                                BindObjProps(srRef, new List<string> { "Name", "RowData" }, 350, false, (srVals, ___) =>
                                {
                                    var clubRef = srVals.GetValueOrDefault("RowData")?.Get()?.TryCast<InteropReference>();
                                    string srName = TvToStr(srVals.GetValueOrDefault("Name"));
                                    if (clubRef == null) { emitIfDone(); return; }

                                    BindObjProps(clubRef, new List<string> { "MainTeam", "Name", "IsWomenFootballRelated", "Gender" }, 300, false, (cVals, ____) =>
                                    {
                                        var teamRef = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                        if (teamRef == null) { emitIfDone(); return; }
                                        bool clubIsFemale = ResolveIsFemaleFromProps(cVals, EntityCategory.Club);

                                        CaptureSaveGuid(teamRef);
                                        int dbIdx = TryExtractDbIndex(teamRef, out int _, out int extractedIdx) ? extractedIdx : -1;
                                        BindObjProps(teamRef, new List<string> { "UniqueId", "Name", "IsWomenFootballRelated", "Gender" }, 250, false, (tVals, _____) =>
                                        {
                                            try
                                            {
                                                long uid = TvToLong(tVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                string tName = TvToStr(tVals.GetValueOrDefault("Name"));
                                                if (string.IsNullOrEmpty(tName)) tName = !string.IsNullOrEmpty(srName) ? srName : TvToStr(cVals.GetValueOrDefault("Name"));
                                                bool isFemale = ResolveIsFemaleFromProps(tVals, EntityCategory.Club) || clubIsFemale;
                                                string refKey = DbTableTypeHelper.BuildDbRecordRefKey((int)DatabaseTableType.Team, uid, dbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
                                                CacheEntity(refKey, teamRef);
                                                resultJsons[idx] = $"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(tName)},\"tableType\":24,\"dbIndex\":{MiniJson.Num(dbIdx)},\"isFemale\":{(isFemale ? "true" : "false")}}}";
                                            }
                                            catch { }
                                            finally { emitIfDone(); }
                                        });
                                    });
                                });
                            }
                        }
                        catch (Exception ex)
                        {
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tableType\":24,\"count\":0,\"results\":[]}}");
                        }
                    });
                };

                try
                {
                    string rootName = $"fm27s_tsrch_{Interlocked.Increment(ref _tempCounter)}";
                    var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                    var rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(searchRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                    searchScope.AddRoot(rootKey);

                    Bindings.ValueChangedCallback nameCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                    var relName = Il2CppSystem.MemoryExtensions.AsSpan("Name");
                    nameKey = _bindings.Bind(ref rootKey, ref relName, _ownerToken, nameCb);
                    hasNameKey = true;
                    searchScope.AddHandle(nameKey, nameCb);

                    Bindings.ValueChangedCallback finCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref phaseDone) != 0) return;
                        long sentAt = Volatile.Read(ref querySentTicks);
                        if (sentAt == 0) return;
                        if (!TvToBool(v))
                        {
                            Volatile.Write(ref sawSearchingFalse, 1);
                            var prevF = Interlocked.Exchange(ref settleTimer, null);
                            if (prevF != null) prevF.Cancelled = true;
                            return;
                        }
                        long elapsedMs = (System.DateTime.UtcNow.Ticks - sentAt) / TimeSpan.TicksPerMillisecond;
                        int waitAfter = Volatile.Read(ref sawSearchingFalse) != 0
                            ? 60
                            : (elapsedMs < 80 ? 280 : 80);
                        var next = RunDelayed(waitAfter, readClubs);
                        var prev = Interlocked.Exchange(ref settleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                        if (Volatile.Read(ref phaseDone) != 0) next.Cancelled = true;
                    });
                    var relFin = Il2CppSystem.MemoryExtensions.AsSpan("SearchIsFinished");
                    var finKey = _bindings.Bind(ref rootKey, ref relFin, _ownerToken, finCb);
                    searchScope.AddHandle(finKey, finCb);
                }
                catch (Exception ex)
                {
                    _cachedSearchRef = null;
                    Plugin.WriteLog("HandleTeamSearch bind Name/SearchIsFinished warning: " + ex.Message);
                }

                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxSearchReset, searchRef, TypedValue.Null); } catch { }
                if (hasNameKey)
                {
                    try
                    {
                        var resetKey = nameKey;
                        _bindings.Set(ref resetKey, TypedValue.Create(""), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch { }
                }

                RunDelayed(40, () =>
                {
                    if (Volatile.Read(ref phaseDone) != 0) return;
                    if (isCancelled != null && isCancelled())
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup("{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":24,\"count\":0,\"results\":[]}");
                        return;
                    }
                    if (!hasNameKey)
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                        {
                            try { searchScope.Dispose(_bindings); } catch { }
                            RunBoundedDbTableWaveScan((int)DatabaseTableType.Team, q, limit, 1200, isCancelled, onDone);
                        }
                        return;
                    }
                    try
                    {
                        Volatile.Write(ref sawSearchingFalse, 0);
                        Volatile.Write(ref querySentTicks, System.DateTime.UtcNow.Ticks);
                        var qk = nameKey;
                        _bindings.Set(ref qk, TypedValue.Create(q), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch (Exception ex)
                    {
                        _cachedSearchRef = null;
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tableType\":24,\"count\":0,\"results\":[]}}");
                        return;
                    }
                    maxTimer = RunDelayed(2500, readClubs);
                    if (Volatile.Read(ref phaseDone) != 0) maxTimer.Cancelled = true;
                });
            });
        }

        private void RunBoundedDbTableWaveScan(int tableType, string q, int limit, int maxScan, Func<bool> isCancelled, Action<string> onDone)
        {
            const int WaveSize = 64;
            int targetSaveGen = Volatile.Read(ref _saveGeneration);
            var matched = new List<string>(limit);
            int emptyWavesInARow = 0;
            var props = BuildDbTableSearchRowProps(tableType);
            var waveCat = tableType == (int)DatabaseTableType.Person ? EntityCategory.Person : EntityCategory.Club;

            Action finish = () =>
            {
                onDone($"{{\"ok\":true,\"tableType\":{MiniJson.Num(tableType)},\"query\":{MiniJson.Esc(q)},\"count\":{MiniJson.Num(matched.Count)},\"results\":[{string.Join(",", matched)}]}}");
            };

            Action<int> runWave = null;
            runWave = waveStart =>
            {
                if (Volatile.Read(ref _saveGeneration) != targetSaveGen
                    || (isCancelled != null && isCancelled())
                    || matched.Count >= limit
                    || waveStart >= maxScan
                    || emptyWavesInARow >= 2)
                {
                    finish();
                    return;
                }

                int waveEnd = Math.Min(maxScan, waveStart + WaveSize);
                int waveCount = waveEnd - waveStart;
                var waveEntries = new (int dbIdx, long uid, string name, bool isFemale, InteropReference iref)[waveCount];
                int waveRem = waveCount;
                int validInWave = 0;

                Action waveItemDone = () =>
                {
                    if (Interlocked.Decrement(ref waveRem) == 0)
                    {
                        if (Volatile.Read(ref validInWave) == 0)
                            emptyWavesInARow++;
                        else
                            emptyWavesInARow = 0;

                        for (int k = 0; k < waveEntries.Length && matched.Count < limit; k++)
                        {
                            var e = waveEntries[k];
                            if (e.iref == null || string.IsNullOrEmpty(e.name)) continue;
                            bool ok = string.IsNullOrEmpty(q)
                                || e.name.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0
                                || (e.uid > 0 && e.uid.ToString(CultureInfo.InvariantCulture).Contains(q))
                                || e.dbIdx.ToString(CultureInfo.InvariantCulture) == q;
                            if (!ok) continue;

                            string refKey = DbTableTypeHelper.BuildDbRecordRefKey(tableType, e.uid, e.dbIdx);
                            CacheEntity(refKey, e.iref);
                            matched.Add($"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(e.uid)},\"name\":{MiniJson.Esc(e.name)},\"tableType\":{MiniJson.Num(tableType)},\"dbIndex\":{MiniJson.Num(e.dbIdx)},\"isFemale\":{(e.isFemale ? "true" : "false")}}}");
                        }

                        runWave(waveEnd);
                    }
                };

                for (int i = 0; i < waveCount; i++)
                {
                    int slot = i;
                    int dbIdx = waveStart + i;
                    InteropReference r;
                    try { r = CreateDbRecordRef(tableType, dbIdx); }
                    catch { waveItemDone(); continue; }

                    BindObjProps(r, props, 320, false, (vals, _) =>
                    {
                        try
                        {
                            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                            string name = TvToStr(vals.GetValueOrDefault("Name"));
                            if (!string.IsNullOrEmpty(name))
                            {
                                bool isFemale = ResolveIsFemaleFromProps(vals, waveCat);
                                Interlocked.Increment(ref validInWave);
                                waveEntries[slot] = (dbIdx, uid, name, isFemale, r);
                            }
                        }
                        catch { }
                        finally { waveItemDone(); }
                    });
                }
            };

            runWave(0);
        }
    }
}
