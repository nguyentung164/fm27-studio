using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;
using UnityEngine;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        // ==================== Field Write & Reactive Readback ====================
        // [MEDIUM-9] Dual-write safeguard for Color32 fields: bind RgbRed / RgbGreen / RgbBlue under rec.RootKey
        private void TryBindColorRgbKeys(FieldRecord rec)
        {
            if (rec == null || rec.HasRgbKeys || rec.RgbBindAttempted) return;
            rec.RgbBindAttempted = true;
            if (rec.FieldRef == null || !rec.HasRootKey || rec.OwnerScope == null || rec.OwnerScope.IsDisposed) return;

            try
            {
                uint redId = GetCachedPropertyId("RgbRed");
                uint greenId = GetCachedPropertyId("RgbGreen");
                uint blueId = GetCachedPropertyId("RgbBlue");
                if (redId == 0 || greenId == 0 || blueId == 0) return;
                if (!rec.FieldRef.AcceptsProperty(redId)) return;

                var rk = rec.RootKey;
                Bindings.ValueChangedCallback noop = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((_, __) => { });

                var rSpan = Il2CppSystem.MemoryExtensions.AsSpan("RgbRed");
                var gSpan = Il2CppSystem.MemoryExtensions.AsSpan("RgbGreen");
                var bSpan = Il2CppSystem.MemoryExtensions.AsSpan("RgbBlue");

                var rKey = _bindings.Bind(ref rk, ref rSpan, _ownerToken, noop);
                var gKey = _bindings.Bind(ref rk, ref gSpan, _ownerToken, noop);
                var bKey = _bindings.Bind(ref rk, ref bSpan, _ownerToken, noop);

                bool addedR = rec.OwnerScope.AddHandle(rKey, noop);
                bool addedG = addedR && rec.OwnerScope.AddHandle(gKey, noop);
                bool addedB = addedG && rec.OwnerScope.AddHandle(bKey, noop);
                if (addedB)
                {
                    rec.RgbRedKey = rKey;
                    rec.RgbGreenKey = gKey;
                    rec.RgbBlueKey = bKey;
                    rec.HasRgbKeys = true;
                }
                else
                {
                    if (!addedR) { try { var k = rKey; _bindings.Unbind(ref k, noop); } catch { } }
                    if (!addedG) { try { var k = gKey; _bindings.Unbind(ref k, noop); } catch { } }
                    if (!addedB) { try { var k = bKey; _bindings.Unbind(ref k, noop); } catch { } }
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"TryBindColorRgbKeys({rec.Id}) warning: {ex.Message}");
            }
        }

        private void TryWriteColorRgbChannels(FieldRecord rec, byte r, byte g, byte b)
        {
            if (rec == null || rec.FieldRef == null || !rec.HasRootKey || rec.OwnerScope == null || rec.OwnerScope.IsDisposed) return;
            if (!rec.HasRgbKeys && !rec.RgbBindAttempted)
                TryBindColorRgbKeys(rec);
            if (!rec.HasRgbKeys) return;

            try
            {
                var rKey = rec.RgbRedKey;
                var gKey = rec.RgbGreenKey;
                var bKey = rec.RgbBlueKey;
                var flags = Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue;
                _bindings.Set(ref rKey, TypedValue.Create((int)r), flags);
                _bindings.Set(ref gKey, TypedValue.Create((int)g), flags);
                _bindings.Set(ref bKey, TypedValue.Create((int)b), flags);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"TryWriteColorRgbChannels({rec.Id}) warning: {ex.Message}");
            }
        }

        private bool TryReadBoundKitColor(FieldRecord rec, out Color32 color)
        {
            color = default;
            if (!rec.HasPropKey || rec.OwnerScope == null || rec.OwnerScope.IsDisposed) return false;

            var key = rec.PropKey;
            var value = _bindings.Get(ref key);
            if (value == null || value.IsNull) return false;
            var record = value.Get()?.TryCast<DynamicReference>();
            if (record != null && !record.TryGetValue(GetCachedPropertyId("PropertyValue"), out value))
                return false;

            return value != null && !value.IsNull && value.TryGet<Color32>(out color);
        }

        private bool ApplySingleFieldWrite(FieldRecord rec, string valStr, out string err, out string code)
        {
            err = null;
            code = null;
            if (rec == null) { err = "Field not found"; return false; }
            if (rec.IsReadOnly) { err = "Field is read-only"; return false; }
            if ((rec.OwnerSession != null && rec.OwnerSession.IsDisposed) || (rec.OwnerScope != null && rec.OwnerScope.IsDisposed))
            {
                code = "session_evicted";
                err = "Entity session expired; reload the entity";
                return false;
            }
            if (rec.Kind == "ref" || rec.Kind == "null")
            {
                err = "Field type is not directly writable";
                return false;
            }

            try
            {
                TypedValue tv;
                bool isColorWrite = false;
                byte colorR = 0, colorG = 0, colorB = 0;

                if (rec.Kind == "boolean")
                {
                    string t = (valStr ?? "").Trim();
                    bool bv;
                    if (t.Equals("true", StringComparison.OrdinalIgnoreCase) || t == "1") bv = true;
                    else if (t.Equals("false", StringComparison.OrdinalIgnoreCase) || t == "0") bv = false;
                    else { err = $"Invalid boolean value '{valStr}'"; return false; }
                    tv = TypedValue.Create(bv);
                }
                else if (rec.Kind == "number" || rec.Kind == "cash")
                {
                    if (!NumericWriteParser.TryParse(
                        valStr,
                        rec.NumericKindName,
                        rec.NumericTypeName,
                        out var writeKind,
                        out long sv,
                        out ulong uv,
                        out double dv,
                        out err))
                    {
                        return false;
                    }

                    switch (writeKind)
                    {
                        case NumericWriteKind.Double: tv = TypedValue.Create(dv); break;
                        case NumericWriteKind.UInt32: tv = TypedValue.Create((uint)uv); break;
                        case NumericWriteKind.UInt64: tv = TypedValue.Create(uv); break;
                        case NumericWriteKind.Int32: tv = TypedValue.Create((int)sv); break;
                        case NumericWriteKind.Int64: tv = TypedValue.Create(sv); break;
                        default:
                            err = $"Invalid numeric value '{valStr}'";
                            return false;
                    }
                }
                else if (rec.Kind == "string")
                {
                    tv = TypedValue.Create(valStr ?? "");
                }
                else if (rec.Kind == "date")
                {
                    if (rec.DateTypeName == "SI.Core.DateTime")
                    {
                        err = "SI.Core.DateTime field is read-only";
                        return false;
                    }
                    if (!DateWriteHelper.TryParseIsoDate(valStr, out int y, out int m, out int d, out err))
                        return false;
                    var gd = new FM.GamePlugin.GameDate(new Il2CppSystem.DateTime(y, m, d));
                    tv = TypedValue.Create<FM.GamePlugin.GameDate>(gd);
                }
                else if (rec.Kind == "color")
                {
                    if (!ColorWriteHelper.TryParseHexColor(valStr, out colorR, out colorG, out colorB, out err))
                        return false;
                    byte alpha = 255;
                    if (rec.IsKitColor)
                    {
                        if (!TryReadBoundKitColor(rec, out var originalColor))
                        {
                            err = "FM27 did not return the current kit colour";
                            return false;
                        }
                        alpha = originalColor.a;
                    }
                    isColorWrite = true;
                    tv = TypedValue.Create<Color32>(new Color32(colorR, colorG, colorB, alpha));
                }
                else
                {
                    err = "Field type is not directly writable";
                    return false;
                }

                TouchSession(rec.OwnerSession);

                // [C-1] For DynamicReference fields, clone origDynRef, update PropertyValue, and write back to rec.PropKey!
                if (rec.IsDynamicRef || rec.HasInnerValueKey)
                {
                    if (!rec.HasPropKey)
                    {
                        err = "Field has no bound PropertyValue key";
                        return false;
                    }

                    var pk = rec.PropKey;
                    var outerTv = _bindings.Get(ref pk);
                    DynamicReference origDynRef = null;
                    try { origDynRef = outerTv?.Get()?.TryCast<DynamicReference>(); } catch { }

                    uint pvPropId = GetCachedPropertyId("PropertyValue");
                    if (pvPropId != 0)
                    {
                        var updatedDynRef = origDynRef != null ? new DynamicReference(origDynRef) : new DynamicReference();
                        updatedDynRef[pvPropId] = tv;
                        if (isColorWrite && origDynRef != null)
                        {
                            uint rId = GetCachedPropertyId("RgbRed");
                            uint gId = GetCachedPropertyId("RgbGreen");
                            uint bId = GetCachedPropertyId("RgbBlue");
                            if (rId != 0 && origDynRef.ContainsKey(rId)) updatedDynRef[rId] = TypedValue.Create((int)colorR);
                            if (gId != 0 && origDynRef.ContainsKey(gId)) updatedDynRef[gId] = TypedValue.Create((int)colorG);
                            if (bId != 0 && origDynRef.ContainsKey(bId)) updatedDynRef[bId] = TypedValue.Create((int)colorB);
                        }
                        _bindings.Set(ref pk, TypedValue.Create(updatedDynRef), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                        if (isColorWrite) TryWriteColorRgbChannels(rec, colorR, colorG, colorB);
                        return true;
                    }
                    else if (rec.HasInnerValueKey)
                    {
                        Plugin.WriteLog($"ApplySingleFieldWrite warning: PropertyIdentifierSet could not resolve 'PropertyValue' for {rec.Id}; falling back to InnerValueKey.");
                        var ik = rec.InnerValueKey;
                        _bindings.Set(ref ik, tv, Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                        if (isColorWrite) TryWriteColorRgbChannels(rec, colorR, colorG, colorB);
                        return true;
                    }
                    else
                    {
                        err = "Cannot resolve DynamicReference PropertyValue identifier";
                        return false;
                    }
                }
                else if (rec.HasPropKey)
                {
                    var k = rec.PropKey;
                    _bindings.Set(ref k, tv, Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    if (isColorWrite) TryWriteColorRgbChannels(rec, colorR, colorG, colorB);
                    return true;
                }
                else
                {
                    err = "Field has no bound PropertyValue key";
                    return false;
                }
            }
            catch (Exception ex) { err = ex.Message; return false; }
        }

        private void ReadBackFieldSync(FieldRecord rec, string fallbackVal, out string currentVal, out string currentDisplay)
        {
            string defaultVal = rec != null && rec.Kind == "boolean" ? NormalizeBoolStr(fallbackVal) : (fallbackVal ?? "");
            currentVal = defaultVal;
            currentDisplay = defaultVal;

            if (rec == null
                || (rec.OwnerSession != null && rec.OwnerSession.IsDisposed)
                || (rec.OwnerScope != null && rec.OwnerScope.IsDisposed))
                return;

            if (rec.IsDynamicRef || rec.HasInnerValueKey)
            {
                TypedValue bestPv = null;
                TypedValue bestDv = null;

                if (rec.HasPropKey)
                {
                    try
                    {
                        var pk = rec.PropKey;
                        var outerTv = _bindings.Get(ref pk);
                        if (outerTv != null && !outerTv.IsNull)
                        {
                            var dynRef = outerTv.Get()?.TryCast<DynamicReference>();
                            if (dynRef != null)
                            {
                                uint pvId = GetCachedPropertyId("PropertyValue");
                                uint dvId = GetCachedPropertyId("DisplayValue");
                                if (pvId != 0) dynRef.TryGetValue(pvId, out bestPv);
                                if (dvId != 0) dynRef.TryGetValue(dvId, out bestDv);
                            }
                            else if (outerTv.TryCast<NumericTypedValue>() != null)
                            {
                                currentVal = FormatFieldValue(rec.Kind, outerTv, fallbackVal);
                                currentDisplay = currentVal;
                                rec.Value = currentVal;
                                rec.DisplayValue = currentDisplay;
                                return;
                            }
                        }
                    }
                    catch { }
                }

                if ((bestPv == null || bestPv.IsNull) && rec.HasInnerValueKey)
                {
                    try { var ik = rec.InnerValueKey; bestPv = _bindings.Get(ref ik); } catch { }
                }
                if ((bestDv == null || bestDv.IsNull) && rec.HasInnerDisplayKey)
                {
                    try { var dk = rec.InnerDisplayKey; bestDv = _bindings.Get(ref dk); } catch { }
                }

                if (bestPv != null && !bestPv.IsNull)
                    currentVal = FormatFieldValue(rec.Kind, bestPv, fallbackVal);

                currentDisplay = currentVal;
                if (bestDv != null && !bestDv.IsNull)
                {
                    string disp = TvToStr(bestDv);
                    if (!string.IsNullOrEmpty(disp)) currentDisplay = disp;
                }
            }
            else if (rec.HasPropKey)
            {
                try
                {
                    var pk = rec.PropKey;
                    var tv = _bindings.Get(ref pk);
                    if (tv != null && !tv.IsNull)
                        currentVal = FormatFieldValue(rec.Kind, tv, fallbackVal);
                    currentDisplay = currentVal;
                }
                catch { }
            }

            rec.Value = currentVal;
            rec.DisplayValue = currentDisplay;
        }

        // [HIGH-7] Reactive write settle:
        // - Primitive writes silently accept when unclamped -> 140ms silent-accept window, extending 80ms post-callback if C++ clamps (max 450ms)
        // - DynamicReference writes receive real C++ OnChannelDataChanged echo on propCb -> 180ms hit-1 grace, 60ms post-echo debounce (max 450ms)
        private void WaitForWriteSettle(List<FieldRecord> writtenRecs, Action onSettled)
        {
            if (writtenRecs == null || writtenRecs.Count == 0)
            {
                onSettled();
                return;
            }

            bool batchHasDynamic = WriteSettlePolicy.HasAnyDynamicRecord(writtenRecs);
            int maxTimeoutMs = WriteSettlePolicy.GetInitialMaxTimeoutMs(batchHasDynamic);
            long startTicks = System.DateTime.UtcNow.Ticks;

            int done = 0;
            int count = writtenRecs.Count;
            var hitCounts = new int[count];
            var observers = new Action[count];
            DelayedTask maxTimer = null;
            DelayedTask debounceTimer = null;

            Action finish = () =>
            {
                if (Interlocked.Exchange(ref done, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevDb = Interlocked.Exchange(ref debounceTimer, null);
                if (prevDb != null) prevDb.Cancelled = true;
                for (int i = 0; i < count; i++)
                    writtenRecs[i]?.ClearWriteObserver(observers[i]);
                onSettled();
            };

            Action<int> scheduleDebounce = delayMs =>
            {
                if (Volatile.Read(ref done) != 0) return;
                var next = RunDelayed(Math.Max(0, delayMs), finish);
                var prev = Interlocked.Exchange(ref debounceTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref done) != 0) next.Cancelled = true;
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                bool isDynRec = WriteSettlePolicy.IsDynamicRecord(writtenRecs[idx]);
                observers[idx] = () =>
                {
                    if (Volatile.Read(ref done) != 0) return;
                    int hits = Interlocked.Increment(ref hitCounts[idx]);
                    int elapsedMs = (int)((System.DateTime.UtcNow.Ticks - startTicks) / TimeSpan.TicksPerMillisecond);
                    int delay = WriteSettlePolicy.ComputeNextDelayMs(batchHasDynamic, isDynRec, hits, elapsedMs);
                    scheduleDebounce(delay);
                };
                writtenRecs[idx]?.SetWriteObserver(observers[idx]);
            }

            if (!batchHasDynamic)
            {
                // Snappy 140ms silent-accept window for primitive writes (extended to 80ms post-callback if C++ clamps!)
                scheduleDebounce(WriteSettlePolicy.GetSilentAcceptWindowMs(false));
            }

            maxTimer = RunDelayed(maxTimeoutMs, finish);
            if (Volatile.Read(ref done) != 0) maxTimer.Cancelled = true;
        }

        // ==================== [v6.0.5] Targeted In-Place Field Handle Refresh ====================
        // FM27 C++ invalidates all EditorFieldReference handles in an EditorReference after the 1st write.
        // Re-arming the target field's handle via EventFmxRefreshIgeProperties + targeted section walk
        // allows unlimited sequential & batch writes on the same EntitySession with 100% C++ persistence.
        private static bool IsFieldSessionEvicted(FieldRecord rec)
        {
            if (rec == null) return true;
            if (rec.OwnerSession != null && rec.OwnerSession.IsDisposed) return true;
            if (rec.IsTableCell && rec.OwnerScope != null && rec.OwnerScope.IsDisposed) return true;
            return false;
        }

        private bool NeedsFieldHandleRefresh(FieldRecord rec)
        {
            if (rec == null || rec.IsTableCell || rec.OwnerSession == null || rec.OwnerSession.IsDisposed)
                return false;
            return rec.OwnerSession.NeedsWriteRefresh
                || rec.OwnerSession.SessionId != Volatile.Read(ref _activeEditorSessionId)
                || rec.OwnerScope == null
                || rec.OwnerScope.IsDisposed
                || !ReferenceEquals(rec.OwnerScope, rec.OwnerSession.Scope);
        }

        private void RebindSingleFieldIntoRecord(
            EditorFieldReference freshFieldRef,
            EditorReference freshEditorRef,
            BindingScope freshScope,
            FieldRecord targetRec,
            Action<bool, string> onDone)
        {
            if (freshFieldRef == null || targetRec == null || targetRec.OwnerSession == null
                || targetRec.OwnerSession.IsDisposed || freshScope == null || freshScope.IsDisposed)
            {
                onDone(false, "Entity session expired; reload the entity");
                return;
            }

            string rootName = $"fm27s_{Interlocked.Increment(ref _tempCounter)}";
            Bindings.Key rootKey;
            try
            {
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(freshFieldRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
            }
            catch (Exception ex)
            {
                onDone(false, "Failed to bind refreshed field root: " + ex.Message);
                return;
            }

            Bindings.Key propKey = default;
            bool hasPropKey = false;
            Bindings.ValueChangedCallback propCb = null;
            int phaseDone = 0;
            TypedValue pvVal = null;
            int pvCbCount = 0;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;

            Action cleanup = () =>
            {
                if (hasPropKey && propCb != null)
                {
                    try { var pk = propKey; _bindings.Unbind(ref pk, propCb); } catch { }
                    hasPropKey = false;
                }
                try { var rk = rootKey; _bindings.Remove(ref rk); } catch { }
            };

            Action finishPhase = () =>
            {
                if (Interlocked.Exchange(ref phaseDone, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSt = Interlocked.Exchange(ref settleTimer, null);
                if (prevSt != null) prevSt.Cancelled = true;

                if (pvVal == null && hasPropKey)
                {
                    try { var pk = propKey; var v = _bindings.Get(ref pk); if (v != null && !v.IsNull) pvVal = v; } catch { }
                }

                if (targetRec.OwnerSession.IsDisposed || freshScope.IsDisposed || !hasPropKey)
                {
                    cleanup();
                    onDone(false, "Entity session expired during refresh");
                    return;
                }

                DynamicReference dynRef = null;
                bool isDyn = false;
                if (pvVal != null && !pvVal.IsNull)
                {
                    try
                    {
                        if (pvVal.DataType != null && pvVal.DataType.Name == "DynamicReference")
                        {
                            isDyn = true;
                            dynRef = pvVal.Get()?.TryCast<DynamicReference>();
                        }
                    }
                    catch { }
                }

                Bindings.Key innerPvKey = default, innerDvKey = default;
                bool hasInnerPvKey = false, hasInnerDvKey = false;
                Bindings.ValueChangedCallback innerPvCb = null, innerDvCb = null;

                if (isDyn && dynRef != null)
                {
                    uint pvId = GetCachedPropertyId("PropertyValue");
                    uint dvId = GetCachedPropertyId("DisplayValue");
                    bool hasPv = false, hasDv = false;
                    try
                    {
                        hasPv = pvId != 0 && dynRef.ContainsKey(pvId);
                        hasDv = dvId != 0 && dynRef.ContainsKey(dvId);
                    }
                    catch { }

                    if (hasPv)
                    {
                        try
                        {
                            innerPvCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                            var relPv = Il2CppSystem.MemoryExtensions.AsSpan("PropertyValue");
                            innerPvKey = _bindings.Bind(ref propKey, ref relPv, _ownerToken, innerPvCb);
                            hasInnerPvKey = true;
                        }
                        catch { hasInnerPvKey = false; }
                    }
                    if (hasDv)
                    {
                        try
                        {
                            innerDvCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                            var relDv = Il2CppSystem.MemoryExtensions.AsSpan("DisplayValue");
                            innerDvKey = _bindings.Bind(ref propKey, ref relDv, _ownerToken, innerDvCb);
                            hasInnerDvKey = true;
                        }
                        catch { hasInnerDvKey = false; }
                    }
                }

                bool registered = freshScope.AddRoot(rootKey)
                    && freshScope.AddHandle(propKey, propCb)
                    && (!hasInnerPvKey || freshScope.AddHandle(innerPvKey, innerPvCb))
                    && (!hasInnerDvKey || freshScope.AddHandle(innerDvKey, innerDvCb));

                if (!registered)
                {
                    if (hasInnerDvKey && innerDvCb != null) { try { var k = innerDvKey; _bindings.Unbind(ref k, innerDvCb); } catch { } }
                    if (hasInnerPvKey && innerPvCb != null) { try { var k = innerPvKey; _bindings.Unbind(ref k, innerPvCb); } catch { } }
                    cleanup();
                    onDone(false, "Failed to register refreshed field binding");
                    return;
                }

                targetRec.FieldRef = freshFieldRef;
                targetRec.EditorRef = freshEditorRef;
                targetRec.OwnerScope = freshScope;
                targetRec.RootKey = rootKey;
                targetRec.HasRootKey = true;
                targetRec.PropKey = propKey;
                targetRec.HasPropKey = true;
                targetRec.IsDynamicRef = isDyn || targetRec.IsDynamicRef;
                targetRec.InnerValueKey = innerPvKey;
                targetRec.HasInnerValueKey = hasInnerPvKey;
                targetRec.InnerDisplayKey = innerDvKey;
                targetRec.HasInnerDisplayKey = hasInnerDvKey;
                targetRec.HasRgbKeys = false;
                targetRec.RgbBindAttempted = false;
                string newPid = SafePersistentId(freshFieldRef);
                if (!string.IsNullOrEmpty(newPid)) targetRec.FieldPersistentId = newPid;
                if (targetRec.Kind == "color") TryBindColorRgbKeys(targetRec);
                targetRec.OwnerSession.NeedsWriteRefresh = false;

                onDone(true, null);
            };

            propCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
            {
                if (Volatile.Read(ref phaseDone) != 0)
                {
                    targetRec.NotifyChanged();
                    return;
                }
                pvCbCount++;
                if (v != null && !v.IsNull)
                {
                    pvVal = v;
                    bool settled = LeafSettleHelper.ShouldMarkSettledOnCallback(IsSettledValue(v), IsLikelyLeafPlaceholder(v), pvCbCount);
                    if (settled)
                    {
                        var next = RunDelayed(35, finishPhase);
                        var prev = Interlocked.Exchange(ref settleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                    }
                }
            });

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("PropertyValue");
                propKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, propCb);
                hasPropKey = true;
                var imm = _bindings.Get(ref propKey);
                if (imm != null && !imm.IsNull) pvVal = imm;
            }
            catch (Exception ex)
            {
                cleanup();
                onDone(false, "Failed to bind refreshed PropertyValue: " + ex.Message);
                return;
            }

            maxTimer = RunDelayed(650, finishPhase);
            if (Volatile.Read(ref phaseDone) != 0) maxTimer.Cancelled = true;
        }

        private void EnqueueSerializedWrite(Action<Action> work)
        {
            Action run = () =>
            {
                int released = 0;
                DelayedTask watchdog = null;
                Action release = () =>
                {
                    if (Interlocked.Exchange(ref released, 1) != 0) return;
                    var wd = Interlocked.Exchange(ref watchdog, null);
                    if (wd != null) wd.Cancelled = true;
                    if (_writeQueue.Count > 0)
                    {
                        var next = _writeQueue.Dequeue();
                        _mainQueue.Enqueue(next);
                    }
                    else
                    {
                        _writeBusy = false;
                    }
                };

                watchdog = RunDelayed(26000, () =>
                {
                    if (Volatile.Read(ref released) != 0) return;
                    Plugin.WriteLog("EnqueueSerializedWrite watchdog released stalled write slot after 26s");
                    release();
                });

                try
                {
                    work(release);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("EnqueueSerializedWrite exception: " + ex);
                    release();
                }
            };

            if (_writeBusy)
            {
                _writeQueue.Enqueue(run);
            }
            else
            {
                _writeBusy = true;
                run();
            }
        }

        private void RefreshFieldHandleForWrite(FieldRecord targetRec, Action<bool, string> onDone, bool forceFullRefresh = false)
        {
            if (IsFieldSessionEvicted(targetRec))
            {
                onDone(false, "Entity session expired; reload the entity");
                return;
            }
            if (targetRec.IsTableCell)
            {
                onDone(true, null);
                return;
            }

            var session = targetRec.OwnerSession;
            var ownerRef = targetRec.OwnerRef ?? session?.OwnerRef;
            if (session == null || ownerRef == null)
            {
                onDone(false, "Entity owner reference unavailable");
                return;
            }

            var freshScope = new BindingScope();
            int refreshFinished = 0;
            Action<bool, string> finishRefresh = (ok, err) =>
            {
                if (Interlocked.Exchange(ref refreshFinished, 1) != 0) return;
                if (ok)
                {
                    if (!session.CommitScope(freshScope, _bindings))
                    {
                        try { freshScope.Dispose(_bindings); } catch { }
                        onDone(false, "Entity session expired during refresh");
                        return;
                    }
                    Volatile.Write(ref _activeEditorSessionId, session.SessionId);
                    onDone(true, null);
                }
                else
                {
                    try { freshScope.Dispose(_bindings); } catch { }
                    // [v6.0.6] Automatic escalation: if fast path fails (unfocused frame hitch or stale EditorRef),
                    // retry ONCE with full fresh ownerRef.Editor + 300ms settle + full walk before ever failing!
                    if (!forceFullRefresh && !session.IsDisposed)
                    {
                        Plugin.WriteLog($"RefreshFieldHandleForWrite fast-path miss for '{targetRec.Name}' ({err}); escalating to full refresh");
                        RefreshFieldHandleForWrite(targetRec, onDone, true);
                        return;
                    }
                    onDone(false, err);
                }
            };

            int refreshSaveGen = Volatile.Read(ref _saveGeneration);

            Action<EditorReference> proceedWithEditor = freshEditor =>
            {
                if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                {
                    finishRefresh(false, "Entity session expired during refresh");
                    return;
                }
                if (freshEditor == null)
                {
                    finishRefresh(false, "EditorReference unavailable during refresh");
                    return;
                }
                session.EditorRef = freshEditor;

                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, freshEditor, TypedValue.Create((uint)EditorMode.AllSections));
                }
                catch (Exception ex) { Plugin.WriteLog("RefreshFieldHandleForWrite RefreshIgeProperties warning: " + ex.Message); }

                int postEventDelayMs = forceFullRefresh ? 300 : 140;
                int topListReadTry = 0;
                Action readTopSections = null;
                readTopSections = () =>
                {
                    if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                    {
                        finishRefresh(false, "Entity session expired during refresh");
                        return;
                    }

                    string grp = !string.IsNullOrEmpty(targetRec.SectionGroup) ? targetRec.SectionGroup : "Sections";
                    BindObjProps(freshEditor, new List<string> { grp }, forceFullRefresh ? 750 : 550, true, (edVals, __) =>
                    {
                        if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                        {
                            finishRefresh(false, "Entity session expired during refresh");
                            return;
                        }

                        var topList = edVals.TryGetValue(grp, out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                        if (topList.Count == 0)
                        {
                            // Wait once more without firing a duplicate EventFmxRefreshIgeProperties (avoids FM27's 4.5s blank-name guard!)
                            if (topListReadTry == 0)
                            {
                                topListReadTry = 1;
                                RunDelayed(220, readTopSections);
                                return;
                            }
                            finishRefresh(false, "No sections returned during field refresh");
                            return;
                        }

                        // Fallback full/targeted section walk WITH instant pidMatch short-circuit
                        Action runFallbackWalk = () =>
                        {
                            if (targetRec.IsKitField)
                            {
                                finishRefresh(false, "Kit field changed; reload the club before editing");
                                return;
                            }
                            EditorFieldReference pidMatch = null;
                            var nameCandidates = new List<(int order, EditorFieldReference fRef)>();
                            int candSeq = 0;
                            var candLock = new object();
                            int shortCircuited = 0;

                            Action pickAndBind = () =>
                            {
                                if (Interlocked.Exchange(ref shortCircuited, 1) != 0) return;
                                EditorFieldReference chosen = Volatile.Read(ref pidMatch);
                                if (chosen == null)
                                {
                                    lock (candLock)
                                    {
                                        if (nameCandidates.Count > 0)
                                        {
                                            nameCandidates.Sort((a, b) => a.order.CompareTo(b.order));
                                            int occ = Math.Max(0, Math.Min(targetRec.PathNameOccurrence, nameCandidates.Count - 1));
                                            chosen = nameCandidates[occ].fRef;
                                        }
                                    }
                                }
                                if (chosen == null)
                                {
                                    finishRefresh(false, $"Could not locate refreshed field '{targetRec.Name}'");
                                    return;
                                }
                                RebindSingleFieldIntoRecord(chosen, freshEditor, freshScope, targetRec, finishRefresh);
                            };

                            Action<List<EditorFieldReference>, string, int, HashSet<string>, bool, Action> walkTargeted = null;
                            walkTargeted = (sections, pathPrefix, depth, ancestors, strictPath, walkDone) =>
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
                                    toWalk.Add((sRef, spid));
                                }
                                if (toWalk.Count == 0) { walkDone(); return; }

                                int rem = toWalk.Count;
                                Action oneDone = () => { if (Interlocked.Decrement(ref rem) == 0) walkDone(); };

                                for (int i = 0; i < toWalk.Count; i++)
                                {
                                    var secRef = toWalk[i].secRef;
                                    string spid = toWalk[i].spid;
                                    BindObjProps(secRef, new List<string> { "Name", "Fields", "Sections", "SegmentedSections" }, 450, true, (sVals, ___) =>
                                    {
                                        bool delegated = false;
                                        try
                                        {
                                            if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref shortCircuited) != 0) return;

                                            string secName = TvToStr(sVals.GetValueOrDefault("Name"));
                                            string curPath = string.IsNullOrEmpty(pathPrefix) ? secName : (string.IsNullOrEmpty(secName) ? pathPrefix : $"{pathPrefix} > {secName}");

                                            if (strictPath && !WriteRefreshPathHelper.IsPathAncestorOrMatch(curPath, targetRec.PathLabel))
                                                return;

                                            var fields = sVals.TryGetValue("Fields", out var ftv) ? ExtractRefList(ftv) : new List<EditorFieldReference>();
                                            var subSecs = sVals.TryGetValue("Sections", out var subtv) ? ExtractRefList(subtv) : new List<EditorFieldReference>();
                                            var segSecs = sVals.TryGetValue("SegmentedSections", out var segtv) ? ExtractRefList(segtv) : new List<EditorFieldReference>();

                                            bool exactPath = string.IsNullOrEmpty(targetRec.PathLabel)
                                                || string.Equals(curPath, targetRec.PathLabel, StringComparison.OrdinalIgnoreCase);

                                            // Instant PersistentId match -> short-circuit immediately without waiting for sibling sections!
                                            if (fields.Count > 0 && !string.IsNullOrEmpty(targetRec.FieldPersistentId))
                                            {
                                                for (int j = 0; j < fields.Count; j++)
                                                {
                                                    var lf = fields[j];
                                                    if (lf != null && string.Equals(SafePersistentId(lf), targetRec.FieldPersistentId, StringComparison.Ordinal))
                                                    {
                                                        if (Interlocked.CompareExchange(ref pidMatch, lf, null) == null)
                                                            pickAndBind();
                                                        return;
                                                    }
                                                }
                                            }

                                            bool inspectNames = fields.Count > 0 && (exactPath || !strictPath) && !string.IsNullOrEmpty(targetRec.Name);
                                            var children = new List<EditorFieldReference>(subSecs.Count + segSecs.Count);
                                            children.AddRange(subSecs);
                                            children.AddRange(segSecs);
                                            bool walkChildren = children.Count > 0 && depth < 4;

                                            int branches = (inspectNames ? 1 : 0) + (walkChildren ? 1 : 0);
                                            if (branches == 0) return;
                                            delegated = true;
                                            Action bDone = () => { if (Interlocked.Decrement(ref branches) == 0) oneDone(); };

                                            if (inspectNames)
                                            {
                                                int lCount = Math.Min(fields.Count, MaxLeavesPerSection);
                                                int lRem = lCount;
                                                Action lDone = () => { if (Interlocked.Decrement(ref lRem) == 0) bDone(); };
                                                for (int j = 0; j < lCount; j++)
                                                {
                                                    var lf = fields[j];
                                                    int seqSlot = Interlocked.Increment(ref candSeq);
                                                    if (lf == null) { lDone(); continue; }
                                                    BindObjProps(lf, new List<string> { "Name" }, 300, false, (nv, ____) =>
                                                    {
                                                        try
                                                        {
                                                            string nm = TvToStr(nv.GetValueOrDefault("Name"));
                                                            if (string.Equals(nm, targetRec.Name, StringComparison.OrdinalIgnoreCase))
                                                            {
                                                                lock (candLock) nameCandidates.Add((seqSlot, lf));
                                                            }
                                                        }
                                                        catch { }
                                                        finally { lDone(); }
                                                    });
                                                }
                                            }

                                            if (walkChildren)
                                            {
                                                var nextAnc = new HashSet<string>(ancestors, StringComparer.Ordinal);
                                                if (!string.IsNullOrEmpty(spid)) nextAnc.Add(spid);
                                                walkTargeted(children, curPath, depth + 1, nextAnc, strictPath, bDone);
                                            }
                                        }
                                        catch (Exception ex) { Plugin.WriteLog("RefreshFieldHandleForWrite walk error: " + ex.Message); }
                                        finally { if (!delegated) oneDone(); }
                                    }, freshScope);
                                }
                            };

                            walkTargeted(topList, "", 0, new HashSet<string>(StringComparer.Ordinal), true, () =>
                            {
                                if (Volatile.Read(ref shortCircuited) != 0) return;
                                bool found;
                                lock (candLock) found = Volatile.Read(ref pidMatch) != null || nameCandidates.Count > 0;
                                if (found)
                                {
                                    pickAndBind();
                                }
                                else
                                {
                                    walkTargeted(topList, "", 0, new HashSet<string>(StringComparer.Ordinal), false, pickAndBind);
                                }
                            });
                        };

                        // [v6.0.6] O(depth) Direct Tree-Coordinate Fast-Path (also works on full refresh even if FM27 blanks Names):
                        // Jump straight to targetRec.TreeHops -> targetRec.LeafIndex, binding ONLY 1 property per hop!
                        var hops = targetRec.TreeHops;
                        if (hops != null && hops.Length > 0 && targetRec.LeafIndex >= 0
                            && hops[0].Index >= 0 && hops[0].Index < topList.Count && topList[hops[0].Index] != null)
                        {
                            Action<EditorFieldReference, int> jumpHop = null;
                            jumpHop = (curSec, hopIdx) =>
                            {
                                if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                                {
                                    finishRefresh(false, "Entity session expired during refresh");
                                    return;
                                }

                                if (hopIdx >= hops.Length)
                                {
                                    // Final section node: bind ONLY "Fields" (1 property, settles in ~30ms!)
                                    BindObjProps(curSec, new List<string> { "Fields" }, 350, true, (fv, ___) =>
                                    {
                                        if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                                        {
                                            finishRefresh(false, "Entity session expired during refresh");
                                            return;
                                        }
                                        var fields = fv.TryGetValue("Fields", out var ftv) ? ExtractRefList(ftv) : new List<EditorFieldReference>();
                                        if (fields.Count == 0)
                                        {
                                            runFallbackWalk();
                                            return;
                                        }

                                        // Check exact leaf index first, then scan this leaf list for exact PID (0ms!)
                                        EditorFieldReference candidate = (targetRec.LeafIndex >= 0 && targetRec.LeafIndex < fields.Count)
                                            ? fields[targetRec.LeafIndex]
                                            : null;

                                        if (targetRec.IsKitField)
                                        {
                                            if (candidate == null) { runFallbackWalk(); return; }
                                            BindObjProps(candidate, new List<string> { "Name", "Type", "IsReadOnly" }, 350, false, (metadata, ____) =>
                                            {
                                                var typeValue = metadata.GetValueOrDefault("Type");
                                                int? type = KitTableExclusionHelper.ParseFieldType(TvToLong(typeValue), TvToStr(typeValue));
                                                if (type != targetRec.FieldType
                                                    || TvToBool(metadata.GetValueOrDefault("IsReadOnly"))
                                                    || !string.Equals(TvToStr(metadata.GetValueOrDefault("Name")), targetRec.Name, StringComparison.Ordinal))
                                                {
                                                    runFallbackWalk();
                                                    return;
                                                }
                                                RebindSingleFieldIntoRecord(candidate, freshEditor, freshScope, targetRec, finishRefresh);
                                            });
                                            return;
                                        }

                                        if (!string.IsNullOrEmpty(targetRec.FieldPersistentId))
                                        {
                                            if (candidate != null && string.Equals(SafePersistentId(candidate), targetRec.FieldPersistentId, StringComparison.Ordinal))
                                            {
                                                RebindSingleFieldIntoRecord(candidate, freshEditor, freshScope, targetRec, finishRefresh);
                                                return;
                                            }
                                            for (int j = 0; j < fields.Count; j++)
                                            {
                                                var lf = fields[j];
                                                if (lf != null && string.Equals(SafePersistentId(lf), targetRec.FieldPersistentId, StringComparison.Ordinal))
                                                {
                                                    targetRec.LeafIndex = j;
                                                    RebindSingleFieldIntoRecord(lf, freshEditor, freshScope, targetRec, finishRefresh);
                                                    return;
                                                }
                                            }
                                        }

                                        // PID absent or rotated: verify single candidate's Name in 1 tiny bind (~30ms)
                                        if (candidate != null && !string.IsNullOrEmpty(targetRec.Name))
                                        {
                                            BindObjProps(candidate, new List<string> { "Name" }, 250, false, (nv, ____) =>
                                            {
                                                string nm = TvToStr(nv.GetValueOrDefault("Name"));
                                                if (string.Equals(nm, targetRec.Name, StringComparison.OrdinalIgnoreCase))
                                                {
                                                    RebindSingleFieldIntoRecord(candidate, freshEditor, freshScope, targetRec, finishRefresh);
                                                }
                                                else
                                                {
                                                    runFallbackWalk();
                                                }
                                            });
                                            return;
                                        }

                                        runFallbackWalk();
                                    }, freshScope);
                                    return;
                                }

                                string nextProp = !string.IsNullOrEmpty(hops[hopIdx].ListProp) ? hops[hopIdx].ListProp : "Sections";
                                int nextIdx = hops[hopIdx].Index;
                                var hop = hops[hopIdx - 1];
                                bool checkKitNode = targetRec.IsKitField && hop.KitNodeName != null;
                                var props = new List<string> { nextProp };
                                if (checkKitNode)
                                {
                                    props.Add("Name");
                                    props.Add("IsReadOnly");
                                    if (hop.ListProp == "Rows") props.Add("RowName");
                                }
                                BindObjProps(curSec, props, 350, true, (sv, ___) =>
                                {
                                    if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                                    {
                                        finishRefresh(false, "Entity session expired during refresh");
                                        return;
                                    }
                                    if (checkKitNode && (TvToBool(sv.GetValueOrDefault("IsReadOnly"))
                                        || !string.Equals(hop.ListProp == "Rows" ? ReadKitRowName(sv) : TvToStr(sv.GetValueOrDefault("Name")), hop.KitNodeName, StringComparison.Ordinal)))
                                    {
                                        runFallbackWalk();
                                        return;
                                    }
                                    var nextList = sv.TryGetValue(nextProp, out var ntv) ? ExtractRefList(ntv) : new List<EditorFieldReference>();
                                    if (nextIdx >= 0 && nextIdx < nextList.Count && nextList[nextIdx] != null)
                                    {
                                        jumpHop(nextList[nextIdx], hopIdx + 1);
                                    }
                                    else
                                    {
                                        runFallbackWalk();
                                    }
                                }, freshScope);
                            };

                            jumpHop(topList[hops[0].Index], 1);
                        }
                        else
                        {
                            runFallbackWalk();
                        }
                    }, freshScope, SectionsSettleDebounceMs);
                };

                RunDelayed(postEventDelayMs, readTopSections);
            };

            // [v6.0.6] Reuse cached session.EditorRef on fast path (saves ~60-100ms); re-bind ownerRef.Editor on full refresh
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

        // [v6.0.6 + v6.1.0] Shared single-field commit:
        // 1) Hybrid Native-RAM Turbo Fast Path (<0.1ms) for verified flat numeric Person fields (zero hardcoded RVAs, triple safety gate)
        // 2) Automatic Native Bridge fallback with handle refresh & silent-drop self-healing retry
        private void ExecuteFieldWriteWithAutoHeal(
            FieldRecord rec,
            string val,
            Action<bool, string, string, string, string> onDone)
        {
            if (IsFieldSessionEvicted(rec))
            {
                onDone(false, "", "", "Entity session expired; reload the entity", "session_evicted");
                return;
            }

            if (rec.IsTableCell && rec.OwnerSession != null
                && (rec.OwnerSession.NeedsWriteRefresh || rec.OwnerSession.SessionId != Volatile.Read(ref _activeEditorSessionId)))
            {
                onDone(false, "", "", "Table cell session requires refresh; reload the table", "session_evicted");
                return;
            }

            if (MoneyOverflowGuard.TryDetectOverflow(rec?.Kind, rec?.Name, val, out string overflowErr))
            {
                onDone(false, "", "", overflowErr, "money_overflow");
                return;
            }

            if (_ramEngine.TryWriteField(rec, val, out var ramRes))
            {
                if (rec.OwnerSession != null)
                {
                    rec.OwnerSession.NeedsWriteRefresh = true;
                    ScheduleDebouncedRamUiRefresh(rec.OwnerSession);
                }
                onDone(true, ramRes.WrittenValue, ramRes.DisplayValue, null, null);
                return;
            }

            if (string.Equals(ramRes.FallbackReason, "human_manager_locked_zero", StringComparison.Ordinal))
            {
                onDone(false, "0", "0", $"FM27 khóa chỉ số '{rec.Name}' ở mức 0 trên HLV trưởng (chỉ đọc)", "write_rejected");
                return;
            }

            string preVal = rec.Value ?? "";

            Action<int> runAttempt = null;
            runAttempt = attempt =>
            {
                if (IsFieldSessionEvicted(rec))
                {
                    onDone(false, "", "", "Entity session expired; reload the entity", "session_evicted");
                    return;
                }

                Action doApply = () =>
                {
                    if (!ApplySingleFieldWrite(rec, val, out var err, out var errCode))
                    {
                        bool isValidationError = rec.IsReadOnly
                            || (!string.IsNullOrEmpty(err)
                                && (err.IndexOf("read-only", StringComparison.OrdinalIgnoreCase) >= 0
                                    || err.IndexOf("Invalid ", StringComparison.OrdinalIgnoreCase) >= 0
                                    || err.IndexOf("out of range", StringComparison.OrdinalIgnoreCase) >= 0));
                        if (attempt == 0 && !rec.IsTableCell && !isValidationError && !string.Equals(errCode, "session_evicted", StringComparison.Ordinal) && rec.OwnerSession != null && !rec.OwnerSession.IsDisposed)
                        {
                            rec.OwnerSession.NeedsWriteRefresh = true;
                            runAttempt(1);
                            return;
                        }
                        onDone(false, "", "", err, errCode);
                        return;
                    }

                    if (!rec.IsTableCell && rec.OwnerSession != null)
                        rec.OwnerSession.NeedsWriteRefresh = true;

                    WaitForWriteSettle(new List<FieldRecord> { rec }, () =>
                    {
                        if (rec.IsKitColor)
                        {
                            // Rebind to verify the stored colour independently of the write's binding value.
                            RefreshFieldHandleForWrite(rec, (refreshOk, refreshError) =>
                            {
                                if (!refreshOk)
                                {
                                    onDone(false, "", "", refreshError ?? "FM27 chưa xác nhận màu áo đã đổi", "write_rejected");
                                    return;
                                }

                                string actual = "";
                                try
                                {
                                    if (TryReadBoundKitColor(rec, out var color))
                                        actual = ColorWriteHelper.FormatHexColor(color.r, color.g, color.b);
                                }
                                catch (Exception ex) { Plugin.WriteLog($"Kit colour readback warning ({rec.Name}): {ex.Message}"); }

                                ColorWriteHelper.TryParseHexColor(val, out byte r, out byte g, out byte b, out _);
                                if (string.Equals(actual, ColorWriteHelper.FormatHexColor(r, g, b), StringComparison.Ordinal))
                                {
                                    rec.Value = actual;
                                    rec.DisplayValue = actual;
                                    onDone(true, actual, actual, null, null);
                                }
                                else if (attempt == 0)
                                {
                                    runAttempt(1);
                                }
                                else
                                {
                                    onDone(false, actual, actual, "FM27 chưa xác nhận màu áo đã đổi", "write_rejected");
                                }
                            });
                            return;
                        }

                        if (rec.IsKitField && !rec.IsKitColor)
                        {
                            RefreshFieldHandleForWrite(rec, (refreshOk, refreshError) =>
                            {
                                if (!refreshOk)
                                {
                                    onDone(false, "", "", refreshError ?? "FM27 chưa xác nhận thông số áo đấu đã đổi", "write_rejected");
                                    return;
                                }

                                string actualVal = rec.Value ?? "";
                                string actualDisp = rec.DisplayValue ?? actualVal;
                                try
                                {
                                    ReadBackFieldSync(rec, val, out actualVal, out actualDisp);
                                }
                                catch (Exception ex) { Plugin.WriteLog($"Kit field readback warning ({rec.Name}): {ex.Message}"); }

                                bool matched = string.Equals((actualVal ?? "").Trim(), (val ?? "").Trim(), StringComparison.OrdinalIgnoreCase);
                                if (matched)
                                {
                                    rec.Value = actualVal;
                                    rec.DisplayValue = actualDisp;
                                    onDone(true, actualVal, actualDisp, null, null);
                                }
                                else if (attempt == 0)
                                {
                                    runAttempt(1);
                                }
                                else
                                {
                                    onDone(false, actualVal, actualDisp, "FM27 chưa xác nhận thông số áo đấu đã đổi", "write_rejected");
                                }
                            });
                            return;
                        }

                        string currentVal = val;
                        string currentDisplay = val;
                        try
                        {
                            ReadBackFieldSync(rec, val, out currentVal, out currentDisplay);
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog($"ExecuteFieldWriteWithAutoHeal readback warning ({rec.Name}): {ex.Message}");
                            currentVal = val;
                            currentDisplay = val;
                        }

                        // [v6.0.6 + v6.0.7] Silent-drop self-healing & honest write_rejected reporting:
                        // - attempt 0: if C++ ignored a numeric/cash/bool write and returned unchanged preVal,
                        //   force a full fresh handle refresh and retry ONCE transparently.
                        // - attempt > 0 (or non-healable): if readback STILL stayed at preVal, FM27 C++ rejected/locked
                        //   the write — report ok:false + code:"write_rejected" with the real currentVal!
                        bool canAutoHeal = rec.OwnerSession != null && !rec.OwnerSession.IsDisposed;
                        var dropRes = WriteRefreshPathHelper.ResolveSilentDropOutcome(
                            attempt,
                            rec.IsTableCell,
                            canAutoHeal,
                            rec.Kind,
                            preVal,
                            val,
                            currentVal);

                        if (dropRes == WriteRefreshPathHelper.SilentDropResolution.RetryAutoHeal)
                        {
                            Plugin.WriteLog($"ExecuteFieldWriteWithAutoHeal: silent drop on '{rec.Name}' ({preVal} -> {val}, readback={currentVal}); auto-healing once...");
                            rec.OwnerSession.NeedsWriteRefresh = true;
                            runAttempt(1);
                            return;
                        }

                        if (dropRes == WriteRefreshPathHelper.SilentDropResolution.Rejected)
                        {
                            Plugin.WriteLog($"ExecuteFieldWriteWithAutoHeal: write REJECTED by FM27 on '{rec.Name}' ({preVal} -> {val}, readback={currentVal}) on attempt {attempt}; returning write_rejected");
                            onDone(
                                false,
                                currentVal,
                                currentDisplay,
                                WriteRefreshPathHelper.FormatWriteRejectedMessage(rec.Name, currentVal),
                                "write_rejected");
                            return;
                        }

                        onDone(true, currentVal, currentDisplay, null, null);
                    });
                };

                bool forceFull = attempt > 0;
                if (forceFull || NeedsFieldHandleRefresh(rec))
                {
                    RefreshFieldHandleForWrite(rec, (refOk, refErr) =>
                    {
                        if (!refOk)
                        {
                            onDone(false, "", "", refErr ?? "Failed to refresh field handle", null);
                            return;
                        }
                        doApply();
                    }, forceFull);
                }
                else
                {
                    doApply();
                }
            };

            runAttempt(0);
        }

        // ==================== /api/field/set ====================
        private void HandleSetField(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string id = dict.GetValueOrDefault("id") ?? dict.GetValueOrDefault("fieldId");
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id'\"}");
                return;
            }

            // [H-1] Strict missing/null 'value' rejection — NEVER coerce missing/null to ""!
            if (!dict.TryGetValue("value", out string val) || val == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Missing 'value'\"}}");
                return;
            }

            EnqueueSerializedWrite(releaseWrite =>
            {
                Action<string> finish = json =>
                {
                    releaseWrite();
                    onDone(json);
                };

                if (!_fieldMap.TryGetValue(id, out var rec))
                {
                    if (IsEvictedFieldId(id))
                    {
                        finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                        return;
                    }
                    finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Unknown field id '" + id + "'")}}}");
                    return;
                }

                if (IsFieldSessionEvicted(rec))
                {
                    finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }

                ExecuteFieldWriteWithAutoHeal(rec, val, (ok, curVal, curDisp, err, errCode) =>
                {
                    if (!ok)
                    {
                        var sb = new StringBuilder();
                        sb.Append($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)}");
                        if (!string.IsNullOrEmpty(curVal))
                        {
                            sb.Append($",\"value\":{MiniJson.Esc(curVal)},\"currentValue\":{MiniJson.Esc(curVal)},\"displayValue\":{MiniJson.Esc(curDisp ?? curVal)}");
                        }
                        if (!string.IsNullOrEmpty(errCode))
                        {
                            sb.Append($",\"code\":{MiniJson.Esc(errCode)},\"errorCode\":{MiniJson.Esc(errCode)}");
                        }
                        sb.Append($",\"error\":{MiniJson.Esc(err)}}}");
                        finish(sb.ToString());
                        return;
                    }
                    finish($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"value\":{MiniJson.Esc(curVal)},\"displayValue\":{MiniJson.Esc(curDisp)}}}");
                });
            });
        }

        // ==================== /api/fields/batch ====================
        private void HandleBatchFields(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"applied\":0,\"total\":0,\"error\":{MiniJson.Esc(sysErr)},\"results\":[]}}"); return; }

            if (!MiniJson.TryParseEditsArray(body, out var edits, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"applied\":0,\"total\":0,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)},\"results\":[]}}");
                return;
            }

            if (edits.Count == 0) { onDone("{\"ok\":true,\"applied\":0,\"total\":0,\"results\":[]}"); return; }

            EnqueueSerializedWrite(releaseWrite =>
            {
                int total = edits.Count;
                var resIds = new string[total];
                var resOk = new bool[total];
                var resVals = new string[total];
                var resDisps = new string[total];
                var resErrs = new string[total];
                var resCodes = new string[total];

                Action emitBatch = () =>
                {
                    int okCount = 0;
                    for (int i = 0; i < total; i++) if (resOk[i]) okCount++;
                    var sb = new StringBuilder();
                    sb.Append($"{{\"ok\":{(okCount > 0 ? "true" : "false")},\"applied\":{MiniJson.Num(okCount)},\"total\":{MiniJson.Num(total)},\"results\":[");
                    for (int i = 0; i < total; i++)
                    {
                        if (i > 0) sb.Append(",");
                        sb.Append($"{{\"id\":{MiniJson.Esc(resIds[i] ?? "")},\"ok\":{(resOk[i] ? "true" : "false")},\"value\":{MiniJson.Esc(resVals[i] ?? "")},\"displayValue\":{MiniJson.Esc(resDisps[i] ?? "")},\"error\":{MiniJson.Esc(resErrs[i])}");
                        if (!resOk[i] && !string.IsNullOrEmpty(resVals[i]))
                            sb.Append($",\"currentValue\":{MiniJson.Esc(resVals[i])}");
                        if (!string.IsNullOrEmpty(resCodes[i]))
                            sb.Append($",\"code\":{MiniJson.Esc(resCodes[i])},\"errorCode\":{MiniJson.Esc(resCodes[i])}");
                        sb.Append("}");
                    }
                    sb.Append("]}");
                    releaseWrite();
                    onDone(sb.ToString());
                };

                // [v6.0.6 + v6.1.0] Execute edits sequentially with O(1) trampoline stack depth
                // (prevents stack overflow when Hybrid RAM Turbo completes 50+ edits synchronously in <2ms!)
                Action<int> processNext = null;
                processNext = startIdx =>
                {
                    int idx = startIdx;
                    while (idx < total)
                    {
                        var e = edits[idx];
                        string id = e.GetValueOrDefault("id") ?? e.GetValueOrDefault("fieldId");
                        resIds[idx] = id ?? "";
                        if (string.IsNullOrEmpty(id))
                        {
                            resErrs[idx] = "Missing 'id'";
                            idx++;
                            continue;
                        }
                        if (!e.TryGetValue("value", out string val) || val == null)
                        {
                            resErrs[idx] = "Missing 'value'";
                            idx++;
                            continue;
                        }
                        if (!_fieldMap.TryGetValue(id, out var rec))
                        {
                            if (IsEvictedFieldId(id))
                            {
                                resErrs[idx] = "Entity session expired; reload the entity";
                                resCodes[idx] = "session_evicted";
                            }
                            else
                            {
                                resErrs[idx] = "Unknown field";
                            }
                            idx++;
                            continue;
                        }
                        if (IsFieldSessionEvicted(rec))
                        {
                            resErrs[idx] = "Entity session expired; reload the entity";
                            resCodes[idx] = "session_evicted";
                            idx++;
                            continue;
                        }

                        int curIdx = idx;
                        bool completedSync = false;
                        bool asyncContinuationArmed = false;
                        ExecuteFieldWriteWithAutoHeal(rec, val, (ok, curVal, curDisp, err, code) =>
                        {
                            resOk[curIdx] = ok;
                            resVals[curIdx] = curVal;
                            resDisps[curIdx] = curDisp;
                            resErrs[curIdx] = err;
                            resCodes[curIdx] = code;
                            if (asyncContinuationArmed)
                            {
                                processNext(curIdx + 1);
                            }
                            else
                            {
                                completedSync = true;
                            }
                        });

                        if (completedSync)
                        {
                            idx++;
                            continue;
                        }

                        asyncContinuationArmed = true;
                        return;
                    }

                    emitBatch();
                };

                processNext(0);
            });
        }

        private string ResolvePropertyName(uint propId)
        {
            if (propId == 0) return "";
            try
            {
                var set = SI.Bindable.Reference.Core.PropertyIdentifierSet.Instance;
                if (set != null)
                {
                    var info = set.GetInfo(propId);
                    if (info != null && !string.IsNullOrEmpty(info.Name))
                        return info.Name;
                }
            }
            catch { }
            return "";
        }

        private string TvToOptionValueStr(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var valKeys = new[] { "PropertyValue", "Value", "EnumValue", "Key", "SortValue", "Id", "DisplayValue" };
                    for (int i = 0; i < valKeys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(valKeys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            string s = DynamicValueHelper.SanitizeText(TvToStr(inner));
                            if (!string.IsNullOrWhiteSpace(s)) return s.Trim();
                        }
                    }
                    return "";
                }
            }
            catch { }
            return DynamicValueHelper.SanitizeText(TvToStr(tv)).Trim();
        }

        private void ExtractOptionPairFromDynRef(DynamicReference dynOpt, int depth, out string valueStr, out string labelStr, out string discoveredKeys)
        {
            valueStr = "";
            labelStr = "";
            discoveredKeys = "";
            if (dynOpt == null || depth > 2) return;

            var valuePropNames = new[] { "PropertyValue", "Value", "EnumValue", "Key", "SortValue", "Id" };
            var labelPropNames = new[] { "DisplayValue", "DisplayString", "DisplayName", "StringValue", "Name", "Text", "Label", "Title", "Description" };

            for (int i = 0; i < valuePropNames.Length; i++)
            {
                uint pid = GetCachedPropertyId(valuePropNames[i]);
                if (pid == 0) continue;
                try
                {
                    if (dynOpt.TryGetValue(pid, out var tv) && tv != null && !tv.IsNull)
                    {
                        var nested = tv.Get()?.TryCast<DynamicReference>();
                        if (nested != null && depth < 2)
                        {
                            ExtractOptionPairFromDynRef(nested, depth + 1, out string nv, out string nl, out _);
                            if (string.IsNullOrWhiteSpace(valueStr) && !string.IsNullOrWhiteSpace(nv)) valueStr = nv;
                            if (string.IsNullOrWhiteSpace(labelStr) && !string.IsNullOrWhiteSpace(nl)) labelStr = nl;
                        }
                        else
                        {
                            string s = TvToOptionValueStr(tv);
                            if (!string.IsNullOrWhiteSpace(s)) valueStr = s;
                        }
                        if (!string.IsNullOrWhiteSpace(valueStr)) break;
                    }
                }
                catch { }
            }

            for (int i = 0; i < labelPropNames.Length; i++)
            {
                uint pid = GetCachedPropertyId(labelPropNames[i]);
                if (pid == 0) continue;
                try
                {
                    if (dynOpt.TryGetValue(pid, out var tv) && tv != null && !tv.IsNull)
                    {
                        var nested = tv.Get()?.TryCast<DynamicReference>();
                        if (nested != null && depth < 2)
                        {
                            ExtractOptionPairFromDynRef(nested, depth + 1, out string nv, out string nl, out _);
                            if (string.IsNullOrWhiteSpace(labelStr) && !string.IsNullOrWhiteSpace(nl)) labelStr = nl;
                            if (string.IsNullOrWhiteSpace(valueStr) && !string.IsNullOrWhiteSpace(nv)) valueStr = nv;
                        }
                        else
                        {
                            string s = TvToStrOrDyn(tv).Trim();
                            if (!string.IsNullOrWhiteSpace(s)) labelStr = s;
                        }
                        if (!string.IsNullOrWhiteSpace(labelStr)) break;
                    }
                }
                catch { }
            }

            if (WriteRefreshPathHelper.ShouldTakeSyncOptionFastPath(valueStr, labelStr))
                return;

            // Layer 2: Generic SI.Core.Record dictionary enumeration for any non-standard FM27 key names
            var keyLog = new List<string>();
            try
            {
                var en = dynOpt.GetEnumerator();
                while (en.MoveNext())
                {
                    var cur = en.Current;
                    uint kId = cur.Key;
                    var kv = cur.Value;
                    string kName = ResolvePropertyName(kId);
                    if (keyLog.Count < 10)
                        keyLog.Add(string.IsNullOrEmpty(kName) ? $"#{kId}" : kName);
                    if (kv == null || kv.IsNull) continue;

                    var nested = kv.Get()?.TryCast<DynamicReference>();
                    if (nested != null && depth < 2)
                    {
                        ExtractOptionPairFromDynRef(nested, depth + 1, out string nv, out string nl, out _);
                        if (string.IsNullOrWhiteSpace(valueStr) && !string.IsNullOrWhiteSpace(nv)) valueStr = nv;
                        if (string.IsNullOrWhiteSpace(labelStr) && !string.IsNullOrWhiteSpace(nl)) labelStr = nl;
                        continue;
                    }

                    bool isNum = false;
                    try { isNum = kv.TryCast<NumericTypedValue>() != null; } catch { }
                    string s = DynamicValueHelper.SanitizeText(TvToStr(kv)).Trim();
                    if (string.IsNullOrWhiteSpace(s)) continue;

                    string kl = (kName ?? "").ToLowerInvariant();
                    if (kl.Contains("display") || kl.Contains("label") || kl.Contains("text") || kl.Contains("title") || kl.Contains("name") || kl.Contains("string") || kl.Contains("desc"))
                    {
                        if (string.IsNullOrWhiteSpace(labelStr)) labelStr = s;
                    }
                    else if (kl.Contains("value") || kl.Contains("id") || kl.Contains("key") || kl.Contains("enum") || kl.Contains("code") || kl.Contains("index") || isNum)
                    {
                        if (string.IsNullOrWhiteSpace(valueStr)) valueStr = s;
                    }
                    else if (!isNum && string.IsNullOrWhiteSpace(labelStr))
                    {
                        labelStr = s;
                    }
                    else if (string.IsNullOrWhiteSpace(valueStr))
                    {
                        valueStr = s;
                    }
                }
            }
            catch { }
            if (keyLog.Count > 0)
                discoveredKeys = string.Join(",", keyLog);
        }

        // ==================== /api/field/meta (Lazy Enum Options & Metadata) ====================
        private void HandleFieldMeta(string fieldId, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            string id = (fieldId ?? "").Trim();
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id' query parameter\"}");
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

            if (IsFieldSessionEvicted(rec))
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                return;
            }

            Action<bool> loadMeta = null;
            loadMeta = hasRefreshed =>
            {
                if (rec.FieldRef == null)
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field reference unavailable\"}}");
                    return;
                }

                TouchSession(rec.OwnerSession);

                var metaProps = new List<string> { "Options", "MinValue", "MaxValue", "Hint", "IsOptional", "IsOptionalFieldTicked" };
                BindObjProps(rec.FieldRef, metaProps, 900, false, (vals, _) =>
                {
                    try
                    {
                        string hint = TvToStr(vals.GetValueOrDefault("Hint"));
                        string minVal = TvToStrOrDyn(vals.GetValueOrDefault("MinValue"));
                        string maxVal = TvToStrOrDyn(vals.GetValueOrDefault("MaxValue"));
                        bool isOptional = TvToBool(vals.GetValueOrDefault("IsOptional"));
                        bool isTicked = TvToBool(vals.GetValueOrDefault("IsOptionalFieldTicked"));

                        var optList = vals.GetValueOrDefault("Options")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        if (optList == null || optList.Count == 0)
                        {
                            if (!hasRefreshed && NeedsFieldHandleRefresh(rec))
                            {
                                RefreshFieldHandleForWrite(rec, (refOk, _) =>
                                {
                                    if (refOk) { loadMeta(true); return; }
                                    onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[]}}");
                                });
                                return;
                            }
                            onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[]}}");
                            return;
                        }

                        int optCount = Math.Min(optList.Count, MaxFieldMetaOptions);
                        var optJsons = new string[optCount];
                        var asyncPending = new List<(int slot, Il2CppSystem.Object obj, string seedVal, string seedLbl)>();
                        bool loggedDynSchema = false;

                        for (int i = 0; i < optCount; i++)
                        {
                            var itemTv = optList[i];
                            if (itemTv == null || itemTv.IsNull) continue;

                            string seedV = "", seedL = "";
                            DynamicReference dynOpt = null;
                            try { dynOpt = itemTv.Get()?.TryCast<DynamicReference>(); } catch { }
                            if (dynOpt != null)
                            {
                                ExtractOptionPairFromDynRef(dynOpt, 0, out seedV, out seedL, out string discoveredKeys);
                                if (!loggedDynSchema && !string.IsNullOrEmpty(discoveredKeys))
                                {
                                    loggedDynSchema = true;
                                    Plugin.WriteLog($"HandleFieldMeta({rec.Name}): dynOpt keys=[{discoveredKeys}] -> v='{seedV}' l='{seedL}'");
                                }
                                if (WriteRefreshPathHelper.ShouldTakeSyncOptionFastPath(seedV, seedL))
                                {
                                    optJsons[i] = $"{{\"value\":{MiniJson.Esc(seedV)},\"label\":{MiniJson.Esc(seedL)}}}";
                                    continue;
                                }
                            }

                            // Scalar option (number / string / bool)
                            bool isScalar = false;
                            try
                            {
                                if (itemTv.TryCast<NumericTypedValue>() != null) isScalar = true;
                                else if (itemTv.DataType != null && (itemTv.DataType.Name == "String" || itemTv.DataType.Name == "Boolean")) isScalar = true;
                            }
                            catch { }

                            if (isScalar)
                            {
                                string s = TvToStr(itemTv);
                                if (WriteRefreshPathHelper.IsUsableOption(s, s))
                                    optJsons[i] = $"{{\"value\":{MiniJson.Esc(s)},\"label\":{MiniJson.Esc(s)}}}";
                                continue;
                            }

                            var rawObj = itemTv.Get();
                            if (rawObj != null)
                                asyncPending.Add((i, rawObj, seedV, seedL));
                            else if (WriteRefreshPathHelper.IsUsableOption(seedV, seedL))
                            {
                                string fv = string.IsNullOrWhiteSpace(seedV) ? seedL : seedV;
                                string fl = string.IsNullOrWhiteSpace(seedL) ? seedV : seedL;
                                optJsons[i] = $"{{\"value\":{MiniJson.Esc(fv.Trim())},\"label\":{MiniJson.Esc(fl.Trim())}}}";
                            }
                        }

                        Action emitMeta = () =>
                        {
                            var valid = optJsons.Where(x => x != null).ToList();
                            if (valid.Count == 0 && !hasRefreshed && NeedsFieldHandleRefresh(rec))
                            {
                                RefreshFieldHandleForWrite(rec, (refOk, _) =>
                                {
                                    if (refOk) { loadMeta(true); return; }
                                    onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[]}}");
                                });
                                return;
                            }
                            onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[{string.Join(",", valid)}]}}");
                        };

                        if (asyncPending.Count == 0)
                        {
                            emitMeta();
                            return;
                        }

                        // Layer 3: Resolve lazy DynamicReference / DisplayValuePair options in bounded waves of 20
                        var pairProps = new List<string> { "PropertyValue", "DisplayValue" };
                        const int OptWaveSize = 20;
                        Action<int> runOptWave = null;
                        runOptWave = offset =>
                        {
                            if (offset >= asyncPending.Count)
                            {
                                emitMeta();
                                return;
                            }
                            int batchCount = Math.Min(OptWaveSize, asyncPending.Count - offset);
                            int rem = batchCount;
                            for (int wi = 0; wi < batchCount; wi++)
                            {
                                var entry = asyncPending[offset + wi];
                                BindObjProps(entry.obj, pairProps, 650, false, (ov, __) =>
                                {
                                    try
                                    {
                                        string vStr = entry.seedVal ?? "";
                                        string lStr = entry.seedLbl ?? "";

                                        var pvTv = ov.GetValueOrDefault("PropertyValue");
                                        var dvTv = ov.GetValueOrDefault("DisplayValue");

                                        if (pvTv != null && !pvTv.IsNull)
                                        {
                                            var nestedPv = pvTv.Get()?.TryCast<DynamicReference>();
                                            if (nestedPv != null)
                                            {
                                                ExtractOptionPairFromDynRef(nestedPv, 1, out string nv, out string nl, out string _unusedKeys);
                                                if (!string.IsNullOrWhiteSpace(nv)) vStr = nv;
                                                if (string.IsNullOrWhiteSpace(lStr) && !string.IsNullOrWhiteSpace(nl)) lStr = nl;
                                            }
                                            else
                                            {
                                                string pvStr = TvToOptionValueStr(pvTv);
                                                if (!string.IsNullOrWhiteSpace(pvStr)) vStr = pvStr;
                                            }
                                        }

                                        if (dvTv != null && !dvTv.IsNull)
                                        {
                                            string dvStr = TvToStrOrDyn(dvTv).Trim();
                                            if (!string.IsNullOrWhiteSpace(dvStr)) lStr = dvStr;
                                        }

                                        if (string.IsNullOrWhiteSpace(lStr)) lStr = vStr;
                                        if (string.IsNullOrWhiteSpace(vStr)) vStr = lStr;
                                        if (WriteRefreshPathHelper.IsUsableOption(vStr, lStr))
                                            optJsons[entry.slot] = $"{{\"value\":{MiniJson.Esc(vStr.Trim())},\"label\":{MiniJson.Esc(lStr.Trim())}}}";
                                    }
                                    finally
                                    {
                                        if (Interlocked.Decrement(ref rem) == 0)
                                            runOptWave(offset + batchCount);
                                    }
                                });
                            }
                        };
                        runOptWave(0);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleFieldMeta error: " + ex);
                        onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            };

            loadMeta(false);
        }

        // ==================== /api/field/optional ====================
        private void HandleFieldOptional(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string id = dict.GetValueOrDefault("id") ?? dict.GetValueOrDefault("fieldId");
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id'\"}");
                return;
            }

            if (!dict.TryGetValue("ticked", out string tickedStr) || tickedStr == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Missing 'ticked'\"}}");
                return;
            }

            string tNorm = tickedStr.Trim();
            bool ticked;
            if (tNorm.Equals("true", StringComparison.OrdinalIgnoreCase) || tNorm == "1") ticked = true;
            else if (tNorm.Equals("false", StringComparison.OrdinalIgnoreCase) || tNorm == "0") ticked = false;
            else
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Invalid boolean 'ticked': " + tickedStr)}}}");
                return;
            }

            EnqueueSerializedWrite(releaseWrite =>
            {
                Action<string> finishOpt = json =>
                {
                    releaseWrite();
                    onDone(json);
                };

                if (!_fieldMap.TryGetValue(id, out var rec))
                {
                    if (IsEvictedFieldId(id))
                    {
                        finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                        return;
                    }
                    finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Unknown field id '" + id + "'")}}}");
                    return;
                }

                if (IsFieldSessionEvicted(rec))
                {
                    finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }

                Action toggleOptional = () =>
                {
                    if (rec.FieldRef == null)
                    {
                        finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field reference unavailable\"}}");
                        return;
                    }

                    TouchSession(rec.OwnerSession);

                    var tmpScope = new BindingScope();
                    BindObjProps(rec.FieldRef, new List<string> { "IsOptionalFieldTicked" }, 450, true, (_, keys) =>
                    {
                        try
                        {
                            if (!keys.TryGetValue("IsOptionalFieldTicked", out var k))
                            {
                                tmpScope.Dispose(_bindings);
                                finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Failed to bind IsOptionalFieldTicked\"}}");
                                return;
                            }

                            var setKey = k;
                            _bindings.Set(ref setKey, TypedValue.Create(ticked), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                            if (!rec.IsTableCell && rec.OwnerSession != null)
                                rec.OwnerSession.NeedsWriteRefresh = true;

                            RunDelayed(200, () =>
                            {
                                bool readBack = ticked;
                                try
                                {
                                    var rk = k;
                                    var rtv = _bindings.Get(ref rk);
                                    if (rtv != null && !rtv.IsNull)
                                        readBack = TvToBool(rtv);
                                }
                                catch { }
                                finally
                                {
                                    tmpScope.Dispose(_bindings);
                                }
                                finishOpt($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"ticked\":{(readBack ? "true" : "false")}}}");
                            });
                        }
                        catch (Exception ex)
                        {
                            tmpScope.Dispose(_bindings);
                            finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    }, tmpScope);
                };

                if (NeedsFieldHandleRefresh(rec))
                {
                    RefreshFieldHandleForWrite(rec, (refOk, refErr) =>
                    {
                        if (!refOk)
                        {
                            finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(refErr ?? "Failed to refresh field handle")}}}");
                            return;
                        }
                        toggleOptional();
                    });
                }
                else
                {
                    toggleOptional();
                }
            });
        }
    }
}
